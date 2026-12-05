import type { DataSource, Leg, LngLat } from './types';
import { haversine } from './geo';

/**
 * Cliente do OSRM público (router.project-osrm.org) — sem chave.
 * Política de uso do servidor demo: tráfego leve, ~1 req/s. Por isso:
 *   fila com espaçamento, timeout 3.5s, cache em memória + localStorage,
 *   e fallback de estimativa (haversine × fator de desvio) quando cair.
 * Docs: https://project-osrm.org/docs/v5.24.0/api/
 */
const BASE = 'https://router.project-osrm.org';
const TIMEOUT_MS = 3500;
const SPACING_MS = 260;
const LS_PREFIX = 'orbita:osrm:v1:';
/** fator de desvio urbano e velocidade média usados na estimativa offline */
export const DETOUR = 1.32;
export const EST_SPEED_MS = 24 / 3.6;

type Listener = (s: NetStatus) => void;
export type NetStatus = { state: 'idle' | 'loading' | 'online' | 'offline'; lastSource: DataSource; requests: number };
let status: NetStatus = { state: 'idle', lastSource: 'baked', requests: 0 };
const listeners = new Set<Listener>();
export function onNetStatus(fn: Listener) {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}
function setStatus(p: Partial<NetStatus>) {
  status = { ...status, ...p };
  listeners.forEach((l) => l(status));
}

const mem = new Map<string, unknown>();
let chain: Promise<unknown> = Promise.resolve();
let last = 0;
let consecutiveFails = 0;

function lsGet(k: string): unknown | undefined {
  try {
    const v = localStorage.getItem(LS_PREFIX + k);
    return v ? JSON.parse(v) : undefined;
  } catch {
    return undefined;
  }
}
function lsSet(k: string, v: unknown) {
  try {
    const s = JSON.stringify(v);
    if (s.length > 400_000) return;
    localStorage.setItem(LS_PREFIX + k, s);
  } catch {
    // cota cheia: limpa nossas chaves e segue
    try {
      Object.keys(localStorage)
        .filter((key) => key.startsWith(LS_PREFIX))
        .slice(0, 40)
        .forEach((key) => localStorage.removeItem(key));
    } catch {
      /* noop */
    }
  }
}

