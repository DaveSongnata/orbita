import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useApp } from '../store';
import { presetById } from '../core/presets';

export function Boot() {
  const log = useApp((s) => s.bootLog);
  const phase = useApp((s) => s.phase);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from('.boot-word span', { yPercent: 110, opacity: 0, duration: 1, ease: 'expo.out', stagger: 0.06, delay: 0.15 });
      gsap.from('.boot-tag, .boot-foot', { opacity: 0, y: 12, duration: 0.8, delay: 0.7, stagger: 0.1 });
      gsap.from('.boot-orbit', { scale: 0.6, opacity: 0, duration: 1.6, ease: 'expo.out' });
    }, ref);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    if (phase !== 'boot' && ref.current) {
      gsap.to(ref.current, { opacity: 0, scale: 1.04, filter: 'blur(6px)', duration: 0.9, ease: 'power2.in', pointerEvents: 'none' });
    }
  }, [phase]);

  const pct = Math.min(100, (log.filter((l) => l.ok !== undefined).length / 5) * 100);

  return (
    <div className="boot" ref={ref}>
      <div className="boot-grid" />
      <svg className="boot-orbit" viewBox="0 0 600 600" aria-hidden>
        <defs>
          <radialGradient id="pl" cx="35%" cy="30%">
            <stop offset="0" stopColor="#9fb6ff" />
            <stop offset=".35" stopColor="#2453ff" />
            <stop offset="1" stopColor="#050d3a" />
          </radialGradient>
        </defs>
        <circle cx="300" cy="300" r="92" fill="url(#pl)" />
        <g className="spin-a">
          <ellipse cx="300" cy="300" rx="250" ry="78" fill="none" stroke="#c5ff00" strokeWidth="1.4" transform="rotate(-24 300 300)" />
          <circle cx="528" cy="198" r="6" fill="#c5ff00" />
        </g>
        <g className="spin-b">
          <ellipse cx="300" cy="300" rx="200" ry="200" fill="none" stroke="#3d6bff" strokeDasharray="2 7" strokeWidth="1" />
        </g>
        <g className="spin-c">
          <ellipse cx="300" cy="300" rx="285" ry="120" fill="none" stroke="#ffffff22" strokeWidth="1" transform="rotate(18 300 300)" />
          <circle cx="40" cy="352" r="4" fill="#ff7fa8" />
        </g>
      </svg>
      <div className="boot-center">
        <div className="boot-eyebrow">
          <i /> SISTEMA DE COMANDO LOGÍSTICO · v1.0
        </div>
        <h1 className="boot-word" aria-label="ÓRBITA">
          {'ÓRBITA'.split('').map((c, i) => (
            <span key={i} className={i === 0 ? 'lime' : ''}>
              {c}
            </span>
          ))}
        </h1>
        <p className="boot-tag">Roteirização de frota · Isócronas reais · Simulação 3D</p>
        <div className="boot-log">
          {log.map((l, i) => (
            <div key={i} className={`bl ${l.ok === false ? 'warn' : ''}`}>
              <span className="bl-t">{String(i + 1).padStart(2, '0')}</span>
              <span className="bl-x">{l.text}</span>
              <span className="bl-s">{l.ok === undefined ? '···' : l.ok ? 'OK' : 'FALLBACK'}</span>
            </div>
          ))}
        </div>
        <div className="boot-bar">
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="boot-foot">
        <span>ZERO API KEYS</span>
        <span>MapLibre · OpenFreeMap · OSRM · deck.gl</span>
        <span>{presetById(useApp.getState().presetId).coordsLabel}</span>
      </div>
    </div>
  );
}

export function IntroTitle() {
  const phase = useApp((s) => s.phase);
  const presetId = useApp((s) => s.presetId);
  const ref = useRef<HTMLDivElement>(null);
  const p = presetById(presetId);
  const played = useRef(false);
  useEffect(() => {
    if (phase !== 'intro' || !ref.current || played.current) return;
    played.current = true;
    const el = ref.current;
    const tl = gsap.timeline();
    tl.set(el, { display: 'flex', opacity: 1 })
      .from(el.querySelectorAll('.it-city span'), { opacity: 0, y: 40, stagger: 0.05, duration: 0.9, ease: 'expo.out' }, 0.4)
      .from(el.querySelectorAll('.it-meta > *'), { opacity: 0, x: -20, stagger: 0.08, duration: 0.6 }, 0.8)
      .from(el.querySelector('.it-line'), { scaleX: 0, duration: 1.2, ease: 'expo.inOut' }, 0.5)
      .to(el, { opacity: 0, duration: 0.9, ease: 'power2.in' }, 5.2)
      .set(el, { display: 'none' });
  }, [phase]);
  return (
    <div className="intro-title" ref={ref} style={{ display: 'none' }}>
      <div className="it-meta">
        <span className="chip-live">● APROXIMAÇÃO</span>
        <span>{p.region}</span>
        <span>{p.coordsLabel}</span>
      </div>
      <div className="it-city">
        {p.city.toUpperCase().split('').map((c, i) => (
          <span key={i}>{c === ' ' ? ' ' : c}</span>
        ))}
      </div>
      <div className="it-line" />
      {p.landmark && <div className="it-sub">Marco · {p.landmark.name}</div>}
    </div>
  );
}
