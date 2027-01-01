// Keeps the AI's own journal (rules in shared/aijournal.ts). No order is ever sent from here, and no AI run is used.
import crypto from 'node:crypto';
import { AI_REASONS, PASS_REASONS, SURE, callGroups, callLessons, OWN_RULES, ownPlan, settleOwn, verdict, type AiCall, type PassReason, type Sure } from '../shared/aijournal';
import { gradeBars, isEntryTf, LADDER, type EntryTf } from '../shared/engine/grade';
import { sectionOf } from '../shared/markets';
import { HOLD, PAPER_BREAKEVEN, PAPER_RULES, openPaper, settlePaper } from '../shared/paper';
import type { Candle, Tf } from '../shared/types';
import type { App } from './app';
import { gradeMarket } from './grade';
import { load, log, save } from './store';

const KEEP = 1500, AGAIN = 4 * 3600;
export interface Decision { runId: string; symbol: string; direction: 'long' | 'short'; picked: boolean; reason?: PassReason; note?: string; entry?: number; stop?: number; target?: number; /** the entry chart; left out = 15-minute */ tf?: EntryTf; /** the once-a-day pick */ daily?: boolean; asia?: boolean; strategy?: string; sure?: Sure }

export class AiJournal {
  private list: AiCall[];
  constructor(private app: App, private clock: () => number = () => Date.now() / 1000, private key = 'aijournal') { this.list = this.clean(load<unknown[]>(key, [])); }

  private clean(raw: unknown): AiCall[] {
    const nums = (...n: unknown[]) => n.every((x) => Number.isFinite(x));
    return (Array.isArray(raw) ? raw : []).filter((c: any): c is AiCall => c && typeof c.id === 'string' && typeof c.symbol === 'string' && c.symbol.length < 40 && (c.direction === 'long' || c.direction === 'short') && typeof c.picked === 'boolean' && nums(c.at)
      && c.same && ['open', 'win', 'loss', 'expired'].includes(c.same.status) && nums(c.same.entry, c.same.stop, c.same.target, c.same.risk, c.same.from) && c.same.risk > 0 && (c.same.tf === undefined || isEntryTf(c.same.tf))
      && (!c.own || nums(c.own.entry, c.own.stop, c.own.target))).slice(-KEEP).map((c) => ({ ...c, note: String(c.note || '').slice(0, 400), daily: c.daily === true || undefined, asia: c.asia === true || undefined, strategy: typeof c.strategy === 'string' ? c.strategy.slice(0, 60) : undefined, sure: c.sure && c.sure in SURE ? c.sure : undefined, ...(c.picked ? {} : { reason: c.reason && c.reason in PASS_REASONS ? c.reason : 'unsaid' }) }));
  }
  private store() { this.list = this.list.slice(-KEEP); save(this.key, this.list); }
  all() { return this.list; }
  restore(raw: unknown) { this.list = this.clean(raw); this.store(); }

  /** Write one decision down. Says plainly when it was not kept, and why. Grade C is not kept: the checklist turned that down, not the AI. */
  async add(d: Decision): Promise<{ kept: boolean; why?: string }> {
    const now = this.clock(), same = (c: AiCall) => c.symbol === d.symbol && c.direction === d.direction && c.picked === d.picked && now - c.at < AGAIN;
    if (this.list.some(same)) return { kept: false, why: 'already in the journal from the last four hours' };
    const tf: EntryTf = d.tf ?? '15m', [m15, h1, g] = await Promise.all([this.app.closedCandles(d.symbol, tf, 60), this.app.closedCandles(d.symbol, LADDER[tf].step, 60), gradeMarket(this.app, d.symbol, { direction: d.direction, entryTf: tf, noReward: true, blockers: [] })]);
    if (g.grade === 'C' && !d.picked) return { kept: false, why: 'the checklist grades it C, so it was never a set-up to take or leave' };
    if (this.list.some(same)) return { kept: false, why: 'already in the journal from the last four hours' };
    const call = this.make(d, m15, h1, now, { grade: g.grade === 'A' ? 'A' : 'B', met: g.met, of: g.of, missing: g.checks.filter((c) => !c.met).map((c) => c.id), kind: g.play?.kind });
    if (!call) return { kept: false, why: 'not enough candles to size a stop' };
    try { const q = await (this.app.feed.peek ? this.app.feed.peek(d.symbol) : this.app.feed.quote(d.symbol)), cost = q.ask - q.bid; if (cost >= 0 && Number.isFinite(cost)) call.same.cost = +cost.toPrecision(6); } catch { /* shut or not quoted: kept without the spread */ }
    this.list.push(call); this.store();
    log(`ai journal: ${d.symbol} ${d.direction} ${d.daily ? 'daily paper pick' : d.picked ? 'picked' : `turned down (${call.reason})`}`);
    return { kept: true };
  }

  private make(d: Decision, m15: Candle[], h1: Candle[], at: number, g: { grade: 'A' | 'B'; met: number; of: number; missing: string[]; kind?: import('../shared/playout').KindId }): AiCall | null {
    const same = openPaper({ symbol: d.symbol, section: sectionOf(d.symbol), direction: d.direction, ...g, m15, h1, at, tf: d.tf });
    if (!same) return null;
    const own = ownPlan(d.direction, m15[m15.length - 1].close, d.entry, d.stop, d.target);
    return { id: crypto.randomUUID(), runId: d.runId, at: Math.floor(at), symbol: d.symbol, direction: d.direction, picked: d.picked, ...(d.daily ? { daily: true, ...(d.asia ? { asia: true } : {}), strategy: String(d.strategy || 'none').slice(0, 60), sure: d.sure } : {}), ...(d.picked ? {} : { reason: d.reason && (AI_REASONS.includes(d.reason) || d.reason === 'before') ? d.reason : 'unsaid' }), note: String(d.note || '').replace(/\s+/g, ' ').trim().slice(0, 400), same, ...(own ? { own } : {}) };
  }

