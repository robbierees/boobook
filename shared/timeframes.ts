import type { Candle, Tf } from './types';

/**
 * Only the finished candles of a higher timeframe. Its list sometimes ends with the candle still forming and sometimes
 * does not, so the last one is dropped only when it could still change: when it runs past the start of the chart's own
 * latest candle. (Dropping it every time made new lines turn up a whole candle late.) Goes by the chart, not the clock, so replay is safe.
 */
export function finished<T extends { time: number }>(higher: T[], tf: Tf, chart: { time: number }[]): T[] {
  const last = higher[higher.length - 1], now = chart[chart.length - 1];
  return last && now && last.time + TF_SECONDS[tf] <= now.time ? higher : higher.slice(0, -1);
}

export const TF_SECONDS: Record<Tf, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '4h': 14400,
  D: 86400,
  W: 604800,
  M: 31 * 86400, // the longest a month can be. For when a month's candle really ends, use barEnd().
};

/**
 * Trading-day anchor used when WE build candles (mock feed and replay partial bars).
 * Index CFDs roll at 22:00 UTC, so 4h/D/W bars are aligned to that.
 * In ctrader mode closed candles always come from the broker, so its own alignment is used as-is.
 */
export const DAY_ANCHOR = 22 * 3600;
// 1970-01-04 was a Sunday. Weeks start Sunday 22:00 UTC.
const WEEK_ANCHOR = 3 * 86400 + DAY_ANCHOR;

/** US daylight saving: second Sunday of March to first Sunday of November, both at 2am New York time. */
function usSummer(time: number): boolean {
  const y = new Date(time * 1000).getUTCFullYear();
  const sunday = (month: number, nth: number) => { const first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return Date.UTC(y, month, 1 + ((7 - first) % 7) + (nth - 1) * 7) / 1000; };
  return time >= sunday(2, 2) + 7 * 3600 && time < sunday(10, 1) + 6 * 3600;
}
/** Seconds from the start of a trading day (5pm New York) to midnight UTC: 2 hours in the US winter, 3 in its summer. */
const rollShift = (time: number) => (usSummer(time) ? 3 : 2) * 3600;
/** Which trading day a candle belongs to. The day turns at 5pm New York, summer and winter. */
export const tradingDay = (time: number) => Math.floor((time + rollShift(time)) / 86400);
const monthStart = (y: number, m: number) => { const t = Date.UTC(y, m, 1) / 1000; return t - rollShift(t - 7200); };

/** When a candle that starts at `time` is finished. Months differ in length, so they are worked out from the calendar; never early. */
export function barEnd(time: number, tf: Tf): number {
  if (tf !== 'M') return time + TF_SECONDS[tf];
  const d = new Date((time + 43200) * 1000), y = d.getUTCFullYear(), m = d.getUTCMonth(); // a month's candle can start a few hours before midnight UTC on the 1st
  const off = Math.min(0, Math.max(-7200, time - Date.UTC(y, m, 1) / 1000));
  return Date.UTC(y, m + 1, 1) / 1000 + off;
}

export function bucketStart(time: number, tf: Tf): number {
  const s = TF_SECONDS[tf];
  if (tf === '2h') { const a = -rollShift(time); return Math.floor((time - a) / s) * s + a; } // lined up with the trading day, as the broker's 4-hour candles are
  if (tf === 'M') { const d = new Date((time + rollShift(time)) * 1000); return monthStart(d.getUTCFullYear(), d.getUTCMonth()); }
  if (tf === '1m' || tf === '5m' || tf === '15m' || tf === '30m' || tf === '1h') return Math.floor(time / s) * s;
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
  let n = candles.length;
  while (n > 0 && barEnd(candles[n - 1].time, tf) > now) n--;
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
