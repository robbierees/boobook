// "What happened after": pick something that happened (a gap, a big day, news), and see every past time it did and where price
// went next. Plain counting on finished candles, beside the same count from every ordinary day. It is a record, not a forecast.
import { FEW, odds, quantile, type Odds } from './analytics';
import type { Audit } from './historyaudit';
import { sectionOf } from './markets';
import { sessionsBetween, tzOffsetSeconds, zonedToUnix } from './sessions';
import type { Candle } from './types';

const STEP = 900, HOUR = 3600, DAY = 86400;

// ---------------- the candles ----------------
/** Many years of 15-minute candles, held as plain columns so a whole market fits in a few megabytes. */
export interface Tape { t: Float64Array; o: Float64Array; h: Float64Array; l: Float64Array; c: Float64Array }
export function tapeOf(parts: Candle[][]): Tape {
  const n = parts.reduce((s, p) => s + p.length, 0), mk = () => new Float64Array(n), x = { t: mk(), o: mk(), h: mk(), l: mk(), c: mk() }; let i = 0, last = 0;
  for (const p of parts) for (const b of p) { if (b.time <= last || !(b.low > 0) || b.high < b.low) continue; last = b.time; x.t[i] = b.time; x.o[i] = b.open; x.h[i] = b.high; x.l[i] = b.low; x.c[i++] = b.close; }
  return { t: x.t.subarray(0, i), o: x.o.subarray(0, i), h: x.h.subarray(0, i), l: x.l.subarray(0, i), c: x.c.subarray(0, i) };
}
/** The first candle that starts at or after `time`. */
export function at(t: Float64Array, time: number): number { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (t[m] < time) a = m + 1; else b = m; } return a; }

