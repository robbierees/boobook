// The bridge to the trading-signals library (github.com/bennycode/trading-signals, MIT licence, (c) Benny Neugebauer).
// Any indicator from that library becomes a Boobook add-on in one line: see the ts-*.ts files in ./plugins.
// The library does the maths (it is tested upstream); this file only feeds it candles and turns its answers into lines.
import type { IndicatorPlugin, LineOut, ParamDef } from './api';
import type { Candle } from '../types';

type Num = Record<string, number>;
interface Lib { inputShape: string; add(input: never): unknown }

export interface SignalDef {
  id: string;
  name: string;
  group: 'Trend' | 'Momentum' | 'Volatility' | 'Volume';
  about: string;
  pane: 'main' | 'sub';
  /** Number settings: [key, label, default, min, max]. */
  nums?: [string, string, number, number, number][];
  make: (p: Num) => unknown;
  /** Readable names for the library's result fields (a result with several values gives several lines). */
  titles?: Record<string, string>;
  guides?: number[];
}

/** One of the library's lines with its signal line: an average (`avg`) of the line itself. */
export function withSignal(main: unknown, avg: unknown) {
  const m = main as Lib, a = avg as { add(x: number): number | null; isStable: boolean };
  return { inputShape: m.inputShape, add(x: unknown) { const line = m.add(x as never); if (typeof line !== 'number') return null; const signal = a.add(line); return signal !== null && a.isStable ? { line, signal } : { line }; } };
}

const COLOURS = ['#4fc3f7', '#ffb74d', '#ce93d8', '#80cbc4'];

export function signalPlugin(d: SignalDef): IndicatorPlugin {
  const params: ParamDef[] = [
    ...(d.nums || []).map(([key, label, def, min, max]) => ({ key, label, type: 'number' as const, default: def, min, max })),
    { key: 'color', label: 'Colour', type: 'color', default: COLOURS[0] },
  ];
  return {
    id: d.id, name: d.name, group: d.group, about: d.about, params,
    compute: ({ candles, params: p }) => {
      const n: Num = {};
      for (const [key, , def, min, max] of d.nums || []) { const v = Number(p[key]); n[key] = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def; }
      let ind: Lib;
      try { ind = d.make(n) as Lib; } catch { return {}; } // settings the library refuses: draw nothing
      const series: Record<string, { time: number; value: number }[]> = {};
      const put = (k: string, time: number, value: unknown) => { if (typeof value === 'number' && Number.isFinite(value)) (series[k] ||= []).push({ time, value }); };
      for (const c of candles as Candle[]) {
        let r: unknown = null;
        try { r = ind.add((ind.inputShape === 'price' ? c.close : ind.inputShape === 'volume' ? c.volume : c) as never); } catch { r = null; } // not enough candles yet
        if (typeof r === 'number') put('value', c.time, r);
        else if (r && typeof r === 'object') for (const [k, v] of Object.entries(r)) put(k, c.time, v);
      }
      const keys = Object.keys(series);
      const lines: LineOut[] = keys.map((k, i) => ({
        name: `${d.name} ${k}`, title: keys.length === 1 ? d.name : `${d.name} ${d.titles?.[k] || k}`,
        color: i === 0 ? String(p.color || COLOURS[0]) : COLOURS[i % COLOURS.length], pane: d.pane, points: series[k],
      }));
      return { lines, guides: d.pane === 'sub' ? d.guides : undefined };
    },
  };
}
