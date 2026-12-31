// Grades a set-up on one market with the fixed checklist (shared/engine/grade.ts), from the broker's closed candles.
import type { Candle, Tf } from '../shared/types';
import { CONDITIONS, gradeSetup, LADDER, type EntryTf, type Grade, type Ref } from '../shared/engine/grade';
import { currenciesFor } from '../shared/markets';
import { checkPlan } from '../shared/plan';
import { formatTime } from '../shared/sessions';
import type { App } from './app';

export const NEED: [Tf, number][] = [['W', 150], ['D', 300], ['4h', 300], ['1h', 600], ['15m', 600]];

/** What a grade needs for an entry on this chart. The usual one is NEED. */
export function needFor(entryTf: EntryTf = '15m'): [Tf, number][] {
  if (entryTf === '15m') return NEED;
  const l = LADDER[entryTf], count: Partial<Record<Tf, number>> = { M: 80, W: 150, D: 300, '4h': 300 };
  return [...new Set<Tf>([...l.high, ...l.mid, ...l.refs, l.step, entryTf])].map((tf) => [tf, tf === entryTf || tf === l.step ? 600 : count[tf] ?? 600]);
}

export async function gradeCandles(app: App, symbol: string, asOf?: number, urgent = false, entryTf?: EntryTf): Promise<Partial<Record<Tf, Candle[]>>> {
  const out: Partial<Record<Tf, Candle[]>> = {};
  for (const [tf, count] of needFor(entryTf)) out[tf] = await app.closedCandles(symbol, tf, count, asOf, urgent);
  return out;
}

/** Reasons a set-up must not be sent at all, whatever its grade: high-impact news close by, or the trading plan says no. Live only. */
export async function gradeBlockers(app: App, symbol: string, now: number): Promise<string[]> {
  const out: string[] = [], ccy = new Set(currenciesFor(symbol));
  const d = await app.news.load().catch(() => null);
  for (const e of d?.calendar || []) if (e.impact === 'High' && ccy.has(e.currency) && e.time > now - 15 * 60 && e.time < now + 30 * 60) out.push(`High-impact news close by: ${e.currency} ${e.title} at ${formatTime(e.time, app.settings.timezone)}`);
  if (app.plan.on) out.push(...checkPlan(app.plan, now, await app.planDay(), { symbol }).breaches);
  return out;
}

export interface GradeAsk { direction: 'long' | 'short'; /** left out = 15-minute */ entryTf?: EntryTf; entry?: number; invalidation?: number; target?: number; noReward?: boolean; asOf?: number; candles?: Partial<Record<Tf, Candle[]>>; blockers?: string[]; trends?: Partial<Record<Tf, 'up' | 'down' | 'flat' | 'none'>>; refs?: Partial<Record<Tf, Ref[]>> }

export async function gradeMarket(app: App, symbol: string, ask: GradeAsk): Promise<Grade> {
  const st = app.settings, now = ask.asOf ?? Math.floor(Date.now() / 1000);
  const off = CONDITIONS.filter((c) => (st.grade as unknown as Record<string, unknown>)[c.id] === false).map((c) => c.id);
  if (ask.noReward && !off.includes('reward')) off.push('reward');
  return gradeSetup({
    direction: ask.direction, entryTf: ask.entryTf, candles: ask.candles || await gradeCandles(app, symbol, ask.asOf, false, ask.entryTf), now, entry: ask.entry, invalidation: ask.invalidation, target: ask.target, off,
    minRR: app.plan.on && app.plan.minRR > 0 ? app.plan.minRR : 2, swingStrength: st.engine.swingStrength,
    cashSession: /^(AUS|ASX|SPI)/i.test(symbol) ? { tz: st.sessionTimezone, open: st.sessionOpen, close: st.sessionClose } : undefined,
    trends: ask.trends, refs: ask.refs, engine: st.engine,
    blockers: ask.blockers ?? (ask.asOf ? [] : await gradeBlockers(app, symbol, now)),
  });
}

/** Every favourite, both directions, best first. Reward is left out because no stop or target exists yet. */
export async function rankFavourites(app: App, most = 12) {
  const rows: { symbol: string; grade: Grade }[] = [], problems: string[] = [];
  for (const symbol of app.settings.watchlist.filter((s) => !s.startsWith('$')).slice(0, most)) {
    try {
      const candles = await gradeCandles(app, symbol), blockers = await gradeBlockers(app, symbol, Math.floor(Date.now() / 1000));
      for (const direction of ['long', 'short'] as const) rows.push({ symbol, grade: await gradeMarket(app, symbol, { direction, noReward: true, candles, blockers }) });
    } catch (e) { problems.push(`${symbol}: ${(e as Error).message}`); }
  }
  rows.sort((a, b) => b.grade.met - a.grade.met);
  return { rows, problems };
}
