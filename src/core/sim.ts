import type { Leg, LngLat, Trip } from './types';

export const VEHICLE_COLORS: [number, number, number][] = [
  [197, 255, 0], // lime
  [61, 242, 255], // ciano
  [255, 127, 168], // rosa Teatro
  [255, 193, 77], // ouro Teatro
  [155, 123, 255], // violeta
  [92, 140, 255], // azul
  [64, 255, 170], // menta
  [255, 140, 66], // laranja
  [240, 102, 255], // magenta
  [170, 230, 120], // verde-claro
  [120, 210, 255], // céu
  [255, 230, 120], // creme
];
export const vehicleCss = (v: number) => {
  const c = VEHICLE_COLORS[v % VEHICLE_COLORS.length];
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

/** Monta a trajetória temporal de um veículo: pernas + paradas (tempo de serviço) */
export function buildTrip(
  vehicle: number,
  legs: Leg[],
  stopIds: string[],
  service: number,
  factor: number,
): Trip {
  const xy: number[] = [];
  const ts: number[] = [];
  const arrivals: { siteId: string; t: number }[] = [];
  let t = 0;
  let distance = 0;
  legs.forEach((leg, k) => {
    const scale = factor;
    for (let i = 0; i < leg.coords.length; i++) {
      if (k > 0 && i === 0) continue; // evita duplicar o vértice de junção
      xy.push(leg.coords[i][0], leg.coords[i][1]);
      ts.push(t + leg.times[i] * scale);
    }
    t += leg.duration * scale;
    distance += leg.distance;
    if (k < stopIds.length) {
      arrivals.push({ siteId: stopIds[k], t });
      const last = leg.coords[leg.coords.length - 1];
      t += service;
      xy.push(last[0], last[1]);
      ts.push(t);
    }
  });
  // garante timestamps estritamente crescentes (TripsLayer interpola entre eles)
  for (let i = 1; i < ts.length; i++) if (ts[i] <= ts[i - 1]) ts[i] = ts[i - 1] + 0.01;
  return {
    vehicle,
    color: VEHICLE_COLORS[vehicle % VEHICLE_COLORS.length],
    path: Float64Array.from(xy),
    timestamps: Float32Array.from(ts),
    arrivals,
    endTime: ts[ts.length - 1] ?? 0,
    distance,
  };
}

/** posição + rumo do veículo no instante t (busca binária) */
export function positionAt(trip: Trip, t: number): { pos: LngLat; heading: number; moving: boolean } {
  const ts = trip.timestamps;
  const p = trip.path;
  const n = ts.length;
  if (!n) return { pos: [0, 0], heading: 0, moving: false };
  if (t <= ts[0]) return { pos: [p[0], p[1]], heading: headingAt(p, 0), moving: false };
  if (t >= ts[n - 1]) return { pos: [p[2 * n - 2], p[2 * n - 1]], heading: headingAt(p, n - 2), moving: false };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] <= t) lo = mid;
    else hi = mid;
  }
  const f = (t - ts[lo]) / (ts[hi] - ts[lo]);
  const x = p[2 * lo] + (p[2 * hi] - p[2 * lo]) * f;
  const y = p[2 * lo + 1] + (p[2 * hi + 1] - p[2 * lo + 1]) * f;
  const moving = p[2 * lo] !== p[2 * hi] || p[2 * lo + 1] !== p[2 * hi + 1];
  return { pos: [x, y], heading: headingAt(p, moving ? lo : Math.max(0, lo - 1)), moving };
}

function headingAt(p: Float64Array, i: number): number {
  const n = p.length / 2;
  let j = i + 1;
  while (j < n && p[2 * j] === p[2 * i] && p[2 * j + 1] === p[2 * i + 1]) j++;
  if (j >= n) return 0;
  const dx = (p[2 * j] - p[2 * i]) * Math.cos((p[2 * i + 1] * Math.PI) / 180);
  const dy = p[2 * j + 1] - p[2 * i + 1];
  return (Math.atan2(dx, dy) * 180) / Math.PI;
}

/** Relógio da simulação — fora do React para não re-renderizar a 60 Hz */
type ClockListener = (t: number) => void;
export const simClock = {
  t: 0,
  playing: true,
  speed: 90,
  end: 1,
  listeners: new Set<ClockListener>(),
  subscribe(fn: ClockListener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  },
  emit() {
    this.listeners.forEach((l) => l(this.t));
  },
};
