// The history database: every 15-minute and daily candle the broker will give, back to 2015, for every market that is not a
// share (and for favourite shares). It fills slowly behind everything else, is checked as it goes in, and a day that fails a
// check is never used. Read only: it asks for candles and nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { AUDIT_VERSION, auditDays, type Audit } from '../shared/historyaudit';
import { sectionOf } from '../shared/markets';
import { isShareSymbol } from '../shared/sharelists';
import type { Candle, SymbolInfo } from '../shared/types';
import type { App } from './app';
import { storeMarkets } from './candlestore';
import { DATA, log } from './store';

type Row = [time: number, open: number, high: number, low: number, close: number, volume: number];
const DAY = 86400, STEP = 900, ASK = 4000, MIN_FREE = 2e9;
/** Nothing older is asked for: the oldest years are thin at most brokers, and markets behaved differently. */
export const DEEP_FROM = Date.UTC(2015, 0, 1) / 1000;
const yearOf = (t: number) => new Date(t * 1000).getUTCFullYear(), yearStart = (y: number) => Date.UTC(y, 0, 1) / 1000;

export interface MarketState {
  /** every candle from `from` to `to` has been asked for */ from: number; to: number;
  /** the broker has nothing older */ whole: boolean; at: number; audit?: Audit; problem?: string;
}
export interface HistoryStatus { markets: number; done: number; now?: string; candles: number; at: number; problem?: string }

/** Favourites first, then the main markets, then everything else that is not a share. */
export function deepMarkets(all: SymbolInfo[], favourites: string[]): string[] {
  const names = new Set(all.map((s) => s.name)), fav = favourites.filter((s) => names.has(s) && !isShareSymbol(s));
  return [...new Set([...fav, ...storeMarkets(all, []), ...all.filter((s) => sectionOf(s.name, s.description) !== 'Shares and other').map((s) => s.name)])];
}

