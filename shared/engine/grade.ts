// The set-up checklist: nine fixed conditions, each worked out by plain arithmetic on CLOSED candles.
// The AI proposes a direction, an entry, a stop and a target; this file decides the grade. The AI cannot change it.
import type { Candle, Tf } from '../types';
import { atr } from '../indicators/math';
import { analyse, findSwings, type EngineCfg, type Measure } from './index';
import { trendOf } from './scan';
import { dealingRange, findLiquidity, findStructure } from './structure';
import { findFvgs, findOrderBlocks } from './smc';
import { sessionsBetween } from '../sessions';
import { playOf, type Play } from '../playout';

export interface Condition { id: string; name: string; rule: string }

export const CONDITIONS: Condition[] = [
  { id: 'trendHigh', name: 'Weekly and daily trend agree', rule: 'The daily trend (price above its 50 average with the 20 above the 50, or the mirror) points your way, and the weekly trend is not against it.' },
  { id: 'trendMid', name: '4-hour and 1-hour trend agree', rule: 'The 4-hour trend points your way, and the 1-hour trend is not against it.' },
  { id: 'structure', name: 'Structure broke your way', rule: 'The latest close beyond a swing high or low on the 15-minute chart was in your direction. (15-minute is the usual entry chart. When another is chosen, every condition moves with it: see LADDER.)' },
  { id: 'value', name: 'Buying low or selling high', rule: 'Entry is in the lower half of the latest 1-hour swing range for a buy (discount), the upper half for a sell (premium).' },
  { id: 'reference', name: 'At a reference point', rule: 'Entry is within half an average 1-hour candle of a measured reference point on your side: a trend line or channel edge (daily or weekly), a support or resistance zone or range edge (daily, 4-hour or 1-hour), or a live fair value gap or order block (1-hour or 15-minute). Support for a buy, resistance for a sell.' },
  { id: 'confluence', name: 'Two or more reference points line up', rule: 'At least two different kinds of reference point sit at the entry together (for example a trend line and a support zone, or a support zone and an order block).' },
  { id: 'trigger', name: 'A trigger happened', rule: 'In the last 30 candles of the 15-minute or 1-hour chart: a measured breakout or breakout-and-retest your way, a chart pattern completed your way (double top or bottom, head and shoulders, triangle, wedge, flag), or liquidity was swept (equal lows before a buy, equal highs before a sell). A breakout, retest or sweep counts only while price is still on the right side of it: above for a buy, below for a sell.' },
  { id: 'session', name: 'Inside a kill zone', rule: 'The time is inside the London (02:00 to 05:00), New York (07:00 to 10:00) or Asian (20:00 to 24:00) kill zone, New York time, or the first two hours of the market\'s own cash session.' },
  { id: 'reward', name: 'Reward covers the risk', rule: 'The distance to the target is at least the minimum number of times the distance to the stop (2, or the trading plan\'s own minimum).' },
];

/** The charts an entry can be taken on. */
export const ENTRY_TFS = ['1m', '5m', '15m', '30m', '1h', '4h', 'D'] as const;
export type EntryTf = (typeof ENTRY_TFS)[number];
export const isEntryTf = (x: unknown): x is EntryTf => (ENTRY_TFS as readonly unknown[]).includes(x);
/** For each entry chart: the next chart up (swing range, zones and how close is close), and the two pairs of bigger trends (the first leads, the second must not be against it). */
export const LADDER: Record<EntryTf, { step: Tf; high: [Tf, Tf]; mid: [Tf, Tf]; refs: Tf[] }> = {
  '1m': { step: '5m', high: ['D', '4h'], mid: ['1h', '15m'], refs: ['W', 'D', '4h', '1h', '15m'] },
  '5m': { step: '15m', high: ['D', '4h'], mid: ['1h', '15m'], refs: ['W', 'D', '4h', '1h', '15m'] },
  '15m': { step: '1h', high: ['D', 'W'], mid: ['4h', '1h'], refs: ['W', 'D', '4h', '1h'] },
  '30m': { step: '1h', high: ['D', 'W'], mid: ['4h', '1h'], refs: ['W', 'D', '4h', '1h'] },
  '1h': { step: '4h', high: ['D', 'W'], mid: ['4h', '1h'], refs: ['W', 'D', '4h', '1h'] },
  '4h': { step: 'D', high: ['W', 'M'], mid: ['D', '4h'], refs: ['W', 'D', '4h'] },
  D: { step: 'W', high: ['W', 'M'], mid: ['D', 'W'], refs: ['W', 'D'] },
};