// ---------------- the days ----------------
/** The share market's own trading hours for an index. Everything else trades round the clock, so its day is the broker's day. */
export function cashHours(symbol: string): { tz: string; open: string; close: (t: number) => string; name: string } | null {
  const s = symbol.toUpperCase(), fixed = (tz: string, open: string, close: string, name: string) => ({ tz, open, close: () => close, name });
  if (/^AUS?200/.test(s)) return fixed('Australia/Sydney', '10:00', '16:00', 'Sydney');
  if (/^(US500|NAS100|US30|US2000|US400|US100)/.test(s)) return fixed('America/New_York', '09:30', '16:00', 'New York');
  if (/^UK100/.test(s)) return fixed('Europe/London', '08:00', '16:30', 'London');
  if (/^(GER|DE40|DE30|FRA40|EUSTX|EU50|SPA35|NETH25|SWI20|IT40)/.test(s)) return fixed('Europe/Berlin', '09:00', '17:30', 'Europe');
  if (/^(JPN225|JP225)/.test(s)) return { tz: 'Asia/Tokyo', open: '09:00', close: (t) => (t < 1730732400 ? '15:00' : '15:30'), name: 'Tokyo' }; // Tokyo began closing at 3:30pm on 5 November 2024
  if (/^HK50/.test(s)) return fixed('Asia/Hong_Kong', '09:30', '16:00', 'Hong Kong');
  return null;
}
/** One trading day. `whole` is false for a half day or a holiday, which is never counted as an ordinary day. */
export interface Sess { open: number; close: number; o: number; c: number; whole: boolean; /** the average day before it, in price */ unit: number }
export function sessionsOf(symbol: string, x: Tape, daily: Candle[]): Sess[] {
  const n = x.t.length, out: Sess[] = []; if (!n) return out;
  const cash = cashHours(symbol), first = x.t[0], last = x.t[n - 1] + STEP;
  if (cash) {
    const cuts = cash.close(first) === cash.close(last) ? [[first, last]] : [[first, 1730732399], [1730732400, last]];
    for (const [a, b] of cuts) for (const s of sessionsBetween(a, b, cash.tz, cash.open, cash.close(a))) {
      if (s.open < a || s.close > b || (out.length && s.open <= out[out.length - 1].open)) continue; const i = at(x.t, s.open), j = at(x.t, s.close) - 1; if (j < i) continue;
      out.push({ ...s, o: x.o[i], c: x.c[j], whole: x.t[i] === s.open && x.t[j] === s.close - STEP, unit: 0 });
    }
  } else {
    const usual = quantile(daily.slice(-300).map((d, k, all) => at(x.t, all[k + 1]?.time ?? d.time + DAY) - at(x.t, d.time)).filter((k) => k > 0), 0.5);
    for (let k = 0; k < daily.length; k++) {
      const a = daily[k].time, b = daily[k + 1]?.time ?? a + DAY, i = at(x.t, a), j = at(x.t, b) - 1; if (j < i || i >= n) continue;
      if (!daily[k + 1] && last < a + DAY) continue; // still running
      out.push({ open: x.t[i], close: x.t[j] + STEP, o: x.o[i], c: x.c[j], whole: j - i + 1 >= usual * 0.75, unit: 0 });
    }
  }
  // the average day: how far price travelled between one close and the next, over the 14 days before
  const far: number[] = [];
  for (let k = 0; k < out.length; k++) {
    out[k].unit = far.length >= 14 ? far.slice(-14).reduce((s, v) => s + v, 0) / 14 : 0; if (!k) continue;
    let hi = out[k - 1].c, lo = hi; for (let i = at(x.t, out[k - 1].close); i < n && x.t[i] < out[k].close; i++) { if (x.h[i] > hi) hi = x.h[i]; if (x.l[i] < lo) lo = x.l[i]; } far.push(hi - lo);
  }
  return out;
}
/** Oil, gas and crops trade by contract. When the broker moves to the next one the price can jump with nothing having happened: no count may run across it. */
export function contractJumps(symbol: string, description: string, x: Tape, days: Sess[]): number[] {
  const kind = sectionOf(symbol, description); if (kind === 'Forex' || kind === 'Metals' || kind === 'Crypto' || kind === 'Indices') return [];
  const out: number[] = []; let k = 0;
  for (let i = 1; i < x.t.length; i++) { if (x.t[i] - x.t[i - 1] <= STEP * 2) continue; while (k + 1 < days.length && days[k + 1].open <= x.t[i]) k++; const u = days[k]?.unit; if (u > 0 && Math.abs(x.o[i] - x.c[i - 1]) > u * 0.75) out.push(x.t[i]); }
  return out;
}

// ---------------- what happened ----------------
export type Kind = 'gap' | 'hour' | 'day' | 'run' | 'other' | 'news';
export interface Ask { kind: Kind; dir: 'up' | 'down' | 'any'; /** in average days, or how many days in a row */ size: number; /** the other market, or the news */ what?: string }
export const KINDS: { id: Kind; name: string; sizes: number[] }[] = [
  { id: 'gap', name: 'Opening gap', sizes: [0.1, 0.25, 0.5] }, { id: 'hour', name: 'First hour', sizes: [0.1, 0.25, 0.5] }, { id: 'day', name: 'Big day', sizes: [0.75, 1, 1.5] },
  { id: 'run', name: 'Days in a row', sizes: [3, 4, 5] }, { id: 'news', name: 'News', sizes: [0] }, { id: 'other', name: 'Another market', sizes: [0.75, 1, 1.5] }];
