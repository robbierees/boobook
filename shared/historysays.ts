// "What history says": what price did after past moments like this one, in plain sentences. Plain arithmetic on FINISHED candles, no AI.
//
// At a support or resistance line the question is a trader's: did price reject it, make a false break, close through it, or break it and
// come back to it (shared/reactions.ts), and how often did price then go the way that pointed? Lines are the ones on the chart AS THEY
// STOOD AT THE TIME, from candles finished by then. The same count is run on made-up lines at ordinary prices.
//
// Rules were fixed before any result was seen. Over 60 markets and a year of hourly candles (31/12/2026, 26,744 reactions) each kind worked
// about half the time, much like at made-up lines. So the panel leads with what price is doing at the level, never with a promise.
import type { Candle } from './types';
import { REACT, reactionAt, reactionsTo, testsBefore, type Case, type Kind } from './reactions';
import { atr } from './indicators/math';
import { levelsFor, type ChartLevel } from './engine/reallevels';
import { FEW, odds, quantile, trustOf, type Odds, type RangeLeft, type Trust } from './analytics';
import type { Outlook } from './engine/outlook';
import type { SeasonData } from './insights';
import { tzOffsetSeconds } from './sessions';

export type Side = 'support' | 'resistance';
export type Trend = 'up' | 'down' | 'flat';
export type Hours = 'Asian' | 'London' | 'New York';
export type Frame = 'intraday' | 'daily';
export interface Bars { W: Candle[]; D: Candle[]; h4: Candle[]; h1: Candle[] }
/** One past visit to a line. */
export interface Visit { at: number; time: number; side: Side; big: boolean; trend: Trend; hours: Hours; /** the price at which it counted as reached */ from: number; /** an average day at the time */ unit: number; end: 'turned' | 'through' | 'neither'; /** furthest it went back the other way before returning, in per cent */ away: number }
export interface Study { frame: Frame; since: number; real: Visit[]; made: Visit[]; /** reactions at the real lines, and the same ones at made-up lines */ moves: Case[]; plain: Case[]; bars: Candle[] }

/** `reach`: this close to a line counts as being at it. `step`: this far either way settles it. Both in average days. `limit`: candles it is given. `apart`: candles between two cases on one side. */
export const RULES = { intraday: { reach: 0.1, step: 0.5, limit: 120, apart: 12, sec: 3600 }, daily: { reach: 0.2, step: 1, limit: 10, apart: 5, sec: 86400 } } as const;
/** Where the made-up lines go: this many average days above and below where price was. */
const MADE = [0.25, 0.5, 0.75, 1, 1.25, 1.5];
const WINDOW = { W: 208, D: 400, h4: 200, h1: 300 } as const; // the same stretch of candles the chart's own lines are worked out from
const DUR = { W: 7 * 86400, D: 86400, h4: 14400, h1: 3600 } as const;

export function hoursOf(t: number): Hours {
  const h = (tz: string) => ((((t + tzOffsetSeconds(tz, t)) % 86400) + 86400) % 86400) / 3600, ny = h('America/New_York'), ldn = h('Europe/London');
  return ny >= 8 && ny < 17 ? 'New York' : ldn >= 8 && ny < 8 ? 'London' : 'Asian';
}
/** The daily trend after each finished day: price and its 20-day average on the same side of the 50-day one. The same rule as the Scan and the checklist. */
export function dayTrends(d: Candle[]): Trend[] {
  const k20 = 2 / 21, k50 = 2 / 51; let a = 0, b = 0;
  return d.map((c, i) => { a = i ? a + k20 * (c.close - a) : c.close; b = i ? b + k50 * (c.close - b) : c.close; return i < 60 ? 'flat' : c.close > b && a > b ? 'up' : c.close < b && a < b ? 'down' : 'flat'; });
}

