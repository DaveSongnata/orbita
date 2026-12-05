// Pré-calcula as cidades de demonstração a partir do OSRM público.
// Gera public/data/<preset>.json com: sites (com snap nas ruas), matriz N×N,
// TODAS as pernas i→j pelas ruas (circuito euleriano do dígrafo completo, poucas
// chamadas) e o campo de amostras das isócronas. Resultado: a demo abre
// instantânea e funciona mesmo se o OSRM público estiver fora do ar.
//   uso: node scripts/bake.mjs [presetId]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PRESETS = JSON.parse(readFileSync(join(root, 'src/core/presets-data.json'), 'utf8'));
const BASE = 'https://router.project-osrm.org';
const ISO_BEARINGS = Array.from({ length: 28 }, (_, i) => (i * 360) / 28);
const ISO_RADII = [0.45, 1.1, 2.0, 3.1, 4.5, 6.2, 8.4];
const NAMES = ['Farmácia', 'Mercado', 'Loja', 'Restaurante', 'Clínica', 'Escritório', 'Padaria', 'Academia', 'Livraria', 'Pet Shop', 'Hotel', 'Café', 'Ateliê', 'Floricultura', 'Ótica', 'Empório'];
const clientName = (i) => `${NAMES[i % NAMES.length]} ${String(i + 1).padStart(2, '0')}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastReq = 0;
async function get(path) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = Math.max(0, lastReq + 1100 - Date.now());
    if (wait) await sleep(wait);
    lastReq = Date.now();
    try {
      const res = await fetch(BASE + path, { headers: { 'User-Agent': 'orbita-bake/1.0' } });
      const j = await res.json();
      if (j.code === 'Ok') return j;
      console.warn('  osrm', j.code, j.message);
    } catch (e) {
      console.warn('  erro', e.message);
    }
    await sleep(1500 * (attempt + 1));
  }
  throw new Error('OSRM falhou: ' + path.slice(0, 120));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
function destination(o, km, bearing) {
  const d = (km * 1000) / R, b = rad(bearing), la1 = rad(o[1]), lo1 = rad(o[0]);
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b));
  const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return [deg(lo2), deg(la2)];
}
function haversine(a, b) {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
const fmt = (c) => c.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';');
const r5 = (v) => Math.round(v * 1e5) / 1e5;
const r1 = (v) => Math.round(v * 10) / 10;

function legFromSteps(steps) {
  const out = [];
  let t = 0, last = null;
  for (const s of steps) {
    const g = s.geometry.coordinates;
    if (g.length < 2) continue;
    let len = 0;
    for (let i = 1; i < g.length; i++) len += haversine(g[i - 1], g[i]);
    let acc = 0;
    for (let i = 0; i < g.length; i++) {
      if (i > 0) acc += haversine(g[i - 1], g[i]);
      const tt = t + (len > 0 ? (acc / len) * s.duration : 0);
      const p = [r5(g[i][0]), r5(g[i][1])];
      if (last && last[0] === p[0] && last[1] === p[1]) { out[out.length - 1] = r1(Math.max(out[out.length - 1], tt)); continue; }
      out.push(p[0], p[1], r1(tt));
      last = p;
    }
    t += s.duration;
  }
  return out;
}

// Hierholzer no dígrafo completo K_n: visita cada arco (i,j) exatamente uma vez
function eulerCircuit(n) {
  const next = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => j).filter((j) => j !== i).reverse());
  const stack = [0], circuit = [];
  while (stack.length) {
    const v = stack[stack.length - 1];
    if (next[v].length) stack.push(next[v].pop());
    else circuit.push(stack.pop());
  }
  return circuit.reverse();
}

async function bake(p) {
  console.log(`\n▶ ${p.city}`);
  const rnd = mulberry32(p.seed);
  const cands = [];
  for (let i = 0; i < 60; i++) {
    const r = p.radiusKm * Math.sqrt(0.08 + 0.92 * rnd());
    const pos = destination(p.center, r, rnd() * 360);
    cands.push({ pos, demand: 2 + Math.floor(rnd() * 9) });
  }
  const depotPos = p.depots.map((d) => d.pos);
  const snapRes = await get(`/table/v1/driving/${fmt([...depotPos, ...cands.map((c) => c.pos)])}?sources=0&annotations=duration`);
  const sites = p.depots.map((d, i) => ({ id: `d${i}`, kind: 'depot', pos: snapRes.destinations[i].location, demand: 0, name: d.name }));
  let ci = 0;
  cands.forEach((c, k) => {
    if (ci >= p.clientCount) return;
    const dst = snapRes.destinations[depotPos.length + k];
    const dur = snapRes.durations[0][depotPos.length + k];
    if (dst.distance > 110 || dur == null) return;
    if (sites.some((s) => haversine(s.pos, dst.location) < 380)) return;
    sites.push({ id: `c${ci}`, kind: 'client', pos: dst.location.map(r5), demand: c.demand, name: clientName(ci) });
    ci++;
  });
  console.log(`  ${sites.length} sites (${ci} clientes)`);

  const coords = sites.map((s) => s.pos);
  const tab = await get(`/table/v1/driving/${fmt(coords)}?annotations=duration,distance`);
  const matrix = {
    ids: sites.map((s) => s.id),
    durations: tab.durations.map((r) => r.map((v) => (v == null ? -1 : r1(v)))),
    distances: tab.distances.map((r) => r.map((v) => (v == null ? -1 : r1(v)))),
    source: 'baked',
  };

  const seq = eulerCircuit(sites.length);
  const legs = {}, legMeta = {};
  const CH = 90;
  for (let s = 0; s < seq.length - 1; s += CH - 1) {
    const part = seq.slice(s, s + CH);
    const rt = await get(`/route/v1/driving/${fmt(part.map((i) => coords[i]))}?overview=false&steps=true&geometries=geojson&continue_straight=false`);
    rt.routes[0].legs.forEach((l, k) => {
      const key = `${part[k]}>${part[k + 1]}`;
      legs[key] = legFromSteps(l.steps);
      legMeta[key] = [r1(l.duration), r1(l.distance)];
    });
    console.log(`  pernas ${Object.keys(legs).length}/${sites.length * (sites.length - 1)}`);
  }

  const iso = [];
  for (const d of sites.filter((s) => s.kind === 'depot')) {
    const pts = [];
    for (const b of ISO_BEARINGS) for (const r of ISO_RADII) pts.push(destination(d.pos, r, b));
    const half = Math.ceil(pts.length / 2);
    const flat = [];
    for (const ch of [pts.slice(0, half), pts.slice(half)]) {
      const res = await get(`/table/v1/driving/${fmt([d.pos, ...ch])}?sources=0&annotations=duration`);
      for (let i = 1; i <= ch.length; i++) {
        const dur = res.durations[0][i];
        const snap = res.destinations[i].distance;
        flat.push(dur == null || snap > 320 ? -1 : r1(dur + snap / 5));
      }
    }
    iso.push({
      depotId: d.id,
      center: d.pos,
      bearings: ISO_BEARINGS,
      radii: ISO_RADII,
      grid: ISO_BEARINGS.map((_, bi) => ISO_RADII.map((_, ri) => flat[bi * ISO_RADII.length + ri])),
      source: 'baked',
    });
    console.log(`  isócronas ${d.name} ok`);
  }

  mkdirSync(join(root, 'public/data'), { recursive: true });
  const out = { presetId: p.id, bakedAt: new Date().toISOString(), sites, matrix, legs, legMeta, iso };
  const file = join(root, 'public/data', `${p.id}.json`);
  writeFileSync(file, JSON.stringify(out));
  console.log(`  ✔ ${file} (${(JSON.stringify(out).length / 1024).toFixed(0)} KB)`);
}

const only = process.argv[2];
for (const p of PRESETS) if (!only || p.id === only) await bake(p);
