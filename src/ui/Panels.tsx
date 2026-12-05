import { useEffect, useMemo, useState } from 'react';
import { useApp, toast, type Traffic } from '../store';
import { PRESETS, presetById } from '../core/presets';
import { fmtClock, fmtDuration, fmtKm } from '../core/geo';
import { simClock, vehicleCss, positionAt } from '../core/sim';
import { routeText, routePoints, googleMapsLinks, wazeLink, plansCsv, download, copyText, clockStr } from '../core/share';
import { Gauge, Icon, Num, useSimTime } from './common';
import * as A from '../actions';

/* ---------------- barra superior ---------------- */
export function TopBar({ fps }: { fps: number }) {
  const presetId = useApp((s) => s.presetId);
  const appMode = useApp((s) => s.appMode);
  const net = useApp((s) => s.net);
  const matrix = useApp((s) => s.matrix);
  const sites = useApp((s) => s.sites);
  const city = useApp((s) => s.city);
  const p = presetById(presetId);
  const src = matrix?.source ?? 'baked';
  const srcLabel = { osrm: 'OSRM AO VIVO', cache: 'CACHE LOCAL', baked: 'MALHA PRÉ-CALC.', estimate: 'ESTIMATIVA' }[src];
  const netLabel = net.state === 'offline' ? 'OFFLINE' : net.state === 'loading' ? 'CONSULTANDO' : net.state === 'online' ? 'ONLINE' : 'PRONTO';
  const depot = sites.find((s) => s.kind === 'depot');
  return (
    <header className="topbar panel-in">
      <button className="brand" onClick={A.goHome} title="Início">
        <span className="brand-mark" aria-hidden>
          <i />
        </span>
        <span className="brand-word">
          ÓRBITA<em>Urban Logistics Command</em>
        </span>
      </button>
      <div className="tb-center">
        <span className={`mode-badge ${appMode}`}>{appMode === 'demo' ? 'DEMO' : 'MEU PLANO'}</span>
        <span className="tb-city">{appMode === 'demo' ? p.city : city ? city.name : depot ? depot.name : 'Novo plano'}</span>
        {appMode === 'demo' && (
          <>
            <span className="tb-sep hide-md" />
            <span className="mono dim hide-md">{p.coordsLabel}</span>
          </>
        )}
      </div>
      <div className="tb-right">
        {appMode === 'demo' && (
          <button className="chip cta-chip" onClick={A.startCustom}>
            Criar minha rota {Icon.arrow}
          </button>
        )}
        <span className={`chip net-${net.state} hide-sm`} title="Estado do roteador OSRM público">
          <i /> OSRM {netLabel}
        </span>
        <span className={`chip src-${src} hide-sm hide-md`} title="Origem dos tempos de deslocamento">
          {srcLabel}
        </span>
        <span className="chip mono hide-sm hide-md" title="Quadros por segundo">
          {fps} FPS
        </span>
      </div>
    </header>
  );
}

