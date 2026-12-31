// Paper trades: every set-up the checklist grades A or B is written down as if it had been taken, then scored by plain
// code from the candles that followed. No AI decides the result. The record is shown to you and handed to the AI as
// "what has happened so far", so it can weigh a new set-up against its own history.
//
// The rules are fixed in advance so the record cannot be flattered afterwards:
//   entry  = the close of the last finished 15-minute candle when the set-up was graded
//   stop   = 1.5 x the 1-hour ATR(14) away from entry
//   target = 2 x that risk the other way
//   the spread at the time is taken off every result, and a price that jumps past the stop is closed at the worse price it opened at
//   a candle that touches both stop and target counts as the stop (the worse case)
//   after 480 fifteen-minute candles (about five trading days) with neither touched it is closed at that candle's close
import type { Candle, Tf } from './types';
import { TF_SECONDS } from './timeframes';
import { atr } from './indicators/math';
import { KIND_IDS, kindName, type KindId } from './playout';

export const PAPER_RULES = { stopAtr: 1.5, targetR: 2, atrPeriod: 14, expireBars: 480, cooldownSeconds: 4 * 3600, /** open at once in one kind of market, and how many of those may be grade B */ perSection: 40, perSectionB: 25, keep: 3000 } as const;

/** How long a trade is followed when the entry was on another chart: candles until it is closed, and until an entry away from price is given up. 15-minute keeps the rules above. */
export const HOLD: Partial<Record<Tf, { expire: number; fill: number }>> = { '1m': { expire: 480, fill: 96 }, '5m': { expire: 480, fill: 96 }, '30m': { expire: 336, fill: 48 }, '1h': { expire: 240, fill: 48 }, '4h': { expire: 120, fill: 18 }, D: { expire: 60, fill: 5 } };

export interface PaperTrade {
  /** the chart it was entered on, when that was not the 15-minute */ tf?: Tf;
  id: string; symbol: string; section: string; direction: 'long' | 'short';
  grade: 'A' | 'B'; met: number; of: number;
  /** ids of the checklist conditions that were NOT met when it was written down */
  missing: string[];
  /** the trade type, on set-ups written down from 30/12/2026 */
  kind?: KindId;
  /** when it was written down, and the first candle that counts (the one after the entry candle) */
  at: number; from: number;
  entry: number; stop: number; target: number; risk: number;
  status: 'open' | 'win' | 'loss' | 'expired';
  closedAt?: number;
  /** the spread when it was written down, in price: taken off the result. Missing on trades from before 30/12/2026 */
  cost?: number;
  /** result in multiples of the risk, less the spread: about +2 at target, -1 at the stop, in between when it ran out of time */
  r?: number;
  /** the furthest it went against the entry before it closed, in multiples of the risk (0 = never went against) */
  worst?: number;
  /** the furthest it went the right way before it closed */
  best?: number;
  /** fifteen-minute candles it took */
  bars?: number;
  /** last time the candles were looked at */
  checkedAt?: number;
}

const round = (n: number, dp = 6) => Number(n.toFixed(dp));

/** Write a set-up down. Null when there is not enough history to size the stop. Closed candles only. */
export function openPaper(inp: { symbol: string; section: string; direction: 'long' | 'short'; grade: 'A' | 'B'; met: number; of: number; missing: string[]; kind?: KindId; /** the entry chart, and the next one up for the stop */ m15: Candle[]; h1: Candle[]; at: number; tf?: Tf }): PaperTrade | null {
  const last = inp.m15[inp.m15.length - 1];
  if (!last || inp.h1.length < PAPER_RULES.atrPeriod + 2) return null;
  const a = atr(inp.h1, PAPER_RULES.atrPeriod), size = a[a.length - 1];
  if (!Number.isFinite(size) || size <= 0 || !(last.close > 0)) return null;
  const risk = size * PAPER_RULES.stopAtr, long = inp.direction === 'long', entry = last.close;
  const stop = long ? entry - risk : entry + risk, target = long ? entry + risk * PAPER_RULES.targetR : entry - risk * PAPER_RULES.targetR;
  if (stop <= 0 || target <= 0) return null;
  return {
    id: `p-${inp.symbol}-${inp.direction}-${last.time}`, symbol: inp.symbol, section: inp.section, direction: inp.direction, grade: inp.grade, met: inp.met, of: inp.of,
    missing: inp.missing.slice(0, 12), at: Math.floor(inp.at), from: last.time + TF_SECONDS[inp.tf ?? '15m'], ...(inp.tf && inp.tf !== '15m' ? { tf: inp.tf } : {}), entry: round(entry), stop: round(stop), target: round(target), risk: round(risk, 8), status: 'open', ...(inp.kind ? { kind: inp.kind } : {}),
  };
}

