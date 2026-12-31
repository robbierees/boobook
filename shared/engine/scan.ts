// Market scan helpers. Plain arithmetic on CLOSED candles, no AI, nothing later than the last candle given.
import type { Candle, Tf } from '../types';
import { TF_SECONDS } from '../timeframes';
import { atr as atrCalc, ema } from '../indicators/math';
import { analyse, findSwings, DEFAULT_ENGINE } from './index';
import { localDate } from '../sessions';
import { openWords, opensOf } from '../opens';
import { marksOf, type EventFacts } from '../events';

export type Trend = 'up' | 'down' | 'flat';
/** Trend by the 20 and 50 EMAs: up = price above the 50 and the 20 above the 50; down = the mirror; otherwise flat. */
export function trendOf(c: Candle[]): Trend {
  if (c.length < 55) return 'flat';
  const closes = c.map((x) => x.close), e20 = ema(closes, 20), e50 = ema(closes, 50), i = c.length - 1;
  if (closes[i] > e50[i] && e20[i] > e50[i]) return 'up';
  if (closes[i] < e50[i] && e20[i] < e50[i]) return 'down';
  return 'flat';
}

export type ScanEvent = EventFacts;
const SHAPE: Record<string, string> = { 'double-top': 'Double top', 'double-bottom': 'Double bottom', 'head-shoulders': 'Head and shoulders', 'inverse-head-shoulders': 'Inverse head and shoulders', triangle: 'Triangle', wedge: 'Wedge', flag: 'Flag' };
/**
 * The first close out of a chart pattern: outside a triangle, wedge or flag, through a neckline, past the middle point of a double
 * top or bottom. The pattern is measured on the candles BEFORE the one that breaks it, so nothing is fitted afterwards.
 */
export function patternBreaks(c: Candle[], tf: Tf, recent = 3): ScanEvent[] {
  const out: ScanEvent[] = [], last = c.length - 1, seen = new Set<string>();
  for (let i = Math.max(60, last - recent + 1); i <= last; i++) {
    const a = analyse(c.slice(0, i), tf, DEFAULT_ENGINE), pad = 0.25 * a.atr;
    for (const m of a.measures) {
      if (!SHAPE[m.type] || seen.has(m.id)) continue;
      const A = m.anchors.map((x) => ({ i: c.findIndex((k) => k.time === x.time), p: x.price })), from = Math.max(...A.map((x) => x.i));
      const line = (p: { i: number; p: number }, q: { i: number; p: number }) => (k: number) => p.p + ((q.p - p.p) / (q.i - p.i)) * (k - p.i);
      const flat = (v: number) => () => v;
      const edges: { dir: 'up' | 'down'; at: (k: number) => number; wrong: number }[] = [];
      if (m.type === 'triangle' || m.type === 'wedge') {
        const hi = line(A[0], A[1]), lo = line(A[2], A[3]), start = Math.min(A[0].i, A[2].i), wide = hi(i) - lo(i);
        if (wide < a.atr || wide < 0.25 * (hi(start) - lo(start))) continue; // the lines have all but met: there is no pattern left to break
        if (m.type === 'triangle' || m.direction === 'up') edges.push({ dir: 'up', at: hi, wrong: lo(i) - pad });
        if (m.type === 'triangle' || m.direction === 'down') edges.push({ dir: 'down', at: lo, wrong: hi(i) + pad });
      } else if (m.direction !== 'neutral') edges.push({ dir: m.direction, wrong: m.invalidation, at: m.type === 'flag' ? flat(A[1].p) : m.type.includes('shoulders') ? line(A[1], A[3]) : flat(A[1].p) });
      for (const e of edges) {
        const past = (k: number) => (e.dir === 'up' ? c[k].close > e.at(k) + pad : c[k].close < e.at(k) - pad);
        if (!past(i)) continue;
        const at = c[i].close; // no room: it closed into, or right under, another tested level
        if (a.measures.some((z) => z.type === 'zone' && z.touches >= 2 && (e.dir === 'up' ? z.top! > at && z.bottom! < at + a.atr && z.bottom! > e.at(i) : z.bottom! < at && z.top! > at - a.atr && z.top! < e.at(i)))) continue;
        let earlier = false; for (let k = from + 1; k < i; k++) if (past(k)) { earlier = true; break; }
        if (earlier) continue;
        seen.add(m.id);
        out.push({ tf, kind: 'pattern-break', direction: e.dir, text: `${SHAPE[m.type]} ${e.dir === 'up' ? 'breakout' : 'breakdown'}`, time: c[i].time, price: e.at(i), close: c[i].close, touches: m.touches, wrong: e.wrong, why: m.reasons.slice(0, 2).join('. '), marks: marksOf(m, c[i], c[last].time) });
      }
    }
  }
  return out;
}

