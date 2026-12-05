import { create } from 'zustand';
import type { IsoField, Matrix, Site, Solution, Trip } from './core/types';
import type { IsoResult } from './core/isochrone';
import type { NetStatus } from './core/osrm';

export type Traffic = 'free' | 'normal' | 'peak';
export const TRAFFIC_FACTOR: Record<Traffic, number> = { free: 1, normal: 1.3, peak: 1.75 };
export type Mode = 'nav' | 'add-client' | 'add-depot';
export type Phase = 'boot' | 'home' | 'intro' | 'ready';
/** demo = cenário pronto; custom = o usuário monta o próprio plano */
export type AppMode = 'demo' | 'custom';

/** veículo cadastrado pelo usuário (modo personalizado) */
export interface FleetVehicle {
  id: string;
  name: string;
  capacity: number;
  /** hub de onde este veículo sai (padrão: o 1º hub) */
  hubId?: string;
}
export interface City {
  name: string;
  label: string;
  pos: [number, number];
  bbox?: [number, number, number, number];
}

export interface AppState {
  fleet: FleetVehicle[];
  city: City | null;
  phase: Phase;
  appMode: AppMode;
  bootLog: { text: string; ok?: boolean }[];
  presetId: string;
  sites: Site[];
  matrix: Matrix | null;
  isoFields: IsoField[];
  iso: IsoResult | null;
  vehicles: number;
  capacity: number;
  traffic: Traffic;
  isoOn: boolean;
  isoBands: number[];
  /** horário de saída, minutos desde 00:00 */
  startMin: number;
  /** tempo de serviço por parada, minutos */
  serviceMin: number;
  /** rotas abertas: veículo termina na última entrega */
  openRoutes: boolean;
  /** no modo custom, só replaneja automaticamente depois do 1º "Otimizar" */
  optimized: boolean;
  importing: { done: number; total: number; failed: string[] } | null;
  solution: Solution | null;
  trips: Trip[];
  /** incrementa a cada novo plano — dispara animação de "redesenho" */
  planVersion: number;
  computing: string | null;
  follow: number | null;
  orbit: boolean;
  selected: string | null;
  mode: Mode;
  net: NetStatus;
  speed: number;
  playing: boolean;
  toast: string | null;
  set: (p: Partial<AppState>) => void;
  log: (text: string, ok?: boolean) => void;
}

export const useApp = create<AppState>((set) => ({
  fleet: [],
  city: null,
  phase: 'boot',
  appMode: 'demo',
  bootLog: [],
  presetId: 'manaus',
  sites: [],
  matrix: null,
  isoFields: [],
  iso: null,
  vehicles: 3,
  capacity: 36,
  traffic: 'normal',
  isoOn: true,
  isoBands: [5, 10, 15],
  startMin: 8 * 60,
  serviceMin: 3,
  openRoutes: false,
  optimized: false,
  importing: null,
  solution: null,
  trips: [],
  planVersion: 0,
  computing: null,
  follow: null,
  orbit: false,
  selected: null,
  mode: 'nav',
  net: { state: 'idle', lastSource: 'baked', requests: 0 },
  speed: 90,
  playing: true,
  toast: null,
  set: (p) => set(p),
  log: (text, ok) => set((s) => ({ bootLog: [...s.bootLog.slice(-9), { text, ok }] })),
}));

let toastTimer = 0;
export function toast(msg: string) {
  useApp.setState({ toast: msg });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => useApp.setState({ toast: null }), 2600);
}
