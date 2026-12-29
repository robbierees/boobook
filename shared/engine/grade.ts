// The set-up checklist: eight fixed conditions, each worked out by plain arithmetic on CLOSED candles.
// The AI proposes a direction, an entry, a stop and a target; this file decides the grade. The AI cannot change it.
import type { Candle, Tf } from '../types';
import { atr } from '../indicators/math';
import { findSwings } from './index';
import { trendOf } from './scan';
import { dealingRange, findLiquidity, findStructure } from './structure';
import { findFvgs, findOrderBlocks } from './smc';
import { sessionsBetween } from '../sessions';

export interface Condition { id: string; name: string; rule: string }

export const CONDITIONS: Condition[] = [
  { id: 'trendHigh', name: 'Weekly and daily trend agree', rule: 'The daily trend (price above its 50 average with the 20 above the 50, or the mirror) points your way, and the weekly trend is not against it.' },
  { id: 'trendMid', name: '4-hour and 1-hour trend agree', rule: 'The 4-hour trend points your way, and the 1-hour trend is not against it.' },
  { id: 'structure', name: 'Structure broke your way', rule: 'The latest close beyond a swing high or low on the 15-minute chart was in your direction.' },
  { id: 'value', name: 'Buying low or selling high', rule: 'Entry is in the lower half of the latest 1-hour swing range for a buy (discount), the upper half for a sell (premium).' },
  { id: 'zone', name: 'At a fair value gap or order block', rule: 'Entry is inside, or within half an average candle of, a live 15-minute or 1-hour fair value gap or order block on your side.' },
  { id: 'sweep', name: 'Liquidity was swept first', rule: 'In the last 30 candles of the 15-minute or 1-hour chart, equal lows were swept before a buy, or equal highs before a sell.' },
  { id: 'session', name: 'Inside a kill zone', rule: 'The time is inside the London (02:00 to 05:00), New York (07:00 to 10:00) or Asian (20:00 to 24:00) kill zone, New York time, or the first two hours of the market\'s own cash session.' },
  { id: 'reward', name: 'Reward covers the risk', rule: 'The distance to the target is at least the minimum number of times the distance to the stop (2, or the trading plan\'s own minimum).' },
];

/** Kill zones, New York time (the same windows the kill-zone indicator draws). */
export const KILL_ZONES = [
  { name: 'Asian kill zone', open: '20:00', close: '23:59' },
  { name: 'London kill zone', open: '02:00', close: '05:00' },
  { name: 'New York kill zone', open: '07:00', close: '10:00' },
];

export interface GradeInput {
  direction: 'long' | 'short';
  /** Closed candles only, oldest first. W, D, 4h, 1h and 15m are used. */
  candles: Partial<Record<Tf, Candle[]>>;
  now: number;                 // Unix seconds: the moment being graded
  entry?: number;              // left out = the last 15-minute close
  invalidation?: number;
  target?: number;
  minRR?: number;              // default 2
  off?: string[];              // condition ids the user switched off
  cashSession?: { tz: string; open: string; close: string }; // the market's own session, when it has one
  blockers?: string[];         // reasons it must not be sent at all (news due, trading plan says no)
  swingStrength?: number;
  /** Trends already worked out with trendOf on the same closed candles ('none' = too little history), so a whole-account scan need not keep every candle. */
  trends?: Partial<Record<Tf, 'up' | 'down' | 'flat' | 'none'>>;
}
export interface GradeCheck { id: string; name: string; met: boolean; detail: string }
export interface Grade {
  direction: 'long' | 'short'; grade: 'A' | 'B' | 'C'; met: number; of: number;
  entry: number; rr: number | null; checks: GradeCheck[]; missing: string[]; blockers: string[];
}

/** How many conditions an A and a B need when `n` are switched on: 7 and 5 of the full 8. */
export const gradeBars = (n: number) => ({ a: Math.ceil(n * 0.85), b: Math.ceil(n * 0.6) });
export const gradeRank = (g: string) => (g === 'A' ? 2 : g === 'B' ? 1 : 0);

const r = (v: number) => Number(v.toPrecision(7));

/** The two trend conditions, from trends alone: the lead timeframe points your way and the other is not against it. */
export function trendMet(lead: string | undefined, other: string | undefined, long: boolean): boolean {
  return lead === (long ? 'up' : 'down') && other !== (long ? 'down' : 'up');
}