/** Kill zones, New York time (the same windows the kill-zone indicator draws). */
export const KILL_ZONES = [
  { name: 'Asian kill zone', open: '20:00', close: '23:59' },
  { name: 'London kill zone', open: '02:00', close: '05:00' },
  { name: 'New York kill zone', open: '07:00', close: '10:00' },
];

export interface GradeInput {
  direction: 'long' | 'short';
  /** The chart the entry is taken on. Left out = 15-minute. */
  entryTf?: EntryTf;
  /** Closed candles only, oldest first. W, D, 4h, 1h and 15m are used for a 15-minute entry; the LADDER names the rest. */
  candles: Partial<Record<Tf, Candle[]>>;
  now: number;                 // Unix seconds: the moment being graded
  entry?: number;              // left out = the last close on the entry chart
  invalidation?: number;
  target?: number;
  minRR?: number;              // default 2
  off?: string[];              // condition ids the user switched off
  cashSession?: { tz: string; open: string; close: string }; // the market's own session, when it has one
  blockers?: string[];         // reasons it must not be sent at all (news due, trading plan says no)
  swingStrength?: number;
  /** Trends already worked out with trendOf on the same closed candles ('none' = too little history), so a whole-account scan need not keep every candle. */
  trends?: Partial<Record<Tf, 'up' | 'down' | 'flat' | 'none'>>;
  /** Reference points already measured on the weekly, daily and 4-hour charts (see refsOf), for the same reason. */
  refs?: Partial<Record<Tf, Ref[]>>;
  engine?: Partial<EngineCfg>;
}

/** One reference point a trader would mark: where it is now and which side it works on. */
export interface Ref { kind: 'trend line' | 'channel' | 'zone' | 'range' | 'fair value gap' | 'order block'; tf: Tf; side: 'support' | 'resistance'; top: number; bottom: number; label: string; /** when it starts */ from?: number; /** trend lines: the price at that start */ slope?: number }
/** One place on the chart the grade was worked out from, for drawing. Built only from what was measured. */
export interface GradeMark { kind: 'level' | 'trigger' | 'break' | 'wrong'; tf: Tf; words: string; top: number; bottom: number; from: number; to?: number; slope?: number }

export const TF_NAME: Partial<Record<Tf, string>> = { M: 'Monthly', '5m': '5-minute', '30m': '30-minute', '1m': '1-minute', W: 'Weekly', D: 'Daily', '4h': '4-hour', '1h': '1-hour', '15m': '15-minute' };
const PATTERNS = new Set(['double-top', 'double-bottom', 'triangle', 'wedge', 'flag', 'head-shoulders', 'inverse-head-shoulders']);

