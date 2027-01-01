// Gathers everything the Company page shows, and fetches company reports. Read-only. What each source gives is listed in shared/company.ts.
import { YAHOO_OFF } from '../shared/yahoo';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { asxYears, inMoney, join, pastPe, real, sharesNow, usYears, yahooUrl, yahooYears, yearly, type Company, type Peer, type Split, type Year } from '../shared/company';
import { asxCode } from '../shared/sharedetails';
import { cleanTicker, findShares } from '../shared/sharelists';
import { parseAsxList, type Listed } from './bigscan';

const ASX = 'https://asx.api.markitdigital.com/asx-research/1.0/companies', HEAD = { 'user-agent': 'Mozilla/5.0 (Boobook charts)', accept: 'application/json' };
const DAY = 86400000, KEEP = 6 * 3600000, MAX_PDF = 45_000_000, SHELF = 12;
const LENDER = /\bbank|insurance|financial services/i;
/** Banks and insurers whose names do not say so, for when the ASX's own industry group is not read. */
const ASX_LENDERS = new Set(['ANZ', 'MQG', 'SUN', 'IAG', 'MPL', 'NHF', 'AMP', 'CGF', 'JDO', 'MYS', 'HLI', 'PPM', 'LFG', 'RMC']);
export interface ReportLink { id: string; title: string; year?: string; host: string }
interface Found { site?: string; page?: string; links: (ReportLink & { url: string })[]; note?: string }

/** Company sites are strangers' addresses: only ordinary public web addresses are ever opened, and every redirect is checked again. */
export function privateIp(ip: string): boolean {
  if (net.isIPv6(ip)) { const v = ip.toLowerCase(), m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v); return m ? privateIp(m[1]) : !/^[23]/.test(v); }
  const [a, b] = ip.split('.').map(Number); return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128);
}
/** The paths a site asks robots to stay out of (the rules for everybody). */
export function robotsBlocks(txt: string, p: string): boolean {
  let mine = false, inAgents = false, best = -1, blocked = false;
  for (const raw of txt.split(/\r?\n/)) { const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(raw); if (!m) continue; const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { mine = inAgents ? mine || v === '*' : v === '*'; inAgents = true; continue; } inAgents = false; if (!mine || !v) continue;
    const rule = new RegExp('^' + v.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\$$/, '__END__').replace(/\$/g, '\\$').replace('__END__', '$')); if (rule.test(p) && (v.length > best || (v.length === best && k === 'allow'))) { best = v.length; blocked = k === 'disallow'; } }
  return blocked;
}
const words = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;|&#160;/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
export function pageLinks(base: string, html: string): { url: string; text: string }[] {
  const out: { url: string; text: string }[] = []; for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,1500}?)<\/a>/gi)) { try { const u = new URL(m[1].replace(/&amp;/g, '&'), base); if (/^https?:$/.test(u.protocol)) out.push({ url: u.href, text: words(m[2]).slice(0, 120) }); } catch { /* not an address */ } }
  return out;
}
/** Yearly, half-yearly and quarterly reports among a page's links, newest first. */
export function pickReports(links: { url: string; text: string }[]): { url: string; title: string; year?: string }[] {
  const seen = new Set<string>(), out: { url: string; title: string; year?: string; rank: number }[] = [];
  for (const l of links) {
    const bare = l.url.split('?')[0]; if (!/\.pdf$/i.test(bare) || seen.has(bare)) continue; const file = decodeURIComponent(bare.split('/').pop()!.replace(/%(?![0-9a-f]{2})/gi, '%25')).replace(/\.pdf$/i, '').replace(/[-_+]+/g, ' '), all = `${l.text} ${file}`;
    if (/sustainab|climate|governance|modern slavery|remuneration|notice of|tax (transp|contrib)|\bagm\b|tcfd|diversity|policy/i.test(all)) continue;
    const kind = /annual ?report|appendix ?4e|full[ -]?year|annual financial/i.test(all) ? 0 : /half[ -]?year|appendix ?4d|interim|\bh[12]\b/i.test(all) ? 1 : /quarter|appendix ?(4c|5b)|\bq[1-4]\b/i.test(all) ? 2 : /results|financial (report|statements)/i.test(all) ? 1 : -1; if (kind < 0) continue; seen.add(bare);
    const years = [...all.matchAll(/(?:\b|fy ?|cy ?)(20[12]\d|[12]\d)(?=\D|$)/gi)].map((m) => (m[1].length === 2 ? (/fy ?$|cy ?$/i.test(all.slice(Math.max(0, m.index! ), m.index! + m[0].length - 2)) ? `20${m[1]}` : '') : m[1])).filter(Boolean).sort(), year = years[years.length - 1];
    const label = l.text.replace(/\s*\(?(pdf,?\s*)?\d[\d.,]* ?[km]b\)?\s*$/i, '').replace(/\s*click here.*$/i, '').trim(), plain = label.toLowerCase().replace(/\W+/g, ' '); if (plain && out.some((x) => x.title.toLowerCase().replace(/\W+/g, ' ') === plain)) continue;
    out.push({ url: l.url, title: /^(download|pdf|view|read|more|open|here|\W)*$/i.test(label) || label.length < 6 ? file : label, year, rank: Number(year ?? 0) * 10 - kind });
  }
  return out.sort((a, b) => b.rank - a.rank).slice(0, 12).map(({ rank: _, ...x }) => x);
}

