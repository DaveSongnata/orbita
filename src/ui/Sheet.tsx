import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { useSimTime, Num } from './common';
import { Timeline } from './Panels';

/** Gaveta inferior com 3 pontos de encaixe (peek / meio / cheio), arrastável no polegar */
export function Sheet({ tabs, initialSnap = 0 }: { tabs: { id: string; label: string; node: ReactNode }[]; initialSnap?: 0 | 1 | 2 }) {
  const [snap, setSnap] = useState<0 | 1 | 2>(initialSnap);
  const [tab, setTab] = useState(tabs[0].id);
  const [dragY, setDragY] = useState<number | null>(null);
  const start = useRef<{ y: number; h: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const selected = useApp((s) => s.selected);
  const sol = useApp((s) => s.solution);
  const trips = useApp((s) => s.trips);
  const t = useSimTime();

  const heights = () => {
    const vh = window.innerHeight;
    return [172, Math.round(vh * 0.52), Math.round(vh * 0.86)];
  };
  const h = dragY ?? heights()[snap];

  useEffect(() => {
    if (selected && snap === 0) setSnap(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  // plano próprio: ao otimizar pela 1ª vez, mostra o roteiro
  const optimized = useApp((s) => s.optimized);
  const appMode = useApp((s) => s.appMode);
  // antes do 1º "Otimizar" no plano próprio, KPIs e linha do tempo estão zerados: esconde e dá espaço aos campos
  const minimal = appMode === 'custom' && !optimized;
  const hasSol = !!sol;
  useEffect(() => {
    if (optimized && hasSol && tabs.some((t) => t.id === 'res')) {
      setTab('res');
      setSnap((s) => (s === 0 ? 1 : s));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optimized, hasSol]);

  // ---------- modo digitação (teclado virtual) ----------
  // No iOS (e no Chrome Android por padrão) o teclado só encolhe o *visual viewport*;
  // a gaveta fixa no rodapé ficaria atrás dele. Ao focar um campo, a gaveta passa a
  // ocupar exatamente a área visível (visualViewport.offsetTop/height) e rola o
  // campo para o topo, deixando as sugestões acima do teclado.
  const [kbd, setKbd] = useState(false);
  const isField = (t: EventTarget | null): t is HTMLElement =>
    t instanceof HTMLElement && t.matches('input:not([type=range]):not([type=checkbox]):not([type=button]), textarea, select');

  const bringIntoView = (f: HTMLElement) => {
    const body = ref.current?.querySelector('.sheet-body') as HTMLElement | null;
    if (!body) return;
    // mostra o título do passo junto, se o campo estiver no começo dele; senão, o próprio campo
    const step = f.closest('.blk') as HTMLElement | null;
    const fTop = f.getBoundingClientRect().top;
    const useStep = step && fTop - step.getBoundingClientRect().top < 140;
    const top = useStep ? step!.getBoundingClientRect().top - 8 : fTop - 48;
    body.scrollTop += top - body.getBoundingClientRect().top;
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onIn = (e: FocusEvent) => {
      if (!isField(e.target)) return;
      const f = e.target;
      setKbd(true);
      // duas passadas: logo após o layout e depois da animação do teclado
      requestAnimationFrame(() => bringIntoView(f));
      setTimeout(() => document.activeElement === f && bringIntoView(f), 380);
    };
    const onOut = () => {
      setTimeout(() => {
        if (!isField(document.activeElement) || !el.contains(document.activeElement)) setKbd(false);
      }, 140);
    };
    el.addEventListener('focusin', onIn);
    el.addEventListener('focusout', onOut);
    return () => {
      el.removeEventListener('focusin', onIn);
      el.removeEventListener('focusout', onOut);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!kbd) return;
    const root = document.documentElement;
    const vv = window.visualViewport;
    let raf = 0;
    const apply = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        root.style.setProperty('--vv-top', `${vv ? vv.offsetTop : 0}px`);
        root.style.setProperty('--vv-h', `${vv ? vv.height : window.innerHeight}px`);
      });
    };
    apply();
    root.classList.add('kbd-open');
    vv?.addEventListener('resize', apply);
    vv?.addEventListener('scroll', apply);
    if (snap === 0) setSnap(1);
    return () => {
      cancelAnimationFrame(raf);
      vv?.removeEventListener('resize', apply);
      vv?.removeEventListener('scroll', apply);
      root.classList.remove('kbd-open');
      // o iOS às vezes não devolve o deslocamento da página ao fechar o teclado
      setTimeout(() => window.scrollTo(0, 0), 60);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbd]);

  const onDown = (e: React.PointerEvent) => {
    start.current = { y: e.clientY, h };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    const H = heights();
    setDragY(Math.max(H[0] - 40, Math.min(H[2] + 20, start.current.h + (start.current.y - e.clientY))));
  };
  const onUp = (e: React.PointerEvent) => {
    if (!start.current) return;
    const moved = Math.abs(start.current.y - e.clientY);
    const H = heights();
    const cur = dragY ?? H[snap];
    start.current = null;
    setDragY(null);
    if (moved < 6) {
      setSnap(snap === 0 ? 1 : 0);
      return;
    }
    let best: 0 | 1 | 2 = 0;
    H.forEach((v, i) => {
      if (Math.abs(v - cur) < Math.abs(H[best] - cur)) best = i as 0 | 1 | 2;
    });
    setSnap(best);
  };

  const total = sol ? sol.routes.reduce((a, r) => a + r.stops.length, 0) : 0;
  const done = trips.reduce((a, tr) => a + tr.arrivals.filter((x) => x.t <= t).length, 0);
  const savedKm = sol ? Math.max(0, (1 - sol.totalDistance / Math.max(1, sol.baseline.totalDistance)) * 100) : 0;
  const savedT = sol ? Math.max(0, (1 - sol.makespan / Math.max(1, sol.baseline.makespan)) * 100) : 0;
  const byTime = savedKm < 1 && savedT > savedKm;
  const saved = byTime ? savedT : savedKm;

  return (
    <div
      ref={ref}
      className={`sheet ${dragY != null ? 'dragging' : ''} ${kbd ? 'kbd' : ''} ${minimal ? 'minimal' : ''}`}
      style={kbd ? undefined : { height: h }}
    >
      <div className="sheet-kbdbar">
        <span>{tabs.find((x) => x.id === tab)?.label}</span>
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            (document.activeElement as HTMLElement | null)?.blur();
            setKbd(false);
          }}
        >
          Concluído
        </button>
      </div>
      <div className="sheet-handle" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <i />
        <div className="sheet-kpis">
          <div>
            <b>
              <Num value={saved} />
              <small>%</small>
            </b>
            <span>{byTime ? 'menos tempo' : 'menos km'}</span>
          </div>
          <div>
            <b>
              <Num value={sol ? sol.totalDistance / 1000 : 0} decimals={1} />
              <small>km</small>
            </b>
            <span>distância</span>
          </div>
          <div>
            <b>
              {done}
              <small>/{total}</small>
            </b>
            <span>entregas</span>
          </div>
          <div>
            <b>
              <Num value={sol ? sol.makespan / 60 : 0} />
              <small>min</small>
            </b>
            <span>operação</span>
          </div>
        </div>
      </div>
      <Timeline compact />
      <div className="sheet-tabs">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            className={tab === tb.id ? 'on' : ''}
            onClick={() => {
              setTab(tb.id);
              if (snap === 0) setSnap(1);
            }}
          >
            {tb.label}
          </button>
        ))}
      </div>
      <div className="sheet-body">{tabs.find((x) => x.id === tab)?.node}</div>
    </div>
  );
}