export class DeepHistory {
  private timer: ReturnType<typeof setTimeout> | null = null; private halt = false; private first: string[] = [];
  private states: Record<string, MarketState> = {}; status: HistoryStatus = { markets: 0, done: 0, candles: 0, at: 0 };
  /** Told when a market has new candles, so answers worked out from the old ones are dropped. */
  onMarket: ((symbol: string) => void) | null = null;
  constructor(private app: App, private dir = path.join(DATA, 'history'), private clock = () => Date.now() / 1000, private sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
    try { this.states = JSON.parse(fs.readFileSync(path.join(this.dir, 'index.json'), 'utf8')); } catch { /* nothing kept yet */ }
  }
  private name(symbol: string) { return symbol.replace(/[^\w.-]/g, '_'); }
  private file(symbol: string, part: string) { return path.join(this.dir, `${this.name(symbol)}.${part}.json.gz`); }
  private readFile(f: string): Candle[] {
    if (!fs.existsSync(f)) return [];
    return (JSON.parse(gunzipSync(fs.readFileSync(f)).toString()) as Row[]).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));
  }
  private put(f: string, text: string | Buffer) { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(`${f}.tmp`, text); fs.renameSync(`${f}.tmp`, f); }
  private writeFile(f: string, bars: Candle[]) { this.put(f, gzipSync(JSON.stringify(bars.map((c): Row => [c.time, c.open, c.high, c.low, c.close, c.volume])))); }
  private saveIndex() { this.put(path.join(this.dir, 'index.json'), JSON.stringify(this.states)); }
  state(symbol: string): MarketState | undefined { return this.states[symbol]; }
  daily(symbol: string): Candle[] { return this.readFile(this.file(symbol, 'D')); }
  /** One calendar year (UTC) of 15-minute candles. */
  year(symbol: string, y: number): Candle[] { return this.readFile(this.file(symbol, String(y))); }
  years(symbol: string): number[] { const s = this.states[symbol]; if (!s) return []; const out: number[] = []; for (let y = yearOf(s.from); y <= yearOf(s.to); y++) if (fs.existsSync(this.file(symbol, String(y)))) out.push(y); return out; }
  /** Asked for by name: goes to the front of the queue. */
  want(symbol: string) { if (!this.first.includes(symbol)) this.first.push(symbol); }

  /** Adds candles to the year files they belong to. The newest answer wins, so a candle is never kept twice. */
  private merge(symbol: string, bars: Candle[]) {
    const by = new Map<number, Candle[]>(); for (const c of bars) { const y = yearOf(c.time); by.set(y, [...(by.get(y) ?? []), c]); }
    for (const [y, list] of by) { const m = new Map(this.year(symbol, y).map((c) => [c.time, c])); for (const c of list) m.set(c.time, c); this.writeFile(this.file(symbol, String(y)), [...m.values()].sort((a, b) => a.time - b.time)); }
  }
  /** Candles that finished before `end` and start at or after `from`, newest page first. `each` is told after every page, so a stop loses nothing. */
  private async pages(symbol: string, tf: '15m' | 'D', from: number, end: number, each: (bars: Candle[], reached: number) => void): Promise<boolean> {
    const dur = tf === 'D' ? DAY : STEP; let to = end, blank = 0;
    for (let k = 0; k < 2000 && to > from; k++) {
      if (this.halt) return false;
      const got = await this.app.feed.history(symbol, tf, to, ASK), bars = got.filter((c) => c.time >= from && c.time + dur <= this.clock());
      if (got.length) { blank = 0; to = Math.min(to - 1, got[0].time); each(bars, Math.max(from, to)); }
      else { // a market can be shut for weeks, so only a long blank stretch means there is nothing older
        blank++; to -= Math.ceil(ASK * dur * 1.5); each([], Math.max(from, to)); if (blank >= (tf === 'D' ? 1 : 3)) return true;
      }
      await this.sleep(400);
    }
    return true;
  }
  /** Brings one market up to date and, the first time, all the way back. */
  async fill(symbol: string): Promise<void> {
    const now = Math.floor(this.clock()), s: MarketState = this.states[symbol] ?? { from: now, to: now, whole: false, at: 0 }, fresh = !this.states[symbol];
    let part: Candle[] = [];
    const flush = () => { if (part.length) { this.merge(symbol, part); part = []; } this.states[symbol] = s; this.saveIndex(); };
    if (!fresh) { // what is new since last time: kept whole before the mark moves, so a stop half way never leaves a hole
      const got: Candle[] = []; if (await this.pages(symbol, '15m', s.to - DAY, now, (b) => { got.push(...b); })) { part = got; s.to = now; flush(); } else return;
    }
    if (!s.whole) {
      let n = 0; const done = await this.pages(symbol, '15m', DEEP_FROM, s.from, (b, reached) => { part.push(...b); s.from = reached; if (++n % 12 === 0) flush(); });
      if (done) s.whole = true; flush(); if (!done) return;
    }
    const had = fresh ? [] : this.daily(symbol), days: Candle[] = []; if (!(await this.pages(symbol, 'D', had.length > 400 ? now - 40 * DAY : DEEP_FROM, now, (b) => { days.push(...b); }))) return;
    const m = new Map(had.map((c) => [c.time, c])); for (const c of days) m.set(c.time, c); this.writeFile(this.file(symbol, 'D'), [...m.values()].sort((a, b) => a.time - b.time));
    s.audit = await this.check(symbol); s.at = now; delete s.problem; this.states[symbol] = s; this.saveIndex(); this.onMarket?.(symbol);
  }
  /** Reads a market back from the disk and checks it (shared/historyaudit.ts). */
  async check(symbol: string): Promise<Audit> {
    const a = auditDays(this.daily(symbol)); for (const y of this.years(symbol)) { a.add(this.year(symbol, y)); await this.sleep(0); } return a.done();
  }
  /** One round: every market in turn. A market already brought up to date in the last 20 hours is skipped. */
  async pass(): Promise<void> {
    const list = deepMarkets(await this.app.feed.symbols(), this.app.settings.watchlist), left = [...list];
    const count = () => { const v = Object.values(this.states); this.status.candles = v.reduce((t, s) => t + (s.audit?.candles ?? 0), 0); this.status.done = list.filter((s) => this.states[s]?.audit).length; };
    this.status = { markets: list.length, done: 0, candles: 0, at: this.status.at }; count();
    while (!this.halt && (this.first.length || left.length)) {
      const s = this.first.shift() ?? left.shift()!, old = this.states[s]; if (old?.audit?.version === AUDIT_VERSION && old.whole && this.clock() - old.at < 20 * 3600) continue;
      if (this.app.feed.status().state !== 'live') throw new Error('the broker connection dropped');
      try { const f = fs.statfsSync(path.dirname(this.dir)); if (f.bavail * f.bsize < MIN_FREE) { this.status.problem = 'The disk is nearly full, so no more history is being kept.'; log('history: disk nearly full, stopped'); return; } } catch { /* cannot be read here */ }
      this.status.now = s;
      try { await this.fill(s); } catch (e) { const why = (e as Error).message; this.status.problem = `${s}: ${why}`; if (this.states[s]) this.states[s].problem = why; log(`history: ${s}: ${why}`); await this.sleep(5000); }
      count();
    }
    delete this.status.now; if (!this.halt) { this.status.at = Math.floor(this.clock()); log(`history: ${this.status.done} of ${this.status.markets} markets, ${this.status.candles} candles`); }
  }
  /** Starts ten minutes after the app, once the everyday top-ups are done, then every six hours. Only on a broker connection. */
  start(wait = 10 * 60000) {
    this.halt = false; if (this.timer) return;
    const go = async () => { let next = 6 * 3600000; try { if (this.app.settings.feedMode !== 'mock' && this.app.feed.status().state === 'live') await this.pass(); else next = 10 * 60000; } catch (e) { log(`history: ${(e as Error).message}`); next = 10 * 60000; } if (!this.halt) { this.timer = setTimeout(() => void go(), next); this.timer.unref?.(); } };
    this.timer = setTimeout(() => void go(), wait); this.timer.unref?.();
  }
  stop() { this.halt = true; if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
