// ICT's sequence looked for on the markets he teaches it on: US indices and the pairs with the dollar in them. Reads finished candles only. No order, no AI run.
import { findIct, inIctHours, type IctKind, type IctRead } from '../shared/engine/ict';
import type { App } from './app';

export const ICT_MARKETS: Record<IctKind, string[]> = { index: ['NAS100', 'US500', 'US30'], forex: ['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'USDJPY', 'USDCAD', 'USDCHF'] };
export const ictKind = (symbol: string): IctKind => (/^[A-Z]{6}$/.test(symbol) && !/^X/.test(symbol) ? 'forex' : 'index');
export interface IctScan { at: number; markets: ({ symbol: string } & IctRead)[]; problems: string[]; looked: string[] }

const kept = new WeakMap<App, Map<string, { at: number; data: Promise<{ symbol: string } & IctRead> }>>();
async function one(app: App, symbol: string, asOf?: number): Promise<{ symbol: string } & IctRead> {
  const kind = ictKind(symbol), c = await app.closedCandles(symbol, '1m', 600, asOf, true), q = await app.closedCandles(symbol, '15m', 300, asOf, true), d = await app.closedCandles(symbol, 'D', 90, asOf, true);
  return { symbol, ...findIct(c, q, d, kind, { pip: symbol.endsWith('JPY') ? 0.01 : 0.0001 }) };
}
/** One market, or every market he teaches it on. A market is read again after a minute at the soonest. */
export async function ictScan(app: App, symbol?: string, asOf?: number): Promise<IctScan> {
  const listed = new Set((await app.feed.symbols()).map((s) => s.name)), list = symbol ? [symbol] : [...ICT_MARKETS.index, ...ICT_MARKETS.forex].filter((s) => listed.has(s)), now = Date.now() / 1000, out: IctScan = { at: Math.floor(asOf ?? now), markets: [], problems: [], looked: list };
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
