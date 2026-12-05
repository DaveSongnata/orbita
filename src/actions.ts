import { useApp, TRAFFIC_FACTOR, toast, type Traffic, type FleetVehicle } from './store';
import type { CityResult } from './core/geocode';
import { loadPreset, plan, refreshIso, randomScenario, tagMatrix, computeIso, resetPlanMemory } from './core/planner';
import { presetById, newId, clientName } from './core/presets';
import { reverseGeocode, searchAddress, parseLatLng, type GeoResult } from './core/geocode';
import { encodePlan, decodePlan, copyText } from './core/share';
import type { LngLat, Site } from './core/types';
import { isMobile, type Engine } from './map/engine';

let engine: Engine | null = null;
export const bindEngine = (e: Engine) => (engine = e);
export const getEngine = () => engine;

/** limites do plano personalizado (a matriz é montada em blocos de 100 coordenadas) */
export const LIMITS = { clients: 300, vehicles: 30, hubs: 10 };
const MAX_CLIENTS = LIMITS.clients;

/** demo replaneja sempre; no personalizado só depois do 1º "Otimizar" */
function shouldPlan() {
  const st = useApp.getState();
  return st.appMode === 'demo' || st.optimized;
}
const replan = (warm = true) => {
  if (shouldPlan()) plan({ warm }).catch((e) => console.error(e));
};

// ---------------- navegação entre modos ----------------
export async function startDemo() {
  const st = useApp.getState();
  const needsLoad = st.appMode !== 'demo' || !st.sites.length;
  st.set({ appMode: 'demo', selected: null, follow: null, mode: 'nav', playing: true, vehicles: 3, capacity: 36, serviceMin: 3, openRoutes: false });
  if (needsLoad) {
    resetPlanMemory();
    await switchPreset(st.presetId, false);
  }
  if (!engine) return;
  if (!engine.ready) {
    useApp.setState({ phase: 'intro' });
    await engine.intro(presetById(useApp.getState().presetId));
  } else {
    engine.setLandmark(presetById(useApp.getState().presetId).landmark ?? null);
    engine.overview(useApp.getState().sites, 2200);
  }
  useApp.setState({ phase: 'ready' });
}

export function startCustom() {
  resetPlanMemory();
  useApp.setState({
    appMode: 'custom',
    phase: 'ready',
    sites: [],
    matrix: null,
    solution: null,
    trips: [],
    iso: null,
    isoFields: [],
    optimized: false,
    selected: null,
    follow: null,
    mode: 'nav',
    fleet: [{ id: newId('v'), name: 'Veículo 1', capacity: 50 }],
    city: null,
    capacity: 50,
    serviceMin: 5,
    playing: true,
  });
  useApp.setState((s) => ({ planVersion: s.planVersion + 1 }));
  engine?.startCustom();
}

// ---------------- cidade / frota ----------------
export function setCity(r: CityResult) {
  useApp.setState({ city: { name: r.short, label: r.label, pos: r.pos, bbox: r.bbox } });
  const st = useApp.getState();
  const dep = st.sites.find((s) => s.kind === 'depot');
  if (!dep && engine) engine.flyToPoint(r.pos, 12.4);
}

export function clearCity() {
  useApp.setState({ city: null });
}

export function addVehicle(n = 1) {
  const st = useApp.getState();
  const room = LIMITS.vehicles - st.fleet.length;
  if (room <= 0) return toast(`Máximo de ${LIMITS.vehicles} veículos por plano`);
  const last = st.fleet[st.fleet.length - 1];
  const add: FleetVehicle[] = Array.from({ length: Math.min(n, room) }, (_, i) => ({
    id: newId('v'),
    name: `Veículo ${st.fleet.length + i + 1}`,
    capacity: last?.capacity ?? 50,
    hubId: last?.hubId,
  }));
  st.set({ fleet: [...st.fleet, ...add], follow: null });
  replan(true);
}

let fleetTimer = 0;
export function updateVehicle(id: string, patch: Partial<FleetVehicle>) {
  const st = useApp.getState();
  st.set({ fleet: st.fleet.map((v) => (v.id === id ? { ...v, ...patch } : v)) });
  // nome não muda a rota; capacidade e hub sim (com debounce enquanto digita)
  if (patch.capacity != null || 'hubId' in patch) {
    clearTimeout(fleetTimer);
    fleetTimer = window.setTimeout(() => replan(true), 350);
  }
}

