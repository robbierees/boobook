// Ready-made lists of shares and funds that are not on a trading account, for the screener and the mood/rotation read-out.
// Prices for these come from server/shares.ts. Tickers are written the way Yahoo Finance writes them (ASX shares end in .AX).
export interface ShareList { id: string; name: string; about: string; tickers: [ticker: string, name: string][] }

const asx = (rows: string): [string, string][] => rows.split('|').map((r) => { const [t, n] = r.split(':'); return [`${t}.AX`, n]; });
const us = (rows: string): [string, string][] => rows.split('|').map((r) => r.split(':') as [string, string]);

export const SHARE_LISTS: ShareList[] = [
  { id: 'shares-us-sectors', name: 'US sector funds', about: 'The eleven sectors of the US share market, one fund each. The list to use for sector rotation.',
    tickers: us('XLK:Technology|XLF:Financials|XLV:Health care|XLY:Consumer discretionary|XLP:Consumer staples|XLE:Energy|XLI:Industrials|XLB:Materials|XLU:Utilities|XLRE:Real estate|XLC:Communication') },
  { id: 'shares-world', name: 'World and asset funds', about: 'Country, bond, metal and commodity funds: where money is moving around the world.',
    tickers: us('SPY:US 500|QQQ:US tech 100|IWM:US small companies|EFA:Developed world ex US|EEM:Emerging markets|EWA:Australia|EWJ:Japan|EWG:Germany|EWU:Britain|FXI:China|INDA:India|EWZ:Brazil|TLT:US long bonds|IEF:US 7-10 year bonds|HYG:High-yield bonds|GLD:Gold|SLV:Silver|USO:Oil|DBC:Commodities|VNQ:US property') },
  { id: 'shares-asx', name: 'ASX shares (50 largest)', about: 'Fifty of the largest companies on the Australian share market.',
    tickers: asx('BHP:BHP|CBA:Commonwealth Bank|CSL:CSL|NAB:National Australia Bank|WBC:Westpac|ANZ:ANZ|WES:Wesfarmers|MQG:Macquarie|GMG:Goodman|FMG:Fortescue|TLS:Telstra|WDS:Woodside|RIO:Rio Tinto|WOW:Woolworths|TCL:Transurban|ALL:Aristocrat|WTC:WiseTech|QBE:QBE|REA:REA Group|STO:Santos|COL:Coles|BXB:Brambles|XRO:Xero|SUN:Suncorp|NST:Northern Star|RMD:ResMed|ORG:Origin Energy|JHX:James Hardie|IAG:Insurance Australia|COH:Cochlear|SCG:Scentre|CPU:Computershare|PME:Pro Medicus|S32:South32|QAN:Qantas|EVN:Evolution Mining|SHL:Sonic Healthcare|ASX:ASX Ltd|TLC:Lottery Corp|SOL:Soul Patts|CAR:CAR Group|AMC:Amcor|MPL:Medibank|APA:APA Group|SGP:Stockland|TNE:TechnologyOne|JBH:JB Hi-Fi|BSL:BlueScope|MIN:Mineral Resources|PLS:Pilbara Minerals') },
  { id: 'shares-us', name: 'US shares (50 largest)', about: 'Fifty of the largest companies on the US share market.',
    tickers: us('AAPL:Apple|MSFT:Microsoft|NVDA:Nvidia|AMZN:Amazon|GOOGL:Alphabet|META:Meta|TSLA:Tesla|AVGO:Broadcom|BRK-B:Berkshire Hathaway|LLY:Eli Lilly|JPM:JPMorgan|V:Visa|WMT:Walmart|XOM:Exxon Mobil|MA:Mastercard|UNH:UnitedHealth|ORCL:Oracle|COST:Costco|JNJ:Johnson & Johnson|HD:Home Depot|PG:Procter & Gamble|NFLX:Netflix|BAC:Bank of America|ABBV:AbbVie|KO:Coca-Cola|CVX:Chevron|CRM:Salesforce|AMD:AMD|PLTR:Palantir|MRK:Merck|CSCO:Cisco|PEP:PepsiCo|WFC:Wells Fargo|TMO:Thermo Fisher|ADBE:Adobe|MCD:McDonald\'s|IBM:IBM|GE:GE Aerospace|ABT:Abbott|DIS:Disney|CAT:Caterpillar|QCOM:Qualcomm|GS:Goldman Sachs|INTU:Intuit|TXN:Texas Instruments|VZ:Verizon|AXP:American Express|MS:Morgan Stanley|BKNG:Booking|UBER:Uber') },
];
export const MY_SHARES = 'shares-mine';
/** A ticker as Yahoo Finance writes it: BHP.AX, AAPL, BRK-B, ^AXJO. */
export const cleanTicker = (t: string): string | null => { const x = String(t || '').trim().toUpperCase(); return /^\^?[A-Z0-9][A-Z0-9.\-=]{0,11}$/.test(x) ? x : null; };
export const isShareList = (universe: string): boolean => universe === MY_SHARES || SHARE_LISTS.some((l) => l.id === universe);
/** The tickers in a share list; `mine` is the Settings text for the user's own list (commas or spaces, at most 100). */
export function shareTickers(universe: string, mine = ''): [string, string][] {
  if (universe === MY_SHARES) return [...new Set(mine.split(/[\s,;]+/).map(cleanTicker).filter((t): t is string => !!t))].slice(0, 100).map((t) => [t, '']);
  return SHARE_LISTS.find((l) => l.id === universe)?.tickers ?? [];
}
/** Every list for a menu: [id, name]. */
export const shareMenu = (): [string, string][] => [...SHARE_LISTS.map((l): [string, string] => [l.id, l.name]), [MY_SHARES, 'My share list (Settings)']];

// ---- share charts: a share from the free price source opens as a chart under the name "$TICKER", e.g. $BHP.AX
export const SHARE_PREFIX = '$';
export const isShareSymbol = (symbol: string): boolean => typeof symbol === 'string' && symbol.startsWith(SHARE_PREFIX) && !!cleanTicker(symbol.slice(1));
export const shareSymbol = (ticker: string): string => `${SHARE_PREFIX}${cleanTicker(ticker) ?? ''}`;
export const tickerOf = (symbol: string): string => cleanTicker(symbol.slice(1)) ?? '';
/** The company or fund name for a ticker in one of the ready-made lists, or '' if it is not in any. */
export const shareName = (ticker: string): string => { const t = cleanTicker(ticker); for (const l of SHARE_LISTS) for (const [x, n] of l.tickers) if (x === t) return n; return ''; };
/** Shares whose ticker or name contains the text, for the market search box. */
export function findShares(text: string, max = 8): [ticker: string, name: string][] {
  const q = text.trim().replace(/^\$/, '').toLowerCase(), out = new Map<string, string>();
  if (q.length < 2) return [];
  for (const l of SHARE_LISTS) for (const [t, n] of l.tickers) if (out.size < max && (t.toLowerCase().startsWith(q) || n.toLowerCase().includes(q))) out.set(t, n);
  const typed = cleanTicker(q);
  if (text.trim().startsWith('$') && typed && !out.has(typed)) out.set(typed, '');
  return [...out.entries()];
}
export const SHARE_TF_NOTE = 'Share charts use free daily prices, so only the D, W and M timeframes work.';
/** Decimal places for a share price: the ASX moves shares under 10c by a tenth of a cent, and under $2 by half a cent. */
export const shareDigits = (price: number): number => (price < 0.01 ? 4 : price < 2 ? 3 : 2);
