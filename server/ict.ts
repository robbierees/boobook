// ICT's sequence looked for on any market. His hours are documented for US indices and currency pairs only, so elsewhere they are left open. Reads finished candles only. No order, no AI run.
import { findIct, inIctHours, type IctKind, type IctRead } from '../shared/engine/ict';
import type { App } from './app';

/** The markets his own videos use. */
export const ICT_MARKETS: Record<'index' | 'forex', string[]> = { index: ['NAS100', 'US500', 'US30'], forex: ['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'USDJPY', 'USDCAD', 'USDCHF'] };
const MONEY = new Set('USD EUR GBP AUD NZD JPY CAD CHF SEK NOK DKK SGD HKD CNH MXN ZAR TRY PLN HUF CZK THB ILS BRL INR KRW TWD IDR CLP COP'.split(' ')), US_INDEX = /^(NAS100|US500|US30|US2000|USTEC|SPX500|NDX|SPX|DJ30)$/;
export const ictKind = (symbol: string): IctKind => { const s = symbol.toUpperCase().replace('/', ''); return s.length === 6 && MONEY.has(s.slice(0, 3)) && MONEY.has(s.slice(3)) ? 'forex' : US_INDEX.test(s) ? 'index' : 'other'; };
const MOST = 24, SHUT = 20 * 60;
export interface IctScan { at: number; markets: ({ symbol: string; /** shut by the broker's own hours, or no price for 20 minutes */ shut?: boolean } & IctRead)[]; problems: string[]; looked: string[] }

const kept = new WeakMap<App, Map<string, { at: number; data: Promise<{ symbol: string; /** no price for 20 minutes: the market is shut or not trading */ shut?: boolean } & IctRead> }>>();
async function one(app: App, symbol: string, asOf?: number): Promise<{ symbol: string; /** no price for 20 minutes: the market is shut or not trading */ shut?: boolean } & IctRead> {
  const kind = ictKind(symbol), c = await app.closedCandles(symbol, '1m', 600, asOf, true), q = await app.closedCandles(symbol, '15m', 300, asOf, true), d = await app.closedCandles(symbol, 'D', 90, asOf, true);
  const r = findIct(c, q, d, kind, { pip: /JPY$/.test(symbol) ? 0.01 : 0.0001 }), now = asOf ?? Date.now() / 1000;
  // the broker's own hours first; where it gives none, or the market is open but not trading, the last price tells
  const h = asOf ? null : await app.marketHours?.(symbol).catch(() => null);
  return { symbol, ...r, ...((h && !h.open) || (r.readTo && now - r.readTo > SHUT) ? { shut: true } : {}) };
}
/** One market, or the user's favourites and the markets he teaches it on. A market is read again after a minute at the soonest. */
export async function ictScan(app: App, symbol?: string, asOf?: number, fits?: (symbol: string) => boolean): Promise<IctScan> {
  const listed = new Set((await app.feed.symbols()).map((s) => s.name)), list = symbol ? [symbol] : [...new Set([...(app.settings?.watchlist ?? []), ...ICT_MARKETS.index, ...ICT_MARKETS.forex])].filter((s) => listed.has(s) && (!fits || fits(s))).slice(0, MOST), now = Date.now() / 1000, out: IctScan = { at: Math.floor(asOf ?? now), markets: [], problems: [], looked: list };
  let m = kept.get(app); if (!m) kept.set(app, (m = new Map()));
  for (const s of list) {
    try {
      let k = asOf ? undefined : m.get(s); if (!k || now - k.at > 60) { k = { at: now, data: one(app, s, asOf) }; if (!asOf) m.set(s, k); }
      out.markets.push(await k.data);
    } catch (e) { if (!asOf) m.delete(s); out.problems.push(`${s}: ${(e as Error).message.slice(0, 80)}`); }
  }
  return out;
}
export { inIctHours };