/** Which comes first from candle `i`, starting at `from`: `up` or `down`. The first candle can only settle it in the direction price was already moving, because what came before the touch is not known. */
function race(c: Candle[], i: number, from: number, up: number, down: number, limit: number, coming: 'down' | 'up'): { won: 'up' | 'down' | null; at: number } {
  for (let k = i; k < Math.min(c.length, i + limit); k++) {
    const u = c[k].high >= from + up && (k > i || coming === 'up'), d = c[k].low <= from - down && (k > i || coming === 'down');
    if (u && d) return { won: coming, at: k }; // one candle did both: counted as going through
    if (u || d) return { won: u ? 'up' : 'down', at: k };
  }
  return { won: null, at: Math.min(c.length, i + limit) - 1 };
}

export interface LineSet { /** in use from this candle on */ from: number; lines: ChartLevel[] }
/** The lines as the chart had them, worked out again each time a 4-hour candle (or a day) finished. `yield_` lets a busy server breathe. */
export async function pastLines(frame: Frame, b: Bars, yield_?: () => Promise<void>): Promise<{ sets: LineSet[]; units: number[]; trends: Trend[] }> {
  const c = frame === 'intraday' ? b.h1 : b.D, sec = RULES[frame].sec, sets: LineSet[] = [], ranges = atr(b.D, 14), way = dayTrends(b.D), units: number[] = [], trends: Trend[] = [];
  const n = { W: 0, D: 0, h4: 0, h1: 0 }; let had = '', tick = Date.now();
  for (let i = 0; i < c.length; i++) {
    const t = c[i].time; for (const k of ['W', 'D', 'h4', 'h1'] as const) while (n[k] < b[k].length && b[k][n[k]].time + DUR[k] <= t) n[k]++;
    units.push(n.D > 60 ? ranges[n.D - 1] : NaN); trends.push(n.D ? way[n.D - 1] : 'flat');
    const key = frame === 'intraday' ? `${n.h4}` : `${n.D}`; if (key === had || i < 1 || n.D < 100 || (frame === 'intraday' && n.h4 < 60)) continue; had = key;
    const cut = (k: keyof Bars) => b[k].slice(Math.max(0, n[k] - WINDOW[k]), n[k]);
    sets.push({ from: i, lines: levelsFor(sec, c[i - 1].close, { W: cut('W'), D: cut('D'), h4: frame === 'intraday' ? cut('h4') : [], h1: frame === 'intraday' ? cut('h1') : [] }) });
    if (yield_ && Date.now() - tick > 12) { await yield_(); tick = Date.now(); }
  }
  return { sets, units, trends };
}

