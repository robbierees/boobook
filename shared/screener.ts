// The screener: plain yes/no rules checked on every market, so set-ups can be found without opening each chart.
// Every rule reads FINISHED candles only (the candle still forming is left out), so a result never flickers.
import type { Candle, Tf } from './types';
import { barEnd } from './timeframes';
import { atr, rsi, sma } from './indicators/math';
import { bandBreakout, trendScore } from './indicators/trend';
import { supertrend } from './indicators/plugins/supertrend';
import { squeeze } from './indicators/extra';

export type ScreenSide = 'up' | 'down' | 'either';
export interface ScreenRule { id: string; group: 'Trend' | 'Breakout' | 'Momentum' | 'Quiet'; name: string; about: string; side: ScreenSide }

export const SCREEN_RULES: ScreenRule[] = [
  { id: 'above-200', group: 'Trend', side: 'up', name: 'Above its 200 average', about: 'The last close is above the average of the last 200 closes: the long trend is up.' },
  { id: 'below-200', group: 'Trend', side: 'down', name: 'Below its 200 average', about: 'The last close is below the average of the last 200 closes: the long trend is down.' },
  { id: 'strong-up', group: 'Trend', side: 'up', name: 'Strong up-trend (score 80+)', about: 'Trend score of 80 or more out of 100, and above the 200 average.' },
  { id: 'strong-down', group: 'Trend', side: 'down', name: 'Strong down-trend (score 20 or less)', about: 'Trend score of 20 or less out of 100, and below the 200 average.' },
  { id: 'cross-up', group: 'Trend', side: 'up', name: '20 average crossed above the 50', about: 'In the last 3 candles.' },
  { id: 'cross-down', group: 'Trend', side: 'down', name: '20 average crossed below the 50', about: 'In the last 3 candles.' },
  { id: 'golden', group: 'Trend', side: 'up', name: '50 average crossed above the 200', about: 'In the last 5 candles (the "golden cross").' },
  { id: 'death', group: 'Trend', side: 'down', name: '50 average crossed below the 200', about: 'In the last 5 candles (the "death cross").' },
  { id: 'st-up', group: 'Trend', side: 'up', name: 'Supertrend flipped up', about: 'Supertrend (10, 3) changed to an up-trend in the last 3 candles.' },
  { id: 'st-down', group: 'Trend', side: 'down', name: 'Supertrend flipped down', about: 'Supertrend (10, 3) changed to a down-trend in the last 3 candles.' },
  { id: 'band-start', group: 'Breakout', side: 'up', name: 'Band breakout just started', about: 'A close through the wide band (100 average + 3 spreads) in the last 5 candles.' },
  { id: 'high-20', group: 'Breakout', side: 'up', name: 'New 20-candle closing high', about: 'The last close is the highest close of the last 20 candles.' },
  { id: 'low-20', group: 'Breakout', side: 'down', name: 'New 20-candle closing low', about: 'The last close is the lowest close of the last 20 candles.' },
  { id: 'high-100', group: 'Breakout', side: 'up', name: 'New 100-candle closing high', about: 'The last close is the highest close of the last 100 candles.' },
  { id: 'low-100', group: 'Breakout', side: 'down', name: 'New 100-candle closing low', about: 'The last close is the lowest close of the last 100 candles.' },
  { id: 'strong-run', group: 'Breakout', side: 'up', name: 'Strong run (up 30%+ over 20 candles)', about: 'The last close is at least 30% above the close 20 candles ago. On the weekly chart that is about five months.' },
  { id: 'near-high', group: 'Breakout', side: 'up', name: 'Within 5% under its 20-candle high', about: 'Not at a new closing high yet, but no more than 5% under the highest close of the last 20 candles.' },
  { id: 'rsi-low', group: 'Momentum', side: 'either', name: 'RSI under 30 (oversold)', about: 'The 14-candle RSI is under 30.' },
  { id: 'rsi-high', group: 'Momentum', side: 'either', name: 'RSI over 70 (overbought)', about: 'The 14-candle RSI is over 70.' },
  { id: 'big-up', group: 'Momentum', side: 'up', name: 'Big up candle', about: 'The last candle closed up by more than 1.5 times the usual candle size (ATR).' },
  { id: 'big-down', group: 'Momentum', side: 'down', name: 'Big down candle', about: 'The last candle closed down by more than 1.5 times the usual candle size (ATR).' },
  { id: 'squeeze', group: 'Quiet', side: 'either', name: 'Coiling (squeeze on)', about: 'The Bollinger bands are inside the Keltner channel: the market has gone quiet, which often comes before a big move.' },
];
const RULE_IDS = new Set(SCREEN_RULES.map((r) => r.id));
export const cleanRules = (ids: unknown): string[] => (Array.isArray(ids) ? [...new Set(ids.map(String).filter((i) => RULE_IDS.has(i)))] : []);

