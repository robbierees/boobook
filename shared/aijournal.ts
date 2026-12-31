// The AI's own journal: every set-up it picked and every one it turned down, with its reason, scored afterwards by plain
// code. The AI never marks its own work. Two results are kept for each:
//   same rules  = the paper-trade rules (shared/paper.ts), so picks, rejections and the plain checklist can be compared fairly
//   own prices  = the entry, stop and target the AI itself chose, when it chose them
import type { Candle, Tf } from './types';
import { TF_SECONDS } from './timeframes';
import { HOLD, PAPER_BREAKEVEN, PAPER_RULES, PAPER_SMALL, type PaperTrade } from './paper';

export const PASS_REASONS = {
  messy: 'The candles were messy', in_the_way: 'Support or resistance was in the way of the target', no_turn: 'Price had not turned yet',
  low_reward: 'Too little reward for the risk', news: 'Big news was close', too_late: 'Price had already moved', other: 'Another reason',
  unsaid: 'No reason written down', before: 'From before the journal began',
} as const;
export type PassReason = keyof typeof PASS_REASONS;
/** The ones the AI may choose. */
export const AI_REASONS: PassReason[] = ['messy', 'in_the_way', 'no_turn', 'low_reward', 'news', 'too_late', 'other'];

export const OWN_RULES = { /** fifteen-minute candles an entry away from price is waited for: one day */ fillBars: 96 } as const;

/** The AI's own prices, followed as if it had been taken. */
export interface OwnPlan {
  entry: number; stop: number; target: number;
  /** price was at the entry when it was written down */ now: boolean;
  status: 'waiting' | 'open' | 'win' | 'loss' | 'expired' | 'missed';
  /** the first candle after the entry was reached */ filledAt?: number;
  r?: number; closedAt?: number;
}
export interface AiCall {
  id: string; runId: string; at: number; symbol: string; direction: 'long' | 'short';
  picked: boolean; reason?: PassReason; note: string;
  same: PaperTrade; own?: OwnPlan;
  /** worked out afterwards from the candles, for a look made before the journal began */ rebuilt?: boolean;
}

const round = (n: number, dp = 2) => Number(n.toFixed(dp));

/** The AI's prices as a plan, or undefined when they do not make one (no target, or a stop on the wrong side). */
export function ownPlan(direction: 'long' | 'short', last: number, entry?: number, stop?: number, target?: number): OwnPlan | undefined {
  if (entry === undefined || stop === undefined || target === undefined || ![entry, stop, target, last].every((n) => Number.isFinite(n) && n > 0)) return undefined;
  if (direction === 'long' ? !(stop < entry && entry < target) : !(target < entry && entry < stop)) return undefined;
  const now = Math.abs(entry - last) <= Math.abs(entry - stop) * 0.05;
  return { entry, stop, target, now, status: now ? 'open' : 'waiting' };
}

/** Follow the AI's own prices through finished candles of the chart it was entered on. The worse case is taken whenever one candle leaves it unclear. */
export function settleOwn(p: OwnPlan, direction: 'long' | 'short', from: number, last: number, cost: number, m15: Candle[], tf: Tf = '15m'): OwnPlan {
  if (p.status !== 'waiting' && p.status !== 'open') return p;
  const bar = TF_SECONDS[tf], fill = HOLD[tf]?.fill ?? OWN_RULES.fillBars, expire = HOLD[tf]?.expire ?? PAPER_RULES.expireBars, long = direction === 'long', risk = Math.abs(p.entry - p.stop), after = m15.filter((c) => c.time >= from), net = (r: number) => round(r - cost / risk);
  let filled = p.now ? 0 : -1;
  for (let i = 0; i < after.length; i++) {
    const c = after[i], end = c.time + bar, stopped = long ? c.low <= p.stop : c.high >= p.stop, reached = long ? c.high >= p.target : c.low <= p.target;
    let fresh = false;
    if (filled < 0) {
      if (p.entry < last ? c.low <= p.entry : c.high >= p.entry) { filled = i; fresh = true; }
      else if (reached) return { ...p, status: 'missed', closedAt: end };                  // it went to the target without coming back to the entry
      else if (i + 1 >= fill) return { ...p, status: 'missed', closedAt: end };
      else continue;
    }
    const at = after[filled].time;
    if (stopped) return { ...p, status: 'loss', filledAt: at, r: net(-1 - (fresh ? 0 : Math.max(0, long ? p.stop - c.open : c.open - p.stop) / risk)), closedAt: end };
    if (reached && !fresh) return { ...p, status: 'win', filledAt: at, r: net(Math.abs(p.target - p.entry) / risk), closedAt: end };   // on the candle that fills it, nobody can say which came first
    if (i - filled + 1 >= expire) return { ...p, status: 'expired', filledAt: at, r: net((long ? c.close - p.entry : p.entry - c.close) / risk), closedAt: end };
  }
  return filled >= 0 && after[filled] ? { ...p, status: 'open', filledAt: after[filled].time } : p;
}

