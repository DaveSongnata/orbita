import type { IsoField, LngLat } from './types';
import { destination, smoothClosed } from './geo';
import { table } from './osrm';

/**
 * Isócronas reais sem API paga.
 * Amostragem radial: 28 rumos × 7 raios ao redor do CD → 2 chamadas ao OSRM Table
 * (sources=0, ≤ 100 coordenadas cada). Cada amostra guarda o tempo real de
 * condução pela malha viária. Pontos que caem fora da malha (rio, parque) são
 * descartados pela distância de snap. O contorno de T minutos é obtido
 * interpolando, em cada rumo, onde o tempo cruza T; depois mediana circular e
 * spline Catmull-Rom fechada.
 */
export const ISO_BEARINGS = Array.from({ length: 28 }, (_, i) => (i * 360) / 28);
export const ISO_RADII = [0.45, 1.1, 2.0, 3.1, 4.5, 6.2, 8.4];
const SNAP_LIMIT_M = 320;

export function isoSamplePoints(center: LngLat): LngLat[] {
  const pts: LngLat[] = [];
  for (const b of ISO_BEARINGS) for (const r of ISO_RADII) pts.push(destination(center, r, b));
  return pts;
}

export async function fetchIsoField(depotId: string, center: LngLat): Promise<IsoField> {
  const pts = isoSamplePoints(center);
  const half = Math.ceil(pts.length / 2);
  const chunks = [pts.slice(0, half), pts.slice(half)];
  const flat: number[] = [];
  let source: IsoField['source'] = 'osrm';
  for (const ch of chunks) {
    const res = await table([center, ...ch], [0]);
    if (res.source === 'estimate') source = 'estimate';
    else if (res.source === 'cache' && source !== 'estimate') source = 'cache';
    for (let i = 1; i < ch.length + 1; i++) {
      const dur = res.durations[0][i];
      flat.push(dur < 0 || res.snapDist[i] > SNAP_LIMIT_M ? -1 : dur + res.snapDist[i] / 5);
    }
  }
  const grid: number[][] = ISO_BEARINGS.map((_, bi) => ISO_RADII.map((_, ri) => flat[bi * ISO_RADII.length + ri]));
  return { depotId, center, bearings: ISO_BEARINGS, radii: ISO_RADII, grid, source };
}

export interface IsoRequest {
  fields: IsoField[];
  bands: number[]; // minutos (polígonos preenchidos)
  contourMax: number; // minutos
  contourStep: number;
  factor: number;
}

export interface IsoResult {
  bands: { depotId: string; minutes: number; polygon: LngLat[] }[];
  contours: { depotId: string; minutes: number; path: LngLat[] }[];
}

function reachKm(field: IsoField, bi: number, T: number, factor: number): number {
  const row = field.grid[bi];
  let pr = 0;
  let pd = 0;
  for (let k = 0; k < field.radii.length; k++) {
    const raw = row[k];
    const r = field.radii[k];
    if (raw < 0) return Math.max(0.06, pr + (r - pr) * 0.3);
    const dk = raw * factor;
    if (dk > T) {
      const t = (T - pd) / Math.max(1, dk - pd);
      return Math.max(0.06, pr + Math.min(1, Math.max(0, t)) * (r - pr));
    }
    pr = r;
    pd = dk;
  }
  return pr * Math.min(1.12, T / Math.max(1, pd));
}

function ring(field: IsoField, T: number, factor: number): LngLat[] {
  const n = field.bearings.length;
  const raw = field.bearings.map((_, bi) => reachKm(field, bi, T, factor));
  // mediana circular de 3 + média leve: remove espinhos de amostras ruidosas
  const med = raw.map((_, i) => {
    const a = [raw[(i - 1 + n) % n], raw[i], raw[(i + 1) % n]].sort((x, y) => x - y);
    return a[1];
  });
  const sm = med.map((_, i) => 0.25 * med[(i - 1 + n) % n] + 0.5 * med[i] + 0.25 * med[(i + 1) % n]);
  const pts = field.bearings.map((b, i) => destination(field.center, sm[i], b));
  return smoothClosed(pts, 5);
}

export function buildIsochrones(req: IsoRequest): IsoResult {
  const bands: IsoResult['bands'] = [];
  const contours: IsoResult['contours'] = [];
  for (const f of req.fields) {
    for (const m of req.bands) bands.push({ depotId: f.depotId, minutes: m, polygon: ring(f, m * 60, req.factor) });
    for (let m = req.contourStep; m <= req.contourMax + 1e-6; m += req.contourStep) {
      contours.push({ depotId: f.depotId, minutes: m, path: ring(f, m * 60, req.factor) });
    }
  }
  return { bands, contours };
}
