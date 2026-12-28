// Market scan helpers. Plain arithmetic on CLOSED candles, no AI, nothing later than the last candle given.
import type { Candle, Tf } from '../types';
import { TF_SECONDS } from '../timeframes';
import { atr as atrCalc, ema } from '../indicators/math';
import { analyse, findSwings, DEFAULT_ENGINE } from './index';
import { localDate, sessionsBetween } from '../sessions';

export type Trend = 'up' | 'down' | 'flat';
/** Trend by the 20 and 50 EMAs: up = price above the 50 and the 20 above the 50; down = the mirror; otherwise flat. */
export function trendOf(c: Candle[]): Trend {
  if (c.length < 55) return 'flat';
  const closes = c.map((x) => x.close), e20 = ema(closes, 20), e50 = ema(closes, 50), i = c.length - 1;
  if (closes[i] > e50[i] && e20[i] > e50[i]) return 'up';
  if (closes[i] < e50[i] && e20[i] < e50[i]) return 'down';
  return 'flat';
}

export interface ScanEvent { tf: Tf; kind: string; direction: 'up' | 'down' | 'neutral'; text: string; time: number; price: number }
/** Things that happened within the last `recent` closed candles. */
export function recentEvents(c: Candle[], tf: Tf, recent = 3): ScanEvent[] {
  if (c.length < 60) return [];
  const s = TF_SECONDS[tf], last = c.length - 1, since = c[last].time + s - recent * s;
  const a = analyse(c, tf, DEFAULT_ENGINE), out: ScanEvent[] = [], A = a.atr;
  const NAMES: Record<string, string> = { breakout: 'Breakout', retest: 'Retest of a broken level', fvg: 'New fair value gap', 'order-block': 'New order block', 'double-top': 'Double top confirmed', 'double-bottom': 'Double bottom confirmed', 'head-shoulders': 'Head and shoulders', 'inverse-head-shoulders': 'Inverse head and shoulders', triangle: 'Triangle', wedge: 'Wedge', flag: 'Flag' };
  for (const m of a.measures) {
    if (m.type === 'trendline' && m.anchors.length >= 2 && Number.isFinite(A)) {
      const [p, q] = m.anchors, at = p.price + ((q.price - p.price) / (q.time - p.time)) * (c[last].time - p.time);
      if (c[last].low - 0.15 * A <= at && c[last].high + 0.15 * A >= at) out.push({ tf, kind: 'trendline-touch', direction: m.direction === 'up' ? 'up' : 'down', text: `Touched a ${q.price >= p.price ? 'rising' : 'falling'} trend line (${m.touches} touches)`, time: c[last].time, price: at });
      continue;
    }
    if (!NAMES[m.type] || m.confirmedAt <= since) continue;
    out.push({ tf, kind: m.type, direction: m.direction === 'up' ? 'up' : m.direction === 'down' ? 'down' : 'neutral', text: `${NAMES[m.type]}${m.subtype ? ` (${m.subtype})` : ''}`, time: m.confirmedAt - s, price: m.level });
  }
  // liquidity sweep and break of structure on the latest candles, against swings already confirmed before them
  const swings = findSwings(c, tf, 3);
  for (let i = Math.max(1, last - recent + 1); i <= last; i++) {
    let hi, lo; for (const w of swings) { if (w.confirmedIndex >= i) continue; if (w.kind === 'high' && (!hi || w.index > hi.index)) hi = w; if (w.kind === 'low' && (!lo || w.index > lo.index)) lo = w; }
    if (lo && c[i].low < lo.price && c[i].close > lo.price && c[i - 1].low >= lo.price) out.push({ tf, kind: 'sweep', direction: 'up', text: 'Swept a swing low and closed back above', time: c[i].time, price: lo.price });
    if (hi && c[i].high > hi.price && c[i].close < hi.price && c[i - 1].high <= hi.price) out.push({ tf, kind: 'sweep', direction: 'down', text: 'Swept a swing high and closed back below', time: c[i].time, price: hi.price });
    if (hi && c[i].close > hi.price && c[i - 1].close <= hi.price) out.push({ tf, kind: 'break', direction: 'up', text: 'Closed above the last swing high', time: c[i].time, price: hi.price });
    if (lo && c[i].close < lo.price && c[i - 1].close >= lo.price) out.push({ tf, kind: 'break', direction: 'down', text: 'Closed below the last swing low', time: c[i].time, price: lo.price });
  }
  return out.sort((x, y) => y.time - x.time);
}