/** Made-up lines at ordinary prices, `far` average days from where price was. One that has a real line just behind it (which could do the turning), or almost on it, is left out. */
export function madeLines(frame: Frame, c: Candle[], p: { sets: LineSet[]; units: number[] }, far: number): LineSet[] {
  const R = RULES[frame];
  return p.sets.map((s) => { const at = c[s.from - 1].close, U = p.units[s.from]; return { from: s.from, lines: !(U > 0) ? [] : [1, -1].map((d): ChartLevel => ({ price: at + d * far * U, tf: 'D' })).filter((m) => { const d = Math.sign(m.price - at); return s.lines.every((l) => { const past = (d * (l.price - m.price)) / U; return past < -2 * R.reach || past > R.step + R.reach; }); }) }; });
}
/** Every separate visit to a set of lines. */
export function visitsTo(frame: Frame, c: Candle[], p: { sets: LineSet[]; units: number[]; trends: Trend[] }): Visit[] {
  const R = RULES[frame], out: Visit[] = [], busy: Record<Side, number> = { support: -1, resistance: -1 };
  for (let s = 0; s < p.sets.length; s++) {
    const till = p.sets[s + 1]?.from ?? c.length;
    for (let i = p.sets[s].from; i < till; i++) {
      const U = p.units[i], prev = c[i - 1].close; if (!(U > 0)) continue;
      for (const l of p.sets[s].lines) {
        const L = l.price;
        const side: Side = prev > L ? 'support' : 'resistance', sign = side === 'support' ? 1 : -1, touch = L + sign * R.reach * U;
        if (i <= busy[side] || (side === 'support' ? prev <= touch || c[i].low > touch : prev >= touch || c[i].high < touch)) continue;
        const from = side === 'support' ? Math.min(touch, c[i].open) : Math.max(touch, c[i].open); if (Math.abs(from - touch) >= R.step * U) continue; // a gap right past it is not a visit
        const r = race(c, i, from, R.step * U, R.step * U, R.limit, side === 'support' ? 'down' : 'up');
        if (r.won === null && i + R.limit > c.length) continue; // still running: how it ends is not known yet
        const end = r.won === null ? 'neither' : (r.won === 'up') === (side === 'support') ? 'turned' : 'through'; let away = 0;
        if (end === 'turned') for (let k = i + 1; k < Math.min(c.length, i + R.limit); k++) { away = Math.max(away, sign * ((side === 'support' ? c[k].high : c[k].low) - from)); if (k > r.at && (side === 'support' ? c[k].low <= from : c[k].high >= from)) break; }
        out.push({ at: i, time: c[i].time, side, big: l.tf === 'W' || l.tf === 'D', trend: p.trends[i], hours: hoursOf(c[i].time), from, unit: U, end, away: (100 * away) / from });
        busy[side] = Math.max(r.at, i + R.apart); break;
      }
    }
  }
  return out;
}

export async function study(frame: Frame, b: Bars, yield_?: () => Promise<void>): Promise<Study | null> {
  const c = frame === 'intraday' ? b.h1 : b.D; if (c.length < 300 || b.D.length < 150) return null;
  const p = await pastLines(frame, b, yield_); if (!p.sets.length) return null;
  const made: Visit[] = [], plain: Case[] = []; for (const far of MADE) { const q = { ...p, sets: madeLines(frame, c, p, far) }; made.push(...visitsTo(frame, c, q)); plain.push(...reactionsTo(c, q, REACT[frame])); if (yield_) await yield_(); }
  return { frame, since: c[p.sets[0].from].time, real: visitsTo(frame, c, p), made, moves: reactionsTo(c, p, REACT[frame]), plain, bars: c };
}

// ---------------- facts, in words ----------------
/** `plain` = a description with nothing to compare it with. */
export type Verdict = 'more' | 'less' | 'usual' | 'few' | 'plain';
/** One kind of reaction: how often price then went the way it pointed. */
export interface Row { kind: Kind; name: string; then: 'rose' | 'fell'; good: number; n: number; usualPct?: number; verdict: Verdict }
export interface Fact {
  id: 'support' | 'resistance' | 'moments' | 'range' | 'month'; title: string; /** the finding, in full sentences, for the AI */ text: string; /** the same without the counts the bar already shows, for the panel */ brief?: string; /** how it compares with any ordinary moment */ compare?: string; verdict: Verdict; trust: Trust;
  /** cases, for the bar: what the first word happened to, and out of how many */ n: number; bar?: { good: number; none: number; bad: number; goodName: string; badName: string; usualPct?: number };
  /** a level: what price is doing there now, in one sentence, and its short name */ state?: string; tag?: string; often?: string; zone?: [number, number]; rows?: Row[];
  /** which direction it favours, only when it is clearly different from usual */ favours?: 'up' | 'down'; level?: { price: number; tf: ChartLevel['tf']; awayPct: number; here: boolean };
}
export interface HistorySays { symbol: string; tf: string; at: number; price?: number; frame?: Frame; since?: number; facts: Fact[]; /** the rest is still being read: ask again in a few seconds */ more?: boolean; note?: string }
/** The share at made-up lines, and how many of those cases stand apart in time: visits to neighbouring made-up lines on the same day are one move, not several. */
export interface Usual { pct: number; apart: number }
export function usualOf(frame: Frame, made: { time: number }[], hit: number, n = made.length): Usual | undefined {
  const apart = new Set(made.map((v) => Math.floor(v.time / (RULES[frame].apart * 2 * RULES[frame].sec)))).size; return apart < FEW || !n ? undefined : { pct: (100 * hit) / n, apart };
}
/** Clearly different only when the gap is bigger than luck on both sides would usually give (95%). */
export function against(o: Odds, u: Usual | undefined): Verdict {
  if (o.n < FEW || !u) return 'few';
  const p = o.k / o.n, q = u.pct / 100, sm = (x: number, n: number) => { const y = (x * n + 1) / (n + 2); return (y * (1 - y)) / n; }, gap = (p - q) / Math.sqrt(sm(p, o.n) + sm(q, u.apart));
  return gap > 1.96 ? 'more' : gap < -1.96 ? 'less' : 'usual';
}

