// The whole-account scan: every market the broker lists, graded both ways with the set-up checklist, round and round in the background.
// It is plain code (no AI). It asks the broker for history one request at a time with a pause between, well inside the request limits,
// and only asks again for a timeframe once a new candle of that timeframe has closed.
import type { Candle, Tf } from '../shared/types';
import { TF_SECONDS } from '../shared/timeframes';
import { trendOf } from '../shared/engine/scan';
import type { Grade } from '../shared/engine/grade';
import { NEED, gradeBlockers, gradeMarket } from './grade';
import type { App } from './app';
import { log } from './store';

export interface ScanRow { symbol: string; at: number; long: Grade; short: Grade; quiet?: boolean }
type Trend = 'up' | 'down' | 'flat' | 'none';
interface Kept { bucket: Partial<Record<Tf, number>>; trends: Partial<Record<Tf, Trend>>; h1: Candle[]; next: number }

export class GradeScan {
  private rows = new Map<string, ScanRow>();
  private kept = new Map<string, Kept>();
  private running = false; private halt = false; private timer: ReturnType<typeof setTimeout> | null = null;
  private total = 0; private done = 0; private passAt = 0; private passes = 0; private problem = '';
  /** `pause` = milliseconds to wait after each request to the broker. */
  constructor(private app: App, private pause = 300, private sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), private clock = () => Date.now() / 1000) {}

  get on() { return this.app.settings.grade.allMarkets !== false; }
  start() { this.halt = false; if (!this.timer) this.timer = setTimeout(() => void this.loop(), 20000); }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; this.running = false; this.halt = true; }

  private async loop() {
    this.running = true;
    while (this.running) {
      try { if (this.on) await this.pass(); } catch (e) { this.problem = (e as Error).message; log(`gradescan: ${this.problem}`); }
      await this.sleep(this.on ? 30000 : 60000);
    }
  }

  /** One trip round every market. Public so tests can drive it. */
  async pass(): Promise<void> {
    const all = (await this.app.feed.symbols()).map((s) => s.name).filter((n) => !n.startsWith('$'));
    const fav = new Set(this.app.settings.watchlist);
    const list = [...all.filter((n) => fav.has(n)), ...all.filter((n) => !fav.has(n))].slice(0, 2000); // favourites first; 2000 is a ceiling for memory
    this.total = list.length; this.done = 0; this.problem = '';
    for (const n of [...this.rows.keys()]) if (!all.includes(n)) { this.rows.delete(n); this.kept.delete(n); }
    let failed = 0, i = 0;
    const favs = list.filter((n) => fav.has(n));
    for (const symbol of list) {
      if (!this.on || this.halt) break;
      // favourites are kept fresh all the way through a long trip: re-graded as soon as a new 15-minute candle has closed
      if (i++ % 20 === 0 && i > 1) for (const f of favs) { try { await this.one(f); } catch { /* tried again on the next round */ } }
      try { await this.one(symbol); failed = 0; }
      catch (e) { if (++failed >= 8) { this.problem = `Stopped this pass after 8 failures in a row: ${(e as Error).message}`; break; } await this.sleep(this.pause); }
      this.done++;
    }
    this.passAt = Math.floor(this.clock()); this.passes++;
  }

  private async one(symbol: string) {
    const now = this.clock();
    let k = this.kept.get(symbol); if (!k) { k = { bucket: {}, trends: {}, h1: [], next: 0 }; this.kept.set(symbol, k); }
    if (now < k.next) return; // a market that is shut is looked at again once an hour
    const need = Object.fromEntries(NEED) as Record<Tf, number>;
    const fetch = async (tf: Tf) => { const c = await this.app.closedCandles(symbol, tf, need[tf]); await this.sleep(this.pause); return c; };
    // longer timeframes: asked for again only when a new candle of that timeframe has closed
    for (const tf of ['W', 'D', '4h', '1h'] as Tf[]) {
      const b = Math.floor(now / (tf === 'W' ? 86400 : TF_SECONDS[tf])); // the week's candle is checked once a day
      if (k.bucket[tf] === b) continue;
      const c = await fetch(tf);
      k.trends[tf] = c.length < 55 ? 'none' : trendOf(c); if (tf === '1h') k.h1 = c; k.bucket[tf] = b;
    }
    const b15 = Math.floor(now / 900);
    if (k.bucket['15m'] === b15 && this.rows.has(symbol)) return; // nothing new has closed since it was graded
    const m15 = await fetch('15m');
    if (m15.length < 60) { this.rows.delete(symbol); k.next = now + 6 * 3600; return; }
    const quiet = now - (m15[m15.length - 1].time + 900) > 3 * 3600;
    k.next = quiet ? now + 3600 : 0; k.bucket['15m'] = b15;
    const candles = { '15m': m15, '1h': k.h1 }, trends = { W: k.trends.W, D: k.trends.D, '4h': k.trends['4h'] };
    const ask = { noReward: true, candles, trends, blockers: [] as string[] };
    this.rows.set(symbol, { symbol, at: Math.floor(now), quiet, long: await gradeMarket(this.app, symbol, { direction: 'long', ...ask }), short: await gradeMarket(this.app, symbol, { direction: 'short', ...ask }) });
  }

  has(symbol: string) { return this.rows.has(symbol); }
  /** Best first: the better direction of every market that is trading. Blockers (news, trading plan) are looked up for the ones returned. */
  async best(most = 10): Promise<{ symbol: string; at: number; grade: Grade }[]> {
    const out = [...this.rows.values()].filter((r) => !r.quiet).flatMap((r) => [{ symbol: r.symbol, at: r.at, grade: r.long }, { symbol: r.symbol, at: r.at, grade: r.short }])
      .sort((a, b) => b.grade.met / b.grade.of - a.grade.met / a.grade.of || b.at - a.at).slice(0, most);
    const now = Math.floor(this.clock());
    return Promise.all(out.map(async (x) => ({ ...x, grade: { ...x.grade, blockers: await gradeBlockers(this.app, x.symbol, now).catch(() => []) } })));
  }
  status() {
    const live = [...this.rows.values()].filter((r) => !r.quiet).length;
    return { on: this.on, markets: this.total, graded: this.rows.size, trading: live, doneThisPass: this.done, lastPassAt: this.passAt, passes: this.passes, problem: this.problem };
  }
}