export class CompanySource {
  /** may the ASX's website be read? (Settings, asxAuto) */ asxOn: () => boolean = () => true; /** may Yahoo Finance be read at all? (Settings, companyYahoo) */ yahooOn: () => boolean = () => true;
  private cache = new Map<string, { at: number; data: Company }>(); private busy = new Map<string, Promise<Company>>(); private lists = new Map<string, { at: number; v: Listed[] }>(); private found = new Map<string, { at: number; v: Found }>(); private reading = new Map<string, Promise<string>>();
  constructor(private dir: string, private fetchImpl: typeof fetch = fetch, private now: () => number = Date.now, private lookup: (host: string) => Promise<string[]> = async (h) => (await dns.lookup(h, { all: true })).map((x) => x.address)) {}
  private async json(url: string, head = HEAD): Promise<any> { const r = await this.fetchImpl(url, { headers: head, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(r.status === 404 ? 'no such company' : `the service answered ${r.status}`); return r.json(); }
  private maybe = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };

  about(raw: string, yahoo: boolean): Promise<Company> {
    const ticker = cleanTicker(String(raw).replace(/^\$/, '')); if (!ticker) return Promise.reject(new Error('That does not look like a share.'));
    const key = `${ticker}|${yahoo}|${this.asxOn()}`, hit = this.cache.get(key); if (hit && this.now() - hit.at < KEEP) return Promise.resolve(hit.data);
    let job = this.busy.get(key); if (!job) { job = this.gather(ticker, yahoo).then((data) => { if (this.cache.size > 200) this.cache.clear(); this.cache.set(key, { at: this.now(), data }); return data; }).finally(() => this.busy.delete(key)); this.busy.set(key, job); }
    return job;
  }
  /** Ten years of month-end closes (adjusted for splits, not dividends), the splits, and what the price service says the share is. */
  private async prices(symbol: string) {
    if (!this.yahooOn()) throw new Error(YAHOO_OFF);
    const r = (await this.json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=10y&interval=1wk&events=split`))?.chart?.result?.[0], close = r?.indicators?.quote?.[0]?.close || [];
    const closes = (r?.timestamp || []).map((t: number, i: number) => ({ time: t + 4 * 86400, close: close[i] })).filter((x: any) => typeof x.close === 'number' && x.close > 0); // a week's candle is stamped Monday and closes on Friday
    const splits: Split[] = Object.values((r?.events?.splits || {}) as Record<string, any>).filter((x) => x.numerator > 0 && x.denominator > 0).map((x) => ({ time: x.date, times: x.numerator / x.denominator }));
    return { closes: closes as { time: number; close: number }[], splits, meta: r?.meta || {} };
  }
  private money = new Map<string, { at: number; p: Promise<{ time: number; close: number }[]> }>();
  /** What one unit of a currency was worth in Australian dollars, week by week. Empty when it cannot be read. */
  private rates(cur: string): Promise<{ time: number; close: number }[]> { const hit = this.money.get(cur); if (hit && this.now() - hit.at < KEEP) return hit.p; const p = this.maybe(this.prices(`${cur}AUD=X`)).then((x) => { if (!x?.closes.length) this.money.delete(cur); return x?.closes ?? []; }); this.money.set(cur, { at: this.now(), p }); return p; }
  private async past(years: Year[], accountsIn: string, priceIn: string, p: { closes: { time: number; close: number }[]; splits: Split[] } | null) {
    if (!p) return []; const n = sharesNow(years, p.splits); if (accountsIn === priceIn) return pastPe(years, n, p.closes, null);
    const fx = await this.maybe(this.prices(`${accountsIn}${priceIn}=X`)); if (!fx?.closes.length) return [];
    return pastPe(years, n, p.closes, (t) => { let c: { time: number; close: number } | undefined; for (const x of fx.closes) { if (x.time > t) break; c = x; } return c && t - c.time < 12 * 86400 ? c.close : undefined; });
  }
  private async gather(ticker: string, yahoo: boolean): Promise<Company> { const code = asxCode(ticker); return code && this.asxOn() ? this.asx(ticker, code, yahoo) : this.other(ticker, yahoo); }
  private yahoo = async (ticker: string, on: boolean) => (on ? this.maybe(this.json(yahooUrl(ticker, this.now() / 1000)).then(yahooYears)) : null);

  private async asx(ticker: string, code: string, on: boolean): Promise<Company> {
    const [h, k, a, n, y, p] = await Promise.all([this.json(`${ASX}/${code}/header`), this.maybe(this.json(`${ASX}/${code}/key-statistics`)), this.maybe(this.json(`${ASX}/${code}/about`)), this.maybe(this.json(`${ASX}/${code}/announcements?count=5`)), this.yahoo(ticker, on), this.maybe(this.prices(ticker))]);
    const head = h?.data || {}, s = k?.data || {}, about = a?.data || {}, own = asxYears(k); if (!head.displayName) throw new Error('The ASX has no page for this code.');
    // The ASX does not say which currency its two totals are in: already Australian dollars for BHP, US dollars for ResMed. So they are used only when the accounts are in Australian dollars.
    const lastOwn = own.years[own.years.length - 1]; if (lastOwn && own.currency === 'AUD') for (const [f, v] of [['assets', real(s.totalAssets)], ['liabilities', real(s.totalLiabilities)]] as const) if (v) { lastOwn[f] = v * 1e6; lastOwn.from[f] = 'ASX'; }
    const same = !own.currency || !y?.currency || own.currency === y.currency, both = join(own.years, same ? y?.years ?? [] : []), accountsIn = own.currency || y?.currency || 'AUD', sector = head.industryGroup || head.sector, lender = LENDER.test(sector || '');
    const aud = accountsIn === 'AUD' ? both.years : inMoney(both.years, await this.rates(accountsIn)), years = aud ?? []; // an ASX company is shown in Australian dollars or not at all
    const paid = real(s.dividend), pe = real(s.priceEarningsRatio);
    const missing = [...(!aud ? ['The exchange rates could not be read just now, so the yearly figures are left out. Try again in a few minutes.'] : []), ...(!on && !lender ? ['Cash flow, debt and cash held are off. They come from Yahoo Finance, which you can switch on below.'] : []), ...(on && !y?.years.length ? ['Yahoo Finance did not answer, so cash flow and debt are missing.'] : []), ...(!same ? ['Yahoo Finance gives this company in another currency, so its figures are left out.'] : []), 'What analysts expect is not shown: no free, dependable source was found.'];
    return {
      ticker, name: tidyName(head.displayName), about: typeof about.description === 'string' ? about.description.slice(0, 900) : undefined, sector, site: webSite(about.websiteUrl), exchange: 'ASX', priceIn: 'AUD', accountsIn, moneyIn: 'AUD', price: real(head.priceLast), value: real(head.marketCap), pe: pe && pe > 0 ? pe : undefined, eps: real(s.earningsPerShare), yieldPct: real(s.yieldAnnual),
      dividend: paid ? { amount: paid, currency: 'AUD', declared: real(s.foreignCurrencyAmount) && s.dividendCurrency && s.dividendCurrency !== 'AUD' ? `${s.foreignCurrencyAmount} ${s.dividendCurrency}` : undefined, exDate: s.dateExDate || undefined, payDate: s.datePayDate || undefined, frankingPct: real(s.frankingPercent) } : undefined,
      years, filed: both.years, past: await this.past(years, 'AUD', 'AUD', p), ...(await this.peers(ticker, sector)), lender, compared: both.compared, clashes: both.clashes,
      news: (Array.isArray(n?.data?.items) ? n.data.items : []).filter((x: any) => x?.headline).slice(0, 5).map((x: any) => ({ date: String(x.date).slice(0, 10), headline: String(x.headline).trim().slice(0, 160), priceSensitive: x.isPriceSensitive === true })),
      sources: ['ASX company page', ...(y?.years.length && same ? ['Yahoo Finance'] : [])], missing, yahoo: on,
    };
  }
  private async listed(): Promise<Listed[]> { if (!this.asxOn()) return []; let l = this.lists.get('asx'); if (!l || this.now() - l.at > DAY) { const r = await this.maybe(this.fetchImpl(`${ASX}/directory/file`, { headers: HEAD, signal: AbortSignal.timeout(20000) }).then((x) => (x.ok ? x.text() : ''))); if (r) this.lists.set('asx', (l = { at: this.now(), v: parseAsxList(r) })); } return l?.v ?? []; }
  /** Every ASX company, and the best-known US ones, by code or name. */
  async search(text: string): Promise<{ ticker: string; name: string }[]> {
    const q = text.trim().replace(/^\$/, '').toLowerCase(); if (q.length < 2) return []; const hits = (await this.listed()).filter((x) => x[0].toLowerCase().startsWith(q) || x[1].toLowerCase().includes(q)).sort((a, b) => Number(b[0].toLowerCase() === `${q}.ax`) - Number(a[0].toLowerCase() === `${q}.ax`) || (b[3] ?? 0) - (a[3] ?? 0)).slice(0, 8).map((x) => ({ ticker: x[0], name: x[1] }));
    for (const [ticker, name] of findShares(`$${q}`)) if (!hits.some((h) => h.ticker === ticker)) hits.push({ ticker, name: name || 'Look this code up' }); return hits.slice(0, 12);
  }
  /** Five ASX companies in the same group, nearest in size. */
  private async peers(ticker: string, group?: string): Promise<{ peers: Peer[]; peerGroup?: string }> {
    const l = await this.listed(), me = l.find((x) => x[0] === ticker); if (!me?.[3] || !me[2]) return { peers: [] };
    const near = l.filter((x) => x[2] === me[2] && x[0] !== ticker && x[3]).sort((a, b) => Math.abs(Math.log(a[3]! / me[3]!)) - Math.abs(Math.log(b[3]! / me[3]!))).slice(0, 5);
    const peers = await Promise.all(near.map(async (x): Promise<Peer> => { const k = await this.maybe(this.json(`${ASX}/${asxCode(x[0])}/key-statistics`)), s = k?.data || {}, own = asxYears(k), y = own.years, au = !own.currency || own.currency === 'AUD' ? y : inMoney(y, await this.rates(own.currency)) ?? [], b = y[y.length - 1], c = y[y.length - 2], pe = real(s.priceEarningsRatio); return { ticker: x[0], name: x[1], value: x[3], pe: pe && pe > 0 ? pe : undefined, yieldPct: real(s.yieldAnnual), margin: b?.sales && b.profit !== undefined && b.sales > 0 ? (b.profit / b.sales) * 100 : undefined, growth: c ? yearly(au[au.length - 2]?.sales, au[au.length - 1]?.sales, 1) : undefined }; }));
    return { peers: peers.sort((a, b) => (b.value ?? 0) - (a.value ?? 0)), peerGroup: group || me[2] };
  }

  /** The number US accounts are filed under. Looked up once in Wikidata, then checked: the accounts office must list the same ticker. */
  private async cik(ticker: string): Promise<{ cik: string; sub: any } | null> {
    const file = path.join(this.dir, 'us-company-numbers.json'); let kept: Record<string, string> = {}; try { kept = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
    const check = async (c: string) => { const sub = await this.json(`https://data.sec.gov/submissions/CIK${c.padStart(10, '0')}.json`); return Array.isArray(sub?.tickers) && sub.tickers.includes(ticker) ? { cik: c, sub } : null; };
    if (kept[ticker]) return check(kept[ticker]); if (!/^[A-Z]{1,5}(-[A-Z])?$/.test(ticker)) return null;
    const q = `SELECT DISTINCT ?cik WHERE { ?c wdt:P5531 ?cik; p:P414 ?s. ?s pq:P249 "${ticker.replace('-', '.')}". } LIMIT 5`, r = await this.json(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`);
    for (const b of r?.results?.bindings || []) { const c = String(b?.cik?.value || ''); if (!/^\d{1,10}$/.test(c)) continue; const ok = await this.maybe(check(c)); if (ok) { kept[ticker] = c; try { fs.writeFileSync(file, JSON.stringify(kept)); } catch { /* looked up again next time */ } return ok; } }
    return null;
  }
  private async other(ticker: string, on: boolean): Promise<Company> {
    const p = this.yahooOn() ? await this.prices(ticker) : { closes: [], splits: [], meta: {} as any }, priceIn = String(p.meta.currency || (asxCode(ticker) ? 'AUD' : 'USD')), usd = priceIn === 'USD', [id, y] = await Promise.all([usd ? this.maybe(this.cik(ticker)) : null, this.yahoo(ticker, on)]);
    const facts = id ? await this.maybe(this.json(`https://data.sec.gov/api/xbrl/companyfacts/CIK${id.cik.padStart(10, '0')}.json`)) : null, filed = facts ? usYears(facts) : [], theirs = !filed.length || !y?.currency || y.currency === 'USD' ? y?.years ?? [] : [], both = join(filed, theirs), accountsIn = filed.length ? 'USD' : y?.currency || priceIn;
    const code = asxCode(ticker), aud = !code || accountsIn === 'AUD' ? both.years : inMoney(both.years, await this.rates(accountsIn)), years = aud ?? []; // an ASX company is shown in Australian dollars or not at all
    const last = both.years[both.years.length - 1], price = real(p.meta.regularMarketPrice), past = await this.past(both.years, accountsIn, priceIn, p), n = last ? sharesNow(both.years, p.splits).get(last.end) : undefined, eps = n && last?.profit !== undefined && accountsIn === priceIn ? last.profit / n : undefined, raw = price && eps && eps > 0 ? price / eps : undefined, sane = raw !== undefined && raw > 0.5 && raw < 5000, yearsN = theirs[theirs.length - 1]?.shares;
    const agree = !filed.length || !n || !yearsN || Math.abs(Math.log(n / yearsN)) < 0.2, good = sane && agree, value = price && n && agree ? price * n : undefined; // two very different share counts mean several kinds of share: then no price to earnings is better than a wrong one
    const sic = Number(id?.sub?.sic), name = String(id?.sub?.name || p.meta.longName || ticker).slice(0, 80), paid = code ? years[years.length - 1]?.paid : last?.paid, missing = [...(code ? ['The ASX’s own figures are off: company value, similar companies and announcements are on its page.'] : []), ...(!aud ? ['The exchange rates could not be read just now, so the yearly figures are left out. Try again in a few minutes.'] : []), ...(usd && !filed.length ? ['The official US accounts could not be found for this company just now.'] : []), ...(!on ? [code ? 'Yearly sales, profit, cash and debt come from Yahoo Finance, which you can switch on below.' : 'Debt comes from Yahoo Finance, which you can switch on below.'] : []), ...(!agree ? ['This company has more than one kind of share, so price to earnings is left out.'] : []), ...(code ? [] : ['Similar companies are only shown for ASX shares.']), 'What analysts expect is not shown: no free, dependable source was found.'];
    if (!code && !both.years.length && !on) missing.unshift('No yearly figures were found without Yahoo Finance.');
    if (!this.yahooOn()) missing.unshift('There is no price, so nothing here says whether the share is cheap or dear. Prices come from Yahoo Finance, which you can switch on below.');
    return {
      ticker, name, ...(code ? { asxOff: true } : {}), sector: id?.sub?.sicDescription || undefined, exchange: p.meta.fullExchangeName, priceIn, accountsIn, moneyIn: code ? 'AUD' : accountsIn, price, value, pe: good ? raw : undefined, eps: agree ? eps : undefined, yieldPct: value && paid ? (paid / value) * 100 : undefined,
      years, filed: both.years, past: agree ? past.filter((x) => x.pe === null || (x.pe > 0.5 && x.pe < 5000)) : [], peers: [], lender: (sic >= 6000 && sic < 6500) || (!!code && (LENDER.test(name) || ASX_LENDERS.has(code))), compared: both.compared, clashes: both.clashes, news: [], sources: [...(filed.length ? ['Official US accounts (SEC)'] : []), ...(theirs.length ? ['Yahoo Finance'] : [])], missing, yahoo: on,
    };
  }

  // ---------- company reports ----------
  private async open(url: string, max: number, robots = true): Promise<{ url: string; type: string; body: Buffer }> {
    let at = url;
    for (let hop = 0; hop < 5; hop++) {
      const u = new URL(at); if (!/^https?:$/.test(u.protocol) || (u.port && u.port !== '443' && u.port !== '80')) throw new Error('that is not an ordinary web address');
      const ips = net.isIP(u.hostname.replace(/^\[|\]$/g, '')) ? [u.hostname.replace(/^\[|\]$/g, '')] : await this.lookup(u.hostname); if (!ips.length || ips.some(privateIp)) throw new Error('that is not a public address');
      if (robots && (await this.robots(u.origin)) && robotsBlocks((await this.robots(u.origin))!, u.pathname + u.search)) throw new Error('the site asks programs not to read that page');
      const r = await this.fetchImpl(at, { headers: { 'user-agent': 'Mozilla/5.0 (Boobook charts)', accept: 'text/html,application/pdf,*/*' }, redirect: 'manual', signal: AbortSignal.timeout(60000) });
      const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null; if (next) { await r.body?.cancel(); at = new URL(next, at).href; continue; }
      if (!r.ok) { await r.body?.cancel(); throw new Error([401, 403, 429, 503].includes(r.status) ? 'the site does not let programs in' : `the site answered ${r.status}`); }
      const parts: Buffer[] = []; let n = 0; for await (const c of r.body as any) { n += c.length; if (n > max) throw new Error('that file is too big'); parts.push(Buffer.from(c)); }
      return { url: at, type: r.headers.get('content-type') || '', body: Buffer.concat(parts) };
    }
    throw new Error('the site kept sending us elsewhere');
  }
  private rules = new Map<string, string>();
  private async robots(origin: string): Promise<string | null> { if (!this.rules.has(origin)) this.rules.set(origin, (await this.maybe(this.open(`${origin}/robots.txt`, 500000, false)))?.body.toString('utf8') ?? ''); return this.rules.get(origin) || null; }
  /** Looks on the company's own site for its reports. The answer is kept for a day. */
  async reports(raw: string): Promise<{ site?: string; page?: string; links: ReportLink[]; note?: string }> {
    const f = await this.find(raw); return { site: f.site, page: f.page, note: f.note, links: f.links.map(({ url: _, ...x }) => x) };
  }
  private async find(raw: string): Promise<Found> {
    const ticker = cleanTicker(String(raw).replace(/^\$/, '')), code = ticker && asxCode(ticker); if (!ticker || !code) return { links: [], note: 'Company sites are looked up for ASX shares. For other shares, add the report yourself.' };
    if (!this.asxOn()) return { links: [], note: 'Download the report from the ASX’s page for this company, or from the company’s own site, and add it here.' };
    const hit = this.found.get(ticker); if (hit && this.now() - hit.at < DAY) return hit.v;
    const site = webSite((await this.maybe(this.json(`${ASX}/${code}/about`)))?.data?.websiteUrl); if (!site) return { links: [], note: 'The ASX gives no website for this company.' };
    const v: Found = { site, links: [] };
    try {
      const home = await this.open(site.replace(/^http:/, 'https:'), 4_000_000).catch(() => this.open(site, 4_000_000)), first = pageLinks(home.url, home.body.toString('utf8')), host = new URL(home.url).hostname.split('.').slice(-3).join('.'), all = [...first];
      const pages = [...new Map(first.filter((l) => !/\.pdf(\?|$)/i.test(l.url) && /invest|asx|announce|annual|report|results/i.test(`${new URL(l.url).pathname} ${l.text}`) && (new URL(l.url).hostname.endsWith(host) || /invest|announce/i.test(l.url))).map((l) => [l.url.split('?')[0], l.url])).values()].sort((a, b) => rank(a) - rank(b)).slice(0, 5);
      v.page = pages[0]; for (const got of await Promise.all(pages.map((u) => this.maybe(this.open(u, 4_000_000))))) if (got) all.push(...pageLinks(got.url, got.body.toString('utf8')));
      v.links = pickReports(all).map((x, i) => ({ ...x, id: `${ticker}-${i}`, title: x.title.slice(0, 100), host: new URL(x.url).hostname })); if (!v.links.length) v.note = 'No reports were found on the company’s site. Open it and add the report yourself.';
    } catch (e) { v.note = `The company’s site could not be read: ${(e as Error).message}. Open it and add the report yourself.`; }
    this.found.set(ticker, { at: this.now(), v }); return v;
  }
  /** One of the reports found above, as a file on disk. Only addresses this server found itself can be opened. */
  async report(raw: string, id: string): Promise<string> {
    const f = await this.find(raw), l = f.links.find((x) => x.id === id); if (!l) throw new Error('That report is no longer listed. Look again.');
    const shelf = path.join(this.dir, 'reports'), file = path.join(shelf, `${id.replace(/[^A-Z0-9-]/gi, '_')}-${hash(l.url)}.pdf`); if (fs.existsSync(file)) { fs.utimesSync(file, new Date(), new Date()); return file; }
    let job = this.reading.get(file); if (!job) { job = (async () => {
      const got = await this.open(l.url, MAX_PDF); if (got.body.subarray(0, 1024).indexOf('%PDF-') < 0) throw new Error('That address did not give a PDF.');
      fs.mkdirSync(shelf, { recursive: true }); fs.writeFileSync(`${file}.part`, got.body); fs.renameSync(`${file}.part`, file);
      for (const x of fs.readdirSync(shelf).map((n) => ({ n, t: fs.statSync(path.join(shelf, n)).mtimeMs })).sort((a, b) => b.t - a.t).slice(SHELF)) fs.rmSync(path.join(shelf, x.n), { force: true });
      return file; })().finally(() => this.reading.delete(file)); this.reading.set(file, job); }
    return job;
  }
}
const rank = (u: string) => (/invest/i.test(u) ? 0 : 2) + (/annual|report|results|announce/i.test(u) ? 0 : 1);
const hash = (s: string) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
const tidyName = (n: string) => String(n).toLowerCase().replace(/(^|[\s(&.-])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(Bhp|Csl|Anz|Nab|Amp|Agl|Apa|Iag|Qbe|Nib|Pls|Asx|Wa|Nsw|Reit)\b/g, (x) => x.toUpperCase()).replace(/ (Of|And|The) /g, (x) => x.toLowerCase()).replace(/\b(Limited|Ltd)\b\.?/g, '').replace(/[\s.]+$/, '').replace(/\s+/g, ' ').trim().slice(0, 80);
export const webSite = (x: unknown): string | undefined => { try { const u = new URL(/^https?:/i.test(String(x)) ? String(x) : `https://${x}`); return x && /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.origin + (u.pathname === '/' ? '' : u.pathname) : undefined; } catch { return undefined; } };