const LINE = { W: 'Weekly', D: 'Daily', '4h': '4-hour', '1h': '1-hour' } as const, TREND = { up: 'rising', down: 'falling', flat: 'sideways' } as const;
type Cond = { big: boolean; trend: Trend; hours?: Hours };
/** The narrowest group with at least 30 cases. Conditions are always dropped in the same order: the time of day, the kind of line, then the trend. */
export function pickGroup(s: Study, side: Side, now: Cond): { cases: Visit[]; made: Visit[]; used: { hours?: Hours; big?: boolean; trend?: Trend } } {
  const tries = [...(now.hours ? [{ hours: now.hours, big: now.big, trend: now.trend }] : []), { big: now.big, trend: now.trend }, { trend: now.trend }, {}] as { hours?: Hours; big?: boolean; trend?: Trend }[];
  const fit = (v: Visit, u: { hours?: Hours; big?: boolean; trend?: Trend }) => v.side === side && (u.hours === undefined || v.hours === u.hours) && (u.trend === undefined || v.trend === u.trend);
  for (const used of tries) {
    const cases = s.real.filter((v) => fit(v, used) && (used.big === undefined || v.big === used.big)), made = s.made.filter((v) => fit(v, used));
    if ((cases.length >= FEW && usualOf(s.frame, made, 0)) || used === tries[tries.length - 1]) return { cases, made, used };
  }
  throw new Error('unreachable');
}
const standing = (v: Verdict, here: number, usual: number, same: string) => (v === 'more' || v === 'less' ? 'That is a bigger gap than luck usually gives.' : Math.abs(here - usual) < 6 ? same : 'Too few cases to rule out luck.');
const month = (t: number, tz: string) => new Intl.DateTimeFormat('en-AU', { timeZone: tz, month: 'short', year: 'numeric' }).format(t * 1000);
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const pc = (v: number) => `${v.toFixed(v < 1 ? 2 : 1)}%`;

