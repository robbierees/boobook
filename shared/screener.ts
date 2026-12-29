// The screener: plain yes/no rules checked on every market, so set-ups can be found without opening each chart.
// Every rule reads FINISHED candles only (the candle still forming is left out), so a result never flickers.
import type { Candle, Tf } from './types';
import { TF_SECONDS } from './timeframes';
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
}
export interface ScreenResult { at: number; tf: Tf; universe: string; scanned: number; available: number; rows: ScreenRow[]; problems: string[]; note?: string; /** true when the list is shares from the share-price source, not the broker: no chart to open */ shares?: boolean; names?: Record<string, string> }

/** How many candles a scan asks for: enough for the 200 average and the trend score to be ready. */
export const SCREEN_CANDLES = 330;

const crossed = (a: number[], b: number[], i: number, within: number, up: boolean): boolean => {
  for (let k = i; k > i - within && k > 0; k--) {
    if (![a[k], b[k], a[k - 1], b[k - 1]].every(Number.isFinite)) continue;
    if (up ? a[k] > b[k] && a[k - 1] <= b[k - 1] : a[k] < b[k] && a[k - 1] >= b[k - 1]) return true;
  }
  return false;
};

/** Checks every rule on one market. `now` (Unix seconds) decides whether the last candle is still forming. Null = too few candles. */
export function screenOne(symbol: string, section: string, candles: Candle[], tf: Tf, now: number): ScreenRow | null {
  const c = candles.length && candles[candles.length - 1].time + TF_SECONDS[tf] > now ? candles.slice(0, -1) : candles;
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
  const fin = (v: number, d = 1) => (Number.isFinite(v) ? +v.toFixed(d) : null);
  return { symbol, section, close: last, time: c[i].time, changePct: cl[i - 1] ? +(100 * move / cl[i - 1]).toFixed(2) : 0, rsi: fin(r[i]), score: fin(score, 0), atrPct: Number.isFinite(a[i]) && last ? +(100 * a[i] / last).toFixed(2) : null, hits };
}

/** The rows that match the chosen rules: every one of them (`all`) or at least one (`any`). No rules chosen = every row. */
export function screenFilter(rows: ScreenRow[], rules: string[], match: 'all' | 'any' = 'all'): ScreenRow[] {
  if (!rules.length) return rows;
  return rows.filter((r) => (match === 'all' ? rules.every((id) => r.hits.includes(id)) : rules.some((id) => r.hits.includes(id))));
}
