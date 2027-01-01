// Holdings tracker: the shares you own and what you paid, typed in by hand or brought in from a broker's file. Nothing connects to a broker.
import type { Candle } from './types';
import { SCREEN_CANDLES, screenOne } from './screener';
import { cleanTicker, shareName } from './sharelists';

export type ExitRule = 'trail' | 'chandelier' | 'ma' | 'low';
export const EXIT_RULES: { id: ExitRule; name: string; about: string; unit: string; def: number; min: number; max: number }[] = [
  { id: 'trail', name: 'Trailing stop', about: 'A set per cent under the highest close since you bought (or over the last year if you gave no date).', unit: '% under the high', def: 20, min: 2, max: 60 },
  { id: 'chandelier', name: 'Chandelier (ATR) stop', about: 'A few normal day-ranges under the highest high of the last 22 days. It sits further away from jumpy shares.', unit: 'day-ranges under the high', def: 3, min: 1, max: 8 },
  { id: 'ma', name: 'Moving average', about: 'The average close of the last so-many days. The classic is 200.', unit: 'day average', def: 200, min: 10, max: 300 },
  { id: 'low', name: 'Lowest close', about: 'The lowest close of the last so-many days, not counting the latest. A trend follower\'s exit.', unit: 'day low', def: 50, min: 5, max: 250 },
];
export interface Holding { id: string; ticker: string; qty: number; cost: number; bought?: string; note?: string; rule?: ExitRule; ruleValue?: number }
export interface ExitNow { price: number; hit: boolean; at: number; awayPct: number; text: string }
/** Where a holding's exit rule sits today, from finished daily candles only. Null if there is no rule or not enough history. */
export function exitFor(h: Holding, daily: Candle[], now: number): ExitNow | null {
  const rule = EXIT_RULES.find((r) => r.id === h.rule);
  if (!rule) return null;
  const c = daily.filter((x) => x.time + 86400 <= now), n = Math.min(rule.max, Math.max(rule.min, Number(h.ruleValue) || rule.def));
  if (c.length < 30) return null;
  const last = c[c.length - 1];
  let price: number, what: string;
  if (rule.id === 'trail') {
    const from = h.bought ? Date.parse(`${h.bought}T00:00:00Z`) / 1000 : 0, since = c.filter((x) => x.time >= from), pool = since.length ? since : c.slice(-250);
    price = Math.max(...(from ? pool : c.slice(-250)).map((x) => x.close)) * (1 - n / 100); what = `${n}% under the highest close ${from && since.length ? 'since you bought' : 'of the last year'}`;
  } else if (rule.id === 'chandelier') {
    const w = c.slice(-23); if (w.length < 23) return null;
    let tr = 0; for (let i = 1; i < w.length; i++) tr += Math.max(w[i].high - w[i].low, Math.abs(w[i].high - w[i - 1].close), Math.abs(w[i].low - w[i - 1].close));
    price = Math.max(...w.slice(1).map((x) => x.high)) - n * (tr / 22); what = `${n} day-ranges under the 22-day high`;
  } else if (rule.id === 'ma') {
    if (c.length < n) return null;
    price = c.slice(-n).reduce((a, x) => a + x.close, 0) / n; what = `the ${n}-day average`;
  } else {
    if (c.length < n + 1) return null;
    price = Math.min(...c.slice(-n - 1, -1).map((x) => x.close)); what = `the lowest close of the ${n} days before`;
  }
  price = Number(price.toFixed(4));
  const hit = last.close < price, awayPct = Number((((last.close - price) / last.close) * 100).toFixed(1));
  return { price, hit, at: last.time, awayPct, text: hit ? `The last finished day closed at ${last.close.toFixed(2)}, below your exit of ${price.toFixed(2)} (${what}).` : `Exit at ${price.toFixed(2)} (${what}), ${awayPct}% under the last finished close of ${last.close.toFixed(2)}.` };
}
export const HOLDINGS_MAX = 100;
/** Checks one holding typed on the screen. Throws a plain-English reason if it cannot be used. */
export function cleanHolding(raw: unknown, id: string): Holding {
  const r = (raw || {}) as any, ticker = cleanTicker(String(r.ticker || '').replace(/^\$/, ''));
  if (!ticker) throw new Error('That does not look like a ticker. Use the code the price service uses, e.g. BHP.AX or AAPL.');
  const qty = Number(r.qty), cost = Number(r.cost);
  if (!(qty > 0) || qty > 1e9) throw new Error('How many do you hold? Enter a number above zero.');
  if (!(cost >= 0) || cost > 1e7) throw new Error('What did you pay for each one? Enter a price.');
  const bought = /^\d{4}-\d{2}-\d{2}$/.test(String(r.bought)) ? String(r.bought) : undefined;
  const note = String(r.note || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 120) || undefined;
  const rule = EXIT_RULES.find((x) => x.id === r.rule);
  const ruleValue = rule ? Math.min(rule.max, Math.max(rule.min, Number(r.ruleValue) || rule.def)) : undefined;
  return { id, ticker, qty, cost, bought, note, ...(rule ? { rule: rule.id, ruleValue } : {}) };
}
/** Adds holdings read from a file. A share already listed is replaced, keeping its note and exit rule. All or nothing: one bad row and nothing changes. */
export function mergeHoldings(all: Holding[], raw: unknown, newId: () => string): Holding[] {
  const rows = Array.isArray(raw) ? raw.slice(0, HOLDINGS_MAX + 1) : []; if (!rows.length) throw new Error('Tick at least one holding to add.');
  let out = [...all];
  for (const x of rows) {
    const t = String((x as any)?.ticker || ''), old = out.find((h) => h.ticker === cleanTicker(t)); let h: Holding;
    try { h = cleanHolding({ ...x, note: old?.note, rule: old?.rule, ruleValue: old?.ruleValue }, old ? old.id : newId()); } catch (e) { throw new Error(`${t || 'One row'}: ${(e as Error).message} Nothing was added.`); }
    out = old ? out.filter((y) => y.ticker !== h.ticker || y.id === old.id).map((y) => (y.id === old.id ? h : y)) : [...out, h];
  }
  if (out.length > HOLDINGS_MAX) throw new Error(`You can track up to ${HOLDINGS_MAX} holdings, and this would make ${out.length}. Untick some. Nothing was added.`);
  return out;
}
/** The money a ticker is priced in, read from its ending. A guess good enough to stop Australian and US dollars being added together. */
export const currencyOf = (ticker: string): string => (ticker.endsWith('.AX') ? 'AUD' : ticker.endsWith('.L') ? 'GBp' : ticker.endsWith('.TO') ? 'CAD' : ticker.endsWith('.NZ') ? 'NZD' : ticker.includes('.') ? ticker.split('.').pop()! : 'USD');

