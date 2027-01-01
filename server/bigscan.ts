// Whole-market share scan: every ASX share or every US share, read once in the background and kept on disk,
// so the screener can filter thousands of shares instantly.
// Lists of shares come from the exchanges' own public files (checked live 29/12/2026):
//   ASX:  https://asx.api.markitdigital.com/asx-research/1.0/companies/directory/file   ("ASX code","Company name","GICs industry group","Listing date","Market Cap")
//         fallback https://www.asx.com.au/asx/research/ASXListedCompanies.csv   ("Company name,ASX code,GICS industry group" after two header lines)
//   US:   https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt and otherlisted.txt   (pipe-separated, with Test Issue and ETF columns)
//   With Yahoo switched on, both lists and the company figures come from Yahoo's own list instead (server/yahoo.ts), so the ASX's site is not needed.
// Prices come from server/shares.ts. Read-only.
import type { Candle } from '../shared/types';
import { SCREEN_CANDLES, screenOne, type ScreenResult, type ScreenRow } from '../shared/screener';
import { BIG_LISTS, isBigList } from '../shared/scans';
import { ASX_OFF } from '../shared/announcements';
import { cleanTicker } from '../shared/sharelists';
import { fetchPaid, fetchShare, weekly } from './shares';
import { load, save } from './store';
import { YAHOO_OFF } from '../shared/yahoo';
import type { Bulk } from './yahoo';
import { ETFS, type AsxRow } from '../shared/cheap';
import { backReturn, doubtDay, paidYield } from '../shared/etfs';
import { sydneyDay } from '../shared/beforeopen';

const LIST_URLS: Record<string, string[]> = {
  // the ASX's company directory (code, name, industry group, listing date, market value) and its older plain list, which also carries funds: the two are merged, and either alone is enough
  'shares-asx-all': ['https://asx.api.markitdigital.com/asx-research/1.0/companies/directory/file', 'https://www.asx.com.au/asx/research/ASXListedCompanies.csv'],
  'shares-us-all': ['https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt', 'https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt'],
};
const tidy = (n: string) => n.replace(/\s+/g, ' ').trim().replace(/[ .,]+$/, '').slice(0, 60);
const title = (n: string) => tidy(n.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Limited|Ltd)\b\.?/g, '').replace(/\bReit\b/g, 'REIT'));
export type Listed = [ticker: string, name: string, sector?: string, cap?: number];
const sectorName = (x: string | undefined) => { const t = tidy(x || ''); return !t || /^not applic/i.test(t) || /^class pend/i.test(t) ? undefined : t; };
/** The ASX's own list, in either layout: ticker as the price service writes it, company name, industry group and (directory file only) company value. */
export function parseAsxList(csv: string): Listed[] {
  const out: Listed[] = [];
  for (const line of csv.split(/\r?\n/)) {
    const dir = /^"([A-Z0-9]{3,4})","([^"]+)","([^"]*)","[^"]*",(\d+)?/.exec(line);
    if (dir) { out.push([`${dir[1]}.AX`, title(dir[2]), sectorName(dir[3]), dir[4] ? Number(dir[4]) : undefined]); continue; }
    const m = /^"([^"]+)","([A-Z0-9]{3,4})","([^"]*)"/.exec(line);
    if (m) out.push([`${m[2]}.AX`, title(m[1]), sectorName(m[3])]);
  }
  return out;
}
/** A Nasdaq symbol-directory file. Keeps ordinary shares; leaves out test issues, funds, warrants, units, rights, preferred shares and notes. */
export function parseUsList(text: string): Listed[] {
  const lines = text.split(/\r?\n/), head = (lines[0] || '').split('|'), col = (n: string) => head.indexOf(n);
  const sym = Math.max(col('Symbol'), col('ACT Symbol')), name = col('Security Name'), test = col('Test Issue'), etf = col('ETF'), out: Listed[] = [];
  if (sym < 0 || name < 0) return out;
  for (const line of lines.slice(1)) {
    const c = line.split('|');
    if (c.length < head.length || c[test] !== 'N' || c[etf] !== 'N' || !/^[A-Z]{1,5}$/.test(c[sym])) continue;
    if (/warrant|\bunits?\b|\brights?\b|preferred|depositary shares? .*(preferred|series)|notes? due|debenture|%|\btrust preferred\b/i.test(c[name])) continue;
    out.push([c[sym], tidy(c[name].split(' - ')[0].replace(/,? (Inc|Corp|Corporation|Ltd|plc|N\.V\.|S\.A\.)\.?( .*)?$/i, (m) => m.split(' ').slice(0, 2).join(' ')).replace(/ (Common Stock|Ordinary Shares?|Class A.*|American Depositary.*)$/i, ''))]);
  }
  return out;
}
/** Enough money changing hands to matter: the average day's turnover over the last 20 days. */
export const turnover = (daily: Candle[]): number => { const d = daily.slice(-20); return d.length ? d.reduce((a, c) => a + c.close * c.volume, 0) / d.length : 0; };
export const MIN_TURNOVER = 500_000;
/** ASX penny shares trade far less, so the bar is low there and the screener says when a share is thinly traded. */
export const MIN_BY_LIST: Record<string, number> = { 'shares-asx-all': 20_000, 'shares-us-all': 500_000 };

