// The whole-account scan: every market the broker lists, graded both ways with the set-up checklist, round and round in the background.
// It is plain code (no AI). It asks the broker for history one request at a time with a pause between, well inside the request limits,
// and only asks again for a timeframe once a new candle of that timeframe has closed.
import type { Candle, Tf } from '../shared/types';
import { TF_SECONDS } from '../shared/timeframes';
import { trendOf } from '../shared/engine/scan';
import { CONDITIONS, gradeBars, refsOf, trendMet, type Grade, type Ref } from '../shared/engine/grade';
import { hasRoom, roomAhead } from '../shared/wake';
import { NEED, gradeBlockers, gradeMarket } from './grade';
import { scanSet } from '../shared/yourai';
import type { App } from './app';
import { load, log, save, saveCache } from './store';

export interface ScanRow { symbol: string; at: number; long: Grade; short: Grade; quiet?: boolean; /** for a direction at the sent grade: hourly candles of room before the first level in the way */ room?: { long?: number | null; short?: number | null } }
type Trend = 'up' | 'down' | 'flat' | 'none';
interface Kept { bucket: Partial<Record<Tf, number>>; trends: Partial<Record<Tf, Trend>>; refs: Partial<Record<Tf, Ref[]>>; h1: Candle[]; next: number; out?: boolean; /** too little history for the market book */ short?: boolean }
type Saved = Record<string, { b: Partial<Record<Tf, number>>; t: Partial<Record<Tf, Trend>>; r?: Partial<Record<Tf, Ref[]>> }>;