export function removeVehicle(id: string) {
  const st = useApp.getState();
  if (st.fleet.length <= 1) return toast('O plano precisa de pelo menos 1 veículo');
  st.set({ fleet: st.fleet.filter((v) => v.id !== id), follow: null });
  resetPlanMemory();
  replan(false);
}

export function goHome() {
  useApp.setState({ phase: 'home', follow: null, selected: null, mode: 'nav' });
}

// ---------------- demo ----------------
export async function switchPreset(id: string, fly = true) {
  const st = useApp.getState();
  st.set({ presetId: id, computing: 'Carregando cidade', follow: null, selected: null, iso: null });
  if (fly && engine?.ready) engine.flyToPreset(presetById(id));
  const { sites, matrix } = await loadPreset(id);
  useApp.setState({ sites, matrix: tagMatrix(matrix, sites) });
  await Promise.all([plan({ warm: false }), refreshIso()]);
}

let seed = 4200;
export async function newScenario() {
  const st = useApp.getState();
  st.set({ computing: 'Gerando demanda', follow: null, selected: null });
  const sites = await randomScenario(++seed);
  useApp.setState({ sites });
  await plan({ warm: false });
  engine?.overview(sites);
}

// ---------------- pontos ----------------
export function mapClick(pos: LngLat, kind: 'tap' | 'long') {
  const st = useApp.getState();
  if (st.phase !== 'ready') return;
  if (st.mode === 'add-client') return addSite('client', pos);
  if (st.mode === 'add-depot') return addSite('depot', pos);
  if (st.appMode === 'custom') {
    // desktop: clique adiciona; celular: toque longo (toque simples só navega)
    if (kind === 'long' || !isMobile()) {
      const hasDepot = st.sites.some((s) => s.kind === 'depot');
      return addSite(hasDepot ? 'client' : 'depot', pos);
    }
    return st.set({ selected: null });
  }
  if (kind === 'long') return addSite('client', pos);
  st.set({ selected: null });
}

export function addSite(kind: 'client' | 'depot', pos: LngLat, meta?: { name: string; address?: string; demand?: number }) {
  const st = useApp.getState();
  const nClients = st.sites.filter((s) => s.kind === 'client').length;
  const depots = st.sites.filter((s) => s.kind === 'depot');
  if (kind === 'client' && nClients >= MAX_CLIENTS) return toast(`Limite de ${MAX_CLIENTS} pedidos por plano`);
  const maxHubs = st.appMode === 'custom' ? LIMITS.hubs : 3;
  if (kind === 'depot' && depots.length >= maxHubs) return toast(`Máximo de ${maxHubs} hubs`);
  const custom = st.appMode === 'custom';
  const site: Site = {
    id: newId(kind === 'depot' ? 'd' : 'c'),
    kind,
    pos,
    demand: kind === 'client' ? (meta?.demand ?? (custom ? 1 : 2 + Math.floor(Math.random() * 8))) : 0,
    name: meta?.name ?? (kind === 'client' ? (custom ? `Pedido ${nClients + 1}` : clientName(nClients)) : depots.length ? `Hub ${depots.length + 1}` : 'Hub de distribuição'),
    address: meta?.address,
  };
  st.set({ sites: [...st.sites, site], selected: st.appMode === 'demo' ? site.id : st.selected, mode: kind === 'depot' ? 'nav' : st.mode });
  // nome legível para pontos marcados no mapa
  if (custom && !meta) {
    reverseGeocode(pos).then((r) => {
      if (!r) return;
      useApp.setState((s) => ({ sites: s.sites.map((x) => (x.id === site.id ? { ...x, name: r.short, address: r.label } : x)) }));
    });
  }
  if (kind === 'depot' && custom && !depots.length && engine) engine.flyToPoint(pos);
  replan(true);
  if (kind === 'depot') refreshIso();
}

/** cadastra um hub (o 1º voa até ele; os seguintes enquadram todos) */
export function setDepotFromResult(r: GeoResult) {
  const had = useApp.getState().sites.some((s) => s.kind === 'depot');
  addSite('depot', r.pos, { name: r.short, address: r.label });
  if (had) engine?.overview(useApp.getState().sites, 1400);
}

export function addStopFromResult(r: GeoResult, demand = 1) {
  addSite('client', r.pos, { name: r.short, address: r.label, demand: Math.max(1, Math.round(demand)) });
  const st = useApp.getState();
  if (engine?.ready && st.sites.filter((s) => s.kind === 'client').length > 1) engine.overview(st.sites, 1400);
  else if (engine && !st.sites.some((s) => s.kind === 'depot')) engine.flyToPoint(r.pos);
}

