// The market book: a short summary of EVERY market the broker lists, for the All markets side of the Analytics page.
// It asks the broker for nothing of its own while the whole-account scan runs: the scan hands over the daily and hourly candles it has just read.
import type { Candle } from '../shared/types';
import { sectionOf } from '../shared/markets';
import { isShareSymbol } from '../shared/sharelists';
import { homeOf, marketBase, marketRow, matrix, middleReturns, ownMove, partners, ranked, returnsOf, sameThing, type MarketBase, type MarketRow, type MarketsView, type Matrix, type Partners, type Rank } from '../shared/profile';
import type { App } from './app';
import { quantile } from '../shared/analytics';
import { appendText, load, log, saveCache } from './store';

export class MarketBook {
  private base = new Map<string, MarketBase>(); private rows = new Map<string, MarketRow>(); private words = new Map<string, string>(); private dirty = 0; private spreads: Record<string, number[]> = {}; private filling: Promise<void> | null = null; private filledAt = 0;
  constructor(private app: App, private keep = true, private clock = () => Date.now() / 1000) {
    if (!keep) return; this.spreads = load<Record<string, number[]>>('spreads', {});
    for (const b of load<MarketBase[]>('marketbook', [])) if (b?.symbol && b.closes?.length > 25) { this.base.set(b.symbol, b); this.rows.set(b.symbol, marketRow(b, undefined, b.day + 86400)); }
  }
  /** The broker's list, so each market is filed under its section and ones that are gone are dropped. */
  names(list: { name: string; description?: string }[]) {
    this.words = new Map(list.map((s) => [s.name, s.description || '']));
    if (list.length) for (const s of [...this.base.keys()]) if (!this.words.has(s)) { this.base.delete(s); this.rows.delete(s); delete this.spreads[s]; }
  }
  has(symbol: string) { return this.base.has(symbol); }
  /** Finished daily candles, just read. */
  daily(symbol: string, candles: Candle[]) {
    const b = marketBase(symbol, sectionOf(symbol, this.words.get(symbol)), candles); if (!b) return;
    this.base.set(symbol, b); this.rows.set(symbol, marketRow(b, undefined, Math.floor(this.clock())));
    if (this.keep && ++this.dirty >= 60) this.remember();
  }
  /** Hourly candles, just read: puts the running day on. False when a whole day is missing in between, so the daily candles should be read again. */
  today(symbol: string, h1: Candle[]): boolean {
    const b = this.base.get(symbol); if (!b || !h1.length) return true;
    const now = this.clock(), d: Candle[] = [{ time: b.day, open: 1, high: 1, low: 1, close: 1, volume: 0 }]; this.app.addToday(d, [], h1, now);
    const t = d[1]; if (t && h1.some((c) => c.time >= b.day + 86400 + 7200 && c.time < t.time)) return false;
    this.rows.set(symbol, marketRow(b, t, Math.floor(now))); return true;
  }
  /** The gap between buying and selling, read once an hour while the market is trading. The last 30 readings are kept here; every reading also goes in a file by day, so spreads by hour can be shown later. */
  async cost(symbol: string): Promise<void> {
    const feed = this.app.feed, q = await (feed.peek ? feed.peek(symbol) : feed.quote(symbol)), mid = (q.ask + q.bid) / 2, pct = (100 * (q.ask - q.bid)) / mid; if (!(mid > 0) || !(pct >= 0) || pct > 50) return;
    (this.spreads[symbol] ??= []).push(+pct.toPrecision(4)); if (this.spreads[symbol].length > 30) this.spreads[symbol].shift(); this.dirty++;
    if (this.keep) { const at = new Date(this.clock() * 1000).toISOString(); appendText(`spread-${at.slice(0, 7)}.csv`, `${at.slice(0, 13)},${symbol},${+pct.toPrecision(4)}\n`); }
  }
  /** The usual gap between buying and selling, as a per cent of the price. */
  usualSpread(symbol: string): number | undefined { const s = this.spreads[symbol]; return s && s.length >= 3 ? [...s].sort((a, b) => a - b)[s.length >> 1] : undefined; }
  remember() { if (!this.keep || !this.dirty) return; this.dirty = 0; try { saveCache('marketbook', [...this.base.values()]); saveCache('spreads', this.spreads); } catch (e) { log(`marketbook: ${(e as Error).message}`); } }

