import type { BakedPreset, IsoField, Leg, LngLat, Matrix, Site, Solution, Trip } from './types';
import { routeLegs, table, straightLeg, matrixFor, seedPairs } from './osrm';
import { fetchIsoField, type IsoRequest, type IsoResult } from './isochrone';
import type { SolveInput, SolveOutput } from './solver';
import { buildTrip } from './sim';
import { presetById, syntheticSites, candidateClients, clientName } from './presets';
import { haversine } from './geo';
import { useApp, TRAFFIC_FACTOR } from '../store';

export const SERVICE_S = 150; // tempo de serviço por entrega

// ---------- worker ----------
const worker = new Worker(new URL('./vrp.worker.ts', import.meta.url), { type: 'module' });
let msgId = 0;
const pending = new Map<number, { res: (v: unknown) => void; rej: (e: unknown) => void }>();
worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
  const p = pending.get(e.data.id);
  if (!p) return;
  pending.delete(e.data.id);
  if (e.data.ok) p.res(e.data.result);
  else p.rej(new Error(e.data.error));
};
function call<T>(kind: 'solve' | 'iso', input: SolveInput | IsoRequest): Promise<T> {
  const id = ++msgId;
  return new Promise<T>((res, rej) => {
    pending.set(id, { res: res as (v: unknown) => void, rej });
    worker.postMessage({ id, kind, input });
  });
}

// ---------- caches ----------
const key = (p: LngLat) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
const legCache = new Map<string, Leg>();
const isoCache = new Map<string, IsoField>();

export async function loadPreset(id: string): Promise<{ sites: Site[]; matrix: Matrix; iso: IsoField[] }> {
  const { log } = useApp.getState();
  try {
    const res = await fetch(`/data/${id}.json`);
    if (!res.ok) throw new Error(String(res.status));
    const b = (await res.json()) as BakedPreset;
    const sites = b.sites;
    for (const [k, flat] of Object.entries(b.legs)) {
      const [i, j] = k.split('>').map(Number);
      const coords: LngLat[] = [];
      const times: number[] = [];
      for (let q = 0; q < flat.length; q += 3) {
        coords.push([flat[q], flat[q + 1]]);
        times.push(flat[q + 2]);
      }
      const [duration, distance] = b.legMeta[k];
      legCache.set(`${key(sites[i].pos)}>${key(sites[j].pos)}`, { coords, times, duration, distance, source: 'baked' });
    }
    for (const f of b.iso) isoCache.set(key(f.center), f);
    log(`Malha viária pré-calculada · ${Object.keys(b.legs).length} pernas`, true);
    return { sites, matrix: b.matrix, iso: b.iso };
  } catch {
    log('Dados locais indisponíveis — consultando OSRM ao vivo', false);
    const sites = syntheticSites(presetById(id));
    const matrix = await buildMatrix(sites);
    return { sites, matrix, iso: [] };
  }
}

export async function buildMatrix(sites: Site[], prev?: Matrix | null): Promise<Matrix> {
  const ids = sites.map((s) => s.id);
  // reaproveita se nada mudou
  if (prev && prev.ids.length === ids.length && prev.ids.every((x, i) => x === ids[i]) && (prev as Matrix & { _k?: string })._k === sitesKey(sites))
    return prev;
  const t = await matrixFor(
    sites.map((s) => s.pos),
    (done, total) => total > 1 && useApp.setState({ computing: `Malha de ruas ${Math.min(done + 1, total)}/${total}` }),
  );
  const m: Matrix & { _k?: string } = { ids, durations: t.durations, distances: t.distances, source: t.source };
  m._k = sitesKey(sites);
  return m;
}
const sitesKey = (sites: Site[]) => sites.map((s) => key(s.pos)).join('|');

/** baked matrix vem sem _k; marca para reaproveitamento e alimenta o cache de pares */
export function tagMatrix(m: Matrix, sites: Site[]): Matrix {
  (m as Matrix & { _k?: string })._k = sitesKey(sites);
  seedPairs(
    sites.map((s) => s.pos),
    m.durations,
    m.distances,
  );
  return m;
}

export async function ensureIsoFields(sites: Site[]): Promise<IsoField[]> {
  const out: IsoField[] = [];
  for (const d of sites.filter((s) => s.kind === 'depot')) {
    const k = key(d.pos);
    let f = isoCache.get(k);
    if (!f) {
      f = await fetchIsoField(d.id, d.pos);
      isoCache.set(k, f);
    }
    out.push({ ...f, depotId: d.id });
  }
  return out;
}

export function computeIso(fields: IsoField[], bands: number[], factor: number): Promise<IsoResult> {
  return call<IsoResult>('iso', { fields, bands, contourMax: 20, contourStep: 1.25, factor });
}

async function legsFor(seq: LngLat[]): Promise<Leg[]> {
  const missing = seq.some((p, i) => i < seq.length - 1 && !legCache.has(`${key(p)}>${key(seq[i + 1])}`));
  if (missing) {
    const legs = await routeLegs(seq);
    legs.forEach((l, i) => legCache.set(`${key(seq[i])}>${key(seq[i + 1])}`, l));
  }
  return seq.slice(0, -1).map((p, i) => legCache.get(`${key(p)}>${key(seq[i + 1])}`) ?? straightLeg(p, seq[i + 1]));
}

let planSeq = 0;
let lastRoutesById: string[][] | null = null;

