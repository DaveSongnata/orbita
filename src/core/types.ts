export type LngLat = [number, number];

export type SiteKind = 'depot' | 'client';

export interface Site {
  id: string;
  kind: SiteKind;
  pos: LngLat;
  /** volumes (caixas) a entregar — só clientes */
  demand: number;
  name: string;
  /** endereço completo (modo personalizado) */
  address?: string;
}

/** Origem dos números exibidos — mostrado no HUD para honestidade da demo */
export type DataSource = 'osrm' | 'cache' | 'baked' | 'estimate';

export interface Matrix {
  /** ordem das linhas/colunas = ordem dos ids */
  ids: string[];
  durations: number[][]; // segundos
  distances: number[][]; // metros
  source: DataSource;
}

/** Uma perna de rota pelas ruas: coords + tempo acumulado em cada vértice */
export interface Leg {
  coords: LngLat[];
  times: number[]; // segundos desde o início da perna
  duration: number;
  distance: number;
  source: DataSource;
}

export interface VehicleRoute {
  vehicle: number;
  depotId: string;
  stops: string[]; // só clientes, em ordem
  duration: number; // inclui tempo de serviço
  distance: number;
  load: number;
}

export interface Solution {
  routes: VehicleRoute[];
  totalDuration: number;
  totalDistance: number;
  makespan: number;
  baseline: { totalDuration: number; totalDistance: number; makespan: number };
  solverMs: number;
  iterations: number;
  overCapacity: boolean;
}

export interface Trip {
  vehicle: number;
  color: [number, number, number];
  /** XY intercalado, pronto para a GPU */
  path: Float64Array;
  timestamps: Float32Array;
  /** chegadas nos clientes (tempo de sim) */
  arrivals: { siteId: string; t: number }[];
  endTime: number;
  distance: number;
}

export interface IsoSample {
  bearing: number;
  radiusKm: number;
  /** segundos, ou -1 se inalcançável / caiu fora da malha */
  duration: number;
}

export interface IsoField {
  depotId: string;
  center: LngLat;
  bearings: number[];
  radii: number[];
  /** [bearingIdx][radiusIdx] em segundos; -1 = inválido */
  grid: number[][];
  source: DataSource;
}

export interface Preset {
  id: string;
  city: string;
  region: string;
  coordsLabel: string;
  center: LngLat;
  zoom: number;
  bearing: number;
  pitch: number;
  landmark?: { name: string; sub: string; pos: LngLat };
  sites: Site[];
}

export interface BakedPreset {
  presetId: string;
  sites: Site[];
  matrix: Matrix;
  /** chave "i>j" (índices em sites) → [lng,lat,t, lng,lat,t, ...] */
  legs: Record<string, number[]>;
  legMeta: Record<string, [number, number]>; // [duration, distance]
  iso: IsoField[];
}
