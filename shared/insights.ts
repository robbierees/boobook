// Market read-outs worked out from the broker's own candles: currency strength, seasons, market mood and rotation.
// Plain arithmetic on FINISHED candles only. Nothing here is a forecast, and none of it is advice.
import type { Candle } from './types';

// ---------------- currency strength ----------------
export const MAJORS = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF'] as const;
export type Major = (typeof MAJORS)[number];
export const STRENGTH_WINDOWS = [1, 5, 20] as const;

/** `EURUSD`, `EUR/USD`, `EUR_USD` or `EURUSD.a` -> ['EUR','USD'], or null when it is not a pair of two majors. */
export function majorPair(name: string): [Major, Major] | null {
  const n = name.toUpperCase().split('.')[0].replace(/[^A-Z]/g, '');
  if (n.length !== 6) return null;
  const a = n.slice(0, 3) as Major, b = n.slice(3) as Major;
  return a !== b && MAJORS.includes(a) && MAJORS.includes(b) ? [a, b] : null;
}

export interface StrengthRow { currency: Major; pairs: number; scores: number[] }
export interface StrengthData { at: number; tf: string; windows: number[]; rows: StrengthRow[]; pairsUsed: number; best?: { pair: string; text: string }; problems: string[]; note?: string }

/** Per cent change of the last close against the close `n` candles earlier. */
export const changeOver = (c: Candle[], n: number): number | null => (c.length > n && c[c.length - 1 - n].close ? 100 * (c[c.length - 1].close / c[c.length - 1 - n].close - 1) : null);

/** Each currency's score is the average move of every pair it is in: counted up when it is the first currency of the pair
 *  and the pair rose, and up when it is the second and the pair fell. So +0.4 means "up 0.4% on average against the others". */
export function currencyStrength(pairs: { base: Major; quote: Major; candles: Candle[] }[], windows: readonly number[] = STRENGTH_WINDOWS): StrengthRow[] {
  const sum = new Map<Major, { n: number; s: number[]; k: number[] }>(MAJORS.map((m) => [m, { n: 0, s: windows.map(() => 0), k: windows.map(() => 0) }]));
  for (const p of pairs) {
    const b = sum.get(p.base)!, q = sum.get(p.quote)!;
    b.n++; q.n++;
    windows.forEach((w, i) => { const ch = changeOver(p.candles, w); if (ch === null) return; b.s[i] += ch; b.k[i]++; q.s[i] -= ch; q.k[i]++; });
  }
  return MAJORS.map((m) => { const v = sum.get(m)!; return { currency: m, pairs: v.n, scores: v.s.map((x, i) => (v.k[i] ? +(x / v.k[i]).toFixed(3) : 0)) }; }).filter((r) => r.pairs > 0);
}

// ---------------- seasons ----------------
export interface SeasonMonth { month: number; years: number; avgPct: number; upPct: number; best: number; worst: number; /** leaned the same way in both halves of the history */ holds: boolean }
export interface SeasonData { symbol: string; from: number; to: number; years: number; months: SeasonMonth[]; normalPct: number; note?: string }

/** Month-by-month record from daily candles: each calendar month's change is its last close against the last close of the month before.
 *  The month still running is left out. Months are taken in UTC. */