/* ---------------- painel de operação (demo) ---------------- */
export function OpsPanel() {
  const presetId = useApp((s) => s.presetId);
  const vehicles = useApp((s) => s.vehicles);
  const capacity = useApp((s) => s.capacity);
  const traffic = useApp((s) => s.traffic);
  const isoOn = useApp((s) => s.isoOn);
  const bands = useApp((s) => s.isoBands);
  const mode = useApp((s) => s.mode);
  const sites = useApp((s) => s.sites);
  const set = useApp((s) => s.set);
  const nClients = sites.filter((s) => s.kind === 'client').length;
  const demand = sites.reduce((a, s) => a + s.demand, 0);

  return (
    <div className="ops">
      <div className="demo-note">
        Cenário de exemplo: uma distribuidora com <b>{nClients} entregas</b> e {vehicles} veículos. Arraste os pinos ou mude a frota e veja as rotas se
        recalcularem.
      </div>
      <section className="blk">
        <h3 className="blk-h">
          <span>01</span> Cidade
        </h3>
        <div className="cities">
          {PRESETS.map((p) => (
            <button key={p.id} className={`city ${p.id === presetId ? 'on' : ''}`} onClick={() => p.id !== presetId && A.switchPreset(p.id)}>
              <b>{p.city}</b>
              <span>{p.region}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="blk">
        <h3 className="blk-h">
          <span>02</span> Frota
        </h3>
        <div className="row-between">
          <div className="lbl">
            Veículos<small>divisão ótima das entregas</small>
          </div>
          <div className="stepper">
            <button onClick={() => A.setVehicles(vehicles - 1)} aria-label="Menos veículos">
              {Icon.minus}
            </button>
            <b>{vehicles}</b>
            <button onClick={() => A.setVehicles(vehicles + 1)} aria-label="Mais veículos">
              {Icon.plus}
            </button>
          </div>
        </div>
        <div className="fleet-dots">
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} style={{ background: i < vehicles ? vehicleCss(i) : undefined }} className={i < vehicles ? 'on' : ''} />
          ))}
        </div>
        <div className="row-between mt">
          <div className="lbl">
            Capacidade<small>volumes por veículo</small>
          </div>
          <b className="mono val">{capacity}</b>
        </div>
        <input
          type="range"
          min={10}
          max={80}
          step={2}
          value={capacity}
          onChange={(e) => set({ capacity: +e.target.value })}
          onPointerUp={(e) => A.setCapacity(+(e.target as HTMLInputElement).value)}
          onKeyUp={(e) => A.setCapacity(+(e.target as HTMLInputElement).value)}
          style={{ ['--p' as string]: `${((capacity - 10) / 70) * 100}%` }}
        />
        <div className="hint mono">
          {nClients} clientes · {demand} volumes · mín. {Math.ceil(demand / capacity)} veíc.
        </div>
      </section>

      <section className="blk">
        <h3 className="blk-h">
          <span>03</span> Trânsito
        </h3>
        <TrafficSeg traffic={traffic} />
      </section>

      <section className="blk">
        <h3 className="blk-h">
          <span>04</span> Isócronas
          <button className={`toggle ${isoOn ? 'on' : ''}`} onClick={A.toggleIso} aria-label="Alternar isócronas">
            <i />
          </button>
        </h3>
        <div className={`bands ${isoOn ? '' : 'off'}`}>
          {[5, 10, 15, 20].map((m) => (
            <button key={m} className={`band b${m} ${bands.includes(m) ? 'on' : ''}`} onClick={() => A.toggleBand(m)}>
              <i />
              {m} min
            </button>
          ))}
        </div>
        <div className="hint">Até onde se chega dirigindo a partir de cada CD.</div>
      </section>

      <section className="blk">
        <h3 className="blk-h">
          <span>05</span> Cenário
        </h3>
        <div className="actions">
          <button className={`act ${mode === 'add-client' ? 'on' : ''}`} onClick={() => set({ mode: mode === 'add-client' ? 'nav' : 'add-client' })}>
            {Icon.pin} Cliente
          </button>
          <button className={`act ${mode === 'add-depot' ? 'on' : ''}`} onClick={() => set({ mode: mode === 'add-depot' ? 'nav' : 'add-depot' })}>
            {Icon.hub} CD
          </button>
          <button className="act" onClick={A.newScenario}>
            {Icon.dice} Novo
          </button>
        </div>
      </section>
    </div>
  );
}

function TrafficSeg({ traffic }: { traffic: Traffic }) {
  return (
    <div className="seg">
      {(
        [
          ['free', 'Livre', '×1.0'],
          ['normal', 'Normal', '×1.3'],
          ['peak', 'Pico', '×1.75'],
        ] as [Traffic, string, string][]
      ).map(([k, l, f]) => (
        <button key={k} className={traffic === k ? 'on' : ''} onClick={() => A.setTraffic(k)}>
          {l}
          <small>{f}</small>
        </button>
      ))}
    </div>
  );
}