async function getJSON<T>(path: string): Promise<{ data: T; source: DataSource }> {
  if (mem.has(path)) return { data: mem.get(path) as T, source: 'cache' };
  const cached = lsGet(path);
  if (cached) {
    mem.set(path, cached);
    return { data: cached as T, source: 'cache' };
  }
  // circuito aberto: após 3 falhas seguidas, não insiste por 20s
  if (consecutiveFails >= 3 && Date.now() - last < 20_000) throw new Error('osrm circuit open');

  const run = async () => {
    const wait = Math.max(0, last + SPACING_MS - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    setStatus({ state: 'loading', requests: status.requests + 1 });
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(BASE + path, { signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { code: string };
      if (json.code !== 'Ok') throw new Error(json.code);
      consecutiveFails = 0;
      mem.set(path, json);
      lsSet(path, json);
      setStatus({ state: 'online', lastSource: 'osrm' });
      return json as T;
    } catch (e) {
      consecutiveFails++;
      setStatus({ state: 'offline', lastSource: 'estimate' });
      throw e;
    } finally {
      clearTimeout(to);
    }
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return { data: (await p) as T, source: 'osrm' };
}

const fmt = (c: LngLat[]) => c.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';');

export interface TableResult {
  durations: number[][];
  distances: number[][];
  snapped: LngLat[];
  snapDist: number[];
  source: DataSource;
}

interface OsrmTable {
  durations: (number | null)[][];
  distances: (number | null)[][];
  destinations: { location: LngLat; distance: number }[];
  sources: { location: LngLat; distance: number }[];
}

/** Matriz N×N (ou sources→todos). Até 100 coordenadas por chamada no servidor demo. */
export async function table(coords: LngLat[], sources?: number[]): Promise<TableResult> {
  let q = `/table/v1/driving/${fmt(coords)}?annotations=duration,distance`;
  if (sources) q += `&sources=${sources.join(';')}`;
  try {
    const { data, source } = await getJSON<OsrmTable>(q);
    const clean = (m: (number | null)[][]) => m.map((r) => r.map((v) => (v == null ? -1 : v)));
    return {
      durations: clean(data.durations),
      distances: clean(data.distances),
      snapped: data.destinations.map((d) => d.location),
      snapDist: data.destinations.map((d) => d.distance),
      source,
    };
  } catch {
    return estimateTable(coords, sources);
  }
}

export function estimateTable(coords: LngLat[], sources?: number[]): TableResult {
  const src = sources ?? coords.map((_, i) => i);
  const distances = src.map((i) => coords.map((c) => haversine(coords[i], c) * DETOUR));
  return {
    distances,
    durations: distances.map((r) => r.map((d) => d / EST_SPEED_MS)),
    snapped: coords.slice(),
    snapDist: coords.map(() => 0),
    source: 'estimate',
  };
}

/* ---------- matriz grande e incremental ----------
 * O servidor demo aceita até 100 coordenadas por /table. Para N > 100 (ou ao
 * acrescentar pontos a uma matriz já conhecida) consultamos só os pares que
 * faltam: cada chamada é uma tabela completa sobre a UNIÃO de um bloco de
 * pontos novos com um bloco de pontos já conhecidos (≤ 100), o que devolve os
 * dois sentidos de uma vez. Pares ficam num cache por coordenada. */
const MAX_COORDS = 100;
const pairKey = (a: LngLat, b: LngLat) => `${a[0].toFixed(5)},${a[1].toFixed(5)}>${b[0].toFixed(5)},${b[1].toFixed(5)}`;
const pairCache = new Map<string, [number, number, 0 | 1]>(); // dur, dist, 1 = estimativa

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** Alimenta o cache de pares com uma matriz já conhecida (ex.: pré-calculada) */
export function seedPairs(coords: LngLat[], durations: number[][], distances: number[][]) {
  for (let i = 0; i < coords.length; i++)
    for (let j = 0; j < coords.length; j++) {
      const k = pairKey(coords[i], coords[j]);
      if (!pairCache.has(k) && durations[i]?.[j] != null) pairCache.set(k, [durations[i][j], distances[i][j], 0]);
    }
}

export async function matrixFor(coords: LngLat[], onProgress?: (done: number, total: number) => void): Promise<{ durations: number[][]; distances: number[][]; source: DataSource }> {
  const N = coords.length;
  const missing = (i: number) => {
    for (let j = 0; j < N; j++) {
      const p = pairCache.get(pairKey(coords[i], coords[j]));
      if (!p || p[2]) return true; // refaz estimativas quando possível
    }
    return false;
  };
  const M = coords.map((_, i) => i).filter(missing);
  const known = coords.map((_, i) => i).filter((i) => !M.includes(i));

  // monta a lista de grupos (cada um ≤ 100 coordenadas)
  const groups: number[][] = [];
  if (M.length) {
    if (N <= MAX_COORDS) groups.push(coords.map((_, i) => i));
    else {
      const half = MAX_COORDS / 2;
      const mChunks = chunk(M, half);
      // novos × novos
      if (mChunks.length === 1 && !known.length) groups.push(mChunks[0]);
      for (let a = 0; a < mChunks.length; a++) for (let b = a + 1; b < mChunks.length; b++) groups.push([...mChunks[a], ...mChunks[b]]);
      // novos × conhecidos
      for (const mc of mChunks) for (const kc of chunk(known, MAX_COORDS - mc.length)) groups.push([...mc, ...kc]);
    }
  }

  let est = false;
  for (let g = 0; g < groups.length; g++) {
    onProgress?.(g, groups.length);
    const idx = groups[g];
    const sub = idx.map((i) => coords[i]);
    const t = await table(sub);
    const flag: 0 | 1 = t.source === 'estimate' ? 1 : 0;
    if (flag) est = true;
    for (let a = 0; a < idx.length; a++)
      for (let b = 0; b < idx.length; b++) {
        const k = pairKey(sub[a], sub[b]);
        const prev = pairCache.get(k);
        if (prev && !prev[2] && flag) continue; // não troca dado real por estimativa
        pairCache.set(k, [t.durations[a][b], t.distances[a][b], flag]);
      }
  }
  onProgress?.(groups.length, groups.length);

  const durations: number[][] = [];
  const distances: number[][] = [];
  for (let i = 0; i < N; i++) {
    const dr: number[] = [];
    const ds: number[] = [];
    for (let j = 0; j < N; j++) {
      let p = pairCache.get(pairKey(coords[i], coords[j]));
      if (!p) {
        const d = haversine(coords[i], coords[j]) * DETOUR;
        p = [d / EST_SPEED_MS, d, 1];
        est = true;
      } else if (p[2]) est = true;
      dr.push(p[0]);
      ds.push(p[1]);
    }
    durations.push(dr);
    distances.push(ds);
  }
  const source: DataSource = est ? 'estimate' : groups.length ? 'osrm' : 'cache';
  return { durations, distances, source };
}

interface OsrmRoute {
  routes: {
    legs: {
      duration: number;
      distance: number;
      steps: { duration: number; distance: number; geometry: { coordinates: LngLat[] } }[];
    }[];
  }[];
}

/** Converte steps do OSRM em perna com tempo por vértice (velocidade varia por tipo de via) */
export function legFromSteps(
  steps: { duration: number; distance: number; geometry: { coordinates: LngLat[] } }[],
  duration: number,
  distance: number,
  source: DataSource,
): Leg {
  const coords: LngLat[] = [];
  const times: number[] = [];
  let t = 0;
  for (const s of steps) {
    const g = s.geometry.coordinates;
    if (g.length < 2) continue;
    let len = 0;
    for (let i = 1; i < g.length; i++) len += haversine(g[i - 1], g[i]);
    let acc = 0;
    for (let i = 0; i < g.length; i++) {
      if (i > 0) acc += haversine(g[i - 1], g[i]);
      const p = g[i];
      const tt = t + (len > 0 ? (acc / len) * s.duration : 0);
      const lastC = coords[coords.length - 1];
      if (lastC && lastC[0] === p[0] && lastC[1] === p[1]) {
        times[times.length - 1] = Math.max(times[times.length - 1], tt);
        continue;
      }
      coords.push(p);
      times.push(tt);
    }
    t += s.duration;
  }
  if (coords.length < 2) return straightLeg(coords[0] ?? [0, 0], coords[0] ?? [0, 0], source);
  return { coords, times, duration, distance, source };
}

export function straightLeg(a: LngLat, b: LngLat, source: DataSource = 'estimate'): Leg {
  const distance = haversine(a, b) * DETOUR;
  const duration = distance / EST_SPEED_MS;
  const n = 12;
  const coords: LngLat[] = [];
  const times: number[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    coords.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    times.push(duration * f);
  }
  return { coords, times, duration, distance, source };
}

/** Rota por uma sequência de waypoints → uma perna por par consecutivo (janelas de até 50 pontos) */
export async function routeLegs(seq: LngLat[]): Promise<Leg[]> {
  const W = 50;
  if (seq.length <= W) return routeLegsOne(seq);
  const out: Leg[] = [];
  for (let i = 0; i < seq.length - 1; i += W - 1) out.push(...(await routeLegsOne(seq.slice(i, i + W))));
  return out;
}

async function routeLegsOne(seq: LngLat[]): Promise<Leg[]> {
  const q = `/route/v1/driving/${fmt(seq)}?overview=false&steps=true&geometries=geojson&continue_straight=false`;
  try {
    const { data, source } = await getJSON<OsrmRoute>(q);
    return data.routes[0].legs.map((l) => legFromSteps(l.steps, l.duration, l.distance, source));
  } catch {
    const out: Leg[] = [];
    for (let i = 0; i < seq.length - 1; i++) out.push(straightLeg(seq[i], seq[i + 1]));
    return out;
  }
}
