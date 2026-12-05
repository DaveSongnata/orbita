import maplibregl, { Map as MLMap, Marker } from 'maplibre-gl';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { ColumnLayer, PathLayer, ScatterplotLayer, SolidPolygonLayer, TextLayer } from '@deck.gl/layers';
import { TripsLayer } from '@deck.gl/geo-layers';
import type { Layer } from '@deck.gl/core';
import { buildStyle } from './style';
import { useApp } from '../store';
import { positionAt, simClock, VEHICLE_COLORS } from '../core/sim';
import type { LngLat, Site, Trip } from '../core/types';
import type { PresetDef } from '../core/presets';

type RGB = [number, number, number];
type RGBA = [number, number, number, number];
const LIME: RGB = [197, 255, 0];
const BLUE: RGB = [61, 107, 255];
const ROSE: RGB = [255, 127, 168];
const GOLD: RGB = [255, 193, 77];
const BAND_COLORS: Record<number, RGB> = { 5: [197, 255, 0], 10: [61, 242, 255], 15: [61, 107, 255], 20: [155, 123, 255] };

/**
 * Camadas "de chão" (isócronas, trilhos, anéis) são coplanares: com teste de
 * profundidade elas disputam o z-buffer e cintilam (z-fighting). Desenhamos sem
 * escrever/testar profundidade — a ordem das camadas resolve a sobreposição.
 */
const FLAT = { depthWriteEnabled: false, depthCompare: 'always' } as const;

export const isMobile = () =>
  typeof window !== 'undefined' && (window.matchMedia('(max-width: 768px)').matches || window.matchMedia('(pointer: coarse)').matches);

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const angDiff = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

export interface EngineCallbacks {
  /** kind: 'tap' = clique/toque simples; 'long' = clique direito ou toque longo */
  onMapClick: (pos: LngLat, kind: 'tap' | 'long') => void;
  onMoveSite: (id: string, pos: LngLat) => void;
  onSelect: (id: string | null) => void;
  onUserCamera: () => void;
  onFps: (fps: number) => void;
}

export class Engine {
  map!: MLMap;
  overlay: MapboxOverlay | null = null;
  private markers = new Map<string, { m: Marker; el: HTMLElement; kind: string }>();
  private landmarkMarker: Marker | null = null;
  private drag: { id: string; pos: LngLat } | null = null;
  private raf = 0;
  private lastFrame = 0;
  private planStart = 0;
  private planVersion = -1;
  private interactingUntil = 0;
  private followState: { v: number; t0: number; from: { c: LngLat; z: number; p: number; b: number }; bearing: number } | null = null;
  private fpsAcc = { n: 0, t: 0 };
  private clockEmit = 0;
  private mobile = isMobile();
  private landmark: PresetDef['landmark'] | null = null;
  private globeSpin = true;
  private longPress: number | null = null;
  private lpStart: { x: number; y: number } | null = null;
  ready = false;

  constructor(private cb: EngineCallbacks) {}