/* ---------------- resultados / telemetria ---------------- */
export function Telemetry() {
  const sol = useApp((s) => s.solution);
  const trips = useApp((s) => s.trips);
  const sites = useApp((s) => s.sites);
  const capacity = useApp((s) => s.capacity);
  const follow = useApp((s) => s.follow);
  const appMode = useApp((s) => s.appMode);
  const startMin = useApp((s) => s.startMin);
  const openRoutes = useApp((s) => s.openRoutes);
  const optimized = useApp((s) => s.optimized);
  const fleet = useApp((s) => s.fleet);
  const set = useApp((s) => s.set);
  const t = useSimTime();
  const [expanded, setExpanded] = useState<number | null>(null);
  const custom = appMode === 'custom';
  const vName = (v: number) => (custom ? fleet[v]?.name ?? `Veículo ${v + 1}` : `V${v + 1}`);
  const vCap = (v: number) => (custom ? fleet[v]?.capacity ?? capacity : capacity);

  const byId = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const arrivals = useMemo(() => {
    const m = new Map<string, number>();
    trips.forEach((tr) => tr.arrivals.forEach((a) => m.set(a.siteId, a.t)));
    return m;
  }, [trips]);

  // no plano próprio, abre o roteiro do V1 assim que existir
  useEffect(() => {
    if (custom && sol && expanded == null) setExpanded(sol.routes.find((r) => r.stops.length)?.vehicle ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sol, custom]);

  if (custom && (!sol || !optimized)) {
    return (
      <div className="tele empty">
        <div className="empty-ill">{Icon.orbit}</div>
        <h4>Seu roteiro aparece aqui</h4>
        <p>
          Escolha a cidade, cadastre o hub, os veículos e os pedidos, e toque em <b>Otimizar</b>. Cada veículo recebe a ordem das entregas, o horário de
          chegada em cada endereço e links do Google Maps e do Waze para o motorista.
        </p>
      </div>
    );
  }

  const saved = sol ? (1 - sol.totalDistance / Math.max(1, sol.baseline.totalDistance)) * 100 : 0;
  const savedTime = sol ? (1 - sol.makespan / Math.max(1, sol.baseline.makespan)) * 100 : 0;
  const total = sol ? sol.routes.reduce((a, r) => a + r.stops.length, 0) : 0;
  const done = trips.reduce((a, tr) => a + tr.arrivals.filter((x) => x.t <= t).length, 0);

  const exportCsv = () =>
    sol && download('orbita-rotas.csv', plansCsv({ routes: sol.routes.filter((r) => r.stops.length), byId, arrivals, startMin, names: sol.routes.map((r) => vName(r.vehicle)) }));

  return (
    <div className="tele">
      <div className="tele-top">
        {saved < 1 && savedTime > saved ? (
          <Gauge value={Math.max(0, savedTime)} label="menos tempo" sub={custom ? 'vs. ordem digitada' : 'vs. despacho manual'} />
        ) : (
          <Gauge value={Math.max(0, saved)} label="menos km" sub={custom ? 'vs. ordem digitada' : 'vs. despacho manual'} />
        )}
        <div className="kpis">
          <div className="kpi">
            <span>Distância</span>
            <b>
              <Num value={sol ? sol.totalDistance / 1000 : 0} decimals={1} />
              <small>km</small>
            </b>
            <em className="mono">sem otimizar {sol ? fmtKm(sol.baseline.totalDistance) : '—'} km</em>
          </div>
          <div className="kpi">
            <span>{custom ? 'Termina às' : 'Operação'}</span>
            <b>
              {custom ? (
                clockStr(startMin, sol?.makespan ?? 0)
              ) : (
                <>
                  <Num value={sol ? sol.makespan / 60 : 0} decimals={0} />
                  <small>min</small>
                </>
              )}
            </b>
            <em className={`mono ${savedTime > 0 ? 'pos' : ''}`}>{custom ? `${fmtDuration(sol?.makespan ?? 0)} no total` : savedTime > 0 ? `−${savedTime.toFixed(0)}% tempo` : 'tempo equivalente'}</em>
          </div>
          <div className="kpi">
            <span>Entregas</span>
            <b>
              {done}
              <small>/{total}</small>
            </b>
            <div className="mini-bar">
              <i style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
            </div>
          </div>
          <div className="kpi">
            <span>Cálculo</span>
            <b>
              <Num value={sol?.solverMs ?? 0} decimals={0} />
              <small>ms</small>
            </b>
            <em className="mono">{sol ? `${(sol.iterations / 1000).toFixed(1)}k tentativas` : '—'}</em>
          </div>
        </div>
      </div>

      <h3 className="blk-h">
        <span>ROTAS</span> {custom ? 'Roteiro por veículo' : 'Rotas otimizadas'}
      </h3>
      <div className="fleet">
        {sol?.routes.map((r) => {
          const tr = trips.find((x) => x.vehicle === r.vehicle);
          const doneV = tr ? tr.arrivals.filter((a) => a.t <= t).length : 0;
          const prog = tr ? Math.min(1, t / Math.max(1, tr.endTime)) : 0;
          const state = !tr ? 'sem entregas' : t >= tr.endTime ? (openRoutes ? 'concluiu' : 'retornou') : doneV === r.stops.length ? 'retornando' : positionAt(tr, t).moving ? 'em rota' : 'entregando';
          const isOpen = expanded === r.vehicle && !!tr;
          const dep = byId.get(r.depotId);
          return (
            <div key={r.vehicle} className={`veh-wrap ${isOpen ? 'open' : ''}`} style={{ ['--vc' as string]: vehicleCss(r.vehicle) }}>
              <div className={`veh ${follow === r.vehicle ? 'following' : ''}`} onClick={() => tr && setExpanded(isOpen ? null : r.vehicle)}>
                <div className="veh-id">
                  <b>V{r.vehicle + 1}</b>
                  <span>{custom ? `${r.stops.length} entregas` : dep?.name}</span>
                </div>
                <div className="veh-mid">
                  {custom && <div className="veh-name">{vName(r.vehicle)}</div>}
                  <div className="veh-row">
                    <span className="mono">
                      {custom ? `${fmtKm(r.distance)} km · até ${clockStr(startMin, tr?.endTime ?? 0)}` : `${doneV}/${r.stops.length} · ${fmtKm(r.distance)} km · ${fmtDuration(r.duration)}`}
                    </span>
                    <span className={`veh-state s-${state.replace(' ', '-')}`}>{state}</span>
                  </div>
                  <div className="veh-bar">
                    <i style={{ width: `${prog * 100}%` }} />
                  </div>
                  <div className={`veh-load ${r.load > vCap(r.vehicle) ? 'over' : ''}`}>
                    carga {r.load}/{vCap(r.vehicle)}
                    <span>
                      <i style={{ width: `${Math.min(100, (r.load / vCap(r.vehicle)) * 100)}%` }} />
                    </span>
                  </div>
                </div>
                <button
                  className={`veh-follow ${follow === r.vehicle ? 'on' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    set({ follow: follow === r.vehicle ? null : r.vehicle, orbit: false, playing: true });
                  }}
                  aria-label={`Seguir veículo ${r.vehicle + 1}`}
                  title="Seguir na simulação"
                  disabled={!tr}
                >
                  {Icon.eye}
                </button>
              </div>
              {isOpen && tr && dep && (
                <div className="itin">
                  <ol>
                    <li className="it-dep">
                      <span className="it-time mono">{clockStr(startMin, 0)}</span>
                      <span className="it-dot" />
                      <span className="it-name">Saída · {dep.name}</span>
                    </li>
                    {r.stops.map((id, i) => {
                      const s = byId.get(id);
                      const at = arrivals.get(id);
                      const passed = at != null && at <= t;
                      return (
                        <li key={id} className={passed ? 'passed' : ''} onClick={() => set({ selected: id })}>
                          <span className="it-time mono">{at != null ? clockStr(startMin, at) : '--:--'}</span>
                          <span className="it-dot">{i + 1}</span>
                          <span className="it-name">
                            <span>
                              {s?.name} <em className="it-q">{s?.demand} vol.</em>
                            </span>
                            {s?.address && s.address !== s.name && <small>{s.address}</small>}
                          </span>
                          {s && (
                            <a className="it-waze" href={wazeLink(s.pos)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title="Navegar até aqui no Waze">
                              Waze
                            </a>
                          )}
                        </li>
                      );
                    })}
                    <li className="it-dep">
                      <span className="it-time mono">{clockStr(startMin, tr.endTime)}</span>
                      <span className="it-dot" />
                      <span className="it-name">{openRoutes ? 'Fim da rota' : `Retorno · ${dep.name}`}</span>
                    </li>
                  </ol>
                  <div className="itin-actions">
                    {googleMapsLinks(routePoints(r, byId, openRoutes)).map((url, i, arr) => (
                      <a key={i} className="ia-btn primary" href={url} target="_blank" rel="noreferrer">
                        {Icon.pin} Rota no Google Maps{arr.length > 1 ? ` ${i + 1}/${arr.length}` : ''}
                      </a>
                    ))}
                    <a
                      className="ia-btn"
                      href={`https://wa.me/?text=${encodeURIComponent(routeText({ route: r, byId, arrivals, startMin, open: openRoutes, endTime: tr.endTime, vehicleName: vName(r.vehicle) }))}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      WhatsApp
                    </a>
                    <button
                      className="ia-btn"
                      onClick={async () => {
                        const ok = await copyText(routeText({ route: r, byId, arrivals, startMin, open: openRoutes, endTime: tr.endTime, vehicleName: vName(r.vehicle) }));
                        toast(ok ? `Roteiro de ${vName(r.vehicle)} copiado` : 'Não foi possível copiar');
                      }}
                    >
                      Copiar
                    </button>
                  </div>
                  {googleMapsLinks(routePoints(r, byId, openRoutes)).length > 1 && (
                    <div className="hint">O Google Maps aceita até 10 paradas por link: abra as partes em sequência.</div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {sol?.overCapacity && <div className="warn-line">⚠ Capacidade insuficiente — adicione veículos ou aumente a carga deles.</div>}
      </div>
      <div className="export-row">
        <button className="ia-btn" onClick={exportCsv}>
          ⤓ Planilha (CSV)
        </button>
        {custom && (
          <button className="ia-btn" onClick={A.copyPlanLink}>
            🔗 Link do plano
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- linha do tempo ---------------- */
export function Timeline({ compact = false }: { compact?: boolean }) {
  const playing = useApp((s) => s.playing);
  const speed = useApp((s) => s.speed);
  const orbit = useApp((s) => s.orbit);
  const follow = useApp((s) => s.follow);
  const trips = useApp((s) => s.trips);
  const startMin = useApp((s) => s.startMin);
  const set = useApp((s) => s.set);
  const t = useSimTime();
  const end = Math.max(1, simClock.end);
  const ticks = useMemo(() => trips.flatMap((tr) => tr.arrivals.map((a) => ({ t: a.t, c: vehicleCss(tr.vehicle) }))), [trips]);

  const toggle = () => {
    if (!playing && simClock.t >= simClock.end - 0.5) {
      simClock.t = 0; // terminou: reproduz de novo
      simClock.emit();
    }
    set({ playing: !playing });
  };

  return (
    <div className={`timeline ${compact ? 'compact' : ''} ${trips.length ? '' : 'idle'}`}>
      <button className="play" onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproduzir'} disabled={!trips.length}>
        {playing ? Icon.pause : Icon.play}
      </button>
      <div className="clock">
        <b className="mono">{fmtClock(t, startMin)}</b>
        <span className="mono">
          {trips.length ? `simulação · T+${fmtDuration(t)} / ${fmtDuration(end)}` : 'simulação do dia'}
        </span>
      </div>
      <div className="track">
        <div className="track-ticks">
          {ticks.map((k, i) => (
            <i key={i} style={{ left: `${(k.t / end) * 100}%`, background: k.c, opacity: k.t <= t ? 1 : 0.35 }} />
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={end}
          step={1}
          value={Math.min(t, end)}
          onChange={(e) => {
            simClock.t = +e.target.value;
            simClock.emit();
          }}
          style={{ ['--p' as string]: `${(Math.min(t, end) / end) * 100}%` }}
          aria-label="Tempo da simulação"
        />
      </div>
      <div className="speeds">
        {[30, 90, 240, 600].map((s) => (
          <button key={s} className={speed === s ? 'on' : ''} onClick={() => set({ speed: s })}>
            {s}×
          </button>
        ))}
      </div>
      {!compact && (
        <div className="cam">
          <button className={orbit ? 'on' : ''} onClick={() => set({ orbit: !orbit, follow: null })} title="Câmera em órbita">
            {Icon.orbit}
          </button>
          <button
            onClick={() => {
              set({ follow: null });
              A.getEngine()?.overview(useApp.getState().sites);
            }}
            title="Enquadrar operação"
          >
            {Icon.frame}
          </button>
          {follow != null && (
            <button className="on" onClick={() => set({ follow: null })} title="Parar de seguir">
              {Icon.close}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- cartão do ponto selecionado ---------------- */
export function SiteCard() {
  const selected = useApp((s) => s.selected);
  const sites = useApp((s) => s.sites);
  const sol = useApp((s) => s.solution);
  const trips = useApp((s) => s.trips);
  const appMode = useApp((s) => s.appMode);
  const startMin = useApp((s) => s.startMin);
  const set = useApp((s) => s.set);
  const site = sites.find((s) => s.id === selected);
  if (!site) return null;
  const route = sol?.routes.find((r) => r.stops.includes(site.id));
  const arrival = trips.flatMap((t) => t.arrivals).find((a) => a.siteId === site.id);
  const nDepots = sites.filter((s) => s.kind === 'depot').length;
  return (
    <div className="sitecard panel" key={site.id}>
      <div className="sc-head">
        <span className={`sc-kind ${site.kind}`}>{site.kind === 'depot' ? (appMode === 'custom' ? 'HUB DE DISTRIBUIÇÃO' : 'CENTRO DE DISTRIBUIÇÃO') : appMode === 'custom' ? 'PEDIDO' : 'CLIENTE'}</span>
        <button className="icon-btn" onClick={() => set({ selected: null })} aria-label="Fechar">
          {Icon.close}
        </button>
      </div>
      <h4>{site.name}</h4>
      <div className="mono dim sc-coord">{site.address && site.address !== site.name ? site.address : `${site.pos[1].toFixed(5)}, ${site.pos[0].toFixed(5)}`}</div>
      {site.kind === 'client' && (
        <>
          <div className="row-between mt">
            <div className="lbl">Volumes</div>
            <div className="stepper sm">
              <button onClick={() => A.setDemand(site.id, site.demand - 1)}>{Icon.minus}</button>
              <b>{site.demand}</b>
              <button onClick={() => A.setDemand(site.id, site.demand + 1)}>{Icon.plus}</button>
            </div>
          </div>
          {route && (
            <div className="sc-eta" style={{ ['--vc' as string]: vehicleCss(route.vehicle) }}>
              <i />
              V{route.vehicle + 1} · parada {route.stops.indexOf(site.id) + 1} · chega às {arrival ? clockStr(startMin, arrival.t) : '—'}
            </div>
          )}
        </>
      )}
      <div className="hint">Arraste o pino no mapa para ajustar a posição.</div>
      <button className="danger" onClick={() => A.removeSite(site.id)} disabled={appMode === 'demo' && site.kind === 'depot' && nDepots <= 1}>
        {Icon.trash} Remover
      </button>
    </div>
  );
}

export function ComputingChip() {
  const computing = useApp((s) => s.computing);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (computing) setShown(computing);
    else {
      const id = setTimeout(() => setShown(null), 500);
      return () => clearTimeout(id);
    }
  }, [computing]);
  return (
    <div className={`computing ${computing ? 'on' : ''}`}>
      <span className="spinner" />
      <span className="mono">{shown ?? ''}</span>
    </div>
  );
}

export function Toast() {
  const msg = useApp((s) => s.toast);
  return <div className={`toast ${msg ? 'on' : ''}`}>{msg}</div>;
}

export function ModeHint() {
  const mode = useApp((s) => s.mode);
  const set = useApp((s) => s.set);
  if (mode === 'nav') return null;
  return (
    <div className="modehint">
      <span className="pulse-dot" />
      {mode === 'add-client' ? 'Toque no mapa para adicionar entregas' : 'Toque no mapa para posicionar o ponto de saída'}
      <button onClick={() => set({ mode: 'nav' })}>Concluir</button>
    </div>
  );
}

export function Legend() {
  const isoOn = useApp((s) => s.isoOn);
  const bands = useApp((s) => s.isoBands);
  return (
    <div className="legend">
      <div className="lg-row">
        <i className="lg-col" /> Entrega pendente
      </div>
      <div className="lg-row">
        <i className="lg-col del" /> Entregue (cor do veículo)
      </div>
      <div className="lg-row">
        <i className="lg-hub" /> Ponto de saída / CD
      </div>
      {isoOn && (
        <div className="lg-iso">
          {bands.map((b) => (
            <span key={b} className={`b${b}`}>
              {b}′
            </span>
          ))}
          <em>alcance dirigindo</em>
        </div>
      )}
    </div>
  );
}

/** Moldura HUD: cantos, bússola, retícula — puro CSS/SVG, sem custo de GPU */
export function HudFrame({ bearing }: { bearing: number }) {
  return (
    <div className="hud" aria-hidden>
      <i className="hc tl" />
      <i className="hc tr" />
      <div className="compass" style={{ transform: `rotate(${-bearing}deg)` }}>
        <svg viewBox="0 0 80 80">
          <circle cx="40" cy="40" r="36" fill="none" stroke="#2a3570" strokeDasharray="1 4" />
          <circle cx="40" cy="40" r="28" fill="none" stroke="#1d2550" />
          <path d="M40 8 45 40 40 36 35 40z" fill="#c5ff00" />
          <path d="M40 72 45 40 40 44 35 40z" fill="#3d4a85" />
          <text x="40" y="6" textAnchor="middle" fontSize="7" fill="#c5ff00" fontFamily="JetBrains Mono Variable">
            N
          </text>
        </svg>
      </div>
      <div className="hud-bearing mono">HDG {String(Math.round((((bearing % 360) + 360) % 360)) % 360).padStart(3, '0')}°</div>
    </div>
  );
}