export function gradeSetup(inp: GradeInput): Grade {
  const long = inp.direction === 'long', want = long ? 'up' : 'down', against = long ? 'down' : 'up';
  const n = inp.swingStrength || 3, got = (tf: Tf) => inp.candles[tf] || [];
  const m15 = got('15m'), h1 = got('1h');
  if (m15.length < 60) throw new Error('Not enough 15-minute history to grade this market');
  const entry = inp.entry ?? m15[m15.length - 1].close;
  if (!(entry > 0)) throw new Error('entry must be a price');
  if (inp.invalidation !== undefined && (long ? inp.invalidation >= entry : inp.invalidation <= entry)) throw new Error(`The invalidation must be ${long ? 'below' : 'above'} the entry for a ${inp.direction}`);
  if (inp.target !== undefined && (long ? inp.target <= entry : inp.target >= entry)) throw new Error(`The target must be ${long ? 'above' : 'below'} the entry for a ${inp.direction}`);
  const off = new Set(inp.off || []), checks: GradeCheck[] = [];
  const add = (id: string, met: boolean, detail: string) => { if (!off.has(id)) checks.push({ id, name: CONDITIONS.find((c) => c.id === id)!.name, met, detail }); };

  // 1 and 2: trend on the higher and the middle timeframes
  const trend = (tf: Tf) => inp.trends?.[tf] ?? (got(tf).length < 55 ? 'none' : trendOf(got(tf)));
  const pair = (id: string, leadTf: Tf, otherTf: Tf, lead: string, other: string) => {
    const ta = trend(leadTf), tb0 = trend(otherTf), tb = tb0 === 'none' ? 'flat' : tb0;
    if (ta === 'none') return add(id, false, `Not enough ${lead} history`);
    add(id, trendMet(ta, tb, long), `${lead} trend ${ta}, ${other} trend ${tb}`);
  };
  pair('trendHigh', 'D', 'W', 'Daily', 'weekly');
  pair('trendMid', '4h', '1h', '4-hour', '1-hour');

  // 3: the latest structure break on the 15-minute chart
  const sw15 = findSwings(m15, '15m', n), at15 = atr(m15, 14);
  const breaks = findStructure(m15, sw15), lastBreak = breaks[breaks.length - 1];
  add('structure', !!lastBreak && lastBreak.direction === want, lastBreak ? `Latest break was ${lastBreak.direction} through ${r(lastBreak.swing.price)}` : 'No structure break found');

  // 4: discount or premium inside the latest 1-hour swing range
  const sw1h = h1.length >= 30 ? findSwings(h1, '1h', n) : [], at1h = h1.length >= 30 ? atr(h1, 14) : [];
  const dr = dealingRange(sw1h);
  add('value', !!dr && (long ? entry < dr.mid : entry > dr.mid), dr ? `1-hour range ${r(dr.low.price)} to ${r(dr.high.price)}, middle ${r(dr.mid)}; entry is in the ${entry < dr.mid ? 'lower' : entry > dr.mid ? 'upper' : 'exact middle'}${entry === dr.mid ? '' : ' half'}` : 'No 1-hour swing range yet');

  // 5: a live fair value gap or order block on your side, at the entry
  let zone = '';
  for (const [c, at, sw, label] of [[m15, at15, sw15, '15-minute'], [h1, at1h, sw1h, '1-hour']] as const) {
    if (zone || c.length < 30) continue;
    const pad = 0.5 * (at[c.length - 1] || 0);
    const hit = [...findFvgs(c, at, sw), ...findOrderBlocks(c, at, sw)].filter((z) => z.direction === want && entry <= z.top + pad && entry >= z.bottom - pad).pop();
    if (hit) zone = `${label} ${hit.kind === 'fvg' ? (hit.inverted ? 'inversion gap' : 'fair value gap') : hit.inverted ? 'breaker block' : 'order block'} ${r(hit.bottom)} to ${r(hit.top)}`;
  }
  add('zone', !!zone, zone || 'No live gap or block on your side at the entry');

  // 6: liquidity taken on the far side first
  let sweep = '';
  for (const [c, at, sw, label] of [[m15, at15, sw15, '15-minute'], [h1, at1h, sw1h, '1-hour']] as const) {
    if (sweep || c.length < 30) continue;
    const hit = findLiquidity(c, sw, at).filter((p) => p.kind === (long ? 'low' : 'high') && p.swept && p.takenIndex !== undefined && p.takenIndex >= c.length - 30).pop();
    if (hit) sweep = `${label} equal ${long ? 'lows' : 'highs'} at ${r(hit.price)} were swept ${c.length - 1 - hit.takenIndex!} candles ago`;
  }
  add('sweep', !!sweep, sweep || `No equal ${long ? 'lows' : 'highs'} swept in the last 30 candles`);

  // 7: time of day
  // a window counts only while the clock is inside it (kill zones run every calendar day, like the kill-zone indicator)
  const inside = (tz: string, open: string, close: string, everyDay: boolean) => sessionsBetween(inp.now - 3 * 86400, inp.now + 86400, tz, open, close, everyDay).find((x) => x.open <= inp.now && inp.now < x.close);
  let when = KILL_ZONES.find((z) => inside('America/New_York', z.open, z.close, true))?.name || '';
  if (!when && inp.cashSession) { const x = inside(inp.cashSession.tz, inp.cashSession.open, inp.cashSession.close, false); if (x && inp.now - x.open < 2 * 3600) when = "first two hours of the market's cash session"; }
  add('session', !!when, when ? `Inside the ${when}` : 'Outside every kill zone');

  // 8: reward against risk
  const minRR = inp.minRR && inp.minRR > 0 ? inp.minRR : 2;
  const rr = inp.invalidation !== undefined && inp.target !== undefined ? Math.abs(inp.target - entry) / Math.abs(entry - inp.invalidation) : null;
  add('reward', rr !== null && rr >= minRR - 1e-9, rr === null ? 'No stop and target given yet' : `Reward is ${rr.toFixed(2)} times the risk (needs ${minRR})`);

  const met = checks.filter((c) => c.met).length, of = checks.length, bars = gradeBars(of);
  return {
    direction: inp.direction, grade: of > 0 && met >= bars.a ? 'A' : of > 0 && met >= bars.b ? 'B' : 'C', met, of, entry, rr: rr === null ? null : Number(rr.toFixed(2)),
    checks, missing: checks.filter((c) => !c.met).map((c) => c.name), blockers: inp.blockers || [],
  };
}
