import type { LngLat, Site, VehicleRoute } from './types';

/* ---------- link do plano (tudo no #hash, nada vai para servidor) ---------- */
interface PlanPayload {
  v: 1;
  s: [number, number, string, number, string?][]; // lng, lat, nome, volumes (0 = CD), endereço
  k: number; // veículos
  t: number; // saída (min)
  m: number; // serviço (min)
  o: 0 | 1; // rotas abertas
  c: number; // capacidade
  f?: [string, number, number?][]; // frota: nome, capacidade, índice do hub
  y?: [string, number, number]; // cidade: nome, lng, lat
}

const b64url = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

export function encodePlan(p: {
  sites: Site[];
  vehicles: number;
  startMin: number;
  serviceMin: number;
  openRoutes: boolean;
  capacity: number;
  fleet: { name: string; capacity: number; hubId?: string }[];
  city: { name: string; pos: LngLat } | null;
}): string {
  const payload: PlanPayload = {
    v: 1,
    s: p.sites.map((x) => [+x.pos[0].toFixed(6), +x.pos[1].toFixed(6), x.name, x.kind === 'depot' ? 0 : x.demand, x.address]),
    k: p.fleet.length || p.vehicles,
    t: p.startMin,
    m: p.serviceMin,
    o: p.openRoutes ? 1 : 0,
    c: p.capacity,
    f: p.fleet.map((v) => {
      const hi = p.sites.filter((s) => s.kind === 'depot').findIndex((s) => s.id === v.hubId);
      return hi > 0 ? [v.name, v.capacity, hi] : [v.name, v.capacity];
    }),
    y: p.city ? [p.city.name, +p.city.pos[0].toFixed(5), +p.city.pos[1].toFixed(5)] : undefined,
  };
  return b64url(JSON.stringify(payload));
}

export function decodePlan(hash: string) {
  const m = /plano=([A-Za-z0-9_-]+)/.exec(hash);
  if (!m) return null;
  try {
    const p = JSON.parse(unb64url(m[1])) as PlanPayload;
    let d = 0;
    let c = 0;
    const sites: Site[] = p.s.map(([lng, lat, name, dem, address]) =>
      dem === 0
        ? { id: `d${d++}`, kind: 'depot', pos: [lng, lat], demand: 0, name, address }
        : { id: `c${c++}`, kind: 'client', pos: [lng, lat], demand: dem, name, address },
    );
    const fleet = (p.f ?? Array.from({ length: p.k }, (_, i) => [`Veículo ${i + 1}`, p.c] as [string, number, number?])).map(([name, capacity, hub], i) => ({
      id: `v${i}`,
      name,
      capacity,
      hubId: hub ? `d${hub}` : undefined,
    }));
    const city = p.y ? { name: p.y[0], label: p.y[0], pos: [p.y[1], p.y[2]] as [number, number] } : null;
    return { sites, vehicles: p.k, startMin: p.t, serviceMin: p.m, openRoutes: !!p.o, capacity: p.c, fleet, city };
  } catch {
    return null;
  }
}

/* ---------- Google Maps: até 9 paradas intermediárias por link ---------- */
const ll = (p: LngLat) => `${p[1].toFixed(6)},${p[0].toFixed(6)}`;

export function googleMapsLinks(points: LngLat[]): string[] {
  const links: string[] = [];
  const MAX = 11; // origem + 9 waypoints + destino
  for (let i = 0; i < points.length - 1; i += MAX - 1) {
    const seg = points.slice(i, i + MAX);
    if (seg.length < 2) break;
    const origin = seg[0];
    const dest = seg[seg.length - 1];
    const way = seg.slice(1, -1);
    let url = `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${ll(origin)}&destination=${ll(dest)}`;
    if (way.length) url += `&waypoints=${encodeURIComponent(way.map(ll).join('|'))}`;
    links.push(url);
  }
  return links;
}

/** Waze só aceita UM destino por link (não tem paradas intermediárias) */
export function wazeLink(p: LngLat): string {
  return `https://waze.com/ul?ll=${p[1].toFixed(6)}%2C${p[0].toFixed(6)}&navigate=yes`;
}

export function routePoints(route: VehicleRoute, byId: Map<string, Site>, open: boolean): LngLat[] {
  const dep = byId.get(route.depotId)!;
  const pts = [dep.pos, ...route.stops.map((id) => byId.get(id)!.pos)];
  if (!open) pts.push(dep.pos);
  return pts;
}

export function clockStr(startMin: number, sec: number): string {
  const t = Math.round(startMin * 60 + sec) % 86400;
  return `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
}

export function routeText(opts: {
  route: VehicleRoute;
  byId: Map<string, Site>;
  arrivals: Map<string, number>;
  startMin: number;
  open: boolean;
  endTime: number;
  vehicleName?: string;
}): string {
  const { route, byId, arrivals, startMin, open, endTime } = opts;
  const dep = byId.get(route.depotId)!;
  const lines = [
    `🚚 ${opts.vehicleName ?? `Rota V${route.vehicle + 1}`} — saída ${clockStr(startMin, 0)} de ${dep.name}`,
    `${route.stops.length} entregas · ${route.load} volumes · ${(route.distance / 1000).toFixed(1)} km`,
    '',
    ...route.stops.map((id, i) => {
      const s = byId.get(id)!;
      const t = arrivals.get(id);
      return `${i + 1}. ${t != null ? clockStr(startMin, t) : '--:--'} — ${s.name}${s.address && s.address !== s.name ? ` (${s.address})` : ''} · ${s.demand} vol.`;
    }),
    '',
    open ? `Fim previsto: ${clockStr(startMin, endTime)}` : `Retorno previsto: ${clockStr(startMin, endTime)}`,
  ];
  const links = googleMapsLinks(routePoints(route, byId, open));
  links.forEach((l, i) => lines.push(`📍 Google Maps${links.length > 1 ? ` (parte ${i + 1}/${links.length})` : ''}: ${l}`));
  const first = route.stops[0] && byId.get(route.stops[0]);
  if (first) lines.push(`🚗 Waze (1ª parada): ${wazeLink(first.pos)}`);
  return lines.join('\n');
}

export function plansCsv(opts: {
  routes: VehicleRoute[];
  byId: Map<string, Site>;
  arrivals: Map<string, number>;
  startMin: number;
  names?: string[];
}): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['veiculo', 'ordem', 'nome', 'endereco', 'latitude', 'longitude', 'chegada', 'volumes'].join(';')];
  for (const r of opts.routes)
    r.stops.forEach((id, i) => {
      const s = opts.byId.get(id)!;
      const t = opts.arrivals.get(id);
      rows.push([esc(opts.names?.[r.vehicle] ?? `V${r.vehicle + 1}`), i + 1, esc(s.name), esc(s.address ?? ''), s.pos[1].toFixed(6), s.pos[0].toFixed(6), t != null ? clockStr(opts.startMin, t) : '', s.demand].join(';'));
    });
  return '﻿' + rows.join('\n');
}

export function download(name: string, content: string, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
