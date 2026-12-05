import { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { useApp } from './store';
import { Engine, orderLabel } from './map/engine';
import { presetById } from './core/presets';
import { loadPreset, plan, refreshIso, tagMatrix } from './core/planner';
import { onNetStatus } from './core/osrm';
import * as A from './actions';
import { Boot, IntroTitle } from './ui/Boot';
import { Home } from './ui/Home';
import { Planner } from './ui/Planner';
import { ComputingChip, HudFrame, Legend, ModeHint, OpsPanel, SiteCard, Telemetry, Timeline, Toast, TopBar } from './ui/Panels';
import { Sheet } from './ui/Sheet';
import { useMedia } from './ui/common';

export function App() {
  const mapRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const phase = useApp((s) => s.phase);
  const appMode = useApp((s) => s.appMode);
  const sites = useApp((s) => s.sites);
  const selected = useApp((s) => s.selected);
  const solution = useApp((s) => s.solution);
  const mode = useApp((s) => s.mode);
  const [fps, setFps] = useState(60);
  const [bearing, setBearing] = useState(0);
  const mobile = useMedia('(max-width: 768px)');

  // ---------- boot ----------
  useEffect(() => {
    const st = useApp.getState();
    const preset = presetById(st.presetId);
    const engine = new Engine({
      onMapClick: A.mapClick,
      onMoveSite: A.moveSite,
      onSelect: (id) => useApp.getState().set({ selected: id }),
      onUserCamera: () => {
        const s = useApp.getState();
        if (s.follow != null) s.set({ follow: null });
      },
      onFps: setFps,
    });
    engineRef.current = engine;
    A.bindEngine(engine);
    const off = onNetStatus((net) => useApp.setState({ net }));
    const shared = /plano=/.test(location.hash);

    const t0 = performance.now();
    (async () => {
      const { log } = useApp.getState();
      log('WebGL · MapLibre GL 5 + deck.gl 9');
      const mapReady = engine.init(mapRef.current!, preset).then(() => log('Mapa vetorial OpenFreeMap · sem chave', true));
      await document.fonts.ready;
      if (shared) {
        await mapReady;
        log('Abrindo plano compartilhado', true);
        useApp.setState({ phase: 'home' }); // some com o boot
        const ok = await A.loadSharedPlan();
        if (!ok) useApp.setState({ phase: 'home' });
        return;
      }
      const { sites, matrix } = await loadPreset(preset.id);
      useApp.setState({ sites, matrix: tagMatrix(matrix, sites) });
      await plan({ warm: false });
      const sol = useApp.getState().solution;
      log(`Otimizador de rotas pronto · ${sol ? Math.round(sol.solverMs) : 0} ms`, true);
      await refreshIso();
      log('Isócronas reais calculadas', true);
      await mapReady;
      log('Pronto', true);
      const wait = Math.max(0, 1800 - (performance.now() - t0));
      setTimeout(() => useApp.setState({ phase: 'home' }), wait);
    })().catch((e) => {
      console.error(e);
      useApp.getState().log('Falha no carregamento — recarregue a página', false);
    });

    return () => {
      off();
      engine.destroy();
    };
  }, []);

  // bússola
  useEffect(() => {
    const e = engineRef.current;
    if (!e || phase !== 'ready') return;
    const h = () => setBearing(e.map.getBearing());
    e.map.on('rotate', h);
    return () => {
      e.map.off('rotate', h);
    };
  }, [phase]);

  // entrada dos painéis
  useEffect(() => {
    if (phase !== 'ready') return;
    gsap.fromTo(
      '.panel-in',
      {
        opacity: 0,
        y: (_i: number, el: Element) => (el.classList.contains('from-bottom') ? 30 : -16),
        x: (_i: number, el: Element) => (el.classList.contains('from-left') ? -30 : el.classList.contains('from-right') ? 30 : 0),
      },
      { opacity: 1, y: 0, x: 0, duration: 0.9, ease: 'expo.out', stagger: 0.08, clearProps: 'transform' },
    );
  }, [phase, appMode]);

  // sincroniza marcadores com o estado
  const order = useMemo(() => {
    const m = new Map<string, string>();
    sites.forEach((s) => {
      if (s.kind === 'client' && solution) m.set(s.id, orderLabel(solution.routes, s.id));
    });
    return m;
  }, [sites, solution]);
  useEffect(() => {
    const e = engineRef.current;
    if (!e?.map) return;
    e.syncSites(sites, selected, order);
  }, [sites, selected, order, phase]);

  const custom = appMode === 'custom';

  return (
    <div className={`app phase-${phase} mode-${mode} app-${appMode} ${mobile ? 'is-mobile' : ''}`}>
      <div ref={mapRef} className="map" />
      <div className="vignette" aria-hidden />
      {phase === 'ready' && <HudFrame bearing={bearing} />}

      {phase === 'ready' && (
        <>
          <TopBar fps={fps} />
          <ComputingChip />
          <ModeHint />
          {!mobile ? (
            <>
              <aside className="side left panel panel-in from-left" key={`l-${appMode}`}>
                <div className="panel-title">
                  <span className="dot" /> {custom ? 'MONTE SEU PLANO' : 'CENÁRIO DE EXEMPLO'}
                  <em className="mono">{custom ? 'PASSO A PASSO' : 'DEMO'}</em>
                </div>
                {custom ? <Planner /> : <OpsPanel />}
              </aside>
              <aside className="side right panel panel-in from-right" key={`r-${appMode}`}>
                <div className="panel-title">
                  <span className="dot lime" /> {custom ? 'SEU ROTEIRO' : 'RESULTADO'}
                  <em className="mono">LIVE</em>
                </div>
                <Telemetry />
              </aside>
              <div className="bottom panel panel-in from-bottom">
                <Timeline />
              </div>
              {!custom && (
                <div className="legend-wrap panel-in from-left">
                  <Legend />
                </div>
              )}
              <SiteCard />
            </>
          ) : (
            <>
              <div className="mfabs">
                <button
                  className={`fab ${mode === 'add-client' ? 'on' : ''}`}
                  onClick={() => useApp.getState().set({ mode: mode === 'add-client' ? 'nav' : 'add-client' })}
                  aria-label="Marcar entrega no mapa"
                >
                  +
                </button>
              </div>
              <Sheet
                key={appMode}
                initialSnap={custom ? 1 : 0}
                tabs={
                  custom
                    ? [
                        { id: 'plan', label: 'Plano', node: <Planner /> },
                        {
                          id: 'res',
                          label: 'Roteiro',
                          node: (
                            <>
                              <SiteCard />
                              <Telemetry />
                            </>
                          ),
                        },
                      ]
                    : [
                        {
                          id: 'tele',
                          label: 'Resultado',
                          node: (
                            <>
                              <SiteCard />
                              <Telemetry />
                            </>
                          ),
                        },
                        { id: 'ops', label: 'Cenário', node: <OpsPanel /> },
                        { id: 'leg', label: 'Legenda', node: <Legend /> },
                      ]
                }
              />
            </>
          )}
        </>
      )}

      <Toast />
      <Home />
      <IntroTitle />
      <Boot />
    </div>
  );
}