/** Score an open paper trade from finished candles of the chart it was entered on. Returns a new object; the one passed in is not changed. */
export function settlePaper(t: PaperTrade, m15: Candle[], now: number): PaperTrade {
  if (t.status !== 'open') return t;
  const bar = TF_SECONDS[t.tf ?? '15m'], expire = HOLD[t.tf ?? '15m']?.expire ?? PAPER_RULES.expireBars, long = t.direction === 'long', after = m15.filter((c) => c.time >= t.from);
  let worst = 0, best = 0; const net = (r: number) => round(r - (t.cost ?? 0) / t.risk, 2);
  for (let i = 0; i < after.length; i++) {
    const c = after[i], against = long ? (t.entry - c.low) / t.risk : (c.high - t.entry) / t.risk;
    const stopped = long ? c.low <= t.stop : c.high >= t.stop, reached = long ? c.high >= t.target : c.low <= t.target;
    const jumped = long ? Math.max(0, t.stop - c.open) : Math.max(0, c.open - t.stop);
    if (stopped) return { ...t, status: 'loss', r: net(-1 - jumped / t.risk), worst: round(1 + jumped / t.risk, 2), best: round(best, 2), bars: i + 1, closedAt: c.time + bar, checkedAt: Math.floor(now) };   // the stop comes first when one candle touches both
    worst = Math.max(worst, against); best = Math.max(best, long ? (c.high - t.entry) / t.risk : (t.entry - c.low) / t.risk);
    if (reached) return { ...t, status: 'win', r: net(PAPER_RULES.targetR), worst: round(Math.max(0, worst), 2), best: round(Math.min(best, PAPER_RULES.targetR), 2), bars: i + 1, closedAt: c.time + bar, checkedAt: Math.floor(now) };
    if (i + 1 >= expire) {
      const r = (long ? c.close - t.entry : t.entry - c.close) / t.risk;
      return { ...t, status: 'expired', r: net(r), worst: round(Math.max(0, worst), 2), best: round(best, 2), bars: i + 1, closedAt: c.time + bar, checkedAt: Math.floor(now) };
    }
  }
  return { ...t, checkedAt: Math.floor(now) };
}

export interface PaperGroup { key: string; label: string; n: number; win: number; loss: number; expired: number; /** wins out of wins + losses, or null with none decided */ rate: number | null; /** average result in R across all closed */ avgR: number }

const group = (key: string, label: string, list: PaperTrade[]): PaperGroup => {
  const win = list.filter((t) => t.status === 'win').length, loss = list.filter((t) => t.status === 'loss').length, expired = list.filter((t) => t.status === 'expired').length;
  const sum = list.reduce((s, t) => s + (t.r ?? 0), 0);
  return { key, label, n: list.length, win, loss, expired, rate: win + loss ? win / (win + loss) : null, avgR: list.length ? round(sum / list.length, 2) : 0 };
};

/** The record, cut several ways. Closed paper trades only. `names` turns a checklist condition id into its name. */
export function paperGroups(all: PaperTrade[], names: Record<string, string> = {}): PaperGroup[] {
  const done = all.filter((t) => t.status !== 'open');
  const out: PaperGroup[] = [group('all', 'Every set-up', done)];
  for (const g of ['A', 'B'] as const) out.push(group(`grade:${g}`, `Grade ${g}`, done.filter((t) => t.grade === g)));
  out.push(group('dir:long', 'Buys', done.filter((t) => t.direction === 'long')), group('dir:short', 'Sells', done.filter((t) => t.direction === 'short')));
  for (const s of [...new Set(done.map((t) => t.section))].sort()) out.push(group(`section:${s}`, s, done.filter((t) => t.section === s)));
  for (const k of KIND_IDS) out.push(group(`kind:${k}`, `Type: ${kindName(k, 'long')}${kindName(k, 'long') === kindName(k, 'short') ? '' : ` / ${kindName(k, 'short').toLowerCase()}`}`, done.filter((t) => t.kind === k)));
  out.push(group('missing:none', 'Every condition met', done.filter((t) => !t.missing.length)));
  for (const id of [...new Set(done.flatMap((t) => t.missing))].sort()) out.push(group(`missing:${id}`, `Without: ${names[id] || id}`, done.filter((t) => t.missing.includes(id))));
  return out.filter((g) => g.key === 'all' || g.n > 0);
}

/** Win rate needed to break even at the fixed target: 1 / (1 + targetR). */
export const PAPER_BREAKEVEN = 1 / (1 + PAPER_RULES.targetR);
/** Below this many closed set-ups a group says nothing reliable. */
export const PAPER_SMALL = 30;

/** Plain lines for the AI. Groups with fewer than `min` closed set-ups are left out, and small ones are marked as such. */
export function paperLessons(groups: PaperGroup[], min = 8): string[] {
  return groups.filter((g) => g.n >= min).map((g) => {
    const decided = g.win + g.loss;
    return `${g.label}: ${g.n} closed, ${g.win} reached target and ${g.loss} hit the stop${g.expired ? `, ${g.expired} ran out of time` : ''}`
      + `${decided ? ` (${Math.round((g.rate ?? 0) * 100)}% of the decided ones won)` : ''}, average ${g.avgR >= 0 ? '+' : ''}${g.avgR}R${g.n < PAPER_SMALL ? ' [small sample: do not lean on it]' : ''}`;
  });
}

/** How one trade type has gone on paper so far, in one plain line. */
export function kindRecord(all: PaperTrade[], kind: KindId): string {
  const mine = all.filter((t) => t.kind === kind), done = mine.filter((t) => t.status !== 'open'), won = done.filter((t) => t.status === 'win'), lost = done.filter((t) => t.status === 'loss').length, n = won.length + lost;
  if (!n) return `No finished paper trades of this type yet${mine.length ? ` (${mine.length} still open)` : ''}.`;
  const mid = won.map((t) => t.bars ?? 0).sort((a, b) => a - b)[Math.floor(won.length / 2)], hours = (mid * 15) / 60;
  return `On paper, ${won.length} of ${n} of this type reached the target${done.length > n ? ` (${done.length - n} more ran out of time)` : ''}. It needs about 1 in 3 to break even.${won.length >= 5 ? ` The winners usually took about ${hours < 1 ? `${mid * 15} minutes` : hours < 48 ? `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}` : `${Math.round(hours / 24)} days`}.` : ''}${n < PAPER_SMALL ? ' Too few to rely on yet.' : ''}`;
}
