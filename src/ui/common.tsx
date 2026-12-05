import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import gsap from 'gsap';
import { simClock } from '../core/sim';

/** Número que interpola com GSAP — KPIs "contam" até o novo valor */
export function Num({ value, decimals = 0, suffix = '', prefix = '' }: { value: number; decimals?: number; suffix?: string; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const state = useRef({ v: value });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tw = gsap.to(state.current, {
      v: isFinite(value) ? value : 0,
      duration: 1.1,
      ease: 'power3.out',
      onUpdate: () => {
        el.textContent = prefix + state.current.v.toFixed(decimals).replace('.', ',') + suffix;
      },
    });
    return () => {
      tw.kill();
    };
  }, [value, decimals, suffix, prefix]);
  return <span ref={ref}>{prefix + (isFinite(value) ? value : 0).toFixed(decimals).replace('.', ',') + suffix}</span>;
}

export function useSimTime(): number {
  return useSyncExternalStore(
    (cb) => simClock.subscribe(cb),
    () => simClock.t,
  );
}

/** Campo numérico que deixa apagar e redigitar (só confirma valores válidos) */
export function NumField({ value, onChange, min = 1, max = 999, ...rest }: { value: number; onChange: (v: number) => void; min?: number; max?: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(String(value));
  }, [value]);
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={text}
      onFocus={(e) => {
        focused.current = true;
        e.target.select();
      }}
      onChange={(e) => {
        const t = e.target.value.replace(/\D/g, '').slice(0, String(max).length);
        setText(t);
        const n = +t;
        if (t && n >= min && n <= max) onChange(n);
      }}
      onBlur={() => {
        focused.current = false;
        const n = Math.max(min, Math.min(max, +text || min));
        setText(String(n));
        if (n !== value) onChange(n);
      }}
    />
  );
}

export function useMedia(q: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [q]);
  return m;
}

/** Medidor circular estilo "capacity overview" com 60 marcas */
export function Gauge({ value, label, sub }: { value: number; label: string; sub: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  const ticks = Array.from({ length: 60 }, (_, i) => i);
  return (
    <div className="gauge">
      <svg viewBox="0 0 140 140">
        <defs>
          <linearGradient id="gg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#c5ff00" />
            <stop offset="1" stopColor="#3df2ff" />
          </linearGradient>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {ticks.map((i) => {
          const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
          const on = i / 60 <= v / 100;
          const r1 = 64;
          const r2 = i % 5 === 0 ? 58 : 61;
          return (
            <line
              key={i}
              x1={70 + Math.cos(a) * r1}
              y1={70 + Math.sin(a) * r1}
              x2={70 + Math.cos(a) * r2}
              y2={70 + Math.sin(a) * r2}
              stroke={on ? '#c5ff00' : '#28305a'}
              strokeWidth={i % 5 === 0 ? 1.6 : 1}
              opacity={on ? 0.9 : 0.7}
            />
          );
        })}
        <circle cx="70" cy="70" r={r} fill="none" stroke="#141b3d" strokeWidth="7" />
        <circle
          className="gauge-arc"
          cx="70"
          cy="70"
          r={r}
          fill="none"
          stroke="url(#gg)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          transform="rotate(-90 70 70)"
          filter="url(#glow)"
        />
        <circle cx="70" cy="70" r="40" fill="none" stroke="#1d2550" strokeDasharray="2 4" />
      </svg>
      <div className="gauge-center">
        <b>
          <Num value={value} decimals={0} />
          <small>%</small>
        </b>
        <span>{label}</span>
        <em>{sub}</em>
      </div>
    </div>
  );
}

export const Icon = {
  play: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>
  ),
  pause: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z" /></svg>
  ),
  eye: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
  ),
  orbit: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3.2" /><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-24 12 12)" /></svg>
  ),
  frame: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
  ),
  plus: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
  ),
  minus: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14" /></svg>
  ),
  dice: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" /><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /></svg>
  ),
  pin: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></svg>
  ),
  hub: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4z" /><path d="M12 12 20 7.4M12 12v9.2M12 12 4 7.4" /></svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13" /></svg>
  ),
  close: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6 6 18" /></svg>
  ),
  arrow: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><path d="M7 17 17 7M8 7h9v9" /></svg>
  ),
};
