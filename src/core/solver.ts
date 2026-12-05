import { mulberry32 } from './geo';

/**
 * VRP com capacidade, multi-depósito e frota fixa K.
 * Objetivo: minimizar o tempo da operação (makespan = o veículo que volta por último)
 * com o tempo total como desempate:  f = makespan + 0.25·Σtempo + penalidade·excessoDeCarga
 *
 * Heurística (resposta < 100 ms no celular, roda num Web Worker):
 *  1. construção por inserção mais barata (clientes mais distantes primeiro) ou warm-start
 *  2. simulated annealing com relocate / swap / 2-opt
 *  3. polimento determinístico 2-opt por rota
 *
 * Por que não MILP (HiGHS)? Para N≈15–40 o MILP do VRP tem O(N²K) binárias e o tempo
 * explode de forma imprevisível; o requisito de UX é recalcular enquanto o usuário
 * arrasta um pino. Ver docs/SYSTEM-DESIGN.md §4.
 */
export interface SolveInput {
  D: number[][]; // durações (s), índices da matriz
  M: number[][]; // distâncias (m)
  depots: number[];
  clients: { idx: number; demand: number }[];
  vehicles: number;
  capacity: number;
  /** frota heterogênea: capacidade de cada veículo (sobrepõe `capacity`) */
  capacities?: number[];
  /** hub (índice da matriz) de cada veículo; padrão: rodízio entre os depósitos */
  vehDepots?: number[];
  service: number; // s por parada
  factor: number; // multiplicador de congestionamento
  warm?: number[][];
  budgetMs?: number;
  seed?: number;
  /** rotas abertas: não conta a volta ao depósito */
  open?: boolean;
}

export interface SolveOutput {
  routes: number[][];
  vehDepot: number[];
  times: number[];
  dists: number[];
  loads: number[];
  makespan: number;
  totalTime: number;
  totalDist: number;
  baseline: { totalTime: number; totalDist: number; makespan: number };
  ms: number;
  iterations: number;
  overCapacity: boolean;
}