  init(container: HTMLElement, start: PresetDef): Promise<void> {
    this.map = new maplibregl.Map({
      container,
      style: buildStyle(this.mobile),
      center: [start.center[0] + 25, 4],
      zoom: this.mobile ? 0.9 : 1.6,
      pitch: 0,
      bearing: 0,
      maxPitch: 78,
      attributionControl: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, this.mobile ? 1.75 : 2),
      canvasContextAttributes: { antialias: !this.mobile, powerPreference: 'high-performance' },
      fadeDuration: 0, // sem fade de rótulos: evita "piscar" de texto ao mover a câmera
    } as maplibregl.MapOptions);
    this.map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution:
          '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> · <a href="https://www.openmaptiles.org/" target="_blank">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> · <a href="https://project-osrm.org" target="_blank">OSRM</a> · <a href="https://photon.komoot.io" target="_blank">Photon</a>',
      }),
      'bottom-right',
    );
    this.bindInput();
    (window as unknown as { __map: MLMap }).__map = this.map; // diagnóstico (scripts/blank-check.mjs)
    return new Promise((res) => {
      this.map.once('load', () => {
        this.loop(performance.now());
        res();
      });
    });
  }

  // ---------------- câmera ----------------
  /** Demo: globo → mergulho no marco da cidade → recuo até enquadrar a operação */
  intro(p: PresetDef): Promise<void> {
    this.globeSpin = false;
    this.setLandmark(p.landmark ?? null);
    const target = p.landmark?.pos ?? p.center;
    return new Promise((res) => {
      this.map.flyTo({
        center: target,
        zoom: this.mobile ? 15.4 : 15.9,
        pitch: 68,
        bearing: p.bearing - 35,
        duration: this.mobile ? 5600 : 6800,
        curve: 1.9,
        essential: true,
        easing: easeInOut,
      });
      this.map.once('moveend', () => {
        this.ensureMercator();
        res();
        setTimeout(() => this.overview(useApp.getState().sites, 3800), 1500);
      });
    });
  }

  /** Modo personalizado: visão do país enquanto o usuário escolhe o ponto de saída */
  startCustom() {
    this.globeSpin = false;
    this.setLandmark(null);
    this.map.flyTo({
      center: [-52, -14],
      zoom: this.mobile ? 2.6 : 3.4,
      pitch: 20,
      bearing: 0,
      duration: 2600,
      essential: true,
      easing: easeInOut,
    });
  }

  flyToPoint(pos: LngLat, zoom = 13.6): Promise<void> {
    this.globeSpin = false;
    return new Promise((res) => {
      this.map.flyTo({ center: pos, zoom: this.mobile ? zoom - 0.6 : zoom, pitch: 58, bearing: -20, duration: 3600, curve: 1.6, essential: true, easing: easeInOut });
      this.map.once('moveend', () => {
        this.ensureMercator();
        res();
      });
    });
  }

  ensureMercator() {
    const proj = (this.map.getProjection?.() as { type?: string } | undefined)?.type;
    if (proj !== 'mercator') this.map.setProjection({ type: 'mercator' });
    this.ensureOverlay();
    this.ready = true;
  }

  flyToPreset(p: PresetDef) {
    this.setLandmark(p.landmark ?? null);
    this.map.flyTo({
      center: p.center,
      zoom: this.mobile ? p.zoom - 0.5 : p.zoom,
      pitch: p.pitch,
      bearing: p.bearing,
      duration: 4200,
      curve: 1.6,
      essential: true,
      easing: easeInOut,
    });
  }

  overview(sites: Site[], duration = 1800) {
    if (!sites.length) return;
    const b = new maplibregl.LngLatBounds();
    sites.forEach((s) => b.extend(s.pos));
    const pad = this.mobile ? { top: 70, bottom: 230, left: 24, right: 24 } : { top: 90, bottom: 110, left: 350, right: 380 };
    const cam = this.map.cameraForBounds(b, { padding: pad, pitch: 58, bearing: this.map.getBearing() });
    if (!cam) return;
    const zMin = this.mobile ? 11.8 : 12.6;
    this.map.easeTo({ ...cam, pitch: 58, zoom: Math.max(zMin, Math.min(cam.zoom ?? 14, 15.4)), duration, easing: easeInOut, essential: true });
  }

  // ---------------- marcadores (alças de arraste) ----------------
  syncSites(sites: Site[], selected: string | null, order: Map<string, string>) {
    const seen = new Set<string>();
    for (const s of sites) {
      seen.add(s.id);
      let rec = this.markers.get(s.id);
      if (!rec || rec.kind !== s.kind) {
        rec?.m.remove();
        const el = document.createElement('div');
        el.className = `pin pin-${s.kind}`;
        el.innerHTML = `<span class="pin-core"></span><span class="pin-label"></span>`;
        const m = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' }).setLngLat(s.pos).addTo(this.map);
        const id = s.id;
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          this.cb.onSelect(id);
        });
        m.on('dragstart', () => {
          el.classList.add('dragging');
          this.drag = { id, pos: m.getLngLat().toArray() as LngLat };
        });
        m.on('drag', () => {
          this.drag = { id, pos: m.getLngLat().toArray() as LngLat };
        });
        m.on('dragend', () => {
          el.classList.remove('dragging');
          const pos = m.getLngLat().toArray() as LngLat;
          this.drag = null;
          this.cb.onMoveSite(id, pos);
        });
        rec = { m, el, kind: s.kind };
        this.markers.set(s.id, rec);
      }
      if (!this.drag || this.drag.id !== s.id) rec.m.setLngLat(s.pos);
      rec.el.classList.toggle('selected', selected === s.id);
      const label = rec.el.querySelector('.pin-label') as HTMLElement;
      // muitos pedidos: só o hub leva rótulo fixo (os pedidos aparecem no TextLayer ao aproximar)
      label.textContent = s.kind === 'depot' ? s.name.toUpperCase() : sites.length > 60 ? '' : order.get(s.id) ?? s.name;
    }
    for (const [id, rec] of this.markers) {
      if (!seen.has(id)) {
        rec.m.remove();
        this.markers.delete(id);
      }
    }
  }

  setLandmark(l: PresetDef['landmark'] | null) {
    this.landmark = l;
    this.landmarkMarker?.remove();
    this.landmarkMarker = null;
    if (!l) return;
    const el = document.createElement('div');
    el.className = 'landmark';
    el.innerHTML = `<div class="lm-line"></div><div class="lm-card"><b>${l.name}</b><span>${l.sub}</span></div>`;
    this.landmarkMarker = new maplibregl.Marker({ element: el, anchor: 'bottom-left' }).setLngLat(l.pos).addTo(this.map);
  }

  // ---------------- entrada ----------------
  private bindInput() {
    const m = this.map;
    const userMove = (e: { originalEvent?: unknown }) => {
      if (!e.originalEvent) return;
      this.interactingUntil = performance.now() + 5000;
      this.cb.onUserCamera();
    };
    m.on('dragstart', userMove);
    m.on('rotatestart', userMove);
    m.on('pitchstart', userMove);
    m.on('wheel', userMove);
    m.on('click', (e) => this.cb.onMapClick(e.lngLat.toArray() as LngLat, 'tap'));
    m.on('contextmenu', (e) => {
      e.preventDefault();
      this.cb.onMapClick(e.lngLat.toArray() as LngLat, 'long');
    });
    // toque longo (mobile)
    m.on('touchstart', (e) => {
      const te = e.originalEvent as TouchEvent;
      if (te.touches.length !== 1) return this.cancelLongPress();
      this.lpStart = { x: e.point.x, y: e.point.y };
      const ll = e.lngLat.toArray() as LngLat;
      this.longPress = window.setTimeout(() => {
        this.longPress = null;
        navigator.vibrate?.(18);
        this.cb.onMapClick(ll, 'long');
      }, 560);
    });
    m.on('touchmove', (e) => {
      if (this.lpStart && Math.hypot(e.point.x - this.lpStart.x, e.point.y - this.lpStart.y) > 9) this.cancelLongPress();
    });
    m.on('touchend', () => this.cancelLongPress());
    m.on('dragstart', () => this.cancelLongPress());
  }
  private cancelLongPress() {
    if (this.longPress) clearTimeout(this.longPress);
    this.longPress = null;
    this.lpStart = null;
  }

  private ensureOverlay() {
    if (this.overlay) return;
    this.overlay = new MapboxOverlay({
      interleaved: true,
      layers: [],
      onClick: (info) => {
        const o = info.object as { id?: string } | undefined;
        if (o?.id && info.layer?.id === 'columns') {
          this.cb.onSelect(o.id);
          return true;
        }
        return false;
      },
    } as ConstructorParameters<typeof MapboxOverlay>[0]);
    this.map.addControl(this.overlay as unknown as maplibregl.IControl);
  }

  // ---------------- loop de animação ----------------
  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;

    this.fpsAcc.n++;
    this.fpsAcc.t += dt;
    if (this.fpsAcc.t >= 1) {
      this.cb.onFps(Math.round(this.fpsAcc.n / this.fpsAcc.t));
      this.fpsAcc = { n: 0, t: 0 };
    }

    if (this.globeSpin) {
      const c = this.map.getCenter();
      this.map.setCenter([c.lng - dt * 6, c.lat]);
      return;
    }
    if (!this.overlay) return;

    const st = useApp.getState();
    if (st.planVersion !== this.planVersion) {
      this.planVersion = st.planVersion;
      this.planStart = now;
      simClock.t = 0;
    }
    simClock.end = Math.max(1, ...st.trips.map((t) => t.endTime));
    simClock.speed = st.speed;
    simClock.playing = st.playing;
    const revealing = now - this.planStart < 1700;
    if (st.playing && !revealing && st.trips.length) {
      simClock.t = Math.min(simClock.end, simClock.t + dt * st.speed);
      // fim da operação: para no estado final (sem reiniciar de repente)
      if (simClock.t >= simClock.end) useApp.setState({ playing: false });
    }
    if (now - this.clockEmit > 100) {
      this.clockEmit = now;
      simClock.emit();
    }

    this.updateCamera(dt, now, st.trips, st.follow, st.orbit);
    this.overlay.setProps({ layers: this.buildLayers(now, st) });
  };

  private updateCamera(dt: number, now: number, trips: Trip[], follow: number | null, orbit: boolean) {
    const m = this.map;
    if (follow != null) {
      const trip = trips.find((t) => t.vehicle === follow);
      if (!trip) return;
      const { pos, heading } = positionAt(trip, simClock.t);
      if (!this.followState || this.followState.v !== follow) {
        const c = m.getCenter();
        this.followState = {
          v: follow,
          t0: now,
          from: { c: [c.lng, c.lat], z: m.getZoom(), p: m.getPitch(), b: m.getBearing() },
          bearing: m.getBearing(),
        };
      }
      const fs = this.followState;
      fs.bearing += angDiff(fs.bearing, heading) * Math.min(1, dt * 1.6);
      const k = easeInOut(Math.min(1, (now - fs.t0) / 1600));
      const zoom = this.mobile ? 16.3 : 16.9;
      m.jumpTo({
        center: [lerp(fs.from.c[0], pos[0], k), lerp(fs.from.c[1], pos[1], k)],
        zoom: lerp(fs.from.z, zoom, k),
        pitch: lerp(fs.from.p, 70, k),
        bearing: fs.from.b + angDiff(fs.from.b, fs.bearing) * k,
      });
      return;
    }
    this.followState = null;
    if (orbit && now > this.interactingUntil && !m.isMoving()) m.setBearing(m.getBearing() + dt * 5);
  }

  /** Lista de camadas SEMPRE igual (só muda `visible`/dados): adicionar/remover
   *  camadas intercaladas força o MapLibre a refazer o estilo e causa piscadas. */
  private buildLayers(now: number, st: ReturnType<typeof useApp.getState>): Layer[] {
    const t = simClock.t;
    const speed = Math.max(1, st.speed);
    const sites = this.drag ? st.sites.map((s) => (s.id === this.drag!.id ? { ...s, pos: this.drag!.pos } : s)) : st.sites;
    const trips = st.trips;
    const maxEnd = simClock.end;
    const reveal = Math.min(1, (now - this.planStart) / 1600);
    const sec = now / 1000;
    const hasTrips = trips.length > 0;

    const delivered = new Map<string, { v: number; at: number }>();
    for (const tr of trips) for (const a of tr.arrivals) if (a.t <= t) delivered.set(a.siteId, { v: tr.vehicle, at: a.t });
    const deliveredKey = `${delivered.size}-${st.planVersion}-${st.selected}`;

    const isoOn = st.isoOn && !!st.iso;
    const bands = isoOn ? [...st.iso!.bands].sort((a, b) => b.minutes - a.minutes) : [];
    const contours = isoOn ? st.iso!.contours : [];

    // anéis: CDs (lento, 1 anel) + entregas (no instante da chegada)
    const rings: { pos: LngLat; r: number; c: RGB; a: number }[] = [];
    for (const s of sites) {
      if (s.kind !== 'depot') continue;
      const ph = (sec * 0.22) % 1;
      rings.push({ pos: s.pos, r: 80 + ph * 420, c: LIME, a: (1 - ph) * 150 });
    }
    for (const tr of trips)
      for (const a of tr.arrivals) {
        const ageReal = (t - a.t) / speed;
        if (ageReal >= 0 && ageReal < 1.2) {
          const s = sites.find((x) => x.id === a.siteId);
          if (s) rings.push({ pos: s.pos, r: 50 + ageReal * 220, c: tr.color, a: (1 - ageReal / 1.2) * 200 });
        }
      }

    const heads = hasTrips && reveal >= 1 ? trips.map((tr) => ({ ...positionAt(tr, t), color: tr.color, v: tr.vehicle })) : [];
    const many = sites.length > 60;
    const labels =
      (!this.mobile && !many) || this.map.getZoom() > 14.5
        ? sites.filter((s) => s.kind === 'client').map((s) => ({ s, text: st.solution ? orderLabel(st.solution.routes, s.id) : '' })).filter((l) => l.text)
        : [];

    return [
      new SolidPolygonLayer({
        id: 'iso-fill',
        data: bands,
        visible: isoOn,
        getPolygon: (d: (typeof bands)[number]) => d.polygon,
        getFillColor: (d: (typeof bands)[number]) => [...(BAND_COLORS[d.minutes] ?? BLUE), d.minutes <= 5 ? 30 : d.minutes <= 10 ? 22 : 16] as RGBA,
        beforeId: 'building-3d',
        parameters: FLAT,
        updateTriggers: { getFillColor: st.iso },
      } as never),
      new PathLayer({
        id: 'iso-contours',
        data: contours,
        visible: isoOn,
        getPath: (d: { path: LngLat[] }) => d.path,
        getColor: (d: { minutes: number }) => {
          const f = Math.min(1, d.minutes / 20);
          return [lerp(197, 61, f), lerp(255, 107, f), lerp(0, 255, f), lerp(105, 40, f)] as RGBA;
        },
        getWidth: 1,
        widthUnits: 'pixels',
        beforeId: 'building-3d',
        parameters: FLAT,
      } as never),
      new PathLayer({
        id: 'iso-edge',
        data: bands,
        visible: isoOn,
        getPath: (d: { polygon: LngLat[] }) => d.polygon,
        getColor: (d: { minutes: number }) => [...(BAND_COLORS[d.minutes] ?? BLUE), 210] as RGBA,
        getWidth: 1.6,
        widthUnits: 'pixels',
        beforeId: 'building-3d',
        parameters: FLAT,
      } as never),
      // trilho planejado (desenha-se do CD para fora ao recalcular)
      new TripsLayer({
        id: 'route-track',
        data: trips,
        visible: hasTrips,
        getPath: (d: Trip) => d.path as unknown as number[],
        getTimestamps: (d: Trip) => d.timestamps as unknown as number[],
        positionFormat: 'XY',
        _pathType: 'open',
        getColor: (d: Trip) => [...d.color, st.follow == null || st.follow === d.vehicle ? 130 : 30] as RGBA,
        getWidth: this.mobile ? 3 : 3.5,
        widthUnits: 'pixels',
        capRounded: true,
        jointRounded: true,
        fadeTrail: false,
        trailLength: maxEnd * 4,
        currentTime: easeInOut(reveal) * maxEnd + (reveal >= 1 ? maxEnd * 2 : 0),
        parameters: FLAT,
        updateTriggers: { getColor: st.follow },
      } as never),
      new ScatterplotLayer({
        id: 'rings',
        data: rings,
        stroked: true,
        filled: false,
        getPosition: (d: (typeof rings)[number]) => d.pos,
        getRadius: (d: (typeof rings)[number]) => d.r,
        getLineColor: (d: (typeof rings)[number]) => [...d.c, d.a] as RGBA,
        lineWidthMinPixels: 1.5,
        parameters: FLAT,
        updateTriggers: { getRadius: now, getLineColor: now },
      } as never),
      // rastros neon
      new TripsLayer({
        id: 'trail-glow',
        data: trips,
        visible: hasTrips && reveal >= 1,
        getPath: (d: Trip) => d.path as unknown as number[],
        getTimestamps: (d: Trip) => d.timestamps as unknown as number[],
        positionFormat: 'XY',
        _pathType: 'open',
        getColor: (d: Trip) => [...d.color, 60] as RGBA,
        getWidth: this.mobile ? 12 : 15,
        widthUnits: 'pixels',
        capRounded: true,
        jointRounded: true,
        fadeTrail: true,
        trailLength: 420,
        currentTime: t,
        parameters: FLAT,
      } as never),
      new TripsLayer({
        id: 'trail-core',
        data: trips,
        visible: hasTrips && reveal >= 1,
        getPath: (d: Trip) => d.path as unknown as number[],
        getTimestamps: (d: Trip) => d.timestamps as unknown as number[],
        positionFormat: 'XY',
        _pathType: 'open',
        getColor: (d: Trip) => [...d.color, 255] as RGBA,
        getWidth: this.mobile ? 3.5 : 4,
        widthUnits: 'pixels',
        capRounded: true,
        jointRounded: true,
        fadeTrail: true,
        trailLength: 300,
        currentTime: t,
        parameters: FLAT,
      } as never),
      // colunas 3D (estas sim com profundidade: são volumes)
      new ColumnLayer({
        id: 'columns',
        data: sites,
        diskResolution: 6,
        radius: 48,
        extruded: true,
        pickable: true,
        getPosition: (d: Site) => d.pos,
        getElevation: (d: Site) => (d.kind === 'depot' ? 520 : 70 + Math.min(20, d.demand) * 38),
        getFillColor: (d: Site) => {
          if (d.id === st.selected) return [255, 255, 255, 255];
          if (d.kind === 'depot') return [...LIME, 235] as RGBA;
          const del = delivered.get(d.id);
          if (del) return [...VEHICLE_COLORS[del.v % VEHICLE_COLORS.length], 240] as RGBA;
          return [...BLUE, 215] as RGBA;
        },
        material: { ambient: 0.55, diffuse: 0.6, shininess: 40, specularColor: [120, 150, 255] },
        updateTriggers: { getFillColor: deliveredKey },
      } as never),
      new ColumnLayer({
        id: 'landmark-beam',
        data: this.landmark ? [this.landmark] : [],
        visible: !!this.landmark,
        diskResolution: 12,
        radius: 9,
        extruded: true,
        getPosition: (d: { pos: LngLat }) => d.pos,
        getElevation: 520,
        getFillColor: [...GOLD, 185] as RGBA,
      } as never),
      new ScatterplotLayer({
        id: 'landmark-ring',
        data: this.landmark ? [this.landmark] : [],
        visible: !!this.landmark,
        stroked: true,
        filled: false,
        getPosition: (d: { pos: LngLat }) => d.pos,
        getRadius: 60,
        getLineColor: [...ROSE, 160] as RGBA,
        lineWidthMinPixels: 1.5,
        parameters: FLAT,
      } as never),
      // veículos: feixe vertical + halo + núcleo
      new ColumnLayer({
        id: 'beams',
        data: heads,
        visible: heads.length > 0,
        diskResolution: 8,
        radius: 7,
        extruded: true,
        getPosition: (d: (typeof heads)[number]) => d.pos,
        getElevation: (d: (typeof heads)[number]) => (st.follow === d.v ? 60 : 180),
        getFillColor: (d: (typeof heads)[number]) => [...d.color, 120] as RGBA,
        updateTriggers: { getPosition: t, getElevation: st.follow },
      } as never),
      new ScatterplotLayer({
        id: 'heads-glow',
        data: heads,
        visible: heads.length > 0,
        getPosition: (d: (typeof heads)[number]) => d.pos,
        getRadius: 22,
        radiusUnits: 'pixels',
        getFillColor: (d: (typeof heads)[number]) => [...d.color, 50] as RGBA,
        parameters: FLAT,
        updateTriggers: { getPosition: t },
      } as never),
      new ScatterplotLayer({
        id: 'heads',
        data: heads,
        visible: heads.length > 0,
        getPosition: (d: (typeof heads)[number]) => d.pos,
        getRadius: 6.5,
        radiusUnits: 'pixels',
        stroked: true,
        getFillColor: [255, 255, 255, 255],
        getLineColor: (d: (typeof heads)[number]) => [...d.color, 255] as RGBA,
        lineWidthUnits: 'pixels',
        getLineWidth: 2.5,
        parameters: FLAT,
        updateTriggers: { getPosition: t },
      } as never),
      new TextLayer({
        id: 'labels',
        data: labels,
        visible: labels.length > 0,
        getPosition: (d: (typeof labels)[number]) => [d.s.pos[0], d.s.pos[1], 70 + Math.min(20, d.s.demand) * 38 + 50],
        getText: (d: (typeof labels)[number]) => d.text,
        getSize: 11,
        getColor: (d: (typeof labels)[number]) => (delivered.has(d.s.id) ? [255, 255, 255, 235] : [190, 205, 255, 200]),
        fontFamily: 'JetBrains Mono Variable, monospace',
        fontWeight: 600,
        characterSet: 'auto',
        billboard: true,
        background: true,
        getBackgroundColor: [3, 6, 18, 200],
        backgroundPadding: [4, 2],
        parameters: FLAT,
        updateTriggers: { getColor: deliveredKey, getText: st.planVersion },
      } as never),
    ];
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.map?.remove();
  }
}

export function orderLabel(routes: { vehicle: number; stops: string[] }[], id: string): string {
  for (const r of routes) {
    const i = r.stops.indexOf(id);
    if (i >= 0) return `V${r.vehicle + 1}·${String(i + 1).padStart(2, '0')}`;
  }
  return '';
}