export interface ScreenRow {
  symbol: string; section: string; close: number; time: number;
  /** last finished candle against the one before it, in per cent */
  changePct: number;
  rsi: number | null; score: number | null;
  /** the usual candle size as a per cent of price */
  atrPct: number | null;
  hits: string[];
  /** Whole-market share scans only: industry group (ASX), company value in dollars (ASX) and average dollars traded a day. */
  sector?: string; cap?: number; turnover?: number;
  /** change in per cent over a week, 1, 3 and 6 months, this year so far and a year, where the candles reach back that far */
  w1?: number; m1?: number; m3?: number; m6?: number; ytd?: number; y1?: number;
  /** ASX funds only: % a year over five years, and what was paid out over the last year as % of the price */
  /** funds: the last day whose figures do not add up in the source */ doubt?: string; y5?: number; paid?: number;
  /** how far under the year's high and above its low, in per cent */
  fromHigh?: number; fromLow?: number;
  /** the last candle's volume against the 20 before it: 2 = twice as much */
  relVol?: number;
  /** the last 40 closes as a tiny line: one character each, 0 (lowest) to z (highest) */
  spark?: string;
  /** company figures (shares from Yahoo only): price to earnings, price to book, dividend yield in per cent */
  pe?: number; pb?: number; yieldPct?: number;
}

