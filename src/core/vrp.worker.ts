/// <reference lib="webworker" />
import { solveVRP, type SolveInput } from './solver';
import { buildIsochrones, type IsoRequest } from './isochrone';

type Msg = { id: number; kind: 'solve'; input: SolveInput } | { id: number; kind: 'iso'; input: IsoRequest };

self.onmessage = (e: MessageEvent<Msg>) => {
  const { id, kind } = e.data;
  try {
    const result = kind === 'solve' ? solveVRP(e.data.input as SolveInput) : buildIsochrones(e.data.input as IsoRequest);
    (self as unknown as Worker).postMessage({ id, ok: true, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: String(err) });
  }
};
