// The numbers the "take it when / leave it when" cards ask about, measured at a strategy's signal from finished candles. No opinion, only measurements.
import { adx } from './indicators/plugins/adx';
import { atr, ema, sma } from './indicators/math';
import type { Candle } from './types';

export interface SignalFacts {
  /** trend strength; under 20 is weak, over 25 is a trend */ adx: number | null; adxRising: boolean | null;
  /** is price on the trade's side of the 50 average */ with50: boolean | null;
  /** and of the 200 average, and which way that one leans for this trade */ with200: boolean | null; lean200: 'with' | 'against' | 'flat' | null;
  /** the signal candle's height next to an average candle */ candle: number | null;
  /** how far the stop is, next to an average day */ stopOfDay: number | null;
}
const r = (x: number, d = 2) => (Number.isFinite(x) ? Number(x.toFixed(d)) : null);
export interface FactBase { adx: number[]; e50: number[]; s200: number[]; atr: number[] }
/** Worked out once per chart, then read at each signal. */
export function factBase(c: Candle[]): FactBase { const v = c.map((k) => k.close); return { adx: adx(c, 14).adx, e50: ema(v, 50), s200: sma(v, 200), atr: atr(c, 14) }; }
export function signalFacts(c: Candle[], b: FactBase, at: { index: number; long: boolean; entry: number; stop: number }, days?: Candle[]): SignalFacts {
  const i = at.index, p = c[i].close, A = b.atr[i], side = (line: number) => (Number.isFinite(line) ? (at.long ? p > line : p < line) : null);
  const move = b.s200[i] - b.s200[i - 20], done = (days || []).filter((d) => d.time < c[i].time), D = done.length > 20 ? atr(done, 14)[done.length - 1] : NaN;
  return {
    adx: r(b.adx[i], 0), adxRising: Number.isFinite(b.adx[i]) && Number.isFinite(b.adx[i - 3]) ? b.adx[i] > b.adx[i - 3] : null,
    with50: side(b.e50[i]), with200: side(b.s200[i]),
    lean200: Number.isFinite(move) && A > 0 ? (Math.abs(move) < 0.5 * A ? 'flat' : move > 0 === at.long ? 'with' : 'against') : null,
    candle: r((c[i].high - c[i].low) / A, 1), stopOfDay: r(Math.abs(at.entry - at.stop) / D),
  };
}
/** The same numbers in words, for the screen and the AI. */
export function factWords(f: SignalFacts): string[] {
  const out: string[] = [];
  if (f.adx !== null) out.push(`Trend strength (ADX) ${f.adx}${f.adxRising === null ? '' : f.adxRising ? ', rising' : ', falling'}: ${f.adx < 20 ? 'weak, likely a range' : f.adx < 25 ? 'in between' : 'a trend'}`);
  if (f.with50 !== null) out.push(`${f.with50 ? 'With' : 'Against'} the 50 average`);
  if (f.with200 !== null) out.push(`${f.with200 ? 'With' : 'Against'} the 200 average${f.lean200 === 'flat' ? ', which is flat' : f.lean200 === 'with' ? ', which leans this way' : f.lean200 === 'against' ? ', which leans the other way' : ''}`);
  if (f.candle !== null) out.push(`Signal candle ${f.candle} times an average one`);
  if (f.stopOfDay !== null) out.push(`Stop is ${Math.round(f.stopOfDay * 100)}% of an average day away`);
  return out;
}