export function solveVRP(inp: SolveInput): SolveOutput {
  const t0 = performance.now();
  const { D, M, depots, clients, capacity, service, factor } = inp;
  const K = Math.max(1, inp.vehicles);
  const rnd = mulberry32(inp.seed ?? 7);
  const demand = new Map(clients.map((c) => [c.idx, c.demand]));
  const vehDepot = Array.from({ length: K }, (_, v) => inp.vehDepots?.[v] ?? depots[v % depots.length]);
  const PEN = 3600;

  const d = (a: number, b: number) => (D[a][b] < 0 ? 1e5 : D[a][b]) * factor;
  const m = (a: number, b: number) => (M[a][b] < 0 ? 1e5 : M[a][b]);

  const routeTime = (v: number, r: number[]) => {
    if (!r.length) return 0;
    const dep = vehDepot[v];
    let t = d(dep, r[0]) + service * r.length;
    for (let i = 1; i < r.length; i++) t += d(r[i - 1], r[i]);
    return inp.open ? t : t + d(r[r.length - 1], dep);
  };
  const routeDist = (v: number, r: number[]) => {
    if (!r.length) return 0;
    const dep = vehDepot[v];
    let t = m(dep, r[0]);
    for (let i = 1; i < r.length; i++) t += m(r[i - 1], r[i]);
    return inp.open ? t : t + m(r[r.length - 1], dep);
  };
  const cap = (v: number) => inp.capacities?.[v] ?? capacity;
  const routeLoad = (r: number[]) => r.reduce((s, c) => s + (demand.get(c) ?? 0), 0);
  const routePen = (v: number, r: number[]) => Math.max(0, routeLoad(r) - cap(v)) * PEN;

  const objective = (times: number[], pens: number[]) => {
    let mx = 0;
    let sum = 0;
    let p = 0;
    for (let i = 0; i < times.length; i++) {
      if (times[i] > mx) mx = times[i];
      sum += times[i];
      p += pens[i];
    }
    return mx + 0.25 * sum + p;
  };

  // ---------- construção ----------
  let routes: number[][] = Array.from({ length: K }, () => []);
  const valid = new Set(clients.map((c) => c.idx));
  if (inp.warm && inp.warm.length) {
    for (let v = 0; v < K; v++) routes[v] = (inp.warm[v] ?? []).filter((c) => valid.has(c));
  }
  const placed = new Set(routes.flat());
  const nearestDepotDist = (c: number) => Math.min(...depots.map((dp) => d(dp, c)));
  const pending = clients
    .map((c) => c.idx)
    .filter((c) => !placed.has(c))
    .sort((a, b) => nearestDepotDist(b) - nearestDepotDist(a));

  let times = routes.map((r, v) => routeTime(v, r));
  let pens = routes.map((r, v) => routePen(v, r));
  for (const c of pending) {
    let best = Infinity;
    let bv = 0;
    let bi = 0;
    for (let v = 0; v < K; v++) {
      const r = routes[v];
      for (let i = 0; i <= r.length; i++) {
        const nr = r.slice(0, i).concat(c, r.slice(i));
        const nt = times.slice();
        const np = pens.slice();
        nt[v] = routeTime(v, nr);
        np[v] = routePen(v, nr);
        const f = objective(nt, np);
        if (f < best) {
          best = f;
          bv = v;
          bi = i;
        }
      }
    }
    routes[bv].splice(bi, 0, c);
    times[bv] = routeTime(bv, routes[bv]);
    pens[bv] = routePen(bv, routes[bv]);
  }

  // ---------- simulated annealing ----------
  let cur = objective(times, pens);
  let best = cur;
  let bestRoutes = routes.map((r) => r.slice());
  const budget = inp.budgetMs ?? 70;
  let T = Math.max(30, cur * 0.04);
  let it = 0;
  const nClients = clients.length;
  if (nClients > 1) {
    while (true) {
      if ((it & 255) === 0 && performance.now() - t0 > budget) break;
      it++;
      const mv = rnd();
      const va = Math.floor(rnd() * K);
      const ra = routes[va];
      if (!ra.length) continue;
      let changedA: number[] | null = null;
      let changedB: number[] | null = null;
      let vb = va;
      if (mv < 0.45) {
        // relocate
        vb = Math.floor(rnd() * K);
        const i = Math.floor(rnd() * ra.length);
        const c = ra[i];
        const na = ra.slice(0, i).concat(ra.slice(i + 1));
        const base = vb === va ? na : routes[vb];
        const j = Math.floor(rnd() * (base.length + 1));
        const nb = base.slice(0, j).concat(c, base.slice(j));
        if (vb === va) changedA = nb;
        else {
          changedA = na;
          changedB = nb;
        }
      } else if (mv < 0.75) {
        // swap
        vb = Math.floor(rnd() * K);
        const rb = routes[vb];
        if (!rb.length) continue;
        const i = Math.floor(rnd() * ra.length);
        const j = Math.floor(rnd() * rb.length);
        if (va === vb) {
          if (i === j) continue;
          const na = ra.slice();
          [na[i], na[j]] = [na[j], na[i]];
          changedA = na;
        } else {
          const na = ra.slice();
          const nb = rb.slice();
          [na[i], nb[j]] = [nb[j], na[i]];
          changedA = na;
          changedB = nb;
        }
      } else {
        // 2-opt
        if (ra.length < 3) continue;
        let i = Math.floor(rnd() * ra.length);
        let j = Math.floor(rnd() * ra.length);
        if (i === j) continue;
        if (i > j) [i, j] = [j, i];
        changedA = ra.slice(0, i).concat(ra.slice(i, j + 1).reverse(), ra.slice(j + 1));
      }
      const nt = times.slice();
      const np = pens.slice();
      nt[va] = routeTime(va, changedA!);
      np[va] = routePen(va, changedA!);
      if (changedB) {
        nt[vb] = routeTime(vb, changedB);
        np[vb] = routePen(vb, changedB);
      }
      const f = objective(nt, np);
      const delta = f - cur;
      if (delta < 0 || rnd() < Math.exp(-delta / T)) {
        routes[va] = changedA!;
        if (changedB) routes[vb] = changedB;
        times = nt;
        pens = np;
        cur = f;
        if (f < best - 1e-6) {
          best = f;
          bestRoutes = routes.map((r) => r.slice());
        }
      }
      T *= 0.9996;
      if (T < 1) T = Math.max(5, best * 0.01); // reaquecimento leve
    }
  }
  routes = bestRoutes;

  // ---------- polimento 2-opt determinístico (com teto de tempo p/ rotas longas) ----------
  const polishEnd = performance.now() + Math.max(60, budget * 0.6);
  for (let v = 0; v < K; v++) {
    let improved = true;
    let r = routes[v];
    let rt = routeTime(v, r);
    while (improved && r.length > 3 && performance.now() < polishEnd) {
      improved = false;
      for (let i = 0; i < r.length - 1; i++) {
        if ((i & 7) === 0 && performance.now() > polishEnd) break;
        for (let j = i + 1; j < r.length; j++) {
          const nr = r.slice(0, i).concat(r.slice(i, j + 1).reverse(), r.slice(j + 1));
          const nt = routeTime(v, nr);
          if (nt < rt - 0.5) {
            r = nr;
            rt = nt;
            improved = true;
          }
        }
      }
    }
    routes[v] = r;
  }

  times = routes.map((r, v) => routeTime(v, r));
  const dists = routes.map((r, v) => routeDist(v, r));
  const loads = routes.map(routeLoad);

  // ---------- baseline: despacho manual (ordem de cadastro, lotes iguais) ----------
  const order = clients.map((c) => c.idx);
  const chunk = Math.ceil(order.length / K);
  const bRoutes = Array.from({ length: K }, (_, v) => order.slice(v * chunk, (v + 1) * chunk));
  const bTimes = bRoutes.map((r, v) => routeTime(v, r));
  const bDists = bRoutes.map((r, v) => routeDist(v, r));

  return {
    routes,
    vehDepot,
    times,
    dists,
    loads,
    makespan: Math.max(0, ...times),
    totalTime: times.reduce((a, b) => a + b, 0),
    totalDist: dists.reduce((a, b) => a + b, 0),
    baseline: {
      totalTime: bTimes.reduce((a, b) => a + b, 0),
      totalDist: bDists.reduce((a, b) => a + b, 0),
      makespan: Math.max(0, ...bTimes),
    },
    ms: performance.now() - t0,
    iterations: it,
    overCapacity: loads.some((l, v) => l > cap(v)),
  };
}
