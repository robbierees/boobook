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

/** Which currencies' economic news matters for a market (used for the news warning on charts). */
export function currenciesFor(name: string): string[] {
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