export interface CallGroup { key: string; label: string; /** written down */ all: number; open: number; win: number; loss: number; expired: number; missed: number; /** wins out of wins + losses */ rate: number | null; /** average result as a % of the amount risked, over everything that finished */ avgPct: number | null }

const group = (key: string, label: string, list: { status: string; r?: number }[]): CallGroup => {
  const n = (s: string) => list.filter((x) => x.status === s).length, win = n('win'), loss = n('loss'), done = list.filter((x) => ['win', 'loss', 'expired'].includes(x.status));
  return { key, label, all: list.length, open: n('open') + n('waiting'), win, loss, expired: n('expired'), missed: n('missed'), rate: win + loss ? win / (win + loss) : null, avgPct: done.length ? Math.round((done.reduce((s, x) => s + (x.r ?? 0), 0) / done.length) * 100) : null };
};

/** Picks against rejections on the same rules, then on the AI's own prices, then rejections by reason. */
export function callGroups(calls: AiCall[]): CallGroup[] {
  const yes = calls.filter((c) => c.picked), no = calls.filter((c) => !c.picked), own = (l: AiCall[]) => l.flatMap((c) => (c.own ? [c.own] : []));
  const out = [group('picked', 'Picked', yes.map((c) => c.same)), group('passed', 'Turned down', no.map((c) => c.same))];
  if (own(yes).length) out.push(group('picked-own', 'Picked, at its own prices', own(yes)));
  if (own(no).length) out.push(group('passed-own', 'Turned down, at its own prices', own(no)));
  for (const k of Object.keys(PASS_REASONS) as PassReason[]) { const l = no.filter((c) => c.reason === k); if (l.length) out.push(group(`why:${k}`, PASS_REASONS[k], l.map((c) => c.same))); }
  return out;
}

const pct = (n: number) => `${Math.round(n * 100)}%`, BE = pct(PAPER_BREAKEVEN);

/** One plain sentence on whether its judgement is adding anything yet. */
export function verdict(groups: CallGroup[]): string {
  const p = groups.find((g) => g.key === 'picked')!, n = groups.find((g) => g.key === 'passed')!, pn = p.win + p.loss, nn = n.win + n.loss;
  if (!pn && !nn) return 'Nothing has finished yet, so there is nothing to judge.';
  const no = nn ? `Of the ones it turned down, ${n.win} of ${nn} would have won (${BE} is break-even).` : 'None of the ones it turned down has finished yet.';
  const early = nn < PAPER_SMALL ? ' Too few to judge yet.' : n.rate! > PAPER_BREAKEVEN ? ' It is turning down too many good ones.' : ' It has been right to turn them down.';
  if (!pn) return `${no}${early} None of its picks has finished yet.`;
  return `${p.win} of ${pn} picks won. ${no}${pn < PAPER_SMALL || nn < PAPER_SMALL ? ' Too few to judge yet.' : p.rate! > n.rate! ? ' Its picks do better than what it turns down.' : ' Its picks do no better than what it turns down.'}`;
}

/** What the AI is shown before a look: its own record and its latest finished calls. Null until something has finished. */
export function callLessons(calls: AiCall[]): { record: string[]; latest: string[] } | null {
  const done = calls.filter((c) => c.same.status !== 'open');
  if (!done.length) return null;
  const record = callGroups(calls).filter((g) => g.win + g.loss + g.expired > 0).map((g) => {
    const n = g.win + g.loss;
    return `${g.key.startsWith('why:') ? `Turned down because: ${g.label.toLowerCase()}` : g.label}: ${g.all} written down, ${g.win} reached the target, ${g.loss} hit the stop, ${g.expired} ran out of time${g.missed ? `, ${g.missed} never reached the entry` : ''}, ${g.open} still open${n < PAPER_SMALL ? ' [small sample: do not change what you do because of it]' : ''}`;
  });
  const said = { win: 'would have reached the target', loss: 'would have hit the stop', expired: 'ran out of time', open: '' };
  const latest = [...done].sort((a, b) => (b.same.closedAt ?? 0) - (a.same.closedAt ?? 0)).slice(0, 8).map((c) => `${c.symbol} ${c.direction}${c.same.tf ? ` on the ${c.same.tf} chart` : ''}, ${c.picked ? 'picked' : `turned down (${PASS_REASONS[c.reason ?? 'unsaid'].toLowerCase()})`}: ${said[c.same.status]}. You wrote: "${c.note.slice(0, 140)}"`);
  return { record, latest };
}
