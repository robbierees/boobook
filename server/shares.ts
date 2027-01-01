// Daily prices for shares and funds that are not on the trading account, for the screener and the mood/rotation read-out.
// Source: Yahoo Finance's public chart address. It needs no key or account, but it is not an official, documented service:
// Yahoo can change or limit it without notice, so every failure is reported per ticker and nothing else depends on it.
// Answer shape checked against the live service on 29/12/2026:
//   { chart: { result: [ { meta, timestamp: number[], indicators: { quote: [ { open, high, low, close, volume } ], adjclose: [ { adjclose } ] } } ], error } }
// Read-only: this file can only GET the one address built by shareUrl.
import type { Candle } from '../shared/types';
import { cleanTicker } from '../shared/sharelists';
import { YAHOO_OFF } from '../shared/yahoo';

export function shareUrl(ticker: string): string {
  const t = cleanTicker(ticker);
  if (!t) throw new Error(`"${String(ticker).slice(0, 20)}" is not a share ticker`);
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?range=10y&interval=1d`;
}
/**
 * Daily candles, oldest first. Days with a missing figure (today, before the close) are left out. Adjusted for splits always, and for
 * dividends unless `traded` is set: returns need the dividends put back in, but a chart's levels must sit on prices that really traded.
 */
export function parseShares(body: unknown, traded = false): Candle[] {
  const r = (body as any)?.chart?.result?.[0], q = r?.indicators?.quote?.[0], adj = r?.indicators?.adjclose?.[0]?.adjclose;
  if (!r || !Array.isArray(r.timestamp) || !q) throw new Error(String((body as any)?.chart?.error?.description || 'no prices in the answer').slice(0, 80));
  const off = Number(r.meta?.gmtoffset) || 0, day = (t: number) => Math.floor((t + off) / 86400), out: Candle[] = [], num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  for (let i = 0; i < r.timestamp.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (!num(o) || !num(h) || !num(l) || !num(c) || !num(r.timestamp[i])) continue;
    const k = !traded && num(adj?.[i]) ? adj[i] / c : 1;
    const x = { time: r.timestamp[i], open: o * k, high: h * k, low: l * k, close: c * k, volume: typeof q.volume?.[i] === 'number' ? q.volume[i] : 0 }, was = out[out.length - 1];
    // until the next trading day Yahoo can send the newest day twice: once as a candle and once as a live price. It is one day, so the two are made one.
    if (was && day(was.time) === day(x.time)) { was.high = Math.max(was.high, x.high); was.low = Math.min(was.low, x.low); was.close = x.close; was.volume = Math.max(was.volume, x.volume); } else out.push(x);
  }
  return out;
}
/** Daily candles -> weekly ones (Monday to Friday, UTC weeks), stamped Monday 00:00 UTC. */
export function weekly(daily: Candle[]): Candle[] {
  const out: Candle[] = [], WEEK = 7 * 86400, start = (t: number) => Math.floor((t - 4 * 86400) / WEEK) * WEEK + 4 * 86400; // 1 Jan 1970 was a Thursday
  for (const d of daily) {
    const w = start(d.time), last = out[out.length - 1];
    if (last && last.time === w) { last.high = Math.max(last.high, d.high); last.low = Math.min(last.low, d.low); last.close = d.close; last.volume += d.volume; }
    else out.push({ ...d, time: w });
  }
  return out;
}

/** What a share or fund has paid, by its own calendar day, out of a price answer asked for with events=div. */
export function paidFrom(body: unknown): { day: string; amount: number }[] {
  const r = (body as any)?.chart?.result?.[0], off = Number(r?.meta?.gmtoffset) || 0;
  return (Object.values(r?.events?.dividends || {}) as any[]).filter((x) => x?.date > 0 && x?.amount > 0).map((x) => ({ day: new Date((x.date + off) * 1000).toISOString().slice(0, 10), amount: x.amount as number })).sort((a, b) => a.day.localeCompare(b.day));
}
/** One ticker's daily candles straight from the service: no keeping, no pacing. Throws a plain reason on failure. */
export async function fetchShare(ticker: string, fetchImpl: typeof fetch = fetch): Promise<Candle[]> { return parseShares(await shareBody(shareUrl(ticker), fetchImpl)); }
const fetchBoth = async (ticker: string, fetchImpl: typeof fetch): Promise<Both> => { const b = await shareBody(shareUrl(ticker), fetchImpl); return { candles: parseShares(b), traded: parseShares(b, true) }; };
interface Both { candles: Candle[]; /** the same days at the prices that traded */ traded: Candle[] }
/** The same with every payment it has made. */
export async function fetchPaid(ticker: string, fetchImpl: typeof fetch = fetch): Promise<{ daily: Candle[]; paid: { day: string; amount: number }[] }> { const b = await shareBody(`${shareUrl(ticker)}&events=div`, fetchImpl); return { daily: parseShares(b), paid: paidFrom(b) }; }
async function shareBody(url: string, fetchImpl: typeof fetch): Promise<unknown> {
  const r = await fetchImpl(url, { headers: { 'user-agent': 'Mozilla/5.0 (Boobook charts)' }, signal: AbortSignal.timeout(20000) });
  if (r.status === 404) throw new Error('no such ticker');
  if (r.status === 429) throw new Error('the price service is busy, try again in a few minutes');
  if (!r.ok) throw new Error(`the price service answered ${r.status}`);
  return r.json();
}

const KEEP_MS = 30 * 60 * 1000;
export class SharePrices {
  /** may Yahoo Finance be read? (Settings, companyYahoo) */ yahooOn: () => boolean = () => true;
  private cache = new Map<string, { at: number } & Both>();
  private busy = new Map<string, Promise<Both>>();
  private last = 0;
  constructor(private fetchImpl: typeof fetch = fetch, private now: () => number = () => Date.now(), private gapMs = 250) {}
  /** At most four requests a second, whoever is asking. */
  private async turn() { const wait = Math.max(0, this.last + this.gapMs - this.now()); this.last = this.now() + wait; if (wait) await new Promise((r) => setTimeout(r, wait)); }
  /** Daily candles for one ticker with dividends put back in, kept for half an hour. */
  async daily(ticker: string): Promise<Candle[]> { return (await this.read(ticker)).candles; }
  /** The prices that really traded, for charts and levels. */
  async traded(ticker: string, tf: 'D' | 'W'): Promise<Candle[]> { const d = (await this.read(ticker)).traded; return tf === 'W' ? weekly(d) : d; }
  private read(ticker: string): Promise<Both> {
    if (!this.yahooOn()) return Promise.reject(new Error(YAHOO_OFF));
    shareUrl(ticker); // throws on anything that is not a ticker
    const key = cleanTicker(ticker)!, hit = this.cache.get(key);
    if (hit && this.now() - hit.at < KEEP_MS) return Promise.resolve(hit);
    let job = this.busy.get(key);
    if (!job) {
      job = (async () => {
        await this.turn();
        const got = await fetchBoth(key, this.fetchImpl);
        if (this.cache.size > 400) this.cache.clear();
        this.cache.set(key, { at: this.now(), ...got });
        return got;
      })().finally(() => this.busy.delete(key));
      this.busy.set(key, job);
    }
    return job;
  }
  async candles(ticker: string, tf: 'D' | 'W'): Promise<Candle[]> { const d = await this.daily(ticker); return tf === 'W' ? weekly(d) : d; }
}
