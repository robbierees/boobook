// The one door to Yahoo Finance's list pages: a visitor cookie with its "crumb", and the whole-market list with company figures.
// Yahoo's terms and its robots file ask programs to stay away, so nothing here runs until the owner has read that and switched it on (Settings, companyYahoo).
// Checked against the live service on 1/1/2027. A page is 250 shares; asking by industry group is the only way to learn the group.
import { ETFS } from '../shared/cheap';
import { cleanTicker } from '../shared/sharelists';

export const HEAD = { 'user-agent': 'Mozilla/5.0 (Boobook charts)', accept: 'application/json' };
export interface Pass { at: number; cookie: string; crumb: string }
/** A visitor cookie and the crumb that goes with it. Nothing of the user's is sent. */
export async function newPass(fetchImpl: typeof fetch, now: number): Promise<Pass> {
  const first = await fetchImpl('https://fc.yahoo.com/', { headers: HEAD, signal: AbortSignal.timeout(15000), redirect: 'manual' });
  const cookie = (first.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  if (!cookie) throw new Error('no visitor cookie');
  const r = await fetchImpl('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { ...HEAD, accept: '*/*', cookie }, signal: AbortSignal.timeout(15000) });   // the crumb comes back as plain text; asking for JSON is refused
  const crumb = r.ok ? (await r.text()).trim() : '';
  if (!crumb || crumb.length > 40 || /[<{\s]/.test(crumb)) throw new Error('no crumb');
  return { at: now, cookie, crumb };
}

export interface Bulk { ticker: string; name: string; sector?: string; cap?: number; pe?: number; pb?: number; yieldPct?: number; price: number; changePct: number; time: number; turnover: number; high52?: number; low52?: number; /** dollars traded on the last day */ value?: number; /** 1: the last day set a new 52-week high, -1: a new low. Only for shares listed longer than a year */ edge?: 1 | -1 }
const pos = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
/** One share from the list, with the figures that cannot be trusted left out. */
export function bulkRow(q: any, sector?: string): Bulk | null {
  const ticker = cleanTicker(String(q?.symbol || '')), price = pos(q?.regularMarketPrice); if (!ticker || ticker !== q.symbol || !price) return null;
  const turnover = Math.round((pos(q.averageDailyVolume3Month) ?? 0) * price), cap = pos(q.marketCap), same = q.financialCurrency === q.currency, pe = pos(q.trailingPE), pb = pos(q.priceToBook), y = pos(q.dividendYield);
  const hi = pos(q.fiftyTwoWeekHigh), lo = pos(q.fiftyTwoWeekLow), dayHi = pos(q.regularMarketDayHigh), dayLo = pos(q.regularMarketDayLow), old = pos(q.firstTradeDateMilliseconds) && pos(q.regularMarketTime) && q.regularMarketTime - q.firstTradeDateMilliseconds / 1000 > 366 * 86400;
  const top = old && hi && lo && hi > lo && dayHi && dayHi >= hi, floor = old && hi && lo && hi > lo && dayLo && dayLo <= lo;
  return {
    ticker, name: String(q.longName || q.shortName || ticker).replace(/\b(Limited|Ltd)\b\.?/g, '').replace(/\s+/g, ' ').trim().replace(/[ .,]+$/, '').slice(0, 60), ...(sector ? { sector } : {}), price, turnover, time: pos(q.regularMarketTime) ?? 0,
    changePct: typeof q.regularMarketChangePercent === 'number' ? +q.regularMarketChangePercent.toFixed(2) : 0,
    // a giant that hardly trades is a wrong share count (seen on small foreign companies listed here), so no value is shown
    ...(cap && !(cap > 5e8 && turnover < cap / 20000) ? { cap: Math.round(cap) } : {}),
    ...(pe && pe < 2000 ? { pe: +pe.toFixed(1) } : {}), ...(pb && same && pb < 1000 ? { pb: +pb.toFixed(2) } : {}), // book value is not turned into the share's currency when the accounts are in another
    ...(y && y < 60 ? { yieldPct: +y.toFixed(2) } : {}), ...(pos(q.fiftyTwoWeekHigh) ? { high52: q.fiftyTwoWeekHigh } : {}), ...(pos(q.fiftyTwoWeekLow) ? { low52: q.fiftyTwoWeekLow } : {}), value: Math.round((pos(q.regularMarketVolume) ?? 0) * price), ...(top !== floor ? { edge: top ? 1 as const : -1 as const } : {}),
  };
}
/** A fund's own size and price-to-earnings are not a company's (the size is often for every class of the fund, here and overseas), so neither is shown. */
const fund = ({ cap: _, pe: __, pb: ___, ...b }: Bulk): Bulk => ({ ...b, sector: ETFS });
/** The source files some funds as ordinary shares: geared and bear ones, the metal ones, and the managed funds that trade like an ETF. */
const FUND_NAME = /\b(ETF|ETP|ETC)\b|\bStructured( Product)?$|\bManaged( Hedge)? Fund\b/i;
/** Funds its list leaves out, asked for by name. */
const MISSED = ['PMGOLD.AX'];
const GROUPS = ['Basic Materials', 'Communication Services', 'Consumer Cyclical', 'Consumer Defensive', 'Energy', 'Financial Services', 'Healthcare', 'Industrials', 'Real Estate', 'Technology', 'Utilities'];
/** Yahoo's group names in plainer words. */
const PLAIN: Record<string, string> = { 'Basic Materials': 'Mining and materials', 'Communication Services': 'Media and telecoms', 'Consumer Cyclical': 'Retail, travel and cars', 'Consumer Defensive': 'Food and household', 'Financial Services': 'Banks and finance', Healthcare: 'Health', 'Real Estate': 'Property', Energy: 'Oil, gas, coal and uranium' };
const PLACES: Record<string, string[]> = { 'shares-asx-all': ['ASX'], 'shares-us-all': ['NMS', 'NYQ', 'NGM', 'NCM', 'ASE'] };
type Op = { operator: string; operands: unknown[] };
/** Every share on an exchange with its company figures. About a dozen requests for the ASX. */
export async function bulkList(list: string, fetchImpl: typeof fetch = fetch, gapMs = 350): Promise<Bulk[]> {
  const places = PLACES[list]; if (!places) throw new Error('That is not a whole-market list');
  const pass = await newPass(fetchImpl, Date.now()), out = new Map<string, Bulk>(), eq = (k: string, v: string): Op => ({ operator: 'EQ', operands: [k, v] });
  const where = places.length === 1 ? eq('exchange', places[0]) : { operator: 'OR', operands: places.map((p) => eq('exchange', p)) };
  const busy = list === 'shares-us-all' ? [{ operator: 'GT', operands: ['avgdailyvol3m', 20000] }] : [];
  const read = async (ops: Op[], sector?: string, quoteType = 'EQUITY') => {
    for (let offset = 0, total = 1; offset < total && offset < 9750; offset += 250) {
      if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
      const r = await fetchImpl(`https://query2.finance.yahoo.com/v1/finance/screener?crumb=${encodeURIComponent(pass.crumb)}`, { method: 'POST', headers: { ...HEAD, cookie: pass.cookie, 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000), body: JSON.stringify({ offset, size: 250, sortField: 'ticker', sortType: 'ASC', quoteType, userId: '', userIdType: 'guid', query: { operator: 'AND', operands: ops } }) });
      if (!r.ok) throw new Error(`Yahoo answered ${r.status}`);
      const page = ((await r.json()) as any)?.finance?.result?.[0]; total = Number(page?.total) || 0;
      for (const q of page?.quotes || []) { const b = bulkRow(q, sector); if (b && (quoteType === 'ETF' || (list === 'shares-asx-all' && FUND_NAME.test(String(q.longName || q.shortName || '').trim())))) out.set(b.ticker, fund(b)); else if (b && !out.get(b.ticker)?.sector) out.set(b.ticker, b); }
    }
  };
  for (const g of GROUPS) await read([where, ...busy, eq('sector', g)], PLAIN[g] ?? g);
  await read([where, ...busy]); // the ones no group is given for
  if (list === 'shares-asx-all') {
    await read([where], undefined, 'ETF');
    const r = await fetchImpl(`https://query2.finance.yahoo.com/v7/finance/quote?symbols=${MISSED.join(',')}&crumb=${encodeURIComponent(pass.crumb)}`, { headers: { ...HEAD, cookie: pass.cookie }, signal: AbortSignal.timeout(20000) });
    for (const q of (r.ok ? ((await r.json()) as any)?.quoteResponse?.result : null) || []) { const b = bulkRow(q); if (b) out.set(b.ticker, fund(b)); }
  }
  if (out.size < 50) throw new Error('Yahoo’s list came back almost empty');
  return [...out.values()];
}
