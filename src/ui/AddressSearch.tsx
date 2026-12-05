import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { searchAddress, searchCity, parseLatLng, type GeoResult } from '../core/geocode';
import { useApp } from '../store';
import { getEngine } from '../actions';
import type { LngLat } from '../core/types';

export interface AddressSearchHandle {
  focus: () => void;
}

/** Campo com sugestões enquanto digita (Photon/OSM). kind='city' busca só cidades. */
export const AddressSearch = forwardRef<
  AddressSearchHandle,
  { placeholder: string; onPick: (r: GeoResult) => void; autoFocus?: boolean; kind?: 'address' | 'city'; emptyHint?: string }
>(function AddressSearch({ placeholder, onPick, autoFocus = false, kind = 'address', emptyHint }, ref) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<GeoResult[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hi, setHi] = useState(0);
  const seq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const minLen = kind === 'city' ? 2 : 3;
  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }));

  const near = (): LngLat | null => {
    const st = useApp.getState();
    const dep = st.sites.find((s) => s.kind === 'depot');
    if (dep) return dep.pos;
    if (st.city) return st.city.pos;
    const e = getEngine();
    return e?.ready ? (e.map.getCenter().toArray() as LngLat) : null;
  };
  const run = (text: string, fallback = false) =>
    kind === 'city' ? searchCity(text) : searchAddress(text, near(), { fallback, city: useApp.getState().city });

  useEffect(() => {
    const ll = kind === 'address' ? parseLatLng(q) : null;
    if (ll) {
      setRes([{ pos: ll, short: `${ll[1].toFixed(5)}, ${ll[0].toFixed(5)}`, label: 'Coordenada informada' }]);
      setOpen(true);
      return;
    }
    if (q.trim().length < minLen) {
      setRes([]);
      setBusy(false);
      return;
    }
    const my = ++seq.current;
    setBusy(true);
    const t = setTimeout(async () => {
      const r = await run(q);
      if (my !== seq.current) return;
      setRes(r);
      setHi(0);
      setOpen(true);
      setBusy(false);
    }, 320);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const pick = (r: GeoResult) => {
    onPick(r);
    setQ('');
    setRes([]);
    setOpen(false);
  };

  const onKey = async (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      setHi((h) => Math.min(res.length - 1, h + 1));
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      setHi((h) => Math.max(0, h - 1));
      e.preventDefault();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (res[hi]) return pick(res[hi]);
      if (q.trim().length >= minLen) {
        const my = ++seq.current;
        setBusy(true);
        const r = await run(q, true);
        if (my !== seq.current) return;
        setBusy(false);
        if (r[0]) pick(r[0]);
        else {
          setRes([]);
          setOpen(true);
        }
      }
    } else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className="addr">
      <div className="addr-box">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.5 15.5 5 5" />
        </svg>
        <input
          ref={inputRef}
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          onFocus={() => res.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 180)}
          placeholder={placeholder}
          enterKeyHint="search"
          inputMode="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="sentences"
          spellCheck={false}
        />
        {busy && <span className="spinner" />}
      </div>
      {open && q.trim().length >= minLen && (
        <div className="addr-list">
          {res.length ? (
            res.map((r, i) => (
              <button key={i} className={i === hi ? 'hi' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                <b>{r.short}</b>
                <span>{r.label}</span>
              </button>
            ))
          ) : !busy ? (
            <div className="addr-empty">{emptyHint ?? 'Nada encontrado. Confira o nome da rua e o número, ou marque o ponto direto no mapa.'}</div>
          ) : null}
        </div>
      )}
    </div>
  );
});