export interface HoldingRow extends Holding {
  name: string; currency: string; last: number | null; dayPct: number | null;
  /** change over the last five finished trading days */
  weekPct: number | null;
  value: number | null; paid: number; gain: number | null; gainPct: number | null;
  /** 0 to 100 trend score on daily candles, and the screener rules it matches */
  score: number | null; hits: string[]; trend: string; problem?: string;
  /** where the holding's own exit rule sits, if it has one */
  exit?: ExitNow;
}
export interface HoldingTotals { currency: string; paid: number; value: number; gain: number; gainPct: number; dayGain: number; count: number }
export const trendWord = (score: number | null): string =>
  score === null ? 'Not enough history' : score >= 80 ? 'Strong up-trend' : score >= 60 ? 'Up-trend' : score >= 40 ? 'Sideways' : score > 20 ? 'Down-trend' : 'Strong down-trend';
/** One row per holding from its daily candles (finished candles only), plus totals for each currency. */
export function holdingRows(holdings: Holding[], daily: Record<string, Candle[] | string>, now: number): { rows: HoldingRow[]; totals: HoldingTotals[] } {
  const rows = holdings.map((h): HoldingRow => {
    const got = daily[h.ticker], base = { ...h, name: shareName(h.ticker), currency: currencyOf(h.ticker), paid: h.qty * h.cost };
    if (!Array.isArray(got) || got.length < 2) return { ...base, last: null, dayPct: null, weekPct: null, value: null, gain: null, gainPct: null, score: null, hits: [], trend: 'No prices', problem: typeof got === 'string' ? got : 'no prices came back' };
    const last = got[got.length - 1].close, prev = got[got.length - 2].close, value = last * h.qty, s = screenOne(h.ticker, '', got.slice(-SCREEN_CANDLES), 'D', now);
    const wk = got.length > 5 ? got[got.length - 6].close : 0;
    return { ...base, last, dayPct: prev ? ((last - prev) / prev) * 100 : null, weekPct: wk ? Number((((last - wk) / wk) * 100).toFixed(2)) : null, value, gain: value - base.paid, gainPct: base.paid ? ((value - base.paid) / base.paid) * 100 : null, score: s?.score ?? null, hits: s?.hits ?? [], trend: trendWord(s?.score ?? null), exit: exitFor(h, got, now) ?? undefined };
  });
  const by = new Map<string, HoldingTotals>();
  for (const r of rows) {
    if (r.value === null) continue;
    const t = by.get(r.currency) || { currency: r.currency, paid: 0, value: 0, gain: 0, gainPct: 0, dayGain: 0, count: 0 };
    t.paid += r.paid; t.value += r.value; t.gain += r.gain!; t.count++; t.dayGain += r.dayPct === null ? 0 : r.value - r.value / (1 + r.dayPct / 100);
    by.set(r.currency, t);
  }
  for (const t of by.values()) t.gainPct = t.paid ? (t.gain / t.paid) * 100 : 0;
  return { rows, totals: [...by.values()] };
}