/** The classic reference points the measuring engine finds on one timeframe: trend lines and channel edges (weekly and daily), zones and range edges. */
export function refsOf(c: Candle[], tf: Tf, engine: Partial<EngineCfg> = {}): Ref[] {
  const out: Ref[] = [], name = TF_NAME[tf] || tf;
  if (c.length < 40) return out;
  for (const m of analyse(c, tf, engine).measures) {
    const first = m.anchors.length ? m.anchors.reduce((a, b) => (b.time < a.time ? b : a)) : null, from = first?.time;
    if (m.type === 'trendline') out.push({ kind: 'trend line', tf, side: m.subtype === 'support' ? 'support' : 'resistance', top: m.level, bottom: m.level, label: `${name} ${m.subtype === 'support' ? 'rising' : 'falling'} trend line at ${r(m.level)}`, from, slope: first?.price });
    else if (m.type === 'channel' && m.top !== undefined && m.bottom !== undefined) { out.push({ kind: 'channel', tf, side: 'support', top: m.bottom, bottom: m.bottom, label: `${name} channel floor at ${r(m.bottom)}`, from }); out.push({ kind: 'channel', tf, side: 'resistance', top: m.top, bottom: m.top, label: `${name} channel ceiling at ${r(m.top)}`, from }); }
    else if (m.type === 'zone' && m.top !== undefined && m.bottom !== undefined) out.push({ kind: 'zone', tf, side: m.subtype === 'support' ? 'support' : 'resistance', top: m.top, bottom: m.bottom, label: `${name} ${m.subtype} zone ${r(m.bottom)} to ${r(m.top)} (${m.touches} touches)`, from });
    else if (m.type === 'range' && m.top !== undefined && m.bottom !== undefined) { out.push({ kind: 'range', tf, side: 'support', top: m.bottom, bottom: m.bottom, label: `${name} range floor at ${r(m.bottom)}`, from }); out.push({ kind: 'range', tf, side: 'resistance', top: m.top, bottom: m.top, label: `${name} range ceiling at ${r(m.top)}`, from }); }
  }
  return out;
}
/** Breakouts, retests and completed chart patterns the engine measured, with when each became known. */
export const triggersOf = (c: Candle[], tf: Tf, engine: Partial<EngineCfg> = {}): Measure[] => (c.length < 40 ? [] : analyse(c, tf, engine).measures.filter((m) => m.type === 'breakout' || m.type === 'retest' || PATTERNS.has(m.type)));
export interface GradeCheck { id: string; name: string; met: boolean; detail: string }
export interface Grade {
  direction: 'long' | 'short'; /** the chart the entry is on */ entryTf: EntryTf; grade: 'A' | 'B' | 'C'; met: number; of: number; refs: Ref[];
  entry: number; rr: number | null; checks: GradeCheck[]; missing: string[]; blockers: string[]; /** where to look on the chart */ marks: GradeMark[];
  /** which kind of trade this is, worked out from the trigger and the reference points; null when there is neither where price is now */ play: Play | null;
}

/** How many conditions an A and a B need when `n` are switched on: 8 and 6 of the full 9. */
export const gradeBars = (n: number) => ({ a: Math.ceil(n * 0.85), b: Math.ceil(n * 0.6) });
export const gradeRank = (g: string) => (g === 'A' ? 2 : g === 'B' ? 1 : 0);

function r(v: number) { return Number(v.toPrecision(7)); }

/** The two trend conditions, from trends alone: the lead timeframe points your way and the other is not against it. */
export function trendMet(lead: string | undefined, other: string | undefined, long: boolean): boolean {
  return lead === (long ? 'up' : 'down') && other !== (long ? 'down' : 'up');
}