export function seasons(symbol: string, daily: Candle[], now: number): SeasonData {
  const ym = (t: number) => { const d = new Date(t * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const lastOf = new Map<number, number>();
  for (const c of daily) lastOf.set(ym(c.time), c.close);
  const keys = [...lastOf.keys()].sort((a, b) => a - b).filter((k) => k < ym(now));
  const rets: { month: number; year: number; pct: number }[] = [];
  for (let i = 1; i < keys.length; i++) if (keys[i] === keys[i - 1] + 1) { const prev = lastOf.get(keys[i - 1])!; if (prev) rets.push({ month: keys[i] % 12, year: Math.floor(keys[i] / 12), pct: 100 * (lastOf.get(keys[i])! / prev - 1) }); }
  const all = rets.map((r) => r.pct), mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
  const months: SeasonMonth[] = [];
  for (let m = 0; m < 12; m++) {
    const r = rets.filter((x) => x.month === m), v = r.map((x) => x.pct);
    if (!v.length) { months.push({ month: m, years: 0, avgPct: 0, upPct: 0, best: 0, worst: 0, holds: false }); continue; }
    const half = Math.floor(v.length / 2), a = mean(v.slice(0, half)), b = mean(v.slice(half));
    months.push({ month: m, years: v.length, avgPct: +mean(v).toFixed(2), upPct: Math.round((100 * v.filter((x) => x > 0).length) / v.length), best: +Math.max(...v).toFixed(2), worst: +Math.min(...v).toFixed(2), holds: v.length >= 6 && half >= 3 && Math.sign(a) === Math.sign(b) && a !== 0 });
  }
  const years = new Set(rets.map((r) => r.year)).size;
  return { symbol, from: daily[0]?.time ?? 0, to: daily[daily.length - 1]?.time ?? 0, years, months, normalPct: +mean(all).toFixed(2), note: years < 5 ? 'Fewer than 5 years of history: treat every number here as a curiosity, not a pattern.' : undefined };
}

// ---------------- market mood (breadth) and rotation ----------------
export interface MoodSignal { name: string; score: number; about: string }
export interface Breadth { markets: number; above50: number; above200: number; highs: number; lows: number; rising: number; score: number; label: string; signals: MoodSignal[] }
export type Rotation = 'leading' | 'weakening' | 'lagging' | 'improving';
export interface RotationRow { symbol: string; rotation: Rotation; strength: number; momentum: number; month: number; week: number; above50: boolean; above200: boolean | null }
export interface MoodData { at: number; universe: string; scanned: number; available: number; now: Breadth | null; weekAgo: Breadth | null; rotation: RotationRow[]; problems: string[]; note?: string; /** true when the list is shares from the share-price source, not the broker */ shares?: boolean; names?: Record<string, string> }

export const MOOD_MIN = 60; // finished daily candles a market needs before it is counted
export const moodLabel = (s: number) => (s < 25 ? 'Extreme fear' : s < 45 ? 'Fear' : s <= 55 ? 'Neutral' : s <= 75 ? 'Greed' : 'Extreme greed');
const avgClose = (c: Candle[], n: number) => { let s = 0; for (let i = c.length - n; i < c.length; i++) s += c[i].close; return s / n; };
const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : 0);

/** How many markets are taking part, from each market's finished daily candles. `back` drops that many candles off the end
 *  of every market first, so back = 5 is "a week ago". Four signals, each scored 0 to 100, and their plain average. */
export function breadth(sets: Candle[][], back = 0): Breadth | null {
  const use = sets.map((c) => (back ? c.slice(0, -back) : c)).filter((c) => c.length >= MOOD_MIN);
  if (use.length < 5) return null;
  let a50 = 0, a200 = 0, n200 = 0, hi = 0, lo = 0, up = 0;
  for (const c of use) {
    const last = c[c.length - 1].close, year = c.slice(-250).map((x) => x.close);
    if (last > avgClose(c, 50)) a50++;
    if (c.length >= 200) { n200++; if (last > avgClose(c, 200)) a200++; }
    if (last >= Math.max(...year)) hi++; else if (last <= Math.min(...year)) lo++;
    if (last > c[c.length - 21].close) up++;
  }
  const n = use.length, s50 = pct(a50, n), s200 = n200 ? pct(a200, n200) : 50, sHL = hi + lo ? Math.round(50 + (50 * (hi - lo)) / Math.max(hi + lo, 0.2 * n)) : 50, sUp = pct(up, n); // one lone high in a big list only nudges the highs-and-lows score
  const signals: MoodSignal[] = [
    { name: 'Above the 50-day average', score: Math.round(s50), about: 'The share of markets trading above their own average of the last 50 days.' },
    { name: 'Above the 200-day average', score: Math.round(s200), about: 'The share of markets above their own average of the last 200 days (markets with enough history only).' },
    { name: 'New highs against new lows', score: sHL, about: 'Markets closing at their highest close of about a year against those at their lowest. 50 means neither side leads.' },
    { name: 'Higher than a month ago', score: Math.round(sUp), about: 'The share of markets that closed higher than they did 20 trading days ago.' },
  ];
  const score = Math.round(signals.reduce((a, s) => a + s.score, 0) / signals.length);
  return { markets: n, above50: s50, above200: s200, highs: pct(hi, n), lows: pct(lo, n), rising: sUp, score, label: moodLabel(score), signals };
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
/** Who is leading inside a list. Strength is a market's change over 20 days minus the list's middle (median) change;
 *  momentum is how much that strength has grown over the last 5 days. Leading: strong and growing. Weakening: strong but
 *  fading. Lagging: weak and falling. Improving: weak but turning up. */
export function rotation(markets: { symbol: string; candles: Candle[] }[]): RotationRow[] {
  const use = markets.filter((m) => m.candles.length >= MOOD_MIN);
  if (use.length < 3) return [];
  const ch = (c: Candle[], n: number, back = 0) => { const e = c.length - 1 - back; return 100 * (c[e].close / c[e - n].close - 1); };
  const now = use.map((m) => ch(m.candles, 20)), then = use.map((m) => ch(m.candles, 20, 5)), mNow = median(now), mThen = median(then);
  return use.map((m, i) => {
    const strength = now[i] - mNow, momentum = strength - (then[i] - mThen), c = m.candles, last = c[c.length - 1].close;
    const r: Rotation = strength > 0 ? (momentum > 0 ? 'leading' : 'weakening') : momentum > 0 ? 'improving' : 'lagging';
    return { symbol: m.symbol, rotation: r, strength: +strength.toFixed(2), momentum: +momentum.toFixed(2), month: +now[i].toFixed(2), week: +ch(c, 5).toFixed(2), above50: last > avgClose(c, 50), above200: c.length >= 200 ? last > avgClose(c, 200) : null };
  }).sort((a, b) => b.strength - a.strength);
}

// ---------------- the economy ----------------
export type EconFreq = 'monthly' | 'quarterly' | 'yearly';
/** One figure for one country. `year` is the period of the latest figure: '2025' for a yearly one, '2026-11' for a month or the last month of a quarter. */
export interface EconSeries { id: string; name: string; unit: string; latest: number | null; year: string; prev: number | null; low: number | null; high: number | null; avg: number | null; /** where the latest sits in the range shown, 0 to 100 */ place: number | null; history: { year: string; value: number }[]; freq?: EconFreq; source?: string }
export interface EconCountry { code: string; name: string; series: EconSeries[] }
export interface EconSource { name: string; ok: boolean; note?: string }
export interface EconData { at: number; countries: EconCountry[]; source: string; sources?: EconSource[]; note?: string; problems: string[] }
export const ECON_SERIES = [
  { id: 'NY.GDP.MKTP.KD.ZG', name: 'Economic growth (GDP)', unit: '% a year' },
  { id: 'FP.CPI.TOTL.ZG', name: 'Inflation (consumer prices)', unit: '% a year' },
  { id: 'SL.UEM.TOTL.ZS', name: 'Unemployment', unit: '% of the workforce' },
] as const;
/** How many figures cover about 20 years. */
export const ECON_KEEP: Record<EconFreq, number> = { monthly: 240, quarterly: 80, yearly: 20 };
/** Turns one series (any order, gaps allowed) into the numbers the gauge shows. Periods sort as text: '2025', or '2026-11'. */
export function econSeries(id: string, name: string, unit: string, points: { year: string; value: number | null }[], freq: EconFreq = 'yearly', source?: string): EconSeries {
  const h = points.filter((p): p is { year: string; value: number } => typeof p.value === 'number' && Number.isFinite(p.value)).sort((a, b) => a.year.localeCompare(b.year)).slice(-ECON_KEEP[freq]);
  if (!h.length) return { id, name, unit, latest: null, year: '', prev: null, low: null, high: null, avg: null, place: null, history: [], freq, source };
  const v = h.map((p) => p.value), low = Math.min(...v), high = Math.max(...v), last = h[h.length - 1];
  return { id, name, unit, latest: +last.value.toFixed(2), year: last.year, prev: h.length > 1 ? +h[h.length - 2].value.toFixed(2) : null, low: +low.toFixed(2), high: +high.toFixed(2), avg: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2), place: high > low ? Math.round((100 * (last.value - low)) / (high - low)) : 50, history: h.map((p) => ({ year: p.year, value: +p.value.toFixed(2) })), freq, source };
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11' -> 'Nov 2026' (or 'Sep quarter 2026' for a quarterly figure); a plain year stays as it is. */
export function econPeriod(period: string, freq: EconFreq = 'yearly'): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return period;
  const name = MON[Number(m[2]) - 1] || m[2];
  return freq === 'quarterly' ? `${name} quarter ${m[1]}` : `${name} ${m[1]}`;
}
