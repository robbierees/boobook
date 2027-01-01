// Two public figures fetched from outside and kept for a while: the weekly positioning report and the fear index. Read-only, no keys.
import { HEAD, newPass, type Pass } from './yahoo';
import { contractsFor, cotUrl, cotView, parseCot, volView, type CotContract, type CotView, type VolView } from '../shared/positioning';
import { sydneyDay } from '../shared/beforeopen';
import { parseShares } from './shares';
import { ANN_LISTS, ASX_OFF, parseAnns, type Ann } from '../shared/announcements';
import { companyAhead, companyUrl, earningsUrl, earningsView, parseCompany, parseEarnings, type Earning, type EarningsView } from '../shared/earnings';

export interface PositioningAnswer { symbol: string; rows: (CotContract & { view: CotView | null; problem?: string })[]; source: string; note?: string }
export class Outside {
  private cot = new Map<string, { at: number; view: CotView | null }>();
  private vix: { at: number; v: { level: number; view: VolView | null } | null } | null = null;
  /** may the ASX's website be read? (Settings, asxAuto) */ asxOn: () => boolean = () => true; yahooOn: () => boolean = () => true;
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
  private anns: Record<'today' | 'previous', { at: number; rows: Ann[] } | null> = { today: null, previous: null };
  /**
   * Today's and the previous business day's company announcements from the ASX's own public lists, newest first.
   * Today's list is kept for 90 seconds, yesterday's for an hour. When the ASX cannot be read, `problem` says so and what was last read is returned.
   */
  async announcements(): Promise<{ rows: Ann[]; readAt: number; problem?: string }> {
    if (!this.asxOn()) throw new Error(ASX_OFF);
    let problem: string | undefined;
    for (const [which, keep] of [['today', 90_000], ['previous', 3_600_000]] as const) {
      const hit = this.anns[which];
      if (hit && this.now() - hit.at < keep) continue;
      try {
        const r = await this.fetchImpl(ANN_LISTS[which], { headers: { 'user-agent': HEAD['user-agent'], accept: 'text/html' }, signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error(`the ASX answered ${r.status}`);
        const html = await r.text(), rows = parseAnns(html);
        if (!rows.length && /<td/i.test(html) && which === 'today' && html.length > 150_000) throw new Error('the ASX page has changed and could not be read');
        this.anns[which] = { at: this.now(), rows };
      } catch (e) { if (which === 'today' || !this.anns[which]) problem = `The ASX announcements list could not be read just now (${(e as Error).message}).`; }
    }
    const seen = new Set<string>(), rows = [...(this.anns.today?.rows ?? []), ...(this.anns.previous?.rows ?? [])].filter((a) => !seen.has(`${a.code}:${a.id}`) && !!seen.add(`${a.code}:${a.id}`)).sort((a, b) => b.time - a.time);
    return { rows, readAt: Math.floor((this.anns.today?.at ?? 0) / 1000), problem };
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
  // ---- one company at a time: works for ASX shares and needs no key ----
  private pass: Pass | null = null;
  private company = new Map<string, { at: number; row: Earning | null }>();
  private filling = false;
  /** Yahoo's company pages want a visitor cookie and a matching "crumb" first. Nothing of the user's is sent. Kept for an hour. */
  private async visitor(): Promise<Pass> { if (!this.pass || this.now() - this.pass.at >= 3600 * 1000) this.pass = await newPass(this.fetchImpl, this.now()); return this.pass; }
  /**
   * Next reporting dates for a list of companies. Answers at once with what is already known and fills the rest in behind,
   * one company at a time with a pause between, so the source is never hammered. Each answer is kept for twelve hours.
   */
  /** milliseconds to wait between companies */
  pause = 350;
  companyDates(list: [ticker: string, name: string][], pause = this.pause): { rows: (Earning | null)[]; done: number; of: number } {
    const fresh = (t: string) => { const h = this.company.get(t); return h && this.now() - h.at < 12 * 3600 * 1000 ? h : null; };
    if (!this.yahooOn()) return { rows: list.map(() => null), done: list.length, of: list.length };
    const todo = list.filter(([t]) => !fresh(t));
    if (todo.length && !this.filling) {
      this.filling = true;
      void (async () => {
        try {
          for (const [t, name] of todo) {
            let v: Pass;
            try { v = await this.visitor(); } catch { break; }           // the source is not letting us in: stop, try again on a later ask
            try {
              const r = await this.fetchImpl(companyUrl(t, v.crumb), { headers: { ...HEAD, cookie: v.cookie }, signal: AbortSignal.timeout(15000) });
              if (r.status === 401 || r.status === 403) { this.pass = null; continue; }
              if (r.status === 429) break;
              this.company.set(t, { at: this.now(), row: r.ok ? parseCompany(t, await r.json().catch(() => null), name) : null });   // 404: no such company, remembered as "no date"
            } catch { /* one company failing is not the end of the list */ }
            if (pause) await new Promise((res) => setTimeout(res, pause));
          }
        } finally { this.filling = false; }
      })();
    }
    return { rows: list.map(([t]) => this.company.get(t)?.row ?? null), done: list.length - list.filter(([t]) => !this.company.has(t)).length, of: list.length };
  }
  /**
   * The whole earnings widget: your own shares and the big ASX names (no key), plus the full US list when a Finnhub key is saved.
   * `mine` are tickers written Yahoo's way (BHP.AX, AAPL).
   */
  async earningsAll(key: string, mine: [string, string][], asx: [string, string][]): Promise<EarningsView> {
    const all = [...mine, ...asx.filter(([t]) => !mine.some(([m]) => m === t))].slice(0, 90);
    const got = this.companyDates(all), by = new Map(all.map(([t], i) => [t, got.rows[i]]));
    const us = await this.earnings(key, mine.map(([t]) => t));
    const yoursCo = companyAhead(mine.map(([t]) => by.get(t)), this.now());
    const yours = [...yoursCo, ...us.yours.filter((u) => !yoursCo.some((y) => y.symbol === u.symbol))].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return { ready: true, ...(this.yahooOn() ? {} : { yahooOff: true }), from: us.from, to: us.to, total: us.total, yours, coming: us.coming, asx: companyAhead(asx.map(([t]) => by.get(t)), this.now()),
      loading: got.done < got.of ? { done: got.done, of: got.of } : undefined, usNote: us.ready ? undefined : us.note };
  }
  /** Forget the kept list, so a newly saved key is tried straight away. */
  forgetEarnings() { this.earn = null; }

  /** The VIX: the US share market's expected swings, and where it sits in its own last year. Kept for 30 minutes. */
  async fearIndex(): Promise<{ level: number; view: VolView | null } | null> {
    if (!this.yahooOn()) return null;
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
  private asx: { at: number; v: { level: number; pct: number; day: string } | null } | null = null;
  /** The S&P/ASX 200's last day: its level and its change from the close before. Kept for ten minutes. */
  async asxIndex(): Promise<{ level: number; pct: number; day: string } | null> {
    if (!this.yahooOn()) return null;
    if (this.asx && this.now() - this.asx.at < 10 * 60 * 1000) return this.asx.v;
    let v: { level: number; pct: number; day: string } | null = null;
    try {
      const c = parseShares(await this.json('https://query1.finance.yahoo.com/v8/finance/chart/%5EAXJO?range=1mo&interval=1d')), last = c[c.length - 1], was = c[c.length - 2];
      if (last && was) v = { level: last.close, pct: +(100 * (last.close / was.close - 1)).toFixed(2), day: sydneyDay(last.time) };
    } catch { v = null; }
    this.asx = { at: this.now(), v }; return v;
  }
}
