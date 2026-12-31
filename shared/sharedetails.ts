// Share details: what a share is and what it pays, from free sources.
//   ASX shares: the ASX's own company pages (checked live 29/12/2026):
//     https://asx.api.markitdigital.com/asx-research/1.0/companies/{CODE}/header          -> data.displayName, sector, industryGroup, marketCap, priceLast
//     https://asx.api.markitdigital.com/asx-research/1.0/companies/{CODE}/key-statistics  -> data.yieldAnnual, priceEarningsRatio, earningsPerShare, dividend, dividendCurrency,
//                                                                                            dateExDate, datePayDate, frankingPercent, priceFiftyTwoWeekHigh/Low, numOfShares
//   Everything else: the free share-price source's chart answer with events=div -> meta.longName, currency, fullExchangeName, fiftyTwoWeekHigh/Low and the dividends paid.
//     https://asx.api.markitdigital.com/asx-research/1.0/companies/{CODE}/announcements?count=5 -> data.items[]: date, headline, announcementType, isPriceSensitive
// No free source that answers reliably gives the next earnings date (checked 29/12/2026), so it is not shown; ASX results appear in the announcements when lodged.
export interface ShareDetails {
  ticker: string; name: string; exchange?: string; currency?: string;
  sector?: string; industry?: string; marketCap?: number;
  pe?: number; eps?: number; high52?: number; low52?: number; last?: number;
  /** dividends over the last 12 months as a per cent of the last price */
  yieldPct?: number;
  lastDividend?: { amount: number; currency?: string; exDate?: string; payDate?: string; frankingPct?: number };
  /** how many dividends were paid in the last 12 months (free-source shares only) */
  dividendsLastYear?: number;
  /** ASX shares only: the latest company announcements lodged with the exchange */
  announcements?: { date: string; headline: string; kind?: string; priceSensitive: boolean }[];
  source: string; note?: string;
}
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) && x !== 0 && x > -99999 ? x : undefined); // the ASX writes -99999.99 where there is no figure
const day = (x: unknown): string | undefined => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : undefined);
const text = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x.trim().slice(0, 80) : undefined);
export const asxCode = (ticker: string): string | null => { const m = /^([A-Z0-9]{3,4})\.AX$/.exec(ticker); return m ? m[1] : null; };
export const asxDetailUrls = (code: string): [string, string] => [`https://asx.api.markitdigital.com/asx-research/1.0/companies/${code}/header`, `https://asx.api.markitdigital.com/asx-research/1.0/companies/${code}/key-statistics`];
export function parseAsxDetails(ticker: string, header: any, stats: any): ShareDetails {
  const h = header?.data || {}, k = stats?.data || {};
  if (!text(h.displayName)) throw new Error('the ASX has no page for this code');
  const amount = num(k.dividend);
  return {
    ticker, name: text(h.displayName)!, exchange: 'ASX', currency: 'AUD', sector: text(h.sector), industry: text(h.industryGroup), marketCap: num(h.marketCap), last: num(h.priceLast),
    pe: (num(k.priceEarningsRatio) ?? 0) > 0 ? num(k.priceEarningsRatio) : undefined, eps: num(k.earningsPerShare), high52: num(k.priceFiftyTwoWeekHigh), low52: num(k.priceFiftyTwoWeekLow), yieldPct: num(k.yieldAnnual),
    lastDividend: amount ? { amount, currency: 'AUD', // the ASX gives the amount in Australian dollars; its currency field says what the company declared it in
       exDate: day(k.dateExDate), payDate: day(k.datePayDate), frankingPct: typeof k.frankingPercent === 'number' ? k.frankingPercent : undefined } : undefined,
    source: 'ASX company page',
  };
}
export function parseFreeDetails(ticker: string, json: any, now: number): ShareDetails {
  const r = json?.chart?.result?.[0], m = r?.meta;
  if (!m) throw new Error('no such ticker');
  const divs = Object.values((r.events?.dividends || {}) as Record<string, { amount: number; date: number }>).filter((d) => d && d.amount > 0 && d.date > 0).sort((a, b) => a.date - b.date);
  const year = divs.filter((d) => d.date > now - 365 * 86400), paid = year.reduce((a, d) => a + d.amount, 0), last = num(m.regularMarketPrice), latest = divs[divs.length - 1];
  return {
    ticker, name: text(m.longName) || text(m.shortName) || ticker, exchange: text(m.fullExchangeName) || text(m.exchangeName), currency: text(m.currency), last,
    high52: num(m.fiftyTwoWeekHigh), low52: num(m.fiftyTwoWeekLow), yieldPct: paid && last ? Number(((paid / last) * 100).toFixed(2)) : undefined, dividendsLastYear: year.length,
    lastDividend: latest ? { amount: latest.amount, currency: text(m.currency), exDate: new Date(latest.date * 1000).toISOString().slice(0, 10) } : undefined,
    source: 'free share-price source', note: 'Company value, sector and earnings are not available for this share from a free source.',
  };
}
export const bigMoney = (n: number | undefined): string => (n === undefined ? '' : n >= 1e12 ? `$${(n / 1e12).toFixed(2)} trillion` : n >= 1e9 ? `$${(n / 1e9).toFixed(1)} billion` : n >= 1e6 ? `$${(n / 1e6).toFixed(0)} million` : `$${Math.round(n).toLocaleString('en-AU')}`);
/** One short line for the chart header. */
export function detailLine(d: ShareDetails): string {
  return [d.sector, d.marketCap ? bigMoney(d.marketCap) : '', d.yieldPct ? `yield ${d.yieldPct.toFixed(1)}%` : '', d.pe ? `P/E ${d.pe.toFixed(1)}` : ''].filter(Boolean).join(' · ');
}
export const asxNewsUrl = (code: string): string => `https://asx.api.markitdigital.com/asx-research/1.0/companies/${code}/announcements?count=5`;
export function parseAsxNews(json: any): NonNullable<ShareDetails['announcements']> {
  const items = Array.isArray(json?.data?.items) ? json.data.items : [];
  return items.filter((x: any) => typeof x?.headline === 'string' && typeof x?.date === 'string').slice(0, 5).map((x: any) => ({ date: x.date.slice(0, 10), headline: x.headline.trim().slice(0, 160), kind: text(x.announcementType), priceSensitive: x.isPriceSensitive === true }));
}