export function useMyLocation() {
  if (!navigator.geolocation) return toast('Seu navegador não informa a localização');
  toast('Obtendo sua localização…');
  navigator.geolocation.getCurrentPosition(
    async (p) => {
      const pos: LngLat = [p.coords.longitude, p.coords.latitude];
      const r = await reverseGeocode(pos);
      setDepotFromResult(r ?? { pos, short: 'Minha localização', label: 'Minha localização' });
    },
    () => toast('Não foi possível obter a localização'),
    { enableHighAccuracy: true, timeout: 8000 },
  );
}

/** "Rua X, 120; 5" · "Rua X, 120 | 5" · "Rua X, 120<TAB>5" → endereço + quantidade */
export function parseOrderLine(raw: string): { address: string; qty: number } {
  const l = raw.replace(/^\s*\d+[.)]\s+/, '').trim();
  const m = /^(.*?)\s*(?:[;|\t]|\s[-–]\s|\s[xX×]\s?)\s*(\d{1,3})\s*(?:vol(?:umes?)?|un(?:id)?\.?|caixas?|cx)?\s*$/.exec(l);
  if (m && m[1].length >= 3) return { address: m[1].trim(), qty: Math.max(1, +m[2]) };
  return { address: l, qty: 1 };
}

/** Colar vários pedidos: um por linha, com quantidade opcional (aceita "lat, lng"). */
export async function bulkImport(text: string) {
  const parsed = text
    .split(/\r?\n/)
    .map(parseOrderLine)
    .filter((l) => l.address.length >= 3);
  const lines = parsed.map((p) => p.address);
  if (!lines.length) return;
  const st0 = useApp.getState();
  const room = MAX_CLIENTS - st0.sites.filter((s) => s.kind === 'client').length;
  const todo = lines.slice(0, room);
  useApp.setState({ importing: { done: 0, total: todo.length, failed: [] } });
  const depot = st0.sites.find((s) => s.kind === 'depot');
  const near = depot?.pos ?? st0.city?.pos ?? (engine?.ready ? (engine.map.getCenter().toArray() as LngLat) : null);
  const failed: string[] = [];
  const added: Site[] = [];
  // 2 consultas em paralelo, com pausa curta (uso justo do Photon); mantém a ordem da lista
  const slots: (Site | null)[] = new Array(todo.length).fill(null);
  let next = 0;
  let done = 0;
  const work = async () => {
    while (next < todo.length) {
      const i = next++;
      const line = todo[i];
      const ll = parseLatLng(line);
      let r: GeoResult | undefined;
      if (ll) r = { pos: ll, short: `Pedido ${i + 1}`, label: line };
      else r = (await searchAddress(line, near, { fallback: true, city: st0.city }))[0];
      if (r) slots[i] = { id: newId('c'), kind: 'client', pos: r.pos, demand: parsed[i].qty, name: r.short, address: ll ? undefined : r.label };
      else failed.push(line);
      done++;
      useApp.setState({ importing: { done, total: todo.length, failed: [...failed] } });
      if (!ll) await new Promise((res) => setTimeout(res, 180));
    }
  };
  await Promise.all([work(), work()]);
  for (const s of slots) if (s) added.push(s);
  useApp.setState((s) => ({ sites: [...s.sites, ...added] }));
  setTimeout(() => useApp.setState({ importing: failed.length ? useApp.getState().importing : null }), failed.length ? 6000 : 1200);
  toast(`${added.length} endereço(s) adicionados${failed.length ? ` · ${failed.length} não encontrados` : ''}`);
  if (lines.length > room) toast(`Limite de ${MAX_CLIENTS} pedidos: ${lines.length - room} ignorados`);
  const st = useApp.getState();
  if (engine && st.sites.length) {
    if (!engine.ready) await engine.flyToPoint(st.sites[0].pos, 12.5);
    engine.overview(st.sites, 1600);
  }
  replan(true);
}

export function moveSite(id: string, pos: LngLat) {
  const st = useApp.getState();
  const s = st.sites.find((x) => x.id === id);
  st.set({ sites: st.sites.map((x) => (x.id === id ? { ...x, pos } : x)), follow: null });
  if (st.appMode === 'custom') {
    reverseGeocode(pos).then((r) => {
      if (r) useApp.setState((s2) => ({ sites: s2.sites.map((x) => (x.id === id ? { ...x, name: r.short, address: r.label } : x)) }));
    });
  }
  replan(true);
  if (s?.kind === 'depot') refreshIso();
}