export function gradeSetup(inp: GradeInput): Grade {
  const long = inp.direction === 'long', want = long ? 'up' : 'down', against = long ? 'down' : 'up';
  const n = inp.swingStrength || 3, got = (tf: Tf) => inp.candles[tf] || [];
  const etf: EntryTf = inp.entryTf ?? '15m', { step, high, mid, refs: refTfs } = LADDER[etf], eName = TF_NAME[etf]!, sName = TF_NAME[step]!, lower = (x: Tf) => TF_NAME[x]!.replace(/^[A-Z]/, (q) => q.toLowerCase());
  const m15 = got(etf), h1 = got(step); // named for the usual pair: the entry chart, and the next one up
  if (m15.length < 60) throw new Error(`Not enough ${eName} history to grade this market`);
  const entry = inp.entry ?? m15[m15.length - 1].close;
  if (!(entry > 0)) throw new Error('entry must be a price');
  if (inp.invalidation !== undefined && (long ? inp.invalidation >= entry : inp.invalidation <= entry)) throw new Error(`The invalidation must be ${long ? 'below' : 'above'} the entry for a ${inp.direction}`);
  if (inp.target !== undefined && (long ? inp.target <= entry : inp.target >= entry)) throw new Error(`The target must be ${long ? 'above' : 'below'} the entry for a ${inp.direction}`);
  const off = new Set(inp.off || []); if (etf === '4h' || etf === 'D') off.add('session'); // the hour of the day says nothing about a trade held for days
  const checks: GradeCheck[] = [];
  const add = (id: string, met: boolean, detail: string) => { if (!off.has(id)) checks.push({ id, name: id === 'trendHigh' && high.join() !== 'D,W' ? pairName(high) : id === 'trendMid' && mid.join() !== '4h,1h' ? pairName(mid) : CONDITIONS.find((c) => c.id === id)!.name, met, detail }); };
  const pairName = ([a, b]: [Tf, Tf]) => `${TF_NAME[a]} and ${lower(b)} trend agree`;

  // 1 and 2: trend on the higher and the middle timeframes
  const trend = (tf: Tf) => inp.trends?.[tf] ?? (got(tf).length < 55 ? 'none' : trendOf(got(tf)));
  const pair = (id: string, leadTf: Tf, otherTf: Tf, lead: string, other: string) => {
    const ta = trend(leadTf), tb0 = trend(otherTf), tb = tb0 === 'none' ? 'flat' : tb0;
    if (ta === 'none') return add(id, false, `Not enough ${lead} history`);
    add(id, trendMet(ta, tb, long), `${lead} trend ${ta}, ${other} trend ${tb}`);
  };
  pair('trendHigh', high[0], high[1], TF_NAME[high[0]]!, lower(high[1]));
  pair('trendMid', mid[0], mid[1], TF_NAME[mid[0]]!, lower(mid[1]));

  // 3: the latest structure break on the entry chart
  const sw15 = findSwings(m15, etf, n), at15 = atr(m15, 14);
  const breaks = findStructure(m15, sw15), lastBreak = breaks[breaks.length - 1];
  add('structure', !!lastBreak && lastBreak.direction === want, lastBreak ? `Latest break was ${lastBreak.direction} through ${r(lastBreak.swing.price)}` : 'No structure break found');

  // 4: discount or premium inside the latest swing range one chart up
  const sw1h = h1.length >= 30 ? findSwings(h1, step, n) : [], at1h = h1.length >= 30 ? atr(h1, 14) : [];
  const dr = dealingRange(sw1h);
  add('value', !!dr && (long ? entry < dr.mid : entry > dr.mid), dr ? `${sName} range ${r(dr.low.price)} to ${r(dr.high.price)}, middle ${r(dr.mid)}; entry is in the ${entry < dr.mid ? 'lower' : entry > dr.mid ? 'upper' : 'exact middle'}${entry === dr.mid ? '' : ' half'}` : `No ${sName} swing range yet`);

  // 5 and 6: reference points at the entry, the classic ones and the smart-money ones alike
  const engine = { ...(inp.engine || {}), swingStrength: n }, side = long ? 'support' : 'resistance';
  const pad = 0.5 * (at1h[h1.length - 1] || at15[m15.length - 1] || 0);
  const all: Ref[] = [];
  for (const tf of refTfs) all.push(...(inp.refs?.[tf] ?? refsOf(got(tf), tf, engine)).filter((x) => (tf === 'W' && etf !== '4h' && etf !== 'D' ? x.kind === 'trend line' || x.kind === 'channel' : true)));
  for (const [c, at, sw, tf] of [[m15, at15, sw15, etf], [h1, at1h, sw1h, step]] as const) {
    if (c.length < 30) continue;
    for (const z of [...findFvgs(c, at, sw), ...findOrderBlocks(c, at, sw)]) {
      const kind = z.kind === 'fvg' ? 'fair value gap' : 'order block';
      all.push({ kind, tf, side: z.direction === 'up' ? 'support' : 'resistance', top: z.top, bottom: z.bottom, label: `${TF_NAME[tf]} ${z.kind === 'fvg' ? (z.inverted ? 'inversion gap' : 'fair value gap') : z.inverted ? 'breaker block' : 'order block'} ${r(z.bottom)} to ${r(z.top)}`, from: c[z.startIndex]?.time });
    }
  }
  const here = all.filter((x) => x.side === side && entry <= x.top + pad && entry >= x.bottom - pad);
  const kinds = [...new Set(here.map((x) => (x.kind === 'channel' ? 'trend line' : x.kind === 'range' ? 'zone' : x.kind)))]; // a channel edge is a trend line, a range edge is a zone
  const first = (k: string) => here.find((x) => (x.kind === 'channel' ? 'trend line' : x.kind === 'range' ? 'zone' : x.kind) === k)!.label;
  add('reference', here.length > 0, here.length ? kinds.map(first).join('; ') : `No ${side} trend line, zone, gap or block at the entry`);
  add('confluence', kinds.length >= 2, kinds.length >= 2 ? `${kinds.length} kinds together: ${kinds.join(', ')}` : kinds.length === 1 ? `Only one kind here: ${kinds[0]}` : 'No reference point here');

  // 7: a trigger in the last 30 candles: breakout, retest, completed pattern or liquidity sweep
  // a breakout, retest or sweep that price has since gone back through has failed, so it no longer counts
  const px = m15[m15.length - 1].close, holds = (level: number) => (long ? px > level : px < level);
  let trig = '', what: { type: string; level: number } | null = null, trigMark: GradeMark | null = null;
  for (const [c, at, sw, tf] of [[m15, at15, sw15, etf], [h1, at1h, sw1h, step]] as const) {
    if (trig || c.length < 40) continue;
    const since = c[c.length - 30].time;
    const m = triggersOf(c, tf, engine).filter((x) => x.direction === want && x.confirmedAt >= since && ((x.type !== 'breakout' && x.type !== 'retest') || holds(x.level))).sort((a, z) => z.confirmedAt - a.confirmedAt)[0];
    if (m) { trig = `${TF_NAME[tf]} ${m.type === 'retest' ? 'breakout and retest' : m.type.replace(/-/g, ' ')} ${want} at ${r(m.level)}`; what = { type: m.type, level: m.level }; trigMark = { kind: 'trigger', tf, words: `${m.type === 'retest' ? 'Broke, then came back' : m.type === 'breakout' ? `Broke ${want}` : m.type.replace(/-/g, ' ').replace(/^./, (x) => x.toUpperCase())}`, top: m.level, bottom: m.level, from: Math.min(...m.anchors.map((a) => a.time)), to: Math.max(...m.anchors.map((a) => a.time)) }; continue; }
    const hit = findLiquidity(c, sw, at).filter((p) => p.kind === (long ? 'low' : 'high') && p.swept && p.takenIndex !== undefined && p.takenIndex >= c.length - 30 && holds(p.price)).pop();
    if (hit) { trig = `${TF_NAME[tf]} equal ${long ? 'lows' : 'highs'} at ${r(hit.price)} were swept ${c.length - 1 - hit.takenIndex!} candles ago`; what = { type: 'sweep', level: hit.price }; trigMark = { kind: 'trigger', tf, words: `Swept these equal ${long ? 'lows' : 'highs'}`, top: hit.price, bottom: hit.price, from: hit.from, to: hit.takenTime }; }
  }
  add('trigger', !!trig, trig || 'No breakout, retest, completed pattern or liquidity sweep in the last 30 candles');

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

  const hour = at1h[h1.length - 1] || 2 * (at15[m15.length - 1] || 0), w = what as { type: string; level: number } | null;
  const play = playOf({ direction: inp.direction, entry, refs: here, trend4h: trend(mid[0]), trigger: w && hour > 0 ? { ...w, label: trig, away: Math.abs(entry - w.level) / hour } : null });
  if (play && etf !== '15m') { play.chart = eName; play.big = lower(mid[0]); }
  const marks: GradeMark[] = [];
  for (const k of kinds) { const x = here.find((y) => (y.kind === 'channel' ? 'trend line' : y.kind === 'range' ? 'zone' : y.kind) === k)!; marks.push({ kind: 'level', tf: x.tf, words: x.label.replace(/ (at )?[\d.]+( to [\d.]+)?/, ''), top: x.top, bottom: x.bottom, from: x.from ?? inp.now - 86400, ...(x.slope !== undefined && x.kind === 'trend line' ? { slope: x.slope } : {}) }); }
  if (trigMark) marks.push(trigMark);
  if (lastBreak) marks.push({ kind: 'break', tf: etf, words: `Last break: ${lastBreak.direction}${lastBreak.direction === want ? '' : ', against this'}`, top: lastBreak.swing.price, bottom: lastBreak.swing.price, from: lastBreak.swing.time, to: lastBreak.time });
  if (play && !play.forming) marks.push({ kind: 'wrong', tf: etf, words: 'Wrong past here', top: play.level, bottom: play.level, from: m15[m15.length - 1].time });
  const met = checks.filter((c) => c.met).length, of = checks.length, bars = gradeBars(of);
  return {
    direction: inp.direction, entryTf: etf, grade: of > 0 && met >= bars.a ? 'A' : of > 0 && met >= bars.b ? 'B' : 'C', met, of, entry, rr: rr === null ? null : Number(rr.toFixed(2)),
    checks, missing: checks.filter((c) => !c.met).map((c) => c.name), blockers: inp.blockers || [], marks, refs: here, play,
  };
}
