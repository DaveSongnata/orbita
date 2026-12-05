import { useRef, useState } from 'react';
import { useApp, type Traffic } from '../store';
import * as A from '../actions';
import { AddressSearch, type AddressSearchHandle } from './AddressSearch';
import { Icon, NumField } from './common';
import { vehicleCss } from '../core/sim';
import type { GeoResult } from '../core/geocode';

const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const touch = typeof window !== 'undefined' && 'ontouchstart' in window;

const QUICK_CITIES: { name: string; label: string; pos: [number, number]; bbox: [number, number, number, number] }[] = [
  { name: 'Manaus', label: 'Manaus · Amazonas · Brasil', pos: [-60.0217, -3.1019], bbox: [-60.12, -3.16, -59.84, -2.95] },
  { name: 'São Paulo', label: 'São Paulo · São Paulo · Brasil', pos: [-46.6339, -23.5505], bbox: [-46.83, -23.8, -46.36, -23.36] },
  { name: 'Rio de Janeiro', label: 'Rio de Janeiro · Rio de Janeiro · Brasil', pos: [-43.1729, -22.9068], bbox: [-43.8, -23.08, -43.1, -22.75] },
  { name: 'Belo Horizonte', label: 'Belo Horizonte · Minas Gerais · Brasil', pos: [-43.9378, -19.9208], bbox: [-44.07, -20.06, -43.86, -19.78] },
  { name: 'Brasília', label: 'Brasília · Distrito Federal · Brasil', pos: [-47.8825, -15.7942], bbox: [-48.1, -15.9, -47.75, -15.68] },
];

function Step({ n, title, done, children, right }: { n: string; title: string; done?: boolean; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className={`blk step ${done ? 'done' : ''}`}>
      <h3 className="blk-h">
        <span className="step-n">{done ? '✓' : n}</span> {title}
        {right}
      </h3>
      {children}
    </section>
  );
}