  /** Reads markets directly. Only for a short list, or where no whole-account scan is running. */
  async fill(symbols: string[]): Promise<void> {
    if (this.filling) return this.filling; if (this.clock() - this.filledAt < 300 && symbols.every((s) => this.has(s))) return;
    this.filling = (async () => { await this.app.each(symbols.filter((s) => !isShareSymbol(s)), async (s) => { try { this.daily(s, await this.app.closedCandles(s, 'D', 330)); this.today(s, await this.app.closedCandles(s, '1h', 48)); await this.cost(s).catch(() => undefined); } catch { /* left out of the list */ } }); this.filledAt = this.clock(); })().finally(() => { this.filling = null; });
    return this.filling;
  }
  private madeAt = 0; private made: MarketRow[] = [];
  /** Every row with its cost and its own move beyond its market's. Worked out at most once a minute. */
  private full(): MarketRow[] {
    const now = this.clock(); if (this.keep && now - this.madeAt < 60 && this.made.length === this.rows.size) return this.made;
    // a row read more than four hours ago no longer says anything about today
    const rows = [...this.rows.values()].map((r) => { const c = this.spreads[r.symbol], b = this.base.get(r.symbol)!; return { ...r, ...(now - r.at > 4 * 3600 ? { usedPct: undefined } : {}), ...(c?.length && b.size > 0 ? { cost: +((100 * quantile(c, 0.5)) / b.size).toPrecision(3), costN: c.length } : {}) } as MarketRow; });
    const ret = new Map([...this.base].map(([s, b]) => [s, returnsOf(b.closes.slice(-140))])), by = new Map(rows.map((r) => [r.symbol, r])), groups = new Map<string, { r: Map<number, number>; today?: number }>();
    for (const g of ['Indices', 'Metals', 'Energy', 'Crypto']) { const mine = rows.filter((r) => r.section === g && !r.jump), live = mine.filter((r) => r.usedPct !== undefined).map((r) => r.dayPct); if (mine.length >= 5) groups.set(g, { r: middleReturns(mine.map((r) => ret.get(r.symbol)!)), ...(live.length >= 5 ? { today: quantile(live, 0.5) } : {}) }); }
    for (const r of rows) {
      if (r.usedPct === undefined || r.jump) continue; const home = homeOf(r.symbol, (s) => this.base.has(s)), h = home ? by.get(home) : undefined, g = groups.get(r.section);
      const own = h ? (h.usedPct !== undefined ? ownMove(ret.get(r.symbol)!, ret.get(h.symbol)!, h.symbol, r.dayPct, h.dayPct) : undefined) : g?.today !== undefined ? ownMove(ret.get(r.symbol)!, g.r, `the middle of ${r.section}`, r.dayPct, g.today) : undefined; if (own) r.own = own;
    }
    this.made = rows; this.madeAt = now; return rows;
  }
  row(symbol: string): MarketRow | undefined { return this.full().find((r) => r.symbol === symbol); }
  async view(scanning: boolean, all = scanning): Promise<MarketsView> {
    const listed = (await this.app.feed.symbols()).filter((s) => !isShareSymbol(s.name)); if (!this.words.size) this.names(listed);
    if (!scanning) await this.fill(all ? listed.map((s) => s.name) : this.app.settings.watchlist);
    return { at: Math.floor(this.clock()), rows: this.full(), listed: listed.length, scanning, ...(scanning || all ? {} : { note: 'Only your favourites are here. Turn on “Grade every market on my broker account” in Settings to fill in every market.' }) };
  }
  matrix(symbols: string[]): Matrix { return matrix(symbols.slice(0, 16).map((s) => this.base.get(s)).filter((b): b is MarketBase => !!b)); }
  /** Daily changes on the same 250 days for up to 100 markets, no more than 20 from one section, so shares cannot drown out the rest. */
  sameDays(symbol: string): number[][] {
    const first = this.base.get(symbol); if (!first) return []; const need = first.closes.slice(-251).map((x) => x[0]), used = new Map<string, number>(), out: number[][] = [], seen: string[] = [];
    for (const b of [first, ...this.base.values()]) {
      if (out.length >= 100) break; if (b.jump || (used.get(b.section) ?? 0) >= 20 || seen.some((s) => sameThing(s, b.symbol))) continue; const by = new Map(b.closes), have = need.filter((d) => by.has(d)).length; if (have < need.length * 0.94) continue;
      let last = by.get(need.find((d) => by.has(d))!)!; const c = need.map((d) => (last = by.get(d) ?? last)); out.push(c.slice(1).map((x, i) => 100 * Math.log(x / c[i]))); seen.push(b.symbol); used.set(b.section, (used.get(b.section) ?? 0) + 1);
    }
    return out;
  }
  partners(symbol: string): Partners | null { const b = this.base.get(symbol); return b ? partners(b, [...this.base.values()]) : null; }
  rank(by: Rank, section?: string, keep = 10): { of: number; rows: MarketRow[] } { const rows = this.full().filter((r) => !section || r.section === section); return { of: rows.length, rows: ranked(rows, by, keep) }; }
}
