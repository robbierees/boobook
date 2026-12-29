// Holdings tracker: the shares you own and what you paid, typed in by hand. Nothing connects to a broker.
import type { Candle } from './types';
import { SCREEN_CANDLES, screenOne } from './screener';
import { cleanTicker, shareName } from './sharelists';

export interface Holding { id: string; ticker: string; qty: number; cost: number; bought?: string; note?: string }
export const HOLDINGS_MAX = 60;
/** Checks one holding typed on the screen. Throws a plain-English reason if it cannot be used. */
export function cleanHolding(raw: unknown, id: string): Holding {
  const r = (raw || {}) as any, ticker = cleanTicker(String(r.ticker || '').replace(/^\$/, ''));
  if (!ticker) throw new Error('That does not look like a ticker. Use the code the price service uses, e.g. BHP.AX or AAPL.');
  const qty = Number(r.qty), cost = Number(r.cost);
  if (!(qty > 0) || qty > 1e9) throw new Error('How many do you hold? Enter a number above zero.');
  if (!(cost >= 0) || cost > 1e7) throw new Error('What did you pay for each one? Enter a price.');
  const bought = /^\d{4}-\d{2}-\d{2}$/.test(String(r.bought)) ? String(r.bought) : undefined;
  const note = String(r.note || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 120) || undefined;
  return { id, ticker, qty, cost, bought, note };
}
/** The money a ticker is priced in, read from its ending. A guess good enough to stop Australian and US dollars being added together. */
export const currencyOf = (ticker: string): string => (ticker.endsWith('.AX') ? 'AUD' : ticker.endsWith('.L') ? 'GBp' : ticker.endsWith('.TO') ? 'CAD' : ticker.endsWith('.NZ') ? 'NZD' : ticker.includes('.') ? ticker.split('.').pop()! : 'USD');

export interface HoldingRow extends Holding {
  name: string; currency: string; last: number | null; dayPct: number | null;
  value: number | null; paid: number; gain: number | null; gainPct: number | null;
  /** 0 to 100 trend score on daily candles, and the screener rules it matches */
  score: number | null; hits: string[]; trend: string; problem?: string;
}
export interface HoldingTotals { currency: string; paid: number; value: number; gain: number; gainPct: number; dayGain: number; count: number }
export const trendWord = (score: number | null): string =>
  score === null ? 'Not enough history' : score >= 80 ? 'Strong up-trend' : score >= 60 ? 'Up-trend' : score >= 40 ? 'Sideways' : score > 20 ? 'Down-trend' : 'Strong down-trend';
/** One row per holding from its daily candles (finished candles only), plus totals for each currency. */
export function holdingRows(holdings: Holding[], daily: Record<string, Candle[] | string>, now: number): { rows: HoldingRow[]; totals: HoldingTotals[] } {
  const rows = holdings.map((h): HoldingRow => {
    const got = daily[h.ticker], base = { ...h, name: shareName(h.ticker), currency: currencyOf(h.ticker), paid: h.qty * h.cost };
    if (!Array.isArray(got) || got.length < 2) return { ...base, last: null, dayPct: null, value: null, gain: null, gainPct: null, score: null, hits: [], trend: 'No prices', problem: typeof got === 'string' ? got : 'no prices came back' };
    const last = got[got.length - 1].close, prev = got[got.length - 2].close, value = last * h.qty, s = screenOne(h.ticker, '', got.slice(-SCREEN_CANDLES), 'D', now);
    return { ...base, last, dayPct: prev ? ((last - prev) / prev) * 100 : null, value, gain: value - base.paid, gainPct: base.paid ? ((value - base.paid) / base.paid) * 100 : null, score: s?.score ?? null, hits: s?.hits ?? [], trend: trendWord(s?.score ?? null) };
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
