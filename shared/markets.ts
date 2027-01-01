// Sorts a symbol into a market section for the Favourites list, from its name and description alone.
export const SECTIONS = ['Indices', 'Forex', 'Metals', 'Energy', 'Crypto', 'Shares and other'] as const;
export type Section = (typeof SECTIONS)[number];

const CCY = new Set('USD EUR GBP JPY AUD NZD CAD CHF SGD HKD CNH NOK SEK DKK MXN ZAR TRY PLN HUF CZK THB ILS'.split(' '));

export function sectionOf(name: string, description = ''): Section {
  const n = name.toUpperCase().replace(/[^A-Z0-9]/g, ''), d = description.toLowerCase();
  // AAPL.US, AAPL.US-24, BHP.AX: a share with its exchange after the dot. Checked first, so a gold or silver miner's share
  // ("First Majestic Silver Corp") is filed under shares and not under the metal in its description.
  if (/\.[A-Z]{2}(-\d+)?$/i.test(name.trim())) return 'Shares and other';
  if (/^(BTC|ETH|XRP|LTC|SOL|DOGE|ADA|BNB|DOT|LINK|BCH|XLM|AVAX|MATIC|UNI)/.test(n) || /bitcoin|ethereum|crypto/.test(d)) return 'Crypto';
  if (/^X(AU|AG|PT|PD)/.test(n) || /^(GOLD|SILVER|COPPER|PLATINUM|PALLADIUM)/.test(n) || /\b(gold|silver|copper|platinum|palladium)\b/.test(d)) return 'Metals';
  if (/OIL|WTI|BRENT|NATGAS|NGAS|^XTI|^XBR|^XNG|CRUDE|GASOLINE/.test(n) || /crude|brent|natural gas/.test(d)) return 'Energy';
  if (n.length === 6 && CCY.has(n.slice(0, 3)) && CCY.has(n.slice(3))) return 'Forex';
  if (/^[A-Z]{2,7}\d{2,4}$/.test(n) || /^(VIX|USDX|DXY|DAX|FTSE|NIKKEI)/.test(n) || /\bindex\b|\bindices\b/.test(d)) return 'Indices';
  return 'Shares and other';
}

const HOME_MONEY: Record<string, string> = { AX: 'AUD', AU: 'AUD', NZ: 'NZD', HK: 'CNY', L: 'GBP', UK: 'GBP', GB: 'GBP', T: 'JPY', JP: 'JPY', TO: 'CAD', CA: 'CAD', SW: 'CHF', CH: 'CHF', DE: 'EUR', FR: 'EUR', PA: 'EUR', ES: 'EUR', NL: 'EUR', AS: 'EUR', IT: 'EUR', BE: 'EUR', PT: 'EUR', IE: 'EUR', AT: 'EUR', FI: 'EUR' };
/** Which currencies' economic news matters for a market (used for the news warning on charts). */
export function currenciesFor(name: string): string[] {
  // a share trades in the money of its own exchange: $BHP.AX and TWE.AU in Australian dollars, whatever letters the name starts with
  const home = /^\$|\.[A-Z]{1,2}(-\d+)?$/i.test(name) ? /\.([A-Z]{1,2})(-\d+)?$/i.exec(name)?.[1].toUpperCase() ?? 'US' : '';
  if (home) return [HOME_MONEY[home] ?? 'USD'];
  const n = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (n.length === 6 && CCY.has(n.slice(0, 3)) && CCY.has(n.slice(3))) return [n.slice(0, 3), n.slice(3)].map((c) => (c === 'CNH' ? 'CNY' : c));
  if (/^(AUS|ASX|SPI)/.test(n)) return ['AUD'];
  if (/^(US|NAS|SPX|DJ|USTEC|WALL|RUSS|VIX|DXY|USDX)/.test(n)) return ['USD'];
  if (/^(JPN|JP|NIK)/.test(n)) return ['JPY'];
  if (/^(HK|CHINA|CN|CHN)/.test(n)) return ['CNY'];
  if (/^(UK|FTSE)/.test(n)) return ['GBP'];
  if (/^(GER|DAX|DE|EU|EUSTX|STOXX|FRA|ESP|ITA)/.test(n)) return ['EUR'];
  if (/^X(AU|AG|PT|PD)|OIL|WTI|BRENT|XTI|XBR|BTC|ETH/.test(n)) return ['USD'];
  return ['USD'];
}

// ---- Broker shares by exchange: TWE.AU is Australian, AAPL.US is American, 0700.HK is Hong Kong ----
/** The exchange letters after the dot of a broker share ("AU" for TWE.AU or TWE.AU-24), or null when the name is not a share. */
export function exchangeOf(name: string): string | null { const m = /\.([A-Z]{2})(-\d+)?$/i.exec(String(name || '').trim()); return m ? m[1].toUpperCase() : null; }
const EXCHANGE_WORDS: Record<string, string> = { AU: 'Australian', US: 'US', HK: 'Hong Kong', UK: 'UK', GB: 'UK', DE: 'German', FR: 'French', ES: 'Spanish', NL: 'Dutch', IT: 'Italian', CH: 'Swiss', JP: 'Japanese', CA: 'Canadian', SG: 'Singapore', NZ: 'New Zealand', BE: 'Belgian', NO: 'Norwegian', SE: 'Swedish', PT: 'Portuguese', IE: 'Irish', DK: 'Danish', AT: 'Austrian', FI: 'Finnish' };
/** A list name for the shares of one exchange at the broker: "ex:AU". */
export const exchangeList = (code: string): string => `ex:${code.toUpperCase()}`;
export const isExchangeList = (universe: string): boolean => /^ex:[A-Z]{2}$/.test(universe);
export const exchangeListName = (universe: string): string => { const c = universe.slice(3); return `${EXCHANGE_WORDS[c] || c} shares at your broker`; };
/** The exchanges the broker's share names carry, most shares first. */
export function exchangesIn(names: string[]): string[] {
  const n = new Map<string, number>(); for (const x of names) { const e = exchangeOf(x); if (e) n.set(e, (n.get(e) || 0) + 1); }
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([e]) => e);
}

/** One pip for a currency pair, from how many decimals the broker prices it to: five decimals or four is 0.0001, three or two is 0.01. */
export const pipSize = (digits: number): number => 10 ** -(digits % 2 ? digits - 1 : digits);
/** A distance in the unit traders use for that market: pips for a currency pair, points for everything else. */
export function distance(symbol: string, d: number, digits: number): string {
  if (sectionOf(symbol) !== 'Forex' || digits < 2) return `${d.toFixed(digits)} points`;
  const p = d / pipSize(digits); return `${p < 100 ? p.toFixed(1) : Math.round(p)} ${p.toFixed(1) === '1.0' ? 'pip' : 'pips'}`;
}
