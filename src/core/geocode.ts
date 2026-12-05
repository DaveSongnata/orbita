import type { LngLat } from './types';

/**
 * Geocodificação gratuita sobre dados OpenStreetMap — sem chave.
 *  - Photon (komoot): busca enquanto digita + reverso. https://photon.komoot.io
 *  - Nominatim (OSMF): fallback em busca explícita, máx. 1 req/s.
 *    Política: https://operations.osmfoundation.org/policies/nominatim/
 */
export interface GeoResult {
  short: string;
  label: string;
  pos: LngLat;
}

const cache = new Map<string, GeoResult[]>();
let lastNominatim = 0;

interface PhotonFeature {
  geometry: { coordinates: LngLat };
  properties: {
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
    type?: string;
  };
}

function fromPhoton(f: PhotonFeature, query = ''): GeoResult {
  const p = f.properties;
  const streetLine = p.street ? `${p.street}${p.housenumber ? ', ' + p.housenumber : ''}` : '';
  // número digitado pelo usuário que o OSM não tem: mantém no rótulo
  const typedNum = !p.housenumber && /\b(\d{1,5})\b/.exec(query)?.[1];
  const nameLine = p.name && p.name !== p.street ? p.name : '';
  let short = nameLine || streetLine || p.city || 'Local';
  if (typedNum && (p.type === 'street' || !nameLine || nameLine === p.name) && !short.includes(typedNum)) short = `${short}, ${typedNum}`;
  const rest = [nameLine && streetLine ? streetLine : '', p.district, p.city, p.state].filter(Boolean);
  return { short, label: [short, ...rest].filter((x, i, a) => a.indexOf(x) === i).join(' · '), pos: f.geometry.coordinates };
}

async function timed(url: string, ms = 4500): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

/** Cidade escolhida pelo usuário: restringe e enviesa a busca de endereços */
export interface CityScope {
  name: string;
  pos: LngLat;
  bbox?: [number, number, number, number]; // minLon, minLat, maxLon, maxLat
}

export interface CityResult extends GeoResult {
  bbox?: [number, number, number, number];
}

export async function searchCity(q: string): Promise<CityResult[]> {
  const query = q.trim();
  if (query.length < 2) return [];
  try {
    const res = await timed(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6&layer=city&lat=-15&lon=-50&location_bias_scale=0.2`);
    if (!res.ok) return [];
    const j = (await res.json()) as { features: (PhotonFeature & { properties: { extent?: number[] } })[] };
    return j.features.map((f) => {
      const p = f.properties;
      const e = p.extent;
      return {
        short: p.name ?? query,
        label: [p.name, p.state, p.country].filter(Boolean).join(' · '),
        pos: f.geometry.coordinates,
        // extent do Photon: [minLon, maxLat, maxLon, minLat]
        bbox: e && e.length === 4 ? [Math.min(e[0], e[2]), Math.min(e[1], e[3]), Math.max(e[0], e[2]), Math.max(e[1], e[3])] : undefined,
      };
    });
  } catch {
    return [];
  }
}

const padBox = (b: [number, number, number, number], f = 0.15): [number, number, number, number] => {
  const dx = (b[2] - b[0]) * f + 0.02;
  const dy = (b[3] - b[1]) * f + 0.02;
  return [b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy];
};

async function photon(query: string, near: LngLat | null | undefined, bbox?: [number, number, number, number]): Promise<GeoResult[]> {
  try {
    let url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6&lang=default`;
    if (near) url += `&lat=${near[1].toFixed(4)}&lon=${near[0].toFixed(4)}&location_bias_scale=0.4`;
    if (bbox) url += `&bbox=${bbox.map((v) => v.toFixed(4)).join(',')}`;
    const res = await timed(url);
    if (!res.ok) return [];
    const j = (await res.json()) as { features: PhotonFeature[] };
    return j.features.map((f) => fromPhoton(f, query));
  } catch {
    return [];
  }
}

export async function searchAddress(q: string, near?: LngLat | null, opts: { fallback?: boolean; city?: CityScope | null } = {}): Promise<GeoResult[]> {
  const query = q.trim();
  if (query.length < 3) return [];
  const city = opts.city;
  const center = near ?? city?.pos ?? null;
  const key = `${query}|${center ? center.map((v) => v.toFixed(1)).join(',') : ''}|${city?.name ?? ''}`;
  if (cache.has(key)) return cache.get(key)!;
  let out: GeoResult[] = [];
  // 1º dentro da cidade escolhida; se nada, busca livre
  if (city?.bbox) out = await photon(query, center, padBox(city.bbox));
  if (!out.length) out = await photon(query, center);
  if (!out.length && opts.fallback) {
    const withCity = city && !query.toLowerCase().includes(city.name.toLowerCase()) ? `${query}, ${city.name}` : query;
    out = await nominatim(withCity);
  }
  // remove duplicados muito próximos
  out = out.filter((r, i) => out.findIndex((o) => Math.abs(o.pos[0] - r.pos[0]) < 1e-4 && Math.abs(o.pos[1] - r.pos[1]) < 1e-4) === i);
  cache.set(key, out);
  return out;
}

/** fila única: a política do Nominatim é no máximo 1 req/s, mesmo com buscas em paralelo */
let nomChain: Promise<unknown> = Promise.resolve();
function nominatim(q: string): Promise<GeoResult[]> {
  const p = nomChain.then(() => nominatimNow(q));
  nomChain = p.catch(() => undefined);
  return p;
}

async function nominatimNow(q: string): Promise<GeoResult[]> {
  const wait = Math.max(0, lastNominatim + 1100 - Date.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
  try {
    const res = await timed(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=${encodeURIComponent(q)}`);
    if (!res.ok) return [];
    const j = (await res.json()) as { lat: string; lon: string; display_name: string; name?: string }[];
    return j.map((r) => {
      const parts = r.display_name.split(',').map((s) => s.trim());
      return { short: r.name || parts.slice(0, 2).join(', '), label: parts.slice(0, 4).join(' · '), pos: [+r.lon, +r.lat] as LngLat };
    });
  } catch {
    return [];
  }
}

export async function reverseGeocode(pos: LngLat): Promise<GeoResult | null> {
  try {
    const res = await timed(`https://photon.komoot.io/reverse?lat=${pos[1].toFixed(6)}&lon=${pos[0].toFixed(6)}&limit=1&lang=default`);
    if (!res.ok) return null;
    const j = (await res.json()) as { features: PhotonFeature[] };
    return j.features[0] ? { ...fromPhoton(j.features[0]), pos } : null;
  } catch {
    return null;
  }
}

/** Aceita "lat, lng" colado direto (ex.: copiado do Google Maps) */
export function parseLatLng(s: string): LngLat | null {
  const m = /^\s*(-?\d{1,2}\.\d+)\s*[,; ]\s*(-?\d{1,3}\.\d+)\s*$/.exec(s);
  if (!m) return null;
  const lat = +m[1];
  const lng = +m[2];
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lng, lat];
}