export function removeSite(id: string) {
  const st = useApp.getState();
  const s = st.sites.find((x) => x.id === id);
  if (!s) return;
  if (st.appMode === 'demo' && s.kind === 'depot' && st.sites.filter((x) => x.kind === 'depot').length <= 1) return;
  st.set({
    sites: st.sites.filter((x) => x.id !== id),
    selected: null,
    follow: null,
    // veículos daquele hub voltam para o padrão (1º hub)
    fleet: s.kind === 'depot' ? st.fleet.map((v) => (v.hubId === id ? { ...v, hubId: undefined } : v)) : st.fleet,
  });
  replan(true);
  if (s.kind === 'depot') refreshIso();
}

export function clearStops() {
  const st = useApp.getState();
  st.set({ sites: st.sites.filter((s) => s.kind === 'depot'), selected: null, follow: null, optimized: false, solution: null, trips: [] });
  useApp.setState((s) => ({ planVersion: s.planVersion + 1 }));
}

export function setDemand(id: string, demand: number) {
  const st = useApp.getState();
  st.set({ sites: st.sites.map((x) => (x.id === id ? { ...x, demand: Math.max(1, Math.min(99, demand)) } : x)) });
  replan(true);
}

// ---------------- parâmetros ----------------
export function setVehicles(n: number) {
  useApp.getState().set({ vehicles: Math.max(1, Math.min(6, n)), follow: null });
  replan(true);
}
export function setCapacity(c: number) {
  useApp.getState().set({ capacity: c });
  replan(true);
}
export function setStart(min: number) {
  useApp.getState().set({ startMin: min });
}
export function setService(min: number) {
  useApp.getState().set({ serviceMin: Math.max(0, Math.min(60, min)) });
  replan(true);
}
export function setOpen(open: boolean) {
  useApp.getState().set({ openRoutes: open });
  replan(true);
}

export async function setTraffic(t: Traffic) {
  const st = useApp.getState();
  st.set({ traffic: t });
  replan(true);
  if (st.isoFields.length) {
    const iso = await computeIso(st.isoFields, st.isoBands, TRAFFIC_FACTOR[t]);
    useApp.setState({ iso });
  }
}

export async function toggleBand(m: number) {
  const st = useApp.getState();
  const bands = st.isoBands.includes(m) ? st.isoBands.filter((x) => x !== m) : [...st.isoBands, m].sort((a, b) => a - b);
  st.set({ isoBands: bands });
  if (st.isoFields.length) {
    const iso = await computeIso(st.isoFields, bands, TRAFFIC_FACTOR[st.traffic]);
    useApp.setState({ iso });
  }
}

export function toggleIso() {
  const st = useApp.getState();
  st.set({ isoOn: !st.isoOn });
  if (!st.isoOn && !st.iso) refreshIso();
}

// ---------------- otimizar / compartilhar ----------------
export async function optimizeNow() {
  const st = useApp.getState();
  if (!st.sites.some((s) => s.kind === 'depot')) return toast('Cadastre o hub de distribuição primeiro');
  if (!st.sites.some((s) => s.kind === 'client')) return toast('Cadastre pelo menos um pedido');
  st.set({ optimized: true, playing: true, follow: null });
  await plan({ warm: false });
  engine?.overview(useApp.getState().sites, 1600);
}

export async function copyPlanLink() {
  const st = useApp.getState();
  const code = encodePlan(st);
  const url = `${location.origin}${location.pathname}#plano=${code}`;
  history.replaceState(null, '', `#plano=${code}`);
  const ok = await copyText(url);
  toast(ok ? 'Link do plano copiado' : 'Não foi possível copiar');
}

/** Abre um plano recebido por link (#plano=...) */
export async function loadSharedPlan(): Promise<boolean> {
  const p = decodePlan(location.hash);
  if (!p || !p.sites.length) return false;
  resetPlanMemory();
  useApp.setState({
    appMode: 'custom',
    phase: 'ready',
    sites: p.sites,
    vehicles: p.vehicles,
    fleet: p.fleet,
    city: p.city,
    startMin: p.startMin,
    serviceMin: p.serviceMin,
    openRoutes: p.openRoutes,
    capacity: p.capacity,
    optimized: true,
    matrix: null,
    solution: null,
    trips: [],
  });
  const dep = p.sites.find((s) => s.kind === 'depot') ?? p.sites[0];
  if (engine) {
    engine.setLandmark(null);
    await engine.flyToPoint(dep.pos, 12.8);
  }
  await Promise.all([plan({ warm: false }), refreshIso()]);
  engine?.overview(useApp.getState().sites, 1600);
  return true;
}