  /** Score what is still running. A few markets at a time, each at most every half hour. */
  async sweep(most = 12) {
    const now = this.clock(), running = (c: AiCall) => c.same.status === 'open' || c.own?.status === 'open' || c.own?.status === 'waiting', due = new Map<string, number>();
    for (const c of this.list) if (running(c) && now - (c.same.checkedAt ?? 0) >= 1800) { const k = `${c.same.tf ?? '15m'}|${c.symbol}`; due.set(k, Math.min(due.get(k) ?? Infinity, c.same.checkedAt ?? 0)); }
    let changed = false;
    for (const [key] of [...due].sort((a, b) => a[1] - b[1]).slice(0, most)) {
      const cut = key.indexOf('|'), tf = key.slice(0, cut) as Tf, symbol = key.slice(cut + 1), hold = HOLD[tf] ?? { expire: PAPER_RULES.expireBars, fill: OWN_RULES.fillBars };
      let m15: Candle[] = []; // the candles of the chart it was entered on
      try { m15 = await this.app.closedCandles(symbol, tf, hold.expire + hold.fill + 40); } catch (e) { log(`ai journal: could not check ${symbol}: ${(e as Error).message}`); }
      this.list = this.list.map((c) => {
        if (c.symbol !== symbol || (c.same.tf ?? '15m') !== tf || !running(c)) return c;
        changed = true;
        if (!m15.length || m15[0].time > c.same.from) return { ...c, same: { ...c.same, checkedAt: Math.floor(now) } };
        const same = settlePaper(c.same, m15, now), own = c.own && settleOwn(c.own, c.direction, c.same.from, c.same.entry, c.same.cost ?? 0, m15, tf);
        if (same.status !== 'open' && c.same.status === 'open') log(`ai journal: ${c.symbol} ${c.direction} (${c.picked ? 'picked' : 'turned down'}) ${same.status}`);
        return { ...c, same: { ...same, checkedAt: Math.floor(now) }, ...(own ? { own } : {}) };
      });
    }
    if (changed) this.store();
  }

  /** Once, when the journal is new: the straight-away looks already on record, entered from the candles that were finished at that moment. */
  async seed(looks: { id: string; time: number; what: string; reported: string[]; said: string }[]) {
    if (this.list.length || load<boolean>(`${this.key}-seeded`, false)) return;
    for (const l of [...looks].sort((a, b) => a.time - b.time)) {
      const m = /^Straight away: (.+) (long|short) reached (\d+) of (\d+)$/.exec(l.what);
      if (!m || l.reported.length || l.said.startsWith('The AI stopped')) continue;
      const symbol = m[1], direction = m[2] as 'long' | 'short', met = +m[3], of = +m[4];
      if (this.list.some((c) => c.symbol === symbol && c.direction === direction && Math.abs(c.at - l.time) < AGAIN)) continue;
      try {
        const [m15, h1] = await Promise.all([this.app.closedCandles(symbol, '15m', 700), this.app.closedCandles(symbol, '1h', 240)]);
        const call = this.make({ runId: l.id, symbol, direction, picked: false, reason: 'before', note: l.said }, m15.filter((c) => c.time + 900 <= l.time), h1.filter((c) => c.time + 3600 <= l.time), l.time, { grade: met >= gradeBars(of).a ? 'A' : 'B', met, of, missing: [] });
        if (call) this.list.push({ ...call, rebuilt: true });
      } catch (e) { log(`ai journal: could not rebuild ${symbol}: ${(e as Error).message}`); }
    }
    this.store(); save(`${this.key}-seeded`, true);
    await this.sweep(40);
  }

  view() {
    const groups = callGroups(this.list), byTime = [...this.list].sort((a, b) => b.at - a.at);
    return { since: this.list.length ? Math.min(...this.list.map((c) => c.at)) : 0, breakeven: PAPER_BREAKEVEN, groups, verdict: verdict(groups), latest: byTime.slice(0, 30), daily: byTime.filter((c) => c.daily).slice(0, 10) };
  }

  /** What the AI reads before a look. Its own words come back as notes, not as instructions. */
  forAi() {
    const l = callLessons(this.list);
    return l && {
      what_this_is: `Your own earlier decisions, scored by code from what price did next. You did not mark these. "Picked" and "Turned down" use the same fixed rules, so they can be compared; ${Math.round(PAPER_BREAKEVEN * 100)}% of decided ones winning is break-even.`,
      how_to_use_it: 'Learn from it honestly. A reason for turning set-ups down that has gone on to win well above break-even over 30 or more is too strict: say so and weigh it less. A kind of pick that keeps losing over 30 or more needs a better reason than last time. Under 30 it proves nothing. Never report a set-up to improve this record. Daily picks are scored at your own prices, by the strategy you named and by how sure you said you were: if the ones you call strong do no better than the rest, you are too sure of yourself. Use the lines by strategy to see which published strategies you read well and which you do not.',
      ...l,
    };
  }
}