/** Things that happened within the last `recent` closed candles. */
export function recentEvents(c: Candle[], tf: Tf, recent = 3): ScanEvent[] {
  if (c.length < 60) return [];
  const s = TF_SECONDS[tf], last = c.length - 1, since = c[last].time + s - recent * s;
  const a = analyse(c, tf, DEFAULT_ENGINE), out: ScanEvent[] = [], A = a.atr;
  const NAMES: Record<string, string> = { breakout: 'Breakout', retest: 'Retest of a broken level', fvg: 'New fair value gap', 'order-block': 'New order block', 'double-top': 'Double top forming', 'double-bottom': 'Double bottom forming', 'head-shoulders': 'Head and shoulders forming', 'inverse-head-shoulders': 'Inverse head and shoulders forming', triangle: 'Triangle forming', wedge: 'Wedge forming', flag: 'Flag forming' };
  for (const m of a.measures) {
    if (m.type === 'trendline' && m.anchors.length >= 2 && Number.isFinite(A)) {
      const [p, q] = m.anchors, at = p.price + ((q.price - p.price) / (q.time - p.time)) * (c[last].time - p.time);
      if (c[last].low - 0.15 * A <= at && c[last].high + 0.15 * A >= at) out.push({ tf, kind: 'trendline-touch', direction: m.direction === 'up' ? 'up' : 'down', text: `Touched a ${q.price >= p.price ? 'rising' : 'falling'} trend line (${m.touches} touches)`, time: c[last].time, price: at, close: c[last].close, touches: m.touches, wrong: m.invalidation, marks: marksOf(m, c[last], c[last].time) });
      continue;
    }
    if (!NAMES[m.type] || m.confirmedAt <= since) continue;
    const at = c.find((x) => x.time === m.confirmedAt - s) ?? c[last];
    out.push({ tf, kind: m.type, direction: m.direction === 'up' ? 'up' : m.direction === 'down' ? 'down' : 'neutral', text: `${NAMES[m.type]}${m.subtype ? ` (${m.subtype})` : ''}`, time: m.confirmedAt - s, price: m.level, close: at.close, top: m.top, bottom: m.bottom, touches: m.touches, wrong: m.invalidation, why: m.reasons.join('. '), marks: marksOf(m, at, c[last].time) });
  }
  out.push(...patternBreaks(c, tf, recent));
  // liquidity sweep and break of structure on the latest candles, against swings already confirmed before them
  const swings = findSwings(c, tf, 3);
  const line = (w: { time: number; price: number; kind: string }, i: number) => [{ type: 'trend' as const, points: [{ time: w.time, price: w.price }, { time: c[i].time, price: w.price }], label: `Swing ${w.kind}`, color: '#ffd166' }];
  for (let i = Math.max(1, last - recent + 1); i <= last; i++) {
    let hi, lo; for (const w of swings) { if (w.confirmedIndex >= i) continue; if (w.kind === 'high' && (!hi || w.index > hi.index)) hi = w; if (w.kind === 'low' && (!lo || w.index > lo.index)) lo = w; }
    if (lo && c[i].low < lo.price && c[i].close > lo.price && c[i - 1].low >= lo.price) out.push({ tf, kind: 'sweep', direction: 'up', text: 'Swept a swing low and closed back above', time: c[i].time, price: lo.price, close: c[i].close, marks: line(lo, i) });
    if (hi && c[i].high > hi.price && c[i].close < hi.price && c[i - 1].high <= hi.price) out.push({ tf, kind: 'sweep', direction: 'down', text: 'Swept a swing high and closed back below', time: c[i].time, price: hi.price, close: c[i].close, marks: line(hi, i) });
    if (hi && c[i].close > hi.price && c[i - 1].close <= hi.price) out.push({ tf, kind: 'break', direction: 'up', text: 'Closed above the last swing high', time: c[i].time, price: hi.price, close: c[i].close, marks: line(hi, i) });
    if (lo && c[i].close < lo.price && c[i - 1].close >= lo.price) out.push({ tf, kind: 'break', direction: 'down', text: 'Closed below the last swing low', time: c[i].time, price: lo.price, close: c[i].close, marks: line(lo, i) });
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
  firstHour: { /** what opened, in words: "New York opens" */ when: string; sessions: number; upOnlyPct: number; downOnlyPct: number; bothPct: number; neitherPct: number; firstBreakHeldPct: number } | null;
}
/** When does this market move? From 1-hour candles (hours shown in `tz`), daily candles, and what the first hour after its own open leads to, from 15-minute candles (an exchange can open on the half hour). */
export function timeStats(h1: Candle[], daily: Candle[], tz: string, symbol: string, m15: Candle[]): TimeStats | null {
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
  // the first hour after this market opens, then the rest of that session. Only sessions seen from their first candle to their close count.
  let n = 0, up = 0, down = 0, both = 0, neither = 0, held = 0, broke = 0; const end = m15.length ? m15[m15.length - 1].time + 900 : 0;
  for (const s of opensOf(symbol, m15, 900, 'hour')) {
    if (s.close === undefined || s.close > end) continue; // still running
    const first = m15.filter((c) => c.time >= s.open && c.time < s.open + 3600), rest = m15.filter((c) => c.time >= s.open + 3600 && c.time < s.close!);
    if (first[0]?.time !== s.open || first.length < 3 || rest.length < 4 || rest[rest.length - 1].time + 900 < s.close - 3600) continue; // a holiday or a half day
    const fh = Math.max(...first.map((c) => c.high)), fl = Math.min(...first.map((c) => c.low)), hit = rest.find((c) => c.high > fh || c.low < fl);
    const u = rest.some((c) => c.high > fh), d = rest.some((c) => c.low < fl); n++; if (u && d) both++; else if (u) up++; else if (d) down++; else neither++;
    if (hit && !(hit.high > fh && hit.low < fl)) { broke++; const last = rest[rest.length - 1].close; if (hit.high > fh ? last > fh : last < fl) held++; } // one candle through both sides cannot say which came first
  }
  const pct = (x: number, of: number) => (of ? Math.round((x / of) * 100) : 0);
  return { days: full, byHour, byWeekday, firstHour: n >= 5 ? { when: openWords(symbol), sessions: n, upOnlyPct: pct(up, n), downOnlyPct: pct(down, n), bothPct: pct(both, n), neitherPct: pct(neither, n), firstBreakHeldPct: pct(held, broke) } : null };
}
function offsetOf(tz: string, t: number): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t * 1000));
  const local = Number(p.find((x) => x.type === 'hour')!.value) * 3600 + Number(p.find((x) => x.type === 'minute')!.value) * 60, utc = ((t % 86400) + 86400) % 86400;
  let off = local - utc; if (off > 50400) off -= 86400; if (off < -43200) off += 86400; return off;
}
export function hourIn(tz: string, t: number): number { return Math.floor(((((t + offsetOf(tz, t)) % 86400) + 86400) % 86400) / 3600); }
