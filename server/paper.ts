// The paper-trade book: writes down every set-up the whole-account scan grades A or B, and scores each one later from
// the candles that followed. Plain code, no AI, and no order is ever sent anywhere. The rules are in shared/paper.ts.
import type { Candle } from '../shared/types';
import { CONDITIONS, type Grade } from '../shared/engine/grade';
import { sectionOf } from '../shared/markets';
import { isKind, type KindId } from '../shared/playout';
import { PAPER_BREAKEVEN, PAPER_RULES, PAPER_SMALL, kindRecord, openPaper, paperGroups, paperLessons, settlePaper, type PaperTrade } from '../shared/paper';
import type { App } from './app';
import { load, log, save } from './store';

const NAMES: Record<string, string> = Object.fromEntries(CONDITIONS.map((c) => [c.id, c.name]));

export class PaperBook {
  private list: PaperTrade[];
  private descr = new Map<string, string>();
  private dirty = false;
  constructor(private app: App, private clock: () => number = () => Date.now() / 1000, private key = 'paper') {
    const raw = load<PaperTrade[]>(key, []);
    this.list = Array.isArray(raw) ? raw.filter((t) => t && typeof t.symbol === 'string' && Number.isFinite(t.entry) && Number.isFinite(t.risk) && t.risk > 0) : [];
  }

  /** The broker's own descriptions, so a share is filed under shares and not under the metal in its name. */
  names(symbols: { name: string; description?: string }[]) { this.descr = new Map(symbols.map((s) => [s.name, s.description || ''])); }

  private open() { return this.list.filter((t) => t.status === 'open'); }

  /** Fresh 15-minute candles for one market: score what is open on it. */
  settle(symbol: string, m15: Candle[]) {
    const now = this.clock();
    this.list = this.list.map((t) => {
      if (t.status !== 'open' || t.symbol !== symbol) return t;
      if (!m15.length || m15[0].time > t.from) return t;   // these candles do not reach back to the entry: left for the sweep, which asks for enough
      const next = settlePaper(t, m15, now);
      if (next.status !== 'open') { this.dirty = true; log(`paper: ${t.symbol} ${t.direction} closed ${next.status} at ${next.r}R after ${next.bars} candles`); }
      return next;
    });
  }

  /** The scan has just graded a market: score what is open on it, then write down a new set-up if it earned one. */
  see(row: { symbol: string; quiet?: boolean; long: Grade; short: Grade }, m15: Candle[], h1: Candle[]) {
    this.settle(row.symbol, m15);
    if (row.quiet) return;
    const now = this.clock();
    for (const direction of ['long', 'short'] as const) {
      const g = row[direction];
      if (g.grade !== 'A' && g.grade !== 'B') continue;
      const mine = this.list.filter((t) => t.symbol === row.symbol && t.direction === direction);
      if (mine.some((t) => t.status === 'open')) continue;                                         // one at a time for a market and direction
      if (mine.some((t) => now - t.at < PAPER_RULES.cooldownSeconds)) continue;                    // and not the same one again straight after
      // each kind of market has its own room, so the kind that is scanned first (shares) cannot crowd out the rest, and room is kept for grade A
      const section = sectionOf(row.symbol, this.descr.get(row.symbol)), there = this.open().filter((t) => t.section === section);
      if (there.length >= PAPER_RULES.perSection || (g.grade === 'B' && there.filter((t) => t.grade === 'B').length >= PAPER_RULES.perSectionB)) continue;
      const t = openPaper({ symbol: row.symbol, section, direction, grade: g.grade, met: g.met, of: g.of, missing: g.checks.filter((c) => !c.met).map((c) => c.id), kind: g.play?.kind, m15, h1, at: now });
      if (!t || this.list.some((x) => x.id === t.id)) continue;
      this.list.push(t); this.dirty = true; void this.price(t.id, row.symbol);
    }
    this.flush();
  }

  /** The spread at the time, taken off the result later. With no live price the trade is kept without one. */
  private async price(id: string, symbol: string) {
    try { const q = await (this.app.feed.peek ? this.app.feed.peek(symbol) : this.app.feed.quote(symbol)), cost = q.ask - q.bid; if (cost >= 0 && Number.isFinite(cost)) { this.list = this.list.map((t) => (t.id === id ? { ...t, cost: +cost.toPrecision(6) } : t)); this.dirty = true; } } catch { /* shut or not quoted */ }
  }