interface Kept { at: number; started: number; total: number; done: number; failed: number; thin: number; names: Record<string, string>; D: ScreenRow[]; W: ScreenRow[]; note?: string; /** the whole ASX list, thinly traded shares too */ every?: AsxRow[]; everyAt?: number }
export interface BigStatus { /** the ASX's list may not be read (Settings, asxAuto) */ off?: string; list: string; name: string; running: boolean; done: number; total: number; at: number; kept: number; note?: string }
/** A fund's returns with its payments put back in, and what it paid over the year. */
export function fundFacts(daily: Candle[], paid: { day: string; amount: number }[]): Partial<ScreenRow> {
  const last = daily[daily.length - 1], doubt = doubtDay(daily, paid), from = doubt ? daily.findIndex((c) => sydneyDay(c.time) >= doubt) : 0, good = from > 0 ? daily.slice(from) : daily, m1 = backReturn(good, 1), y1 = backReturn(good, 12), y5 = backReturn(good, 60);
  return { doubt, m1, y1, y5, paid: y1 === undefined ? undefined : paidYield(paid, sydneyDay(last.time), last.close) }; // a blank is written too, so the scan's own rougher gain never stands in for it
}
const everyRow = (b: Bulk): AsxRow => [b.ticker, b.name, b.sector, b.cap, b.price, b.changePct, Math.round(b.turnover), [b.value ?? 0, b.time, b.edge ?? 0]];
export class BigScan {
  asxOn: () => boolean = () => true; yahooOn: () => boolean = () => true;
  /** a whole market with company figures in a few requests (server/yahoo.ts); without it the exchanges' own lists are used */ bulk?: (list: string) => Promise<Bulk[]>;
  private running = new Map<string, { done: number; total: number; stop: boolean }>();
  constructor(private fetchImpl: typeof fetch = fetch, private gapMs = 220, private keep: { load: typeof load; save: typeof save } = { load, save }, private lanes = 3) {}
  private kept(list: string): Kept | null { return this.keep.load<Kept | null>(`bigscan-${list}`, null); }
  status(list: string): BigStatus {
    const k = this.kept(list), r = this.running.get(list);
    const off = !this.yahooOn() ? YAHOO_OFF : list === 'shares-asx-all' && !this.bulk && !this.asxOn() ? ASX_OFF : '';
    return { ...(off ? { off } : {}), list, name: BIG_LISTS.find((l) => l.id === list)?.name || list, running: !!r, done: r ? r.done : k?.done ?? 0, total: r ? r.total : k?.total ?? 0, at: k?.at ?? 0, kept: k?.D.length ?? 0, note: k?.note };
  }
  /** What the screener shows for a whole-market list: the rows kept from the last scan. */
  result(list: string, tf: 'D' | 'W'): ScreenResult {
    const k = this.kept(list), r = this.running.get(list);
    if (!k) return { at: Math.floor(Date.now() / 1000), tf, universe: list, scanned: 0, available: 0, rows: [], problems: [], shares: true, names: {}, note: r ? `The first scan is running: ${r.done} of ${r.total} shares read so far.` : 'This list has not been scanned yet. Press "Scan the whole market now". It runs in the background and takes several minutes.' };
    return { at: k.at, tf, universe: list, scanned: k.done, available: k.total, rows: k[tf], problems: [], shares: true, names: k.names, note: `${k[tf].length} shares kept out of ${k[tf].length + k.thin + k.failed}: ${k.thin} trade too little to matter${k.failed ? ` and ${k.failed} had no prices` : ''}.${r ? ` A new scan is running: ${r.done} of ${r.total}.` : ''}${k.note ? ` ${k.note}` : ''}` };
  }
  /** Every share in the list, whether or not it trades enough to be scanned. */
  every(list: string): { at: number; rows: AsxRow[] } { const k = this.kept(list); return { at: k?.everyAt ?? 0, rows: k?.every ?? [] }; }
  private fresh: Promise<void> | null = null;
  /** Reads every share's price again without the candles: a dozen requests. Used while the market is open. */
  again(list: string): Promise<void> {
    if (!this.bulk || !this.yahooOn() || this.running.has(list) || !this.kept(list)) return Promise.resolve();
    return (this.fresh ??= this.bulk(list).then((got) => { const k = this.kept(list); if (k && !this.running.has(list)) this.keep.save<Kept>(`bigscan-${list}`, { ...k, every: got.map(everyRow), everyAt: Math.floor(Date.now() / 1000) }); }).finally(() => { this.fresh = null; }));
  }
  async tickers(list: string): Promise<Listed[]> {
    if (list === 'shares-asx-all' && !this.asxOn()) throw new Error(ASX_OFF);
    const out = new Map<string, Listed>(), asx = list === 'shares-asx-all';
    let problem = '';
    for (const url of LIST_URLS[list] || []) {
      try {
        const r = await this.fetchImpl(url, { headers: { 'user-agent': 'Mozilla/5.0 (Boobook charts)' }, signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error(`the exchange's list answered ${r.status}`);
        const body = await r.text();
        for (const row of asx ? parseAsxList(body) : parseUsList(body)) if (cleanTicker(row[0]) === row[0]) { const had = out.get(row[0]); out.set(row[0], had ? [had[0], had[1], had[2] ?? row[2], had[3] ?? row[3]] : row); }
      } catch (e) { problem = (e as Error).message; if (!asx) throw e; } // the US list is two files and needs both; either ASX file alone will do
    }
    if (out.size < 50) throw new Error(problem || "the exchange's list came back almost empty");
    return [...out.values()];
  }
  stop(list: string) { const r = this.running.get(list); if (r) r.stop = true; }
  /** Starts a scan unless one is running. Resolves when it has finished. */
  start(list: string): Promise<BigStatus> {
    if (!isBigList(list)) return Promise.reject(new Error('That is not a whole-market list'));
    if (!this.yahooOn()) return Promise.reject(new Error(YAHOO_OFF));
    if (this.running.has(list)) return Promise.resolve(this.status(list));
    const state = { done: 0, total: 0, stop: false };
    this.running.set(list, state);
    return (async () => {
      const started = Math.floor(Date.now() / 1000), names: Record<string, string> = {}, D: ScreenRow[] = [], W: ScreenRow[] = [];
      let failed = 0, thin = 0, busyInARow = 0, note: string | undefined, every: Pick<Kept, 'every' | 'everyAt'> = {};
      try {
        const facts = new Map<string, Partial<ScreenRow>>(), least = this.bulk ? MIN_BY_LIST[list] ?? MIN_TURNOVER : MIN_TURNOVER; let all: Listed[];
        if (this.bulk) {
          const got = await this.bulk(list), busy = got.filter((b) => b.turnover >= least); thin = got.length - busy.length; all = busy.map((b) => [b.ticker, b.name, b.sector, b.cap]);
          if (list === 'shares-asx-all') every = { every: got.map(everyRow), everyAt: started };
          for (const b of busy) facts.set(b.ticker, { ...(b.pe ? { pe: b.pe } : {}), ...(b.pb ? { pb: b.pb } : {}), ...(b.yieldPct ? { yieldPct: b.yieldPct } : {}), ...(b.high52 ? { fromHigh: +Math.max(0, 100 * (1 - b.price / b.high52)).toFixed(1) } : {}), ...(b.low52 ? { fromLow: +Math.max(0, 100 * (b.price / b.low52 - 1)).toFixed(1) } : {}) });
          // the first time, prices and company figures show at once; gains, trend and rules fill in when the candles have been read
          if (!this.kept(list)?.D.some((r) => r.spark)) this.keep.save<Kept>(`bigscan-${list}`, { at: started, started, total: all.length, done: 0, failed: 0, thin, names: Object.fromEntries(busy.map((b) => [b.ticker, b.name])), D: busy.map((b) => ({ symbol: b.ticker, section: b.name, close: b.price, time: b.time, changePct: b.changePct, rsi: null, score: null, atrPct: null, hits: [], ...(b.sector ? { sector: b.sector } : {}), ...(b.cap ? { cap: b.cap } : {}), turnover: b.turnover, ...facts.get(b.ticker) })), W: [], ...every });
          else if (every.every) this.keep.save<Kept>(`bigscan-${list}`, { ...this.kept(list)!, ...every });
        } else all = await this.tickers(list);
        state.total = all.length;
        let next = 0;
        const worker = async () => {
          while (next < all.length && !state.stop && !note) {
            const [t, n, sector, cap] = all[next++];
            await new Promise((r) => setTimeout(r, this.gapMs));
            try {
              const fund = sector === ETFS, got = fund ? await fetchPaid(t, this.fetchImpl) : null, daily = got?.daily ?? await fetchShare(t, this.fetchImpl), now = Date.now() / 1000;
              busyInARow = 0;
              const traded = Math.round(turnover(daily));
              if (daily.length < 60 || now - daily[daily.length - 1].time > 10 * 86400 || traded < least) thin++;
              else {
                const d = screenOne(t, n, daily.slice(-SCREEN_CANDLES), 'D', now), w = screenOne(t, n, weekly(daily).slice(-SCREEN_CANDLES), 'W', now);
                const extra = { ...(sector ? { sector } : {}), ...(cap ? { cap } : {}), turnover: traded, ...facts.get(t), ...(got && daily.length ? fundFacts(daily, got.paid) : {}) };
                if (d) { D.push({ ...d, ...extra }); names[t] = n; } if (w) W.push({ ...w, ...extra });
              }
            } catch (e) {
              failed++;
              if (/busy/.test((e as Error).message)) { if (++busyInARow >= 6) note = 'The price service asked us to slow down, so the scan stopped early. Try again later.'; else await new Promise((r) => setTimeout(r, this.gapMs * 100)); }
            }
            state.done++;
          }
        };
        await Promise.all(Array.from({ length: this.lanes }, worker)); // a few at a time: quick enough, and gentle on a free service
        if (state.stop && !note) note = 'The scan was stopped early.';
        D.sort((x, y) => x.symbol.localeCompare(y.symbol)); W.sort((x, y) => x.symbol.localeCompare(y.symbol));
        if (D.length || !this.kept(list)) this.keep.save<Kept>(`bigscan-${list}`, { at: Math.floor(Date.now() / 1000), started, total: state.total, done: state.done, failed, thin, names, D, W, note, ...every });
      } finally { this.running.delete(list); }
      return this.status(list);
    })();
  }
}