/** Pipeline completo: matriz → solver (worker) → geometria pelas ruas → trips */
export async function plan(opts: { warm?: boolean } = {}): Promise<void> {
  const my = ++planSeq;
  const st = useApp.getState();
  const sites = st.sites;
  const factor = TRAFFIC_FACTOR[st.traffic];
  const depots = sites.filter((s) => s.kind === 'depot');
  const clients = sites.filter((s) => s.kind === 'client');
  const service = Math.round(st.serviceMin * 60);
  const open = st.openRoutes;
  if (!depots.length || !clients.length) {
    useApp.setState((s) => ({ solution: null, trips: [], computing: null, planVersion: s.planVersion + 1 }));
    return;
  }

  st.set({ computing: `Malha de ruas ${sites.length}×${sites.length}` });
  const matrix = await buildMatrix(sites, st.matrix);
  if (my !== planSeq) return;
  const idx = new Map(matrix.ids.map((id, i) => [id, i]));

  st.set({ computing: 'Otimizando frota', matrix });
  const warm = opts.warm && lastRoutesById ? lastRoutesById.map((r) => r.map((id) => idx.get(id)!).filter((v) => v != null)) : undefined;
  const out = await call<SolveOutput>('solve', {
    D: matrix.durations,
    M: matrix.distances,
    depots: depots.map((d) => idx.get(d.id)!),
    clients: clients.map((c) => ({ idx: idx.get(c.id)!, demand: c.demand })),
    vehicles: st.appMode === 'custom' ? st.fleet.length : st.vehicles,
    capacity: st.capacity,
    capacities: st.appMode === 'custom' ? st.fleet.map((f) => f.capacity) : undefined,
    // cada veículo sai do hub escolhido (padrão: 1º hub)
    vehDepots:
      st.appMode === 'custom'
        ? st.fleet.map((f) => idx.get(depots.find((d) => d.id === f.hubId)?.id ?? depots[0].id)!)
        : undefined,
    service,
    factor,
    open,
    warm,
    // orçamento cresce com o problema (o solver roda no worker, a UI não trava)
    budgetMs: Math.min(2500, 80 + clients.length * 5 + (st.appMode === 'custom' ? st.fleet.length : st.vehicles) * 10),
    seed: 11,
  });
  if (my !== planSeq) return;
  lastRoutesById = out.routes.map((r) => r.map((i) => matrix.ids[i]));

  st.set({ computing: 'Traçando rotas pelas ruas' });
  const byId = new Map(sites.map((s) => [s.id, s]));
  const trips: Trip[] = [];
  for (let v = 0; v < out.routes.length; v++) {
    const r = out.routes[v];
    if (!r.length) continue;
    const dep = byId.get(matrix.ids[out.vehDepot[v]])!;
    const stopIds = r.map((i) => matrix.ids[i]);
    const seq = [dep.pos, ...stopIds.map((id) => byId.get(id)!.pos)];
    if (!open) seq.push(dep.pos);
    const legs = await legsFor(seq);
    if (my !== planSeq) return;
    trips.push(buildTrip(v, legs, stopIds, service, factor));
  }

  const solution: Solution = {
    routes: out.routes.map((r, v) => ({
      vehicle: v,
      depotId: matrix.ids[out.vehDepot[v]],
      stops: r.map((i) => matrix.ids[i]),
      duration: trips.find((t) => t.vehicle === v)?.endTime ?? 0,
      distance: trips.find((t) => t.vehicle === v)?.distance ?? 0,
      load: out.loads[v],
    })),
    totalDuration: out.totalTime,
    totalDistance: trips.reduce((a, t) => a + t.distance, 0) || out.totalDist,
    makespan: Math.max(0, ...trips.map((t) => t.endTime)),
    baseline: {
      totalDuration: out.baseline.totalTime,
      totalDistance: out.baseline.totalDist * ((trips.reduce((a, t) => a + t.distance, 0) || out.totalDist) / Math.max(1, out.totalDist)),
      makespan: out.baseline.makespan,
    },
    solverMs: out.ms,
    iterations: out.iterations,
    overCapacity: out.overCapacity,
  };
  useApp.setState((s) => ({ solution, trips, computing: null, planVersion: s.planVersion + 1 }));
}

export function resetPlanMemory() {
  lastRoutesById = null;
  planSeq++;
}

export async function refreshIso(): Promise<void> {
  const st = useApp.getState();
  if (!st.isoOn) return;
  if (!st.sites.some((s) => s.kind === 'depot')) {
    useApp.setState({ isoFields: [], iso: null });
    return;
  }
  const fields = await ensureIsoFields(st.sites);
  const iso = await computeIso(fields, st.isoBands, TRAFFIC_FACTOR[st.traffic]);
  useApp.setState({ isoFields: fields, iso });
}

/** Novo cenário aleatório com snap real nas ruas (1 chamada Table) */
export async function randomScenario(seed: number): Promise<Site[]> {
  const st = useApp.getState();
  const p = presetById(st.presetId);
  const depots = st.sites.filter((s) => s.kind === 'depot');
  const cands = candidateClients(p, seed, 40);
  const t = await table([...depots.map((d) => d.pos), ...cands.map((c) => c.pos)], [0]);
  const out: Site[] = [...depots];
  let n = 0;
  cands.forEach((c, k) => {
    if (n >= p.clientCount) return;
    const i = depots.length + k;
    if (t.source !== 'estimate' && (t.snapDist[i] > 110 || t.durations[0][i] < 0)) return;
    const pos = t.snapped[i];
    if (out.some((s) => haversine(s.pos, pos) < 350)) return;
    out.push({ id: `c${seed}-${n}`, kind: 'client', pos, demand: c.demand, name: clientName(n) });
    n++;
  });
  return out;
}