export class GradeScan {
  /** Set by the server: the paper-trade book, told about every market as it is graded. */
  paper: { names(symbols: { name: string; description?: string }[]): void; see(row: ScanRow, m15: Candle[], h1: Candle[]): void } | null = null;
  /** Set by the server: the market book, handed every daily and hourly candle this scan reads. */
  book: Pick<import('./marketbook').MarketBook, 'names' | 'has' | 'daily' | 'today' | 'cost' | 'remember'> | null = null;
  private rows = new Map<string, ScanRow>();
  private kept = new Map<string, Kept>();
  private running = false; private halt = false; private timer: ReturnType<typeof setTimeout> | null = null;
  /** Markets to grade before anything else: filled the moment a 15-minute candle has closed, the closest to a set-up first. */
  private hot: string[] = []; private hotAt = 0; private hotTook = 0; private hotFrom = 0;
  private total = 0; private done = 0; private passAt = 0; private passes = 0; private problem = '';
  /** `pause` = milliseconds to wait after each request to the broker. */
  /** `pause` = milliseconds each worker waits after a request to the broker; `workers` = how many markets are worked on at once. */
  constructor(private app: App, private pause = 100, private sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), private clock = () => Date.now() / 1000, private workers = 2) {
    // the slow timeframes (weekly, daily, 4-hour) are remembered across restarts, so a restart does not start the long first trip again
    const had = load<Saved>('gradescan', {});
    for (const [symbol, v] of Object.entries(had)) if (v && v.b && v.t && v.r) this.kept.set(symbol, { bucket: { W: v.b.W, D: v.b.D, '4h': v.b['4h'] }, trends: { W: v.t.W, D: v.t.D, '4h': v.t['4h'] }, refs: { W: v.r.W || [], D: v.r.D || [], '4h': v.r['4h'] || [] }, h1: [], next: 0 });
  }
  private remember() {
    const out: Saved = {};
    for (const [symbol, k] of this.kept) if (k.bucket.W !== undefined && k.bucket.D !== undefined && k.bucket['4h'] !== undefined) out[symbol] = { b: { W: k.bucket.W, D: k.bucket.D, '4h': k.bucket['4h'] }, t: { W: k.trends.W, D: k.trends.D, '4h': k.trends['4h'] }, r: { W: k.refs.W, D: k.refs.D, '4h': k.refs['4h'] } };
    saveCache('gradescan', out); // worked out again if lost, and large: no backup copies
  }
  /** Can either direction still reach the grade that is sent? Both trend conditions are known before the 15-minute candles are asked for. */
  private hopeless(k: Kept): boolean {
    const g = this.app.settings.grade as unknown as Record<string, unknown>;
    const on = CONDITIONS.filter((c) => c.id !== 'reward' && g[c.id] !== false).map((c) => c.id), bars = gradeBars(on.length), bar = g.sendFrom === 'B' ? bars.b : bars.a;
    const best = (long: boolean) => on.length - (on.includes('trendHigh') && !trendMet(k.trends.D, k.trends.W === 'none' ? 'flat' : k.trends.W, long) ? 1 : 0) - (on.includes('trendMid') && !trendMet(k.trends['4h'], k.trends['1h'] === 'none' ? 'flat' : k.trends['1h'], long) ? 1 : 0);
    return Math.max(best(true), best(false)) < bar;
  }

  get unset() { return !scanSet(this.app.settings.grade); }
  get on() { return this.app.settings.grade.allMarkets !== false && !this.unset; }
  start() { this.halt = false; if (!this.timer) this.timer = setTimeout(() => void this.loop(), 20000); }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; this.running = false; this.halt = true; }

  private async loop() {
    this.running = true;
    while (this.running) {
      try { if (this.on) await this.pass(); } catch (e) { this.problem = (e as Error).message; log(`gradescan: ${this.problem}`); }
      await this.sleep(this.on ? 30000 : 60000);
    }
  }

  /** Favourites, then every market that is trading and within one condition of the grade that is sent. */
  hotList(): string[] {
    const fav = this.app.settings.watchlist.filter((s) => this.rows.has(s) || this.kept.has(s)), near: [string, number][] = [];
    for (const r of this.rows.values()) { if (r.quiet || fav.includes(r.symbol)) continue; const g = r.long.met >= r.short.met ? r.long : r.short, bars = gradeBars(g.of), bar = this.app.settings.grade.sendFrom === 'B' ? bars.b : bars.a; if (g.met >= bar - 1) near.push([r.symbol, g.met]); }
    return [...fav, ...near.sort((a, b) => b[1] - a[1]).slice(0, 250).map((x) => x[0])];
  }
  /** A 15-minute candle has just closed: the markets closest to a set-up go to the front. Fifteen seconds are left for the broker to finish the candle. */
  private refill() {
    const now = this.clock(), b = Math.floor((now - 15) / 900); if (b === this.hotAt) return;
    this.hotAt = b; this.hot = this.hotList(); this.hotFrom = this.hot.length ? now : 0;
  }
  /** One trip round every market. Public so tests can drive it. */
  async pass(): Promise<void> {
    const listed = await this.app.feed.symbols(); this.paper?.names(listed); this.book?.names(listed);
    const all = listed.map((s) => s.name).filter((n) => !n.startsWith('$'));
    const fav = new Set(this.app.settings.watchlist);
    const list = [...all.filter((n) => fav.has(n)), ...all.filter((n) => !fav.has(n))].slice(0, 2000); // favourites first; 2000 is a ceiling for memory
    this.total = list.length; this.done = 0; this.problem = '';
    for (const n of [...this.rows.keys()]) if (!all.includes(n)) { this.rows.delete(n); this.kept.delete(n); }
    let failed = 0, next = 0, stop = false;
    const work = async () => {
      while (!stop && next < list.length) {
        if (!this.on || this.halt) return;
        // the closest markets are kept fresh all the way through a long trip: re-graded as soon as a new 15-minute candle has closed
        this.refill();
        const first = this.hot.shift(); if (first) { try { await this.one(first); } catch { await this.sleep(this.pause); /* it comes round again in the trip */ } if (!this.hot.length && this.hotFrom) { this.hotTook = Math.round(this.clock() - this.hotFrom); this.hotFrom = 0; } continue; }
        const i = next++, symbol = list[i];
        if (i > 0 && i % 200 === 0) this.remember();
        try { await this.one(symbol); failed = 0; }
        catch (e) {
          const msg = (e as Error).message;
          if (/BLOCKED/i.test(msg)) { this.problem = 'The broker asked for a pause; waiting a minute.'; await this.sleep(60000); }
          else if (++failed >= 8) { this.problem = `Stopped this pass after 8 failures in a row: ${msg}`; stop = true; }
          else await this.sleep(this.pause);
        }
        this.done++;
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, this.workers) }, () => work()));
    this.remember(); this.book?.remember();
    this.passAt = Math.floor(this.clock()); this.passes++;
  }

  private busy = new Map<string, Promise<void>>();
  /** One market at a time: a second worker that reaches a market already being read waits for it instead of asking the broker again. */
  private one(symbol: string): Promise<void> {
    const going = this.busy.get(symbol); if (going) return going;
    const p = this.look(symbol).finally(() => this.busy.delete(symbol)); this.busy.set(symbol, p); return p;
  }
  private async look(symbol: string) {
    const now = this.clock();
    let k = this.kept.get(symbol); if (!k) { k = { bucket: {}, trends: {}, refs: {}, h1: [], next: 0 }; this.kept.set(symbol, k); }
    if (now < k.next) return; // a market that is shut is looked at again once an hour
    const need = Object.fromEntries(NEED) as Record<Tf, number>;
    const fetch = async (tf: Tf) => { const c = await this.app.closedCandles(symbol, tf, tf === 'D' && this.book ? Math.max(need.D, 330) : need[tf]); await this.sleep(this.pause); return c; };
    // longer timeframes: asked for again only when a new candle of that timeframe has closed
    for (const tf of ['W', 'D', '4h', '1h'] as Tf[]) {
      const b = Math.floor(now / (tf === 'W' ? 86400 : TF_SECONDS[tf])); // the week's candle is checked once a day
      if (k.bucket[tf] === b && (tf !== 'D' || !this.book || this.book.has(symbol) || k.short)) continue;
      const all = await fetch(tf), c = all.slice(-need[tf]); // the grade always sees the same number of candles
      k.trends[tf] = c.length < 55 ? 'none' : trendOf(c);
      // the trend lines, zones and channel edges of the slow charts are kept with the trend, so the candles need not be
      if (tf === 'D' && this.book) { this.book.daily(symbol, all); k.short = !this.book.has(symbol); }
      let again = false; if (tf === '1h' && this.book) again = !this.book.today(symbol, c); // a day is missing: the daily candles are read again next time
      if (tf === '1h' && this.book && c.length && now - (c[c.length - 1].time + 3600) < 3600) await this.book.cost(symbol).catch(() => undefined); // trading right now: note the spread
      if (tf === '1h') k.h1 = c; else k.refs[tf] = refsOf(c, tf, { ...this.app.settings.engine });
      k.bucket[tf] = b; if (again) delete k.bucket.D;
      if (tf === '1h' && c.length && c[c.length - 1].time === (b - 2) * 3600 && now % 3600 < 180) delete k.bucket['1h']; // the broker had not finished the newest candle: asked for again next time round
    }
    // if neither direction can still reach the grade that is sent, its 15-minute candles are not asked for until the next hour's candle
    if (this.hopeless(k)) { k.out = true; this.rows.delete(symbol); k.next = (Math.floor(now / 3600) + 1) * 3600; return; }
    k.out = false;
    const b15 = Math.floor(now / 900);
    if (k.bucket['15m'] === b15 && this.rows.has(symbol)) return; // nothing new has closed since it was graded
    const m15 = await fetch('15m');
    if (m15.length < 60) { this.rows.delete(symbol); k.next = now + 6 * 3600; return; }
    const late = m15[m15.length - 1].time === (b15 - 2) * 900 && now % 900 < 180; // the same for the 15-minute candle
    const quiet = now - (m15[m15.length - 1].time + 900) > 3 * 3600;
    k.next = quiet ? now + 3600 : 0; if (late) delete k.bucket['15m']; else k.bucket['15m'] = b15;
    const candles = { '15m': m15, '1h': k.h1 }, trends = { W: k.trends.W, D: k.trends.D, '4h': k.trends['4h'] };
    const ask = { noReward: true, candles, trends, refs: { W: k.refs.W || [], D: k.refs.D || [], '4h': k.refs['4h'] || [] }, blockers: [] as string[] };
    const before = this.rows.get(symbol), row: ScanRow = { symbol, at: Math.floor(now), quiet, long: await gradeMarket(this.app, symbol, { direction: 'long', ...ask }), short: await gradeMarket(this.app, symbol, { direction: 'short', ...ask }) };
    if (this.sendable(row.long) || this.sendable(row.short)) {
      const engine = { ...this.app.settings.engine }, all = [...ask.refs.W, ...ask.refs.D, ...ask.refs['4h'], ...refsOf(k.h1, '1h', engine), ...refsOf(m15, '15m', engine)], p = m15[m15.length - 1].close;
      row.room = { long: roomAhead(all, k.h1, p, true), short: roomAhead(all, k.h1, p, false) };
    }
    this.rows.set(symbol, row); this.note(symbol, before, row, now);
    try { this.paper?.see(row, m15, k.h1); } catch (e) { log(`paper: ${(e as Error).message}`); }
  }

  /** Markets that have just reached the grade that is sent, waiting for the AI to look: symbol|direction to when and how many conditions. */
  private ready = new Map<string, { symbol: string; direction: 'long' | 'short'; met: number; of: number; at: number }>();
  /** When each symbol|direction was last handed over, so the same one is not raised again for four hours. */
  private raised = new Map<string, number>(Object.entries(load<Record<string, number>>('gradescan-raised', {}))); // kept on disk, so an update or restart does not raise the same market again
  private sendable(g: Grade) { return g.grade === 'A' || (g.grade === 'B' && this.app.settings.grade.sendFrom === 'B'); }
  /** At the sent grade and with clear room in front of it: only then is the AI asked to look. */
  private worth(r: ScanRow, d: 'long' | 'short') { return this.sendable(r[d]) && hasRoom(r.room?.[d]); }
  private blockedAhead = 0; private blockedFrom = 0;
  private note(symbol: string, before: ScanRow | undefined, row: ScanRow, now: number) {
    for (const d of ['long', 'short'] as const) {
      const key = `${symbol}|${d}`, g = row[d];
      if (row.quiet || !this.worth(row, d)) {
        if (!row.quiet && this.sendable(g) && !(before && this.sendable(before[d]))) { if (now - this.blockedFrom > 86400) { this.blockedFrom = now; this.blockedAhead = 0; } this.blockedAhead++; }
        this.ready.delete(key); continue;
      }
      if (before && !before.quiet && this.worth(before, d)) continue; // it already was: only the moment it gets there counts
      if (now - (this.raised.get(key) ?? 0) < 4 * 3600) continue;
      this.ready.set(key, { symbol, direction: d, met: g.met, of: g.of, at: Math.floor(now) });
    }
  }
  /** The best market that has just reached the sent grade and is still there, or null. Taking it means it is not offered again for four hours. */
  takeReady(now = this.clock(), only?: string | ((symbol: string) => boolean)): { symbol: string; direction: 'long' | 'short'; met: number; of: number } | null {
    for (const [key, r] of this.ready) { const row = this.rows.get(r.symbol); if (now - r.at > 45 * 60 || !row || row.quiet || !this.worth(row, r.direction)) this.ready.delete(key); } // gone stale
    const best = [...this.ready.entries()].filter(([, r]) => !only || (typeof only === 'string' ? r.symbol === only : only(r.symbol))).sort((a, z) => z[1].met / z[1].of - a[1].met / a[1].of || a[1].at - z[1].at)[0];
    if (!best) return null;
    this.ready.delete(best[0]); this.raised.set(best[0], now);
    for (const [k, t] of this.raised) if (now - t > 4 * 3600) this.raised.delete(k);
    save('gradescan-raised', Object.fromEntries(this.raised));
    const row = this.rows.get(best[1].symbol)![best[1].direction];
    return { symbol: best[1].symbol, direction: best[1].direction, met: row.met, of: row.of };
  }
  waiting() { return this.ready.size; }
  has(symbol: string) { return this.rows.has(symbol); }
  /** Best first: the better direction of every market that is trading. Blockers (news, trading plan) are looked up for the ones returned. */
  async best(most = 10, only?: (symbol: string) => boolean): Promise<{ symbol: string; at: number; grade: Grade }[]> {
    if (this.unset) return [];
    const out = [...this.rows.values()].filter((r) => !r.quiet && (!only || only(r.symbol))).flatMap((r) => [{ symbol: r.symbol, at: r.at, grade: r.long }, { symbol: r.symbol, at: r.at, grade: r.short }])
      .sort((a, b) => b.grade.met / b.grade.of - a.grade.met / a.grade.of || b.at - a.at).slice(0, most);
    const now = Math.floor(this.clock());
    return Promise.all(out.map(async (x) => ({ ...x, grade: { ...x.grade, blockers: await gradeBlockers(this.app, x.symbol, now).catch(() => []) } })));
  }
  /** How many of one kind of market have been graded, and how many of those are trading now. */
  countOf(only: (symbol: string) => boolean) { const mine = [...this.rows.values()].filter((r) => only(r.symbol)); return { graded: mine.length, trading: mine.filter((r) => !r.quiet).length }; }
  status() {
    const live = [...this.rows.values()].filter((r) => !r.quiet).length;
    return { on: this.on, unset: this.unset, markets: this.total, ruledOut: [...this.kept.values()].filter((k) => k.out).length, graded: this.rows.size, trading: live, waitingForAi: this.ready.size, blockedAhead: this.blockedAhead, near: this.hotList().length, nearTook: this.hotTook, doneThisPass: this.done, lastPassAt: this.passAt, passes: this.passes, problem: this.problem };
  }
}
