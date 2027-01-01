// Cheap ASX shares before the open: which ones jumped on heavy trading, which are trending, and what usually came next.
import { sydneyDay } from './beforeopen';
import type { ScreenRow } from './screener';

export type CheapKind = 'jump' | 'trend';
export const CHEAP_BANDS: { max: number; name: string }[] = [{ max: 0.05, name: 'Under 5c' }, { max: 0.2, name: 'Under 20c' }, { max: 1, name: 'Under $1' }];
/** The ASX's smallest price step: 0.1c under 10c, 0.5c up to $2, then 1c. */
export const priceStep = (p: number) => (p < 0.1 ? 0.001 : p < 2 ? 0.005 : 0.01);
/** What the next day did, from the open to the close. Measured on 1 January 2027 on the 309 shares then under $1 with $50,000 or more traded a day, January 2017 to December 2026,
 * using the same rules as below. Days where the price source repeated an old opening price are left out. Companies that have since failed are not in it, so the truth is worse. */
export const CHEAP_PAST: Record<CheapKind, Record<number, { n: number; up: number; down: number }>> = {
  jump: { 0.05: { n: 1375, up: 28, down: 50 }, 0.2: { n: 5312, up: 29, down: 50 }, 1: { n: 12029, up: 32, down: 51 } },
  trend: { 0.05: { n: 3804, up: 30, down: 44 }, 0.2: { n: 18061, up: 31, down: 45 }, 1: { n: 50899, up: 35, down: 46 } },
};
/** Any day at all for the same shares. */
export const CHEAP_USUAL: Record<number, { up: number; down: number }> = { 0.05: { up: 28, down: 39 }, 0.2: { up: 29, down: 40 }, 1: { up: 32, down: 43 } };
export interface CheapShare { symbol: string; name: string; close: number; pct: number; /** the last day's volume against the 20 before it */ vol: number; /** dollars traded on a usual day */ traded: number; /** one price step, % of the price */ step: number; month?: number; sector?: string; jump: boolean; trend: boolean }
export interface CheapList { at: number; /** the trading day the prices are from */ day?: string; reading?: { done: number; total: number }; note?: string; rows: CheapShare[] }
/** Shares under $1 that rose 5% or more on twice their usual volume, or are in an up-trend. Only ones whose last candle is from `day`, so a halted share is left out. */
export function cheapShares(rows: ScreenRow[], day: string): CheapShare[] {
  return rows.flatMap((r) => {
    if (!(r.close > 0 && r.close < 1) || r.sector === ETFS || sydneyDay(r.time) !== day || r.relVol === undefined) return []; const traded = r.turnover ?? 0;
    const jump = r.changePct >= 5 && r.relVol >= 2 && traded * r.relVol >= 50_000, trend = (r.score ?? 0) >= 60 && (r.m1 ?? 0) >= 10 && traded >= 50_000;
    return jump || trend ? [{ symbol: `$${r.symbol}`, name: r.section, close: r.close, pct: r.changePct, vol: r.relVol, traded, step: (100 * priceStep(r.close)) / r.close, ...(r.m1 !== undefined ? { month: r.m1 } : {}), ...(r.sector ? { sector: r.sector } : {}), jump, trend }] : [];
  });
}
/** One band and one kind: the biggest rise first, or the best month first. */
export const pickCheap = (rows: CheapShare[], kind: CheapKind, max: number): CheapShare[] => rows.filter((r) => r.close < max && r[kind]).sort((a, b) => (kind === 'jump' ? b.pct - a.pct : (b.month ?? 0) - (a.month ?? 0)));
export function cheapWords(kind: CheapKind, max: number): string {
  const p = CHEAP_PAST[kind][max], u = CHEAP_USUAL[max], n = p.n.toLocaleString('en-AU');
  return kind === 'jump' ? `Chasing these at the open has usually lost. Out of ${n} days like this, the next one closed above its open ${p.up}% of the time and below it ${p.down}%.` : `A trend has not helped the day after. Out of ${n} days like this, the next one closed above its open ${p.up}% of the time and below it ${p.down}%. On any day it is ${u.up}% and ${u.down}%.`;
}
/** What the whole-ASX list files exchange traded funds under, in place of an industry. */
export const ETFS = 'ETFs';
/** One share in the full list: ticker, company, industry, company value, price, last day's change in %, dollars traded on a usual day. */
export type AsxRow = [ticker: string, name: string, sector: string | undefined, cap: number | undefined, price: number, pct: number, traded: number, /** the last day itself: dollars traded, when, and 1 for a new 52-week high or -1 for a new low */ day?: [value: number, time: number, edge: 1 | -1 | 0]];
export interface AsxList { at: number; note?: string; rows: AsxRow[] }
/** A share's price the way the ASX quotes it: cents under $1, and a half cent is shown up to $2 because it is a real price there. */
export const price = (v: number) => (v < 1 ? `${+(v * 100).toFixed(1)}c` : v < 2 && Math.abs(v * 100 - Math.round(v * 100)) > 0.2 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`);