const WORD: Record<Kind, [string, string]> = { rejection: ['Rejected it', 'rejected it'], falsebreak: ['False break', 'made a false break of it'], break: ['Closed through', 'closed through it'], retest: ['Break and retest', 'broke it, came back and held'] };
/** Everything one level has to say: what price is doing there now, and how each kind of reaction has gone on this market. `now` is the latest finished candles. */
export function levelFact(s: Study, l: ChartLevel, price: number, unit: number, now: Candle[], digits: number, tz: string): Fact {
  const R = REACT[s.frame], up = l.price <= price, side: Side = up ? 'support' : 'resistance', dir = up ? 1 : -1, w = R.zone * unit, here = Math.abs(price - l.price) <= w, awayPct = 100 * Math.abs(l.price / price - 1), n = now.length, px = (x: number) => x.toFixed(digits), hour = s.frame === 'intraday';
  const title = `${LINE[l.tf]} ${side} ${px(l.price)}, ${here ? 'price is there now' : `${pc(awayPct)} ${up ? 'below' : 'above'}`}`;
  let last: { kind: Kind; dir: 1 | -1; ago: number } | null = null; for (let i = n - 1; i >= Math.max(30, n - (hour ? 24 : 10)) && !last; i--) { const r = reactionAt(now, i, l.price, unit, R); if (r) last = { kind: r.kind, dir: r.dir, ago: n - 1 - i }; }
  if (last && last.dir !== dir) last = null; // price has since gone back to the other side
  const tests = testsBefore(now, n + R.apart, l.price, unit, R), span = hour ? '10 trading days' : '3 months', ago = !last ? '' : last.ago === 0 ? 'on the last candle' : `${last.ago} ${hour ? 'hour' : 'day'}${last.ago === 1 ? '' : 's'} ago`, fresh = !!last && last.ago <= 3;
  const out = up ? 'above' : 'below';
  const state = here && !fresh ? 'Price is in the zone now. A touch is not a signal: wait for a candle to close back out of it, or through it.'
    : !last ? `Price is not testing it. Watch what the candle does if it gets to ${px(l.price - w)} to ${px(l.price + w)}.`
    : last.kind === 'break' ? `Price closed ${out} it ${ago}. If it comes back and holds, that is the retest.`
    : last.kind === 'retest' ? `Price broke ${up ? 'up' : 'down'} through it, came back and held ${ago}. Old ${up ? 'resistance' : 'support'} is acting as ${side}.`
    : last.kind === 'falsebreak' ? `Price closed ${up ? 'below' : 'above'} it, then closed back ${out} ${ago}: a false break.`
    : `Price ${up ? 'dipped into' : 'pushed into'} it and closed back ${out} with a long wick ${ago}: a rejection.`;
  const row = (kind: Kind, d: 1 | -1): Row => {
    const real = s.moves.filter((x) => x.kind === kind && x.dir === d), made = s.plain.filter((x) => x.kind === kind && x.dir === d), good = real.filter((x) => x.end === 'worked').length, u = usualOf(s.frame, made, made.filter((x) => x.end === 'worked').length);
    return { kind, name: WORD[kind][0], then: d > 0 ? 'rose' : 'fell', good, n: real.length, usualPct: u && Math.round(u.pct), verdict: against(odds(good, real.length), u) };
  };
  const other = -dir as 1 | -1, rows = [row('rejection', dir), row('falsebreak', dir), row('break', other), row('retest', other)];
  const mine = last && fresh ? row(last.kind, last.dir) : null, lean = mine && (mine.verdict === 'more' || mine.verdict === 'less') ? (mine.verdict === 'more') === (last!.dir > 0) ? 'up' as const : 'down' as const : undefined;
  const say = (r: Row) => (r.n < FEW ? `${r.name}: only ${times(r.n)}, too few to judge` : `${r.name}: ${r.then} next ${r.good} of ${r.n} times (${Math.round((100 * r.good) / r.n)}%${r.usualPct === undefined ? '' : `, usual ${r.usualPct}%`})`);
  const often = tests ? `Tested ${times(tests)} in the last ${span}.` : `Not tested in the last ${span}.`;
  return {
    id: side, title, n: mine?.n ?? rows.reduce((a, r) => a + r.n, 0), trust: trustOf(mine?.n ?? rows.reduce((a, r) => a + r.n, 0)), verdict: mine?.verdict ?? 'plain', state, often, rows, level: { price: l.price, tf: l.tf, awayPct, here }, zone: [l.price - w, l.price + w],
    ...(fresh || here ? { tag: fresh ? { rejection: 'Rejected', falsebreak: 'False break', break: up ? 'Broke up' : 'Broke down', retest: 'Retest held' }[last!.kind] : 'In the zone' } : {}),
    text: `${state} ${often} Zone ${px(l.price - w)} to ${px(l.price + w)}. At ${side} lines on this market since ${month(s.since, tz)}: ${rows.map(say).join('. ')}.`,
    ...(mine && mine.n >= FEW ? { compare: `After this kind of move price ${mine.then} next ${mine.good} of ${mine.n} times. ${mine.usualPct === undefined ? 'Too few at made-up lines to say what is usual.' : `Usual: ${mine.usualPct}%. ${standing(mine.verdict, (100 * mine.good) / mine.n, mine.usualPct, 'About even, so the rest of your reasons decide it.')}`}` } : {}), ...(lean ? { favours: lean } : {}),
  };
}

