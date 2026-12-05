import type { LngLat, Preset, Site } from './types';
import { destination, mulberry32 } from './geo';
import data from './presets-data.json';

export interface PresetDef extends Omit<Preset, 'sites'> {
  depots: { name: string; pos: LngLat }[];
  clientCount: number;
  radiusKm: number;
  seed: number;
}

/** Cidades de demonstração. Os sites reais (com snap nas ruas) vêm de /data/<id>.json, gerado por scripts/bake.mjs */
export const PRESETS = data as unknown as PresetDef[];

export function presetById(id: string): PresetDef {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

let uid = 0;
export const newId = (k: string) => `${k}-${Date.now().toString(36)}-${(uid++).toString(36)}`;

/** Gera candidatos determinísticos ao redor do centro — mesma sequência usada pelo bake */
export function candidateClients(p: { center: LngLat; radiusKm: number }, seed: number, count: number) {
  const rnd = mulberry32(seed);
  const out: { pos: LngLat; demand: number }[] = [];
  for (let i = 0; i < count; i++) {
    const r = p.radiusKm * Math.sqrt(0.08 + 0.92 * rnd());
    const pos = destination(p.center, r, rnd() * 360);
    out.push({ pos, demand: 2 + Math.floor(rnd() * 9) });
  }
  return out;
}

/** Fallback sem rede e sem dados pré-calculados */
export function syntheticSites(p: PresetDef): Site[] {
  const sites: Site[] = p.depots.map((d, i) => ({ id: `d${i}`, kind: 'depot', pos: d.pos, demand: 0, name: d.name }));
  candidateClients(p, p.seed, p.clientCount).forEach((c, i) =>
    sites.push({ id: `c${i}`, kind: 'client', pos: c.pos, demand: c.demand, name: clientName(i) }),
  );
  return sites;
}

const NAMES = [
  'Farmácia', 'Mercado', 'Loja', 'Restaurante', 'Clínica', 'Escritório', 'Padaria', 'Academia',
  'Livraria', 'Pet Shop', 'Hotel', 'Café', 'Ateliê', 'Floricultura', 'Ótica', 'Empório',
];
export function clientName(i: number): string {
  return `${NAMES[i % NAMES.length]} ${String(i + 1).padStart(2, '0')}`;
}