// ---- the holdings' value over time
export interface HistoryPoint { time: number; value: number; index: number }
/** The fund used as a yardstick for each currency: one that tracks the main share index. */
export const BENCHMARKS: Record<string, { ticker: string; name: string }> = { AUD: { ticker: 'STW.AX', name: 'ASX 200 (the STW fund that tracks it)' }, USD: { ticker: 'SPY', name: 'S&P 500 (the SPY fund that tracks it)' } };
/** Daily value of the holdings in one currency, and a growth index that starts at 100 and is not thrown out when a holding is added part-way
 *  (each day's change counts only the shares held on both that day and the day before). Holdings with no buy date count from a year ago. */
export function holdingsHistory(list: Holding[], daily: Record<string, Candle[] | string>, now: number, currency: string): { points: HistoryPoint[]; from: number; assumed: string[] } {
  const yearAgo = now - 365 * 86400, items: { h: Holding; c: Candle[]; start: number }[] = [], assumed: string[] = [];
  for (const h of list) {
    const c = daily[h.ticker];
    if (currencyOf(h.ticker) !== currency || !Array.isArray(c) || !c.length) continue;
    const bought = h.bought ? Date.parse(`${h.bought}T00:00:00Z`) / 1000 : NaN;
    if (!Number.isFinite(bought)) assumed.push(h.ticker);
    items.push({ h, c: c.filter((x) => x.time + 86400 <= now), start: Number.isFinite(bought) ? bought : yearAgo });
  }
  if (!items.length) return { points: [], from: 0, assumed };
  const from = Math.max(Math.min(...items.map((i) => i.start)), now - 5 * 365 * 86400);
  const days = [...new Set(items.flatMap((i) => i.c.filter((x) => x.time >= from - 86400).map((x) => Math.floor(x.time / 86400))))].sort((a, b) => a - b);
  const pos = items.map(() => 0), last: (number | null)[] = items.map(() => null), points: HistoryPoint[] = [];
  let index = 100, prev: (number | null)[] = items.map(() => null);
  for (const day of days) {
    const end = (day + 1) * 86400; let value = 0, a = 0, b = 0; const cur: (number | null)[] = [];
    items.forEach((it, k) => {
      while (pos[k] < it.c.length && it.c[pos[k]].time < end) { last[k] = it.c[pos[k]].close; pos[k] += 1; }
      const v = it.start < end && last[k] !== null ? it.h.qty * last[k]! : null;
      cur.push(v);
      if (v !== null) { value += v; if (prev[k] !== null) { a += v; b += prev[k]!; } }
    });
    if (b > 0) index *= a / b;
    prev = cur;
    if (value > 0) points.push({ time: day * 86400, value: Number(value.toFixed(2)), index: Number(index.toFixed(3)) });
  }
  return { points, from: points[0]?.time ?? from, assumed };
}
/** The yardstick as an index that is 100 on the first day of `points`. */
export function benchmarkIndex(c: Candle[], points: HistoryPoint[]): { time: number; value: number }[] {
  if (!points.length) return [];
  const out: { time: number; value: number }[] = []; let i = 0, last: number | null = null, base: number | null = null;
  for (const p of points) {
    while (i < c.length && c[i].time < p.time + 86400) { last = c[i].close; i += 1; }
    if (last === null) continue;
    if (base === null) base = last;
    out.push({ time: p.time, value: Number(((last / base) * 100).toFixed(3)) });
  }
  return out;
}
