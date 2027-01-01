// Is the stored history right? The broker's own daily candles are made apart from its 15-minute ones, so adding the
// 15-minute candles up and comparing the two finds holes and wrong prices. The number of trades must add up too, which
// shows even one missing candle in the quiet middle of a day. In its older years the broker's two trade counts differ by about
// 0.15% on days with every candle there and every price right, so each day is judged by how exact the counts were on the days around it. A day that does not add up is left out of every count.
import type { Candle } from './types';

const DAY = 86400, STEP = 900;
export interface Audit {
  /** first and last day that passed */ from: number; to: number; candles: number;
  /** days compared, and days that did not add up */ days: number; bad: number[];
  /** candles that cannot be real: a high under the low, a price of zero, one out of order */ broken: number;
  /** days inside the 15-minute history with no 15-minute candles at all */ empty: number;
  /** good enough to count from: at least 95 days in 100 add up */ ok: boolean;
  version: number;
}
export const AUDIT_VERSION = 2;
/** Good enough to count from when only the days since a date are used: the same 95 in 100, judged on those days alone. */
export const goodSince = (a: Audit, since: number): boolean => { const days = ((a.to - Math.max(since, a.from)) / DAY) * (5 / 7); return days >= 60 && a.bad.filter((t) => t >= since).length <= days * 0.05 && a.broken <= a.candles * 0.0001; };
export const sound = (c: Candle) => c.low > 0 && c.high >= c.low && c.open >= c.low && c.open <= c.high && c.close >= c.low && c.close <= c.high && [c.open, c.high, c.low, c.close].every(Number.isFinite);

/** Give it the daily candles, then the 15-minute ones in order, a piece at a time. */
export function auditDays(daily: Candle[]) {
  const made = new Map<number, Candle>(); let i = 0, last = 0, broken = daily.filter((c) => !sound(c)).length, candles = 0, first = 0;
  return {
    add(bars: Candle[]) {
      for (const c of bars) {
        candles++; if (!sound(c) || c.time <= last || c.time % STEP) { broken++; if (c.time <= last) continue; } last = c.time; first ||= c.time;
        while (i + 1 < daily.length && daily[i + 1].time <= c.time) i++;
        const d = daily[i]; if (!d || c.time < d.time || c.time >= d.time + DAY + (daily[i + 1] ? 3600 : 0)) continue; // a day is 25 hours long when the clocks go back, and the newest one may have the next day's first candles after it
        const m = made.get(d.time); if (!m) made.set(d.time, { ...c, time: d.time }); else { m.high = Math.max(m.high, c.high); m.low = Math.min(m.low, c.low); m.close = c.close; m.volume += c.volume; }
      }
    },
    done(): Audit {
      const inside = daily.filter((d) => first && d.time >= first && d.time + DAY <= last + STEP), bad: number[] = []; let empty = 0;
      const off = inside.map((d) => (d.volume > 0 ? Math.abs((made.get(d.time)?.volume ?? 0) / d.volume - 1) : 0)), exact = (k: number) => { const near = off.slice(Math.max(0, k - 10), k + 11).sort((a, b) => a - b); return near[near.length >> 1] < 0.0002; };
      for (const [k, d] of inside.entries()) {
        const m = made.get(d.time), give = Math.max((d.high - d.low) * 0.02, d.close * 1e-5); // a rounding of the last digit is not a fault
        if (!m) { empty++; bad.push(d.time); } else if (off[k] > (exact(k) ? 0.001 : 0.02) || [m.open - d.open, m.high - d.high, m.low - d.low, m.close - d.close].some((x) => Math.abs(x) > give)) bad.push(d.time);
      }
      const good = inside.filter((d) => !bad.includes(d.time));
      return { from: good[0]?.time ?? 0, to: good[good.length - 1]?.time ?? 0, candles, days: inside.length, bad, broken, empty, ok: inside.length >= 60 && bad.length <= inside.length * 0.05 && broken <= candles * 0.0001, version: AUDIT_VERSION };
    },
  };
}