// ---- numbers a person can set a range on
export type NumKey = 'close' | 'changePct' | 'w1' | 'm1' | 'm3' | 'm6' | 'ytd' | 'y1' | 'fromHigh' | 'fromLow' | 'rsi' | 'score' | 'atrPct' | 'relVol' | 'turnover' | 'cap' | 'pe' | 'pb' | 'yieldPct';
export interface NumField { k: NumKey; name: string; short: string; unit: '%' | '$' | 'x' | ''; group: 'Price' | 'Gains' | 'Trend' | 'Trading' | 'Company'; about: string; /** only shares have it */ shares?: boolean; /** ready-made ranges */ quick: [string, number | null, number | null][] }
export const NUMS: NumField[] = [
  { k: 'close', name: 'Price', short: 'Price', unit: '$', group: 'Price', about: 'The last finished close, in the market’s own currency.', quick: [['Under 10c', null, 0.1], ['10c to 50c', 0.1, 0.5], ['Under $1', null, 1], ['$1 to $10', 1, 10], ['Over $10', 10, null]] },
  { k: 'changePct', name: 'Last candle', short: 'Change', unit: '%', group: 'Gains', about: 'The last finished candle against the one before it.', quick: [['Up 2% or more', 2, null], ['Up 5% or more', 5, null], ['Down 2% or more', null, -2], ['Down 5% or more', null, -5]] },
  { k: 'w1', name: '1 week', short: '1W', unit: '%', group: 'Gains', about: 'Change over the last week.', quick: [['Up 5%+', 5, null], ['Up 10%+', 10, null], ['Down 5%+', null, -5]] },
  { k: 'm1', name: '1 month', short: '1M', unit: '%', group: 'Gains', about: 'Change over the last month.', quick: [['Up 10%+', 10, null], ['Up 25%+', 25, null], ['Down 10%+', null, -10]] },
  { k: 'm3', name: '3 months', short: '3M', unit: '%', group: 'Gains', about: 'Change over the last three months.', quick: [['Up 15%+', 15, null], ['Up 50%+', 50, null], ['Down 20%+', null, -20]] },
  { k: 'm6', name: '6 months', short: '6M', unit: '%', group: 'Gains', about: 'Change over the last six months.', quick: [['Up 20%+', 20, null], ['Up 100%+', 100, null], ['Down 30%+', null, -30]] },
  { k: 'ytd', name: 'This year', short: 'YTD', unit: '%', group: 'Gains', about: 'Change since the last close of the year before.', quick: [['Up', 0, null], ['Up 20%+', 20, null], ['Down', null, 0]] },
  { k: 'y1', name: '1 year', short: '1Y', unit: '%', group: 'Gains', about: 'Change over the last year.', quick: [['Up 20%+', 20, null], ['Doubled', 100, null], ['Halved', null, -50]] },
  { k: 'fromHigh', name: 'Under its year high', short: 'Off high', unit: '%', group: 'Price', about: 'How far the last close is under the highest price of the last year.', quick: [['Within 5%', null, 5], ['Within 10%', null, 10], ['50% or more', 50, null]] },
  { k: 'fromLow', name: 'Above its year low', short: 'Off low', unit: '%', group: 'Price', about: 'How far the last close is above the lowest price of the last year.', quick: [['Within 10%', null, 10], ['Doubled from it', 100, null]] },
  { k: 'rsi', name: 'RSI', short: 'RSI', unit: '', group: 'Trend', about: 'The 14-candle RSI, 0 to 100. Under 30 is called oversold, over 70 overbought.', quick: [['Under 30', null, 30], ['40 to 60', 40, 60], ['Over 70', 70, null]] },
  { k: 'score', name: 'Trend score', short: 'Trend', unit: '', group: 'Trend', about: '0 to 100. 80 or more is a strong up-trend, 20 or less a strong down-trend.', quick: [['80 or more', 80, null], ['60 or more', 60, null], ['20 or less', null, 20]] },
  { k: 'atrPct', name: 'Usual move', short: 'Usual move', unit: '%', group: 'Trend', about: 'How far it usually moves in one candle (ATR), as a per cent of price.', quick: [['Under 2%', null, 2], ['2% to 5%', 2, 5], ['Over 5%', 5, null]] },
  { k: 'relVol', name: 'Volume against usual', short: 'Volume', unit: 'x', group: 'Trading', about: 'The last candle’s volume against the average of the 20 before it. 2 means twice as busy.', quick: [['1.5 times+', 1.5, null], ['3 times+', 3, null]] },
  { k: 'turnover', name: 'Traded a day', short: 'Traded a day', unit: '$', group: 'Trading', shares: true, about: 'Average dollars changing hands in a day. When it is small you may not be able to sell when you want to.', quick: [['$50k+', 5e4, null], ['$250k+', 2.5e5, null], ['$1m+', 1e6, null], ['$20m+', 2e7, null]] },
  { k: 'cap', name: 'Company value', short: 'Value', unit: '$', group: 'Company', shares: true, about: 'Share price times the number of shares.', quick: [['Under $50m', null, 5e7], ['$50m to $500m', 5e7, 5e8], ['$500m to $5b', 5e8, 5e9], ['Over $5b', 5e9, null]] },
  { k: 'pe', name: 'Price to earnings', short: 'P/E', unit: 'x', group: 'Company', shares: true, about: 'Price divided by the last year’s profit per share. Companies making a loss have none.', quick: [['Under 10', null, 10], ['10 to 20', 10, 20], ['Under 30', null, 30]] },
  { k: 'pb', name: 'Price to book', short: 'P/B', unit: 'x', group: 'Company', shares: true, about: 'Price against what the company owns minus what it owes, per share. Left blank when the accounts are in another currency.', quick: [['Under 1', null, 1], ['Under 3', null, 3]] },
  { k: 'yieldPct', name: 'Dividend yield', short: 'Yield', unit: '%', group: 'Company', shares: true, about: 'The yearly dividend as a per cent of the price.', quick: [['3% or more', 3, null], ['5% or more', 5, null]] },
];
export type Ranges = Partial<Record<NumKey, [number | null, number | null]>>;
/** Keeps only known numbers with at least one end set. */
export function cleanRanges(raw: unknown): Ranges {
  const out: Ranges = {}, r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, end = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  for (const f of NUMS) { const v = r[f.k]; if (!Array.isArray(v)) continue; const a = end(v[0]), b = end(v[1]); if (a !== null || b !== null) out[f.k] = a !== null && b !== null && a > b ? [b, a] : [a, b]; }
  return out;
}
/** A market with no figure for a number you set a range on does not match. */
export function inRanges(rows: ScreenRow[], f: Ranges | undefined): ScreenRow[] {
  const all = Object.entries(f || {}) as [NumKey, [number | null, number | null]][]; if (!all.length) return rows;
  return rows.filter((r) => all.every(([k, [a, b]]) => { const v = r[k]; return typeof v === 'number' && (a === null || v >= a) && (b === null || v <= b); }));
}
const LEVELS = '0123456789abcdefghijklmnopqrstuvwxyz';
export function sparkOf(closes: number[], n = 40): string { const c = closes.slice(-n), lo = Math.min(...c), hi = Math.max(...c); return c.map((v) => LEVELS[hi > lo ? Math.round(((v - lo) / (hi - lo)) * 35) : 18]).join(''); }
export const sparkAt = (s: string): number[] => [...s].map((x) => LEVELS.indexOf(x) / 35);
/** Gains over calendar spans, from the closes: each is measured from the last candle that had finished by then. */
export function gains(c: Candle[], tf: Tf): Pick<ScreenRow, 'w1' | 'm1' | 'm3' | 'm6' | 'ytd' | 'y1' | 'fromHigh' | 'fromLow'> {
  const i = c.length - 1, end = barEnd(c[i].time, tf), last = c[i].close, out: ReturnType<typeof gains> = {}, wide = tf === 'W' || tf === 'M';
  const at = (t: number) => { for (let k = i - 1; k >= 0; k--) if (barEnd(c[k].time, tf) <= t + 3600) return k; return -1; };
  const back = (months: number, days = 0) => { const d = new Date(end * 1000); if (months) { const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - months); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); } return d.getTime() / 1000 - days * 86400; };
  const put = (k: 'w1' | 'm1' | 'm3' | 'm6' | 'ytd' | 'y1', t: number) => { const a = at(t); if (a >= 0 && c[a].close > 0 && t - barEnd(c[a].time, tf) < 15 * 86400) out[k] = +(100 * (last / c[a].close - 1)).toFixed(1); };
  if (!wide) { put('w1', back(0, 7)); const mid = new Date((c[i].time + 43200) * 1000); put('ytd', Date.UTC(mid.getUTCFullYear(), 0, 1) / 1000 + 43200); }
  put('m1', back(1)); put('m3', back(3)); put('m6', back(6)); put('y1', back(12));
  if (out.y1 !== undefined) { const from = back(12), yr = c.filter((x) => barEnd(x.time, tf) > from), hi = Math.max(...yr.map((x) => x.high)), lo = Math.min(...yr.map((x) => x.low)); if (hi > 0 && lo > 0) { out.fromHigh = +Math.max(0, 100 * (1 - last / hi)).toFixed(1); out.fromLow = +Math.max(0, 100 * (last / lo - 1)).toFixed(1); } }
  return out;
}
export interface ScreenResult { at: number; tf: Tf; universe: string; scanned: number; available: number; rows: ScreenRow[]; problems: string[]; note?: string; /** true when the list is shares from the share-price source, not the broker: no chart to open */ shares?: boolean; names?: Record<string, string> }