/** The trade you are planning, begun at every past visit like this one: was the target or the stop reached first? Distances are kept in average days. */
export interface SpotOdds { line: string; side: Side; n: number; since: number; target?: Odds; stop?: Odds; neither?: Odds; /** the same trade begun at made-up lines */ usualPct?: number; verdict: Verdict; text: string }
export function spotOdds(s: Study, lines: ChartLevel[], trend: Trend, unit: number, x: { side: 'buy' | 'sell'; entry: number; stop: number; target: number }, digits: number, tz: string, at?: { bars: Candle[]; price: number }): SpotOdds | null {
  const near = lines.map((l) => ({ l, d: Math.abs(l.price - x.entry) })).filter((q) => q.d <= 0.25 * unit).sort((a, b) => a.d - b.d)[0]; if (!near || !(unit > 0) || !(x.stop > 0) || !(x.target > 0)) return null;
  const c = s.bars, quiet = quantile(c.slice(-480).map((q) => q.high - q.low), 0.5); if (s.frame === 'intraday' && x.stop < quiet) return null; // inside an ordinary candle: hourly candles cannot say which came first
  const side: Side = near.l.price <= x.entry ? 'support' : 'resistance', g = pickGroup(s, side, { big: near.l.tf === 'W' || near.l.tf === 'D', trend }), buy = x.side === 'buy', sl = x.stop / unit, tp = x.target / unit;
  const run = (list: Visit[]) => { const r = { t: 0, s: 0, n: 0 }; for (const v of list) {
    let won: 't' | 's' | null = null; const end = Math.min(c.length, v.at + RULES[s.frame].limit);
    for (let k = v.at; k < end && !won; k++) { // the first candle: only a stop on the side price was heading for can be known, so it is counted; a target waits for the next one
      const stop = buy ? c[k].low <= v.from - sl * v.unit : c[k].high >= v.from + sl * v.unit, goal = buy ? c[k].high >= v.from + tp * v.unit : c[k].low <= v.from - tp * v.unit, onWay = buy === (v.side === 'support');
      if (stop && (k > v.at || onWay)) won = 's'; else if (goal && (k > v.at || !onWay)) won = 't';
    }
    if (!won && v.at + RULES[s.frame].limit > c.length) continue; r.n++; if (won) r[won]++;
  } return r; };
  const r = run(g.cases), m = run(g.made), line = `${LINE[near.l.tf].toLowerCase()} ${side} ${near.l.price.toFixed(digits)}`, base = { line, side, n: r.n, since: s.since };
  if (r.n < FEW) return { ...base, verdict: 'few', text: `Only ${times(r.n)} since ${month(s.since, tz)} has price come to a line like the ${line}. That is too few to say anything.` };
  const target = odds(r.t, r.n), u = usualOf(s.frame, g.made, m.t, m.n), usualPct = u && Math.round(u.pct), verdict = against(target, u);
  return { ...base, target, stop: odds(r.s, r.n), neither: odds(r.n - r.t - r.s, r.n), usualPct, verdict,
    text: `Your entry is near the ${line}. ${at && (near.l.price <= at.price) === (side === 'support') ? `${levelFact(s, near.l, at.price, unit, at.bars, digits, tz).state} ` : ''}From ${r.n} past visits to lines like it, this ${x.side} reached the target first ${times(r.t)} and the stop first ${times(r.s)}${r.n - r.t - r.s ? `, and neither ${times(r.n - r.t - r.s)}` : ''}. ${verdict === 'few' ? '' : verdict === 'usual' ? `That is ${Math.abs(target.pct! - usualPct!) < 6 ? 'about the same as' : 'not clearly different from'} made-up lines, where ${usualPct}% reached the target.` : `That is ${verdict === 'more' ? 'better' : 'worse'} than from made-up lines: ${target.pct}% against ${usualPct}% reached the target.`}`.trim() };
}