/** Closes counted forward, after the first hour and four hours. */
export const STEPS = ['1h', '4h', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export const stepName = (k: number) => (k === 0 ? '1 hour' : k === 1 ? '4 hours' : k === 2 ? 'Next close' : `${STEPS[k]} closes`);
export interface News { tz: string; times: number[] }
export interface Moment { t: number; p: number; /** how big it was, in % of price */ move?: number }
export interface Book { symbol: string; x: Tape; days: Sess[]; cuts: Float64Array; /** starts of days whose candles failed the check */ bad: number[]; hour: { tz: string; h: number; m: number; name: string } | null; gaps: boolean }
export function bookOf(symbol: string, description: string, x: Tape, daily: Candle[], bad: number[] = []): Book {
  const days = sessionsOf(symbol, x, daily), cash = cashHours(symbol), kind = sectionOf(symbol, description), [h, m] = (cash?.open ?? '08:00').split(':').map(Number);
  return { symbol, x, days, bad, cuts: Float64Array.from(contractJumps(symbol, description, x, days)), gaps: !!cash, hour: cash ? { tz: cash.tz, h, m, name: cash.name } : kind === 'Forex' || kind === 'Metals' || kind === 'Energy' ? { tz: 'Europe/London', h, m, name: 'London' } : null };
}
export const kindsFor = (b: Book): Kind[] => KINDS.map((k) => k.id).filter((k) => (k === 'gap' ? b.gaps : k === 'hour' ? !!b.hour : true));

/** The price at a moment: the last trade before it, if the market was open within the hour before. */
function priceAt(x: Tape, t: number): number | null { const i = at(x.t, t) - 1; return i >= 0 && t - (x.t[i] + STEP) <= HOUR ? x.c[i] : null; }
/** The last whole day that had closed by `t`. */
function closedBy(days: Sess[], t: number): number { let a = 0, b = days.length; while (a < b) { const m = (a + b) >> 1; if (days[m].close <= t) a = m + 1; else b = m; } return a - 1; }
const hits = (v: number, a: Ask) => (a.dir === 'any' ? Math.abs(v) >= a.size : a.dir === 'up' ? v >= a.size : v <= -a.size);

/** Every moment the question fits, and every ordinary moment of the same sort to compare it with. */
export function momentsOf(b: Book, ask: Ask, lead?: Book, news?: News): { cases: Moment[]; usual: Moment[] } {
  const cases: Moment[] = [], usual: Moment[] = [], { x, days } = b, add = (m: Moment, yes: boolean) => { usual.push(m); if (yes) cases.push(m); };
  if (ask.kind === 'gap' || ask.kind === 'day') for (let i = 1; i < days.length; i++) {
    const d = days[i], p = days[i - 1]; if (!d.whole || !p.whole || !(d.unit > 0)) continue;
    const to = ask.kind === 'gap' ? d.o : d.c, v = to - p.c; add({ t: ask.kind === 'gap' ? d.open : d.close, p: to, move: (100 * v) / p.c }, hits(v / d.unit, ask));
  }
  else if (ask.kind === 'run') { let up = 0, down = 0; for (let i = 1; i < days.length; i++) { const v = days[i].c - days[i - 1].c; up = v > 0 ? up + 1 : 0; down = v < 0 ? down + 1 : 0; if (days[i].whole) add({ t: days[i].close, p: days[i].c }, ask.dir === 'any' ? Math.max(up, down) === ask.size : (ask.dir === 'up' ? up : down) === ask.size); } }
  else if (ask.kind === 'hour' && b.hour) for (let i = 1; i < days.length; i++) {
    const d = days[i]; if (!d.whole || !(d.unit > 0)) continue; const z = b.hour, off = new Date((d.open + (b.gaps ? 0 : DAY / 2) + tzOffsetSeconds(z.tz, d.open + (b.gaps ? 0 : DAY / 2))) * 1000);
    const from = b.gaps ? d.open : zonedToUnix(z.tz, off.getUTCFullYear(), off.getUTCMonth() + 1, off.getUTCDate(), z.h, z.m), j = at(x.t, from), p = priceAt(x, from + HOUR); if (x.t[j] !== from || p === null) continue;
    const v = p - x.o[j]; add({ t: from + HOUR, p, move: (100 * v) / x.o[j] }, hits(v / d.unit, ask));
  }
  else if (ask.kind === 'other' && lead) { const m = momentsOf(lead, { ...ask, kind: 'day' }), yes = new Set(m.cases.map((c) => c.t)); for (const u of m.usual) { const p = priceAt(x, u.t); if (p !== null) add({ t: u.t, p, move: u.move }, yes.has(u.t)); } }
  else if (ask.kind === 'news' && news?.times.length) {
    // an ordinary day at the same time on the clock is what a news day is compared with
    const wait = ask.dir === 'any' ? 0 : HOUR, on = new Set(news.times), clock = news.times[news.times.length - 1], tz = news.tz; const look = (t: number, isNews: boolean) => {
      const p0 = priceAt(x, t); if (p0 === null) return; if (!wait) { add({ t, p: p0 }, isNews); return; }
      const p = priceAt(x, t + wait); if (p === null || (ask.dir === 'up' ? p <= p0 : p >= p0)) return; add({ t: t + wait, p, move: (100 * (p - p0)) / p0 }, isNews);
    };
    const c0 = clock + tzOffsetSeconds(tz, clock), sec = ((c0 % DAY) + DAY) % DAY, start = Math.max(x.t[0], news.times[0] - DAY), end = x.t[x.t.length - 1];
    for (let day = Math.floor(start / DAY) * DAY; day <= end; day += DAY) { const z = new Date(day * 1000); if (z.getUTCDay() % 6 === 0) continue; const t = zonedToUnix(tz, z.getUTCFullYear(), z.getUTCMonth() + 1, z.getUTCDate(), Math.floor(sec / HOUR), Math.round((sec % HOUR) / 60)); if (!on.has(t)) look(t, false); }
    for (const t of news.times) look(t, true);
    usual.sort((p, q) => p.t - q.t);
  }
  return { cases, usual };
}

/** Where price was after each step, and the highest and lowest it had been by then, all in % of the starting price. Null when it is not known yet, or the candles between cannot be trusted. */
export interface Path { t: number; move?: number; r: (number | null)[]; hi: (number | null)[]; lo: (number | null)[] }
export function pathOf(b: Book, m: Moment, bad: Set<number>): Path {
  const { x, days } = b, k0 = closedBy(days, m.t), ends = STEPS.map((s) => (s === '1h' ? m.t + HOUR : s === '4h' ? m.t + 4 * HOUR : days[k0 + s]?.close)), out: Path = { t: m.t, move: m.move, r: [], hi: [], lo: [] };
  const cut = b.cuts[at(b.cuts, m.t + 1)] ?? Infinity; let i = at(x.t, m.t), hi = m.p, lo = m.p, broken = false; const n = x.t.length, end = n ? x.t[n - 1] + STEP : 0;
  const run: { r: number; hi: number; lo: number; ok: boolean }[] = [], order = ends.map((e, k) => ({ e, k })).filter((o) => o.e !== undefined && o.e <= end).sort((p, q) => p.e! - q.e!);
  for (const { e, k } of order) {
    while (i < n && x.t[i] < e!) { if (x.h[i] > hi) hi = x.h[i]; if (x.l[i] < lo) lo = x.l[i]; if (bad.size && bad.has(Math.floor(x.t[i] / DAY))) broken = true; i++; }
    const near = i > 0 && e! - (x.t[i - 1] + STEP) <= (k < 2 ? STEP : DAY) && x.t[i - 1] >= m.t - STEP, pc = (v: number) => (100 * (v - m.p)) / m.p;
    run[k] = { r: pc(i > 0 ? x.c[i - 1] : m.p), hi: pc(hi), lo: pc(lo), ok: near && !broken && e! <= cut };
  }
  for (let k = 0; k < STEPS.length; k++) { const v = run[k]; out.r.push(v?.ok ? v.r : null); out.hi.push(v?.ok ? v.hi : null); out.lo.push(v?.ok ? v.lo : null); }
  return out;
}

export interface Step {
  n: number; up: number; /** cases that do not overlap each other: the honest size of the sample */ apart: number; mid: number; q1: number; q3: number; best: number; worst: number;
  /** the middle case's highest and lowest point on the way, and the furthest any case went */ hi: number; lo: number; top: number; bottom: number;
  odds: Odds; usual: { n: number; pct: number; mid: number }; verdict: 'more' | 'less' | 'usual' | 'few'; recent: { n: number; up: number };
}
export interface Happened { symbol: string; ask: Ask; from: number; to: number; steps: (Step | null)[]; paths: { t: number; move?: number; r: (number | null)[]; hi: (number | null)[]; lo: (number | null)[] }[]; /** the average day now, in % */ dayPct: number; left: number }
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function countAfter(b: Book, ask: Ask, lead?: Book, news?: News): Happened {
  const { cases, usual } = momentsOf(b, ask, lead, news), bad = new Set(b.bad.flatMap((d) => [Math.floor(d / DAY), Math.floor((d + DAY - 1) / DAY)])), A = cases.map((m) => pathOf(b, m, bad)), U = usual.map((m) => pathOf(b, m, bad));
  const last = b.days[b.days.length - 1], since = (b.x.t[b.x.t.length - 1] ?? 0) - 3 * 365.25 * DAY; let left = 0;
  const steps = STEPS.map((s, k): Step | null => {
    const got = A.filter((p) => p.r[k] !== null), v = got.map((p) => p.r[k]!), u = U.filter((p) => p.r[k] !== null).map((p) => p.r[k]!); if (k === 2) left = A.length - got.length; if (!v.length || !u.length) return null;
    const up = v.filter((y) => y > 0).length, gapDays = typeof s === 'number' ? s : 0; let apart = 0, prev = -1; for (const p of got) { const i = closedBy(b.days, p.t); if (prev < 0 || i - prev >= gapDays) { apart++; prev = i; } }
    const o = odds(Math.round((up / v.length) * apart), apart), pct = (100 * u.filter((y) => y > 0).length) / u.length, late = got.filter((p) => p.t >= since);
    return { n: v.length, up, apart, mid: r3(quantile(v, 0.5)), q1: r3(quantile(v, 0.25)), q3: r3(quantile(v, 0.75)), best: r3(Math.max(...v)), worst: r3(Math.min(...v)), hi: r3(quantile(got.map((p) => p.hi[k]!), 0.5)), lo: r3(quantile(got.map((p) => p.lo[k]!), 0.5)), top: r3(Math.max(...got.map((p) => p.hi[k]!))), bottom: r3(Math.min(...got.map((p) => p.lo[k]!))),
      odds: o, usual: { n: u.length, pct: Math.round(pct), mid: r3(quantile(u, 0.5)) }, verdict: o.trust === 'few' ? 'few' : o.lo! > pct ? 'more' : o.hi! < pct ? 'less' : 'usual', recent: { n: late.length, up: late.filter((p) => p.r[k]! > 0).length } };
  });
  const cut = (a: (number | null)[]) => a.map((y) => (y === null ? null : r3(y)));
  return { symbol: b.symbol, ask, from: b.days.find((d) => d.unit > 0)?.open ?? 0, to: last?.close ?? 0, steps, paths: A.map((p) => ({ t: p.t, ...(p.move === undefined ? {} : { move: r3(p.move) }), r: cut(p.r), hi: cut(p.hi), lo: cut(p.lo) })).reverse(), dayPct: last?.unit ? r3((100 * last.unit) / last.c) : 0, left };
}

/** What has just happened here: the questions the newest day or hour answers yes to, the biggest size of each. */
export function justNow(b: Book, leads: Book[], news: { id: string; times: number[] }[], now: number): Ask[] {
  const out: Ask[] = [], fresh = (m: Moment[]) => m.length > 0 && m[m.length - 1].t > now - 20 * HOUR;
  for (const { id, times } of news) if (times.some((t) => t <= now && t > now - 20 * HOUR)) out.push({ kind: 'news', dir: 'any', size: 0, what: id });
  for (const k of KINDS) { if (k.id === 'news' || k.id === 'other' || !kindsFor(b).includes(k.id)) continue; for (const dir of ['up', 'down'] as const) { const size = [...k.sizes].reverse().find((s) => fresh(momentsOf(b, { kind: k.id, dir, size: s }).cases)); if (size) out.push({ kind: k.id, dir, size }); } }
  for (const l of leads) for (const dir of ['up', 'down'] as const) { const size = [...KINDS[5].sizes].reverse().find((s) => fresh(momentsOf(b, { kind: 'other', dir, size: s, what: l.symbol }, l).cases)); if (size) out.push({ kind: 'other', dir, size, what: l.symbol }); }
  return out;
}

/** Markets that others follow, so a big day in one is worth asking about. */
export const LEADS = ['US500', 'NAS100', 'AUS200', 'JPN225', 'XAUUSD', 'SpotCrude', 'BTCUSD', 'AUDUSD'];
export interface HappenedPage { symbol: string; at: number; tz: string; note?: string; /** still being collected: ask again shortly */ wait?: boolean; audit?: Audit; status?: { markets: number; done: number; now?: string }; kinds?: Kind[]; leads?: string[]; /** what has just happened here */ now?: Ask[]; words?: string; result?: Happened }
/** Reads a question from a web address or from the AI. Anything it does not know becomes undefined. */
export function askOf(kind: unknown, dir: unknown, size: unknown, what: unknown): Ask | undefined {
  const k = KINDS.find((x) => x.id === kind); if (!k) return undefined;
  const n = Number(size); return { kind: k.id, dir: dir === 'up' || dir === 'down' ? dir : 'any', size: k.sizes.includes(n) ? n : k.sizes[Math.floor(k.sizes.length / 2)], ...(k.id === 'news' || k.id === 'other' ? { what: String(what ?? '').slice(0, 40) } : {}) };
}

/** The question in words. */
export function askWords(a: Ask, symbol: string, newsName = ''): string {
  const d = a.dir === 'up' ? 'up' : a.dir === 'down' ? 'down' : 'either way', s = a.size === 0.25 ? 'a quarter of an average day' : a.size === 0.5 ? 'half an average day' : a.size === 0.1 ? 'a tenth of an average day' : a.size === 0.75 ? 'three quarters of an average day' : a.size === 1 ? 'an average day' : `${a.size} average days`;
  if (a.kind === 'gap') return `${symbol} opened ${d} by at least ${s}`; if (a.kind === 'hour') return `The first hour went ${d} by at least ${s}`;
  if (a.kind === 'day') return `${symbol} closed ${d} by at least ${s}`; if (a.kind === 'other') return `${a.what} closed ${d} by at least ${s}`;
  if (a.kind === 'run') return a.dir === 'any' ? `${a.size} days in a row the same way` : `${a.size} ${d} days in a row`;
  return a.dir === 'any' ? newsName : `${newsName}, with ${symbol} ${d} an hour later`;
}
/** The answer in one or two plain sentences. */
export function headOf(r: Happened, k: number): string {
  const s = r.steps[k]; if (!s) return 'This has not happened here in the history we have.';
  const when = k < 2 ? `${stepName(k)} later` : k === 2 ? 'By the next close' : `${STEPS[k]} closes later`, pct = Math.round((100 * s.up) / s.n), one = s.n === 1;
  const count = `It has happened ${s.n} time${one ? '' : 's'}. ${when} price was higher ${one ? (s.up ? 'that once' : 'not that once') : `${s.up} of ${s.n} times (${pct}%)`}.`;
  if (s.verdict === 'few') return one ? 'It has happened once. That is far too few to lean on.' : `${count} Too few to lean on.`;
  return `${count} ${s.verdict === 'more' ? `That is more often than usual (${s.usual.pct}%).` : s.verdict === 'less' ? `That is less often than usual (${s.usual.pct}%).` : `Usual is ${s.usual.pct}%, so this is not clearly different.`}`;
}
export { FEW };
