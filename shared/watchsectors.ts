// The sectors the AI Watcher is kept inside: kinds of market at the broker, and industries of the ASX.
import { SECTIONS, sectionOf } from './markets';

/** ASX industries, in the words the whole-market read files each share under. */
export const ASX_INDUSTRIES = ['Mining and materials', 'Oil, gas, coal and uranium', 'Banks and finance', 'Health', 'Technology', 'Property', 'Retail, travel and cars', 'Food and household', 'Media and telecoms', 'Industrials', 'Utilities'] as const;
const ASX = 'asx:';
export const asxPick = (industry: string): string => ASX + industry;
/** Only choices that exist, each once. Anything else in a settings file is dropped. */
export const cleanSectors = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string' && ((SECTIONS as readonly string[]).includes(s) || (s.startsWith(ASX) && (ASX_INDUSTRIES as readonly string[]).includes(s.slice(ASX.length))))))] : []);
export const industriesIn = (picks: string[]): string[] => picks.filter((s) => s.startsWith(ASX)).map((s) => s.slice(ASX.length));
/** "Shares and other" is every share at the broker, so it is called that. */
export const sectorWord = (pick: string): string => (pick.startsWith(ASX) ? `ASX ${pick.slice(ASX.length)}` : pick === 'Shares and other' ? 'All broker shares' : pick);
/** The ASX ticker a market stands for (BHP.AX), from $BHP.AX or the broker's own BHP.AU and BHP.AU-24, or null. */
export const asxTicker = (symbol: string): string | null => { const m = /^\$?([A-Z0-9]+)\.(AX|AU)(-\d+)?$/i.exec(symbol); return m ? `${m[1].toUpperCase()}.AX` : null; };
/** Is this market inside the chosen sectors? Nothing chosen means everything is. A share whose industry is not known is left out of an industry. */
export function inSectors(picks: string[], symbol: string, description = '', industryOf: (ticker: string) => string | undefined = () => undefined): boolean {
  if (!picks.length) return true;
  const share = symbol.startsWith('$'), section = share ? '' : sectionOf(symbol, description);
  if (section && picks.includes(section)) return true;
  const wanted = industriesIn(picks), ticker = wanted.length ? asxTicker(symbol) : null, got = ticker ? industryOf(ticker) : undefined;
  return !!got && wanted.includes(got);
}