/** How many candles a scan asks for: enough for the 200 average and the trend score to be ready. */
export const SCREEN_CANDLES = 380; // a year of daily candles for a market that never closes

const crossed = (a: number[], b: number[], i: number, within: number, up: boolean): boolean => {
  for (let k = i; k > i - within && k > 0; k--) {
    if (![a[k], b[k], a[k - 1], b[k - 1]].every(Number.isFinite)) continue;
    if (up ? a[k] > b[k] && a[k - 1] <= b[k - 1] : a[k] < b[k] && a[k - 1] >= b[k - 1]) return true;
  }
  return false;
};

/** Checks every rule on one market. `now` (Unix seconds) decides whether the last candle is still forming. Null = too few candles. */
export function screenOne(symbol: string, section: string, candles: Candle[], tf: Tf, now: number): ScreenRow | null {
  const c = candles.length && barEnd(candles[candles.length - 1].time, tf) > now ? candles.slice(0, -1) : candles;
  if (c.length < 30) return null;
  const i = c.length - 1, cl = c.map((x) => x.close), last = cl[i];
  const a = atr(c, 14), r = rsi(cl, 14), m20 = sma(cl, 20), m50 = sma(cl, 50), m200 = sma(cl, 200);
  const score = trendScore(c)[i], st = supertrend(c, 10, 3), sq = squeeze(c), band = c.length >= 110 ? bandBreakout(c, 100, 3, 1) : null;
  const hits: string[] = [], hit = (id: string, yes: boolean) => { if (yes) hits.push(id); };
  const top = (n: number) => i >= n && cl.slice(i - n + 1, i).every((v) => v < last), bottom = (n: number) => i >= n && cl.slice(i - n + 1, i).every((v) => v > last);
  hit('above-200', Number.isFinite(m200[i]) && c.length >= 200 && last > m200[i]);
  hit('below-200', Number.isFinite(m200[i]) && c.length >= 200 && last < m200[i]);
  hit('strong-up', Number.isFinite(score) && score >= 80 && last > m200[i]);   // the score alone can read low on a market that has just turned up
  hit('strong-down', Number.isFinite(score) && score <= 20 && last < m200[i]);
  hit('cross-up', crossed(m20, m50, i, 3, true)); hit('cross-down', crossed(m20, m50, i, 3, false));
  hit('golden', crossed(m50, m200, i, 5, true)); hit('death', crossed(m50, m200, i, 5, false));
  const flip = (dir: 1 | -1) => { for (let k = i; k > i - 3 && k > 0; k--) if (Number.isFinite(st[k].value) && Number.isFinite(st[k - 1].value) && st[k].dir === dir && st[k - 1].dir !== dir) return st[i].dir === dir; return false; };
  hit('st-up', flip(1)); hit('st-down', flip(-1));
  hit('band-start', !!band && band.state[i] === 1 && band.events.some((e) => e.kind === 'start-up' && e.i > i - 5));
  hit('high-20', top(20)); hit('low-20', bottom(20)); hit('high-100', top(100)); hit('low-100', bottom(100));
  const hi20 = i >= 20 ? Math.max(...cl.slice(i - 19, i + 1)) : NaN;
  hit('strong-run', i >= 20 && cl[i - 20] > 0 && last >= 1.3 * cl[i - 20]);
  hit('near-high', Number.isFinite(hi20) && last < hi20 && last >= 0.95 * hi20);
  hit('rsi-low', Number.isFinite(r[i]) && r[i] < 30); hit('rsi-high', Number.isFinite(r[i]) && r[i] > 70);
  const move = last - cl[i - 1];
  hit('big-up', Number.isFinite(a[i - 1]) && move > 1.5 * a[i - 1]); hit('big-down', Number.isFinite(a[i - 1]) && -move > 1.5 * a[i - 1]);
  hit('squeeze', !!sq.on[i]);
  const before = c.slice(-21, -1), usual = before.reduce((n, x) => n + (x.volume || 0), 0) / (before.length || 1), vol = usual > 0 ? { relVol: +((c[i].volume || 0) / usual).toFixed(1) } : {};
  const fin = (v: number, d = 1) => (Number.isFinite(v) ? +v.toFixed(d) : null);
  return { symbol, section, close: last, time: c[i].time, changePct: cl[i - 1] ? +(100 * move / cl[i - 1]).toFixed(2) : 0, rsi: fin(r[i]), score: fin(score, 0), atrPct: Number.isFinite(a[i]) && last ? +(100 * a[i] / last).toFixed(2) : null, hits, ...gains(c, tf), ...vol, spark: sparkOf(cl) };
}

/** The rows that match the chosen rules: every one of them (`all`) or at least one (`any`). No rules chosen = every row. */
export function screenFilter(rows: ScreenRow[], rules: string[], match: 'all' | 'any' = 'all'): ScreenRow[] {
  if (!rules.length) return rows;
  return rows.filter((r) => (match === 'all' ? rules.every((id) => r.hits.includes(id)) : rules.some((id) => r.hits.includes(id))));
}
/** What a person types: 50k, 2.5m and 1b all work. */
export const typed = (t: string): number | null => { const m = /^\s*\$?\s*(-?[\d,]*\.?\d+)\s*([kmb])?\s*%?\s*$/i.exec(t); return m ? Number(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] ?? 1) : null; };
