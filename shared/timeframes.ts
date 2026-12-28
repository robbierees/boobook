import type { Candle, Tf } from './types';

export const TF_SECONDS: Record<Tf, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  D: 86400,
  W: 604800,
};

/**
 * Trading-day anchor used when WE build candles (mock feed and replay partial bars).
 * Index CFDs roll at 22:00 UTC, so 4h/D/W bars are aligned to that.
 * In ctrader mode closed candles always come from the broker, so its own alignment is used as-is.
 */
export const DAY_ANCHOR = 22 * 3600;
// 1970-01-04 was a Sunday. Weeks start Sunday 22:00 UTC.
const WEEK_ANCHOR = 3 * 86400 + DAY_ANCHOR;

export function bucketStart(time: number, tf: Tf): number {
  const s = TF_SECONDS[tf];
  if (tf === '1m' || tf === '5m' || tf === '15m' || tf === '1h') return Math.floor(time / s) * s;
  const anchor = tf === 'W' ? WEEK_ANCHOR : DAY_ANCHOR;
  return Math.floor((time - anchor) / s) * s + anchor;
}

/** Combine smaller candles (sorted by time) into `tf` candles. */
export function aggregate(candles: Candle[], tf: Tf): Candle[] {
  const out: Candle[] = [];
  let cur: Candle | null = null;
  for (const c of candles) {
    const b = bucketStart(c.time, tf);
    if (!cur || cur.time !== b) {
      cur = { time: b, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume };
      out.push(cur);
    } else {
      if (c.high > cur.high) cur.high = c.high;
      if (c.low < cur.low) cur.low = c.low;
      cur.close = c.close;
      cur.volume += c.volume;
    }
  }
  return out;
}

/** Builds live candles from individual prices (ticks). Used for the mock feed's live bar. */
export class CandleBuilder {
  current: Candle | null = null;
  constructor(public tf: Tf) {}
  /** Returns { bar, closed } where `closed` is the previous bar if this tick started a new one. */
  onTick(time: number, price: number): { bar: Candle; closed: Candle | null } {
    const b = bucketStart(time, this.tf);
    let closed: Candle | null = null;
    if (!this.current || b > this.current.time) {
      closed = this.current;
      this.current = { time: b, open: price, high: price, low: price, close: price, volume: 1 };
    } else if (b === this.current.time) {
      const c = this.current;
      if (price > c.high) c.high = price;
      if (price < c.low) c.low = price;
      c.close = price;
      c.volume += 1;
    } // ticks older than the current bar are ignored
    return { bar: this.current, closed };
  }
}

/**
 * Merge freshly fetched candles into an existing sorted list (used after a reconnect to fill the gap).
 * Newer data wins on the same timestamp. Result is sorted with unique times.
 */
export function mergeCandles(existing: Candle[], incoming: Candle[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of existing) map.set(c.time, c);
  for (const c of incoming) map.set(c.time, c);
  return [...map.values()].sort((a, b) => a.time - b.time);
}

/** Only candles that have fully finished at `now` (Unix seconds). */
export function closedOnly(candles: Candle[], tf: Tf, now: number): Candle[] {
  const s = TF_SECONDS[tf];
  let n = candles.length;
  while (n > 0 && candles[n - 1].time + s > now) n--;
  return n === candles.length ? candles : candles.slice(0, n);
}

/** Heikin Ashi: smoothed candles built from the real ones. For looking at only; real prices are never changed. */
export function heikinAshi(candles: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i], prev = out[i - 1];
    const close = (c.open + c.high + c.low + c.close) / 4;
    const open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    out.push({ time: c.time, open, close, high: Math.max(c.high, open, close), low: Math.min(c.low, open, close), volume: c.volume });
  }
  return out;
}

/**
 * History from the broker can stop at the last finished candle. If we already hold the candle that is forming right now
 * (it arrives with live prices), put it on the end so charts and indicators have today's candle from the first moment.
 * Never adds anything at or after `to`, and never anything older than what the history already ends with.
 */
export function withLiveBar(bars: Candle[], live: Candle | undefined, to: number, count: number): Candle[] {
  if (!live || !bars.length || live.time >= to) return bars;
  const last = bars[bars.length - 1];
  if (live.time < last.time) return bars;
  return (live.time === last.time ? [...bars.slice(0, -1), live] : [...bars, live]).slice(-count);
}