/** What followed the past moments on this chart that looked most like now (shared/engine/outlook.ts). */
export function momentsFact(o: Outlook): Fact {
  const h = o.horizons[1] ?? o.horizons[0], up = Math.round((h.higherPct / 100) * o.sample), verdict: Verdict = o.sample < FEW ? 'few' : h.lean === 'up' ? 'more' : h.lean === 'down' ? 'less' : 'usual';
  return {
    id: 'moments', title: 'Moments that looked like now', n: o.sample, trust: trustOf(o.sample), verdict, ...(o.sample >= FEW ? { bar: { good: up, none: 0, bad: o.sample - up, goodName: 'Higher', badName: 'Not higher', usualPct: h.baselineHigherPct } } : {}),
    text: `${o.sample} past moments on this chart had the same look: momentum, place in the range, distance from the average. ${h.bars} candles later price was higher ${times(up)}.`,
    brief: `${o.sample} past moments with the same look, ${h.bars} candles later.`, ...(verdict === 'few' ? {} : { compare: `${h.higherPct}% were higher. Any moment: ${h.baselineHigherPct}%. ${standing(verdict, h.higherPct, h.baselineHigherPct, 'Nothing special about now.')}` }),
    ...(h.lean !== 'none' && o.sample >= FEW ? { favours: h.lean } : {}),
  };
}
/** How the rest of today went on past days that stood in the same place at this hour (shared/analytics.ts). */
export function rangeFact(r: RangeLeft, digits: number): Fact[] {
  if (!r.up || !r.down) return [];
  return [{ id: 'range', title: `Today has used ${r.usedPct}% of an average day`, n: r.n, trust: r.trust, verdict: 'plain', text: `On ${r.n} past days that stood like this at the same hour, price went on to a new high ${times(r.up.any.k)} and a new low ${times(r.down.any.k)}. 8 days in 10 stayed between ${r.down.farAt.toFixed(digits)} and ${r.up.farAt.toFixed(digits)}.` }];
}
/** This calendar month in past years. Never enough years to lean on, and it says so. */
export function monthFact(y: SeasonData, now: number, tz: string): Fact[] {
  const at = new Date((now + tzOffsetSeconds(tz, now)) * 1000), m = y.months[at.getUTCMonth()]; if (!m || m.years < 5) return [];
  return [{ id: 'month', title: `${at.toLocaleString('en-AU', { month: 'long', timeZone: 'UTC' })} in past years`, n: m.years, trust: 'few', verdict: 'plain', text: `It finished higher in ${Math.round((m.upPct / 100) * m.years)} of ${m.years} years, ${m.avgPct >= 0 ? 'up' : 'down'} ${pc(Math.abs(m.avgPct))} on average. An ordinary month is ${y.normalPct >= 0 ? 'up' : 'down'} ${pc(Math.abs(y.normalPct))}.`, compare: 'That is only a handful of years, so treat it as background, not a reason to trade.' }];
}
/** The facts that clearly lean against a trade in this direction, as plain warnings. */
export const leansAgainst = (h: HistorySays, dir: 'long' | 'short'): string[] => h.facts.filter((f) => f.favours === (dir === 'long' ? 'down' : 'up')).map((f) => `History leans against this ${dir}. ${f.title}: ${f.compare ?? f.text}`);
