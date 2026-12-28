import type { Candle, Tf } from '../types';
import { TF_SECONDS } from '../timeframes';

/** Exponential moving average. Output has the same length as input; first period-1 values are NaN. */
export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period < 1 || values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's Average True Range. */
export function atr(c: Candle[], period: number): number[] {
  const out = new Array<number>(c.length).fill(NaN);
  if (c.length <= period) return out;
  let sum = 0;
  let prev = NaN;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
    if (i <= period) {
      sum += tr;
      if (i === period) { prev = sum / period; out[i] = prev; }
    } else {
      prev = (prev * (period - 1) + tr) / period;
      out[i] = prev;
    }
  }
  return out;
}

/** Wilder's RSI on closes. */
export function rsi(closes: number[], period: number): number[] {
  const out = new Array<number>(closes.length).fill(NaN);
  if (closes.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

/**
 * Put values calculated on another timeframe onto the chart's bars WITHOUT repainting:
 * a chart bar only ever shows the value of the latest source bar that had fully closed by the
 * chart bar's own close. The still-forming chart bar shows the newest source value.
 */
export function mapToChart(
  chart: Candle[], chartTf: Tf, src: Candle[], srcTf: Tf, srcValues: number[],
): { time: number; value: number }[] {
  const out: { time: number; value: number }[] = [];
  const cs = TF_SECONDS[chartTf], ss = TF_SECONDS[srcTf];
  let j = -1;
  for (let i = 0; i < chart.length; i++) {
    const end = chart[i].time + cs;
    while (j + 1 < src.length && src[j + 1].time + ss <= end) j++;
    let v = j >= 0 ? srcValues[j] : NaN;
    if (i === chart.length - 1 && src.length && src[src.length - 1].time < end) {
      const lv = srcValues[src.length - 1];
      if (Number.isFinite(lv)) v = lv; // live value on the forming bar only
    }
    if (Number.isFinite(v)) out.push({ time: chart[i].time, value: v });
  }
  return out;
}

// ---- helpers shared by the add-on indicators. Every value at index i uses candles 0..i only.
/** Simple moving average; NaN until `period` values exist (and for any window holding a NaN). */
export function sma(values: number[], period: number): number[] {
  const out = values.map(() => NaN);
  for (let i = period - 1; i < values.length; i++) { let s = 0; for (let j = i - period + 1; j <= i; j++) s += values[j]; out[i] = s / period; }
  return out;
}
/** Weighted moving average (newest value weighs most). */
export function wma(values: number[], period: number): number[] {
  const out = values.map(() => NaN), den = (period * (period + 1)) / 2;
  for (let i = period - 1; i < values.length; i++) { let s = 0; for (let k = 0; k < period; k++) s += values[i - k] * (period - k); out[i] = s / den; }
  return out;
}
/** Highest value of the last `period` entries. */
export function highest(values: number[], period: number): number[] {
  const out = values.map(() => NaN);
  for (let i = period - 1; i < values.length; i++) { let m = -Infinity; for (let j = i - period + 1; j <= i; j++) m = Math.max(m, values[j]); out[i] = m; }
  return out;
}
/** Lowest value of the last `period` entries. */
export function lowest(values: number[], period: number): number[] {
  const out = values.map(() => NaN);
  for (let i = period - 1; i < values.length; i++) { let m = Infinity; for (let j = i - period + 1; j <= i; j++) m = Math.min(m, values[j]); out[i] = m; }
  return out;
}
/** Pairs values with candle times, dropping the ones that are not numbers yet. */
export function toPoints(c: Candle[], v: number[]): { time: number; value: number }[] {
  const out: { time: number; value: number }[] = [];
  for (let i = 0; i < c.length; i++) if (Number.isFinite(v[i])) out.push({ time: c[i].time, value: v[i] });
  return out;
}