/** Painel do modo "Criar minha rota" */
export function Planner() {
  const sites = useApp((s) => s.sites);
  const city = useApp((s) => s.city);
  const fleet = useApp((s) => s.fleet);
  const startMin = useApp((s) => s.startMin);
  const serviceMin = useApp((s) => s.serviceMin);
  const openRoutes = useApp((s) => s.openRoutes);
  const optimized = useApp((s) => s.optimized);
  const importing = useApp((s) => s.importing);
  const traffic = useApp((s) => s.traffic);
  const solution = useApp((s) => s.solution);
  const computing = useApp((s) => s.computing);
  const selected = useApp((s) => s.selected);
  const set = useApp((s) => s.set);
  const [paste, setPaste] = useState(false);
  const [text, setText] = useState('');
  const [qty, setQty] = useState(1);
  const orderRef = useRef<AddressSearchHandle>(null);

  const [addHub, setAddHub] = useState(false);
  const hubs = sites.filter((s) => s.kind === 'depot');
  const depot = hubs[0];
  const stops = sites.filter((s) => s.kind === 'client');
  const totalVol = stops.reduce((a, s) => a + s.demand, 0);
  const totalCap = fleet.reduce((a, v) => a + v.capacity, 0);
  const canOptimize = !!depot && stops.length > 0 && fleet.length > 0;

  const routeOf = (id: string) => solution?.routes.find((r) => r.stops.includes(id));
  const addOrder = (r: GeoResult) => {
    A.addStopFromResult(r, qty);
    setQty(1);
    setTimeout(() => orderRef.current?.focus(), 30);
  };
  const pasteCount = text.split(/\n/).filter((l) => l.trim().length > 2).length;

  return (
    <div className="ops planner">
      {/* 01 — cidade */}
      <Step n="01" title="Cidade" done={!!city}>
        {city ? (
          <div className="dep-card city-card">
            <i className="dep-ico">◎</i>
            <div className="dep-txt">
              <b>{city.name}</b>
              <span>{city.label}</span>
            </div>
            <button className="icon-btn" title="Trocar cidade" onClick={A.clearCity}>
              {Icon.close}
            </button>
          </div>
        ) : (
          <>
            <AddressSearch kind="city" placeholder="Em qual cidade são as entregas?" onPick={A.setCity} autoFocus={!touch} emptyHint="Cidade não encontrada. Tente só o nome (ex.: Campinas)." />
            <div className="quick-cities">
              {QUICK_CITIES.map((c) => (
                <button key={c.name} onClick={() => A.setCity({ short: c.name, label: c.label, pos: c.pos, bbox: c.bbox })}>
                  {c.name}
                </button>
              ))}
            </div>
          </>
        )}
      </Step>

      {/* 02 — hubs */}
      <Step n="02" title={hubs.length > 1 ? 'Hubs de distribuição' : 'Hub de distribuição'} done={!!depot} right={hubs.length > 1 ? <em className="count mono">{hubs.length}</em> : undefined}>
        {hubs.map((h) => (
          <div className="dep-card" key={h.id}>
            <i className="dep-ico">{Icon.hub}</i>
            <div className="dep-txt">
              <b>{h.name}</b>
              <span>{h.address ?? `${h.pos[1].toFixed(5)}, ${h.pos[0].toFixed(5)}`}</span>
            </div>
            <button className="icon-btn" title="Remover hub" onClick={() => A.removeSite(h.id)}>
              {Icon.close}
            </button>
          </div>
        ))}
        {!depot || addHub ? (
          <>
            <AddressSearch
              placeholder={depot ? 'Endereço de outro hub' : 'Endereço do depósito, loja ou CD'}
              onPick={(r) => {
                A.setDepotFromResult(r);
                setAddHub(false);
              }}
            />
            {!depot && (
              <div className="row-gap">
                <button className="link-btn" onClick={A.useMyLocation}>
                  {Icon.pin} Usar minha localização
                </button>
                <span className="hint inline">ou {touch ? 'segure o dedo' : 'clique'} no mapa</span>
              </div>
            )}
          </>
        ) : (
          hubs.length < A.LIMITS.hubs && (
            <button className="link-btn" onClick={() => setAddHub(true)}>
              {Icon.plus} Adicionar outro hub
            </button>
          )
        )}
      </Step>

      {/* 03 — veículos */}
      <Step
        n="03"
        title="Veículos"
        done={fleet.length > 0}
        right={<em className="count mono">{fleet.length}</em>}
      >
        <div className="fleet-list">
          {fleet.map((v, i) => (
            <div key={v.id} className="fleet-item" style={{ ['--vc' as string]: vehicleCss(i) }}>
              <i className="fi-dot" />
              <input className="fi-name" value={v.name} onChange={(e) => A.updateVehicle(v.id, { name: e.target.value })} aria-label="Nome do veículo" maxLength={28} enterKeyHint="done" autoCorrect="off" onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
              <div className="fi-cap">
                <NumField value={v.capacity} onChange={(n) => A.updateVehicle(v.id, { capacity: n })} aria-label="Capacidade em volumes" />
                <small>vol.</small>
              </div>
              <button className="icon-btn sm" onClick={() => A.removeVehicle(v.id)} aria-label="Remover veículo" disabled={fleet.length <= 1}>
                {Icon.close}
              </button>
              {hubs.length > 1 && (
                <select
                  className="fi-hub"
                  value={hubs.some((h) => h.id === v.hubId) ? v.hubId : hubs[0].id}
                  onChange={(e) => A.updateVehicle(v.id, { hubId: e.target.value })}
                  aria-label="Hub de saída"
                >
                  {hubs.map((h) => (
                    <option key={h.id} value={h.id}>
                      sai de: {h.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ))}
        </div>
        <div className="row-gap">
          <button className="link-btn" onClick={() => A.addVehicle(1)} disabled={fleet.length >= A.LIMITS.vehicles}>
            {Icon.plus} Adicionar veículo
          </button>
          <button className="link-btn" onClick={() => A.addVehicle(5)} disabled={fleet.length >= A.LIMITS.vehicles}>
            +5
          </button>
          <span className="hint inline lim mono">
            {fleet.length}/{A.LIMITS.vehicles}
          </span>
        </div>
      </Step>

      {/* 04 — pedidos */}
      <Step n="04" title="Pedidos" done={stops.length > 0} right={<em className="count mono">{stops.length}</em>}>
        <div className="order-add">
          <AddressSearch ref={orderRef} placeholder="Endereço do pedido" onPick={addOrder} />
          <div className="qty" title="Quantidade de volumes deste pedido">
            <button onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Menos volumes">
              {Icon.minus}
            </button>
            <NumField value={qty} onChange={setQty} aria-label="Quantidade de volumes" />
            <button onClick={() => setQty(Math.min(999, qty + 1))} aria-label="Mais volumes">
              {Icon.plus}
            </button>
          </div>
        </div>
        <div className="hint">Digite o endereço, ajuste a quantidade e escolha a sugestão.</div>
        <div className="row-gap">
          <button className={`link-btn ${paste ? 'on' : ''}`} onClick={() => setPaste(!paste)}>
            ☰ Colar lista de pedidos
          </button>
          {stops.length > 0 && (
            <button className="link-btn danger-link" onClick={A.clearStops}>
              Limpar
            </button>
          )}
        </div>
        {paste && (
          <div className="paste">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`Um pedido por linha — endereço; quantidade\nAv. Eduardo Ribeiro, 520; 3\nRua 10 de Julho, 495; 1\n-3.1019, -60.0250; 2`}
              rows={5}
            />
            <button
              className="btn-primary sm"
              disabled={!text.trim() || !!importing}
              onClick={async () => {
                const t = text;
                setText('');
                setPaste(false);
                await A.bulkImport(t);
              }}
            >
              Importar {pasteCount ? `${pasteCount} pedido${pasteCount > 1 ? 's' : ''}` : ''}
            </button>
          </div>
        )}
        {importing && (
          <div className="import-prog">
            <div className="mini-bar">
              <i style={{ width: `${(importing.done / Math.max(1, importing.total)) * 100}%` }} />
            </div>
            <span className="mono">
              Localizando {importing.done}/{importing.total}
            </span>
            {importing.failed.length > 0 && (
              <em>
                Não encontrados: {importing.failed.slice(0, 3).join(' · ')}
                {importing.failed.length > 3 ? '…' : ''}
              </em>
            )}
          </div>
        )}
        {stops.length > 0 && (
          <ol className="stops">
            {stops.map((s, i) => {
              const r = routeOf(s.id);
              const pos = r ? r.stops.indexOf(s.id) + 1 : 0;
              return (
                <li key={s.id} className={selected === s.id ? 'sel' : ''} onClick={() => set({ selected: s.id })}>
                  <span className="st-n mono" style={r ? { background: vehicleCss(r.vehicle), color: '#050814' } : undefined} title={r ? `${fleet[r.vehicle]?.name} · parada ${pos}` : ''}>
                    {r ? `V${r.vehicle + 1}·${pos}` : String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="st-t">
                    <b>{s.name}</b>
                    {s.address && s.address !== s.name && <small>{s.address}</small>}
                  </span>
                  <span className="st-q" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => A.setDemand(s.id, s.demand - 1)} aria-label="Menos">
                      −
                    </button>
                    <b className="mono">{s.demand}</b>
                    <button onClick={() => A.setDemand(s.id, s.demand + 1)} aria-label="Mais">
                      +
                    </button>
                  </span>
                  <button
                    className="icon-btn sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      A.removeSite(s.id);
                    }}
                    aria-label="Remover"
                  >
                    {Icon.close}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {stops.length > 0 && (
          <div className={`cap-sum mono ${totalVol > totalCap ? 'over' : ''}`}>
            {stops.length}/{A.LIMITS.clients} pedidos · {totalVol} volumes · frota leva {totalCap}
            {totalVol > totalCap && ' — falta capacidade: adicione veículos'}
          </div>
        )}
      </Step>

      {/* 05 — horário */}
      <Step n="05" title="Horário e operação" done={optimized}>
        <div className="grid2">
          <div className="field">
            <label>Saída do hub</label>
            <input
              type="time"
              className="time"
              value={toTime(startMin)}
              onChange={(e) => {
                const [h, m] = e.target.value.split(':').map(Number);
                if (!isNaN(h)) A.setStart(h * 60 + (m || 0));
              }}
            />
          </div>
          <div className="field">
            <label>Min. por entrega</label>
            <div className="stepper">
              <button onClick={() => A.setService(serviceMin - 1)} aria-label="Menos">
                {Icon.minus}
              </button>
              <b>{serviceMin}</b>
              <button onClick={() => A.setService(serviceMin + 1)} aria-label="Mais">
                {Icon.plus}
              </button>
            </div>
          </div>
          <div className="field">
            <label>Ao terminar</label>
            <div className="seg two">
              <button className={!openRoutes ? 'on' : ''} onClick={() => A.setOpen(false)}>
                Volta ao hub
              </button>
              <button className={openRoutes ? 'on' : ''} onClick={() => A.setOpen(true)}>
                Encerra
              </button>
            </div>
          </div>
          <div className="field">
            <label>Trânsito</label>
            <div className="seg">
              {(
                [
                  ['free', 'Livre'],
                  ['normal', 'Normal'],
                  ['peak', 'Pico'],
                ] as [Traffic, string][]
              ).map(([k, l]) => (
                <button key={k} className={traffic === k ? 'on' : ''} onClick={() => A.setTraffic(k)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Step>

      <div className="opt-wrap">
        <button className="btn-primary block" disabled={!canOptimize || !!computing} onClick={A.optimizeNow}>
          {computing ? <span className="spinner dark" /> : null}
          {optimized ? 'Recalcular rotas' : `Otimizar ${stops.length || ''} pedido${stops.length === 1 ? '' : 's'}`} {!computing && Icon.arrow}
        </button>
        {!canOptimize && <div className="hint center">{!depot ? 'Cadastre o hub de distribuição.' : 'Cadastre pelo menos um pedido.'}</div>}
        {optimized && canOptimize && <div className="hint center">As rotas se atualizam sozinhas quando você muda algo.</div>}
      </div>
    </div>
  );
}
