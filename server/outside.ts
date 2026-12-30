// Two public figures fetched from outside and kept for a while: the weekly positioning report and the fear index. Read-only, no keys.
import { contractsFor, cotUrl, cotView, parseCot, volView, type CotContract, type CotView, type VolView } from '../shared/positioning';
import { parseShares } from './shares';
import { earningsUrl, earningsView, parseEarnings, type Earning, type EarningsView } from '../shared/earnings';

const HEAD = { 'user-agent': 'Mozilla/5.0 (Boobook charts)', accept: 'application/json' };
export interface PositioningAnswer { symbol: string; rows: (CotContract & { view: CotView | null; problem?: string })[]; source: string; note?: string }
export class Outside {
  private cot = new Map<string, { at: number; view: CotView | null }>();
  private vix: { at: number; v: { level: number; view: VolView | null } | null } | null = null;
  constructor(private fetchImpl: typeof fetch = fetch, private now: () => number = Date.now) {}
  private async json(url: string): Promise<unknown> {
    const r = await this.fetchImpl(url, { headers: HEAD, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`the service answered ${r.status}`);
    return r.json();
  }
  /** The report comes out once a week, so six hours is fresh enough. */
  async positioning(symbol: string): Promise<PositioningAnswer> {
    const list = contractsFor(symbol), source = 'US regulator (CFTC) Commitments of Traders, futures only';
    if (!list.length) return { symbol, rows: [], source, note: `No weekly positioning report covers ${symbol}. The report is for US futures: the big US indices, the main currencies, metals, energy, Bitcoin and Ether.` };
    const rows = [];
    for (const c of list) {
      const hit = this.cot.get(c.code);
      if (hit && this.now() - hit.at < 6 * 3600 * 1000) { rows.push({ ...c, view: hit.view }); continue; }
      try { const view = cotView(parseCot(await this.json(cotUrl(c.code)))); this.cot.set(c.code, { at: this.now(), view }); rows.push({ ...c, view }); }
      catch (e) { rows.push({ ...c, view: null, problem: `Could not load the report: ${(e as Error).message}` }); }
    }
    return { symbol, rows, source };
  }
  private earn: { at: number; rows: Earning[] } | null = null;
  /**
   * Companies reporting in the next two weeks. `key` is the user's own Finnhub key: it is sent in a header to finnhub.io only,
   * never put in the address, never logged and never part of an error message. Kept for six hours.
   */
  async earnings(key: string, mine: string[]): Promise<EarningsView> {
    const now = this.now(), blank = { from: '', to: '', total: 0, yours: [], coming: [] };
    if (!key) return { ready: false, note: 'needs-key', ...blank };
    if (!this.earn || now - this.earn.at > 6 * 3600 * 1000) {
      let r: Response;
      try { r = await this.fetchImpl(earningsUrl(now), { headers: { accept: 'application/json', 'X-Finnhub-Token': key }, signal: AbortSignal.timeout(20000) }); }
      catch { return { ready: false, note: 'The earnings service did not answer. It will be tried again shortly.', ...blank }; }
      if (r.status === 401 || r.status === 403) return { ready: false, note: 'The earnings service refused the key. Check it in Settings, Connections.', ...blank };
      if (r.status === 429) return { ready: false, note: 'The earnings service says the free limit was reached. It will be tried again shortly.', ...blank };
      if (!r.ok) return { ready: false, note: `The earnings service answered ${r.status}.`, ...blank };
      this.earn = { at: now, rows: parseEarnings(await r.json().catch(() => null)) };
    }
    return earningsView(this.earn.rows, mine, now);
  }
  /** Forget the kept list, so a newly saved key is tried straight away. */
  forgetEarnings() { this.earn = null; }

  /** The VIX: the US share market's expected swings, and where it sits in its own last year. Kept for 30 minutes. */
  async fearIndex(): Promise<{ level: number; view: VolView | null } | null> {
    if (this.vix && this.now() - this.vix.at < 30 * 60 * 1000) return this.vix.v;
    let v: { level: number; view: VolView | null } | null = null;
    try {
      const c = parseShares(await this.json('https://query1.finance.yahoo.com/v8/finance/chart/%5EVIX?range=2y&interval=1d'));
      const closes = c.map((x) => x.close).filter((x) => Number.isFinite(x) && x > 0).slice(-252);
      if (closes.length) { const view = volView(closes); v = { level: +closes[closes.length - 1].toFixed(2), view: view ? { ...view, atrPct: +closes[closes.length - 1].toFixed(2) } : null }; }
    } catch { v = null; }
    this.vix = { at: this.now(), v };
    return v;
  }
}
