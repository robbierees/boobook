// Fetches share details and keeps them for six hours. Read-only. Sources and field names are listed in shared/sharedetails.ts.
import { asxCode, asxDetailUrls, asxNewsUrl, parseAsxDetails, parseAsxNews, parseFreeDetails, type ShareDetails } from '../shared/sharedetails';
import { cleanTicker } from '../shared/sharelists';
import { YAHOO_OFF } from '../shared/yahoo';

const KEEP_MS = 6 * 3600 * 1000, HEAD = { 'user-agent': 'Mozilla/5.0 (Boobook charts)', accept: 'application/json' };
export class ShareDetailSource {
  asxOn: () => boolean = () => true; yahooOn: () => boolean = () => true;
  private cache = new Map<string, { at: number; data: ShareDetails }>();
  constructor(private fetchImpl: typeof fetch = fetch, private now: () => number = Date.now) {}
  private async json(url: string): Promise<any> {
    const r = await this.fetchImpl(url, { headers: HEAD, signal: AbortSignal.timeout(20000) });
    if (r.status === 404) throw new Error('no such ticker');
    if (!r.ok) throw new Error(`the details service answered ${r.status}`);
    return r.json();
  }
  async details(raw: string): Promise<ShareDetails> {
    const ticker = cleanTicker(String(raw).replace(/^\$/, ''));
    if (!ticker) throw new Error('That does not look like a ticker');
    const code = this.asxOn() ? asxCode(ticker) : null, key = `${ticker}|${code ? 1 : 0}`, hit = this.cache.get(key);
    if (hit && this.now() - hit.at < KEEP_MS) return hit.data;
    let data: ShareDetails; if (!code && !this.yahooOn()) throw new Error(YAHOO_OFF);
    if (code) { const [h, k] = asxDetailUrls(code); const header = await this.json(h); let stats: any = null; try { stats = await this.json(k); } catch { /* the header alone is still useful */ } data = parseAsxDetails(ticker, header, stats); try { data.announcements = parseAsxNews(await this.json(asxNewsUrl(code))); } catch { /* details without announcements are still useful */ } }
    else data = parseFreeDetails(ticker, await this.json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=2y&interval=1d&events=div`), this.now() / 1000);
    if (this.cache.size > 300) this.cache.clear();
    this.cache.set(key, { at: this.now(), data });
    return data;
  }
}