  /** Markets the scan has stopped asking about still need their open paper trades scored: a few at a time, oldest check first. */
  async sweep(most = 20) {
    const now = this.clock(), stale = new Map<string, number>();
    for (const t of this.open()) if (now - (t.checkedAt ?? 0) > 3600) stale.set(t.symbol, Math.min(stale.get(t.symbol) ?? Infinity, t.checkedAt ?? 0));
    for (const [symbol] of [...stale.entries()].sort((a, b) => a[1] - b[1]).slice(0, most)) {
      try { this.settle(symbol, await this.app.closedCandles(symbol, '15m', PAPER_RULES.expireBars + 40)); }
      catch (e) { log(`paper: could not check ${symbol}: ${(e as Error).message}`); this.list = this.list.map((t) => (t.symbol === symbol && t.status === 'open' ? { ...t, checkedAt: Math.floor(now) } : t)); }
    }
    this.flush();
  }

  private flush() {
    if (!this.dirty) return;
    if (this.list.length > PAPER_RULES.keep) { const extra = this.list.length - PAPER_RULES.keep, closed = this.list.filter((t) => t.status !== 'open').slice(0, extra).map((t) => t.id); this.list = this.list.filter((t) => !closed.includes(t.id)); }
    save(this.key, this.list); this.dirty = false;
  }

  all() { return this.list; }
  /** how this trade type has gone so far, in one line */
  record(kind: KindId) { return kindRecord(this.list, kind); }
  /** From a backup: replaces the record with the well-formed entries of the one given. */
  restore(raw: unknown[]) {
    const ok = (t: any): t is PaperTrade => t && typeof t.id === 'string' && typeof t.symbol === 'string' && t.symbol.length < 40 && (t.direction === 'long' || t.direction === 'short') && (t.grade === 'A' || t.grade === 'B')
      && ['open', 'win', 'loss', 'expired'].includes(t.status) && [t.entry, t.stop, t.target, t.risk, t.at, t.from].every((n) => Number.isFinite(n)) && t.risk > 0 && Array.isArray(t.missing);
    this.list = (Array.isArray(raw) ? raw : []).filter(ok).slice(-PAPER_RULES.keep).map((t) => ({ ...t, kind: isKind(t.kind) ? t.kind : undefined, section: String(t.section || 'Shares and other').slice(0, 30), missing: t.missing.filter((x: unknown) => typeof x === 'string').slice(0, 12) }));
    save(this.key, this.list); this.dirty = false;
  }
  clear() { this.list = []; save(this.key, this.list); this.dirty = false; }

  /** What the widget shows. `section` keeps it to one kind of market. */
  view(section = '') {
    const mine = section ? this.list.filter((t) => t.section === section) : this.list;
    const closed = mine.filter((t) => t.status !== 'open').sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0)), open = mine.filter((t) => t.status === 'open').sort((a, b) => b.at - a.at);
    return {
      rules: { ...PAPER_RULES, breakeven: PAPER_BREAKEVEN, small: PAPER_SMALL }, section, since: mine.length ? Math.min(...mine.map((t) => t.at)) : 0,
      open: open.length, closed: closed.length, groups: paperGroups(mine, NAMES), recent: closed.slice(0, 40), waiting: open.slice(0, 40),
    };
  }

  /** What the AI is given before a look: the record so far in plain lines, or null while there is too little to say. */
  forAi() {
    const lines = paperLessons(paperGroups(this.list, NAMES));
    if (!lines.length) return null;
    return {
      what_this_is: `Paper record of every set-up the checklist graded A or B, scored by code: entry at the 15m close, stop ${PAPER_RULES.stopAtr} x 1h ATR, target ${PAPER_RULES.targetR}R, closed after ${PAPER_RULES.expireBars} 15m candles. No real orders. Break-even is ${Math.round(PAPER_BREAKEVEN * 100)}% of decided set-ups winning. It says what has happened, not what will.`,
      record: lines,
    };
  }
}