/** How closely two markets' candle-to-candle changes move together: +1 together, 0 unrelated, -1 opposite. Null if too little overlap. */
export function correlation(a: Candle[], b: Candle[], bars = 60): number | null {
  const mb = new Map(b.map((x) => [x.time, x.close]));
  const pairs: [number, number][] = [];
  for (const x of a) { const y = mb.get(x.time); if (y !== undefined) pairs.push([x.close, y]); }
  const p = pairs.slice(-(bars + 1));
  if (p.length < 20) return null;
  const ra: number[] = [], rb: number[] = [];
  for (let i = 1; i < p.length; i++) { ra.push(p[i][0] / p[i - 1][0] - 1); rb.push(p[i][1] / p[i - 1][1] - 1); }
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length, ma = mean(ra), mbb = mean(rb);
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < ra.length; i++) { sab += (ra[i] - ma) * (rb[i] - mbb); saa += (ra[i] - ma) ** 2; sbb += (rb[i] - mbb) ** 2; }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : null;
}
/** The latest candle's change, in average-candle sizes (ATRs), so different markets compare fairly. */
export function lastMoveAtr(c: Candle[]): number | null {
  if (c.length < 20) return null;
  const A = atrCalc(c, 14), i = c.length - 1;
  return Number.isFinite(A[i]) && A[i] > 0 ? (c[i].close - c[i - 1].close) / A[i] : null;
}

export interface TimeStats {
  days: number;
  byHour: { hour: number; avgRange: number; highPct: number; lowPct: number; n: number }[]; // hour in the display time zone
  byWeekday: { day: string; avgRange: number; upPct: number; n: number }[];
  firstHour: { sessions: number; upOnlyPct: number; downOnlyPct: number; bothPct: number; neitherPct: number; firstBreakHeldPct: number } | null;
}
/** When does this market move? From 1-hour candles (hours shown in `tz`), daily candles, and the cash session's first hour. */
export function timeStats(h1: Candle[], daily: Candle[], tz: string, sess: { tz: string; open: string; close: string }): TimeStats | null {
  if (h1.length < 200) return null;
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, sum: 0, n: 0, hi: 0, lo: 0 }));
  const days = new Map<string, Candle[]>();
  for (const c of h1) {
    const d = localDate(tz, c.time), key = `${d.y}-${d.m}-${d.d}`;
    (days.get(key) ?? days.set(key, []).get(key)!).push(c);
    const hr = hourIn(tz, c.time);
    hours[hr].sum += c.high - c.low; hours[hr].n++;
  }
  let full = 0;
  for (const list of days.values()) {
    if (list.length < 12) continue; full++;
    let hi = list[0], lo = list[0];
    for (const c of list) { if (c.high > hi.high) hi = c; if (c.low < lo.low) lo = c; }
    hours[hourIn(tz, hi.time)].hi++; hours[hourIn(tz, lo.time)].lo++;
  }
  const byHour = hours.map((x) => ({ hour: x.hour, avgRange: x.n ? x.sum / x.n : 0, highPct: full ? Math.round((x.hi / full) * 100) : 0, lowPct: full ? Math.round((x.lo / full) * 100) : 0, n: x.n }));
  const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const wd = NAMES.map((day) => ({ day, sum: 0, up: 0, n: 0 }));
  for (const c of daily) { const w = wd[new Date((c.time + 43200) * 1000).getUTCDay()]; w.sum += c.high - c.low; w.n++; if (c.close > c.open) w.up++; }
  const byWeekday = wd.filter((w) => w.n >= 5).map((w) => ({ day: w.day, avgRange: w.sum / w.n, upPct: Math.round((w.up / w.n) * 100), n: w.n }));
  // first hour of the cash session, then the rest of that session
  let n = 0, up = 0, down = 0, both = 0, neither = 0, held = 0, broke = 0;
  for (const s of sessionsBetween(h1[0].time, h1[h1.length - 1].time, sess.tz, sess.open, sess.close)) {
    const first = h1.filter((c) => c.time >= s.open && c.time < s.open + 3600), rest = h1.filter((c) => c.time >= s.open + 3600 && c.time < s.close);
    if (!first.length || rest.length < 3) continue;
    const fh = Math.max(...first.map((c) => c.high)), fl = Math.min(...first.map((c) => c.low));
    let firstBreak: 'up' | 'down' | null = null, u = false, d = false;
    for (const c of rest) { if (c.high > fh) { u = true; firstBreak ??= 'up'; } if (c.low < fl) { d = true; firstBreak ??= c.high > fh ? firstBreak : 'down'; } }
    n++; if (u && d) both++; else if (u) up++; else if (d) down++; else neither++;
    if (firstBreak) { broke++; const end = rest[rest.length - 1].close; if (firstBreak === 'up' ? end > fh : end < fl) held++; }
  }
  const pct = (x: number, of: number) => (of ? Math.round((x / of) * 100) : 0);
  return { days: full, byHour, byWeekday, firstHour: n >= 5 ? { sessions: n, upOnlyPct: pct(up, n), downOnlyPct: pct(down, n), bothPct: pct(both, n), neitherPct: pct(neither, n), firstBreakHeldPct: pct(held, broke) } : null };
}
function offsetOf(tz: string, t: number): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t * 1000));
  const local = Number(p.find((x) => x.type === 'hour')!.value) * 3600 + Number(p.find((x) => x.type === 'minute')!.value) * 60, utc = ((t % 86400) + 86400) % 86400;
  let off = local - utc; if (off > 50400) off -= 86400; if (off < -43200) off += 86400; return off;
}
export function hourIn(tz: string, t: number): number { return Math.floor(((((t + offsetOf(tz, t)) % 86400) + 86400) % 86400) / 3600); }
