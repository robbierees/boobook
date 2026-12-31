// Trade types: which kind of trade a graded set-up is, how that kind should play out, and what means it has failed.
// The type is decided by plain code from what the checklist measured, never by the AI, so the name on an alert, the
// example pictures, the steps and the paper record always mean the same thing.
import type { MarketModels } from './models';
import type { Bar, Mark, Visual } from './visuals';

export type KindId = 'retest' | 'breakout' | 'double' | 'shoulders' | 'triangle' | 'wedge' | 'flag' | 'sweep' | 'range' | 'pullback' | 'bounce';
type Dir = 'long' | 'short';

/** What the checklist measured, boiled down to the trade type. Kept with the set-up. */
export interface Play {
  kind: KindId;
  /** the 4-hour trend: with this trade, against it, or no clear trend */ flow: 'with' | 'against' | 'flat';
  /** the price the idea turns on: the broken level, the neckline, the swept lows, the edge of the reference point */ level: number;
  /** a chart pattern that has not broken out yet */ forming?: boolean;
  /** what was found, in words */ found: string;
  /** the entry chart and the bigger trend, in words, when they are not the usual 15-minute and 4-hour */ chart?: string; big?: string;
}
/** The part of a grade this file needs. */
export interface PlayInput { direction: Dir; entry: number; refs: { kind: string; side: string; top: number; bottom: number; label: string }[]; trigger?: { type: string; level: number; label: string; /** how far price now is from it, in average 1-hour candles */ away: number } | null; trend4h: string }

const PATTERN: Record<string, KindId> = { 'double-top': 'double', 'double-bottom': 'double', 'head-shoulders': 'shoulders', 'inverse-head-shoulders': 'shoulders', triangle: 'triangle', wedge: 'wedge', flag: 'flag' };
/** Further than this from what triggered it (in average 1-hour candles), the trade is no longer about that trigger. */
export const NEAR = 2;

/** The trade type, or null when there is neither a trigger nor a reference point where price is now. */
export function playOf(g: PlayInput): Play | null {
  const long = g.direction === 'long', want = long ? 'up' : 'down', flow: Play['flow'] = g.trend4h === want ? 'with' : g.trend4h === 'up' || g.trend4h === 'down' ? 'against' : 'flat';
  const t = g.trigger, past = t ? (long ? g.entry > t.level : g.entry < t.level) : false;
  // a level price has already closed through is no place to trade from, so only the ones still holding count
  const held = g.refs.filter((x) => (long ? g.entry >= x.bottom : g.entry <= x.top));
  const edge = held.find((x) => x.kind === 'range'), at = edge ?? [...held].sort((a, b) => (a.top - a.bottom) - (b.top - b.bottom))[0]; // the tightest level says most clearly when the idea is wrong
  if (t && t.away <= NEAR) {
    const kind = PATTERN[t.type];
    if (kind && (past || !at)) return { kind, flow, level: t.level, found: t.label, ...(past ? {} : { forming: true }) };
    // a breakout or a sweep only stands while price is still on the right side of the level
    if (past && (t.type === 'retest' || t.type === 'breakout' || t.type === 'sweep')) return { kind: t.type, flow, level: t.level, found: t.label };
  }
  if (!at) return null;
  return { kind: edge ? 'range' : flow === 'with' ? 'pullback' : 'bounce', flow, level: long ? at.bottom : at.top, found: at.label };
}

interface Kind {
  name: [long: string, short: string]; what: string;
  /** Drawn for a buy; a sell is the same picture upside down. */
  start: Bar[]; win: Bar[]; fail: Bar[]; stop: number; target: number;
  marks: (Mark & { short?: string })[];
  happened: string; now: string; next: string; fails: string;
}
const GREEN = '#00e676', RED = '#ff5252', BLUE = '#448aff', WHITE = '#ffffff', PINK = '#f48fb1';

// Words in {curly/braces} are the buy and the sell version. LEVEL is the real price it turns on.
export const KINDS: Record<KindId, Kind> = {
  retest: {
    name: ['Breakout and retest', 'Breakdown and retest'], what: 'Price broke a level, came back to it, and the level held from the other side.',
    start: [[102, 105, 101.5, 104], [104, 105.1, 103, 103.5], [103.5, 105, 103, 104.5], [104.5, 108, 104.3, 107.5], [107.5, 108.2, 106.3, 106.6], [106.6, 106.8, 104.9, 105.8]],
    win: [[105.8, 107.2, 105.5, 106.9], [106.9, 108.1, 106.4, 107.8], [107.8, 109.4, 107.5, 109.2]], fail: [[105.8, 106.5, 105, 105.2], [105.2, 105.4, 103.8, 104], [104, 104.4, 102.6, 102.9]], stop: 104.2, target: 109,
    marks: [{ type: 'line', from: 0, to: 5, price: 105, dashed: true, color: BLUE, label: '' }, { type: 'label', at: 3, price: 108, text: 'breaks', short: 'breaks' }, { type: 'label', at: 5, price: 104.9, text: 'comes back, holds', short: 'comes back, holds', below: true }],
    happened: 'Price closed {above/below} LEVEL, then came back to it.', now: 'LEVEL is acting as {support/resistance}. 15-minute candles should keep closing {above/below} it.', next: 'Price moves {up/down} past the {high/low} it made after the break, and dips back are small.', fails: 'a 15-minute candle closes back {below/above} LEVEL. The break was false.',
  },
  breakout: {
    name: ['Breakout', 'Breakdown'], what: 'Price closed through a level that had turned it back before, and has not come back to it yet.',
    start: [[102, 105, 101.5, 104], [104, 105.1, 103, 103.5], [103.5, 105, 103, 104.5], [104.5, 106.6, 104.3, 106.2]],
    win: [[106.2, 107.6, 105.6, 107.3], [107.3, 108.9, 106.9, 108.5], [108.5, 110.5, 108.2, 110.1]], fail: [[106.2, 106.9, 105, 105.3], [105.3, 105.6, 104, 104.3], [104.3, 104.6, 102.8, 103.2]], stop: 104.2, target: 110.2,
    marks: [{ type: 'line', from: 0, to: 3, price: 105, dashed: true, color: BLUE, label: '' }, { type: 'label', at: 3, price: 106.6, text: 'closes through', short: 'closes through' }],
    happened: 'Price closed {above/below} LEVEL after being turned back there before.', now: 'It should stay {above/below} LEVEL. Coming back to touch it is normal, as long as it holds.', next: 'New {highs/lows} on the 15-minute chart, with bigger candles in your direction than against it.', fails: 'a 15-minute candle closes back {below/above} LEVEL. The break was false.',
  },
  double: {
    name: ['Double bottom', 'Double top'], what: 'Price tried the same {low/high} twice and failed to go further, then turned.',
    start: [[108, 108.4, 104, 104.5], [104.5, 105, 101.5, 102], [102, 105.2, 101.8, 104.8], [104.8, 105.5, 103, 103.4], [103.4, 103.8, 101.6, 102.2], [102.2, 104.9, 102, 104.6], [104.6, 106.6, 104.4, 106.2]],
    win: [[106.2, 107.9, 105.6, 107.6], [107.6, 109.4, 107.2, 109.1], [109.1, 110.9, 108.7, 110.5]], fail: [[106.2, 106.7, 105, 105.2], [105.2, 105.4, 103.7, 104], [104, 104.3, 102.4, 102.7]], stop: 104, target: 110.6,
    marks: [{ type: 'line', from: 2, to: 6, price: 105.5, dashed: true, color: BLUE, label: '' }, { type: 'label', at: 1, price: 101.5, text: 'low 1', short: 'high 1', below: true }, { type: 'label', at: 4, price: 101.6, text: 'low 2', short: 'high 2', below: true }],
    happened: 'Two {lows/highs} formed at about the same price.', now: 'Price has gone {above/below} the middle point at LEVEL and should stay there.', next: 'Price keeps closing {above/below} LEVEL and makes a {higher low/lower high}.', fails: 'price closes back {below/above} LEVEL and heads for the two {lows/highs} again.',
  },
  shoulders: {
    name: ['Inverse head and shoulders', 'Head and shoulders'], what: 'Three {lows/highs} with the middle one furthest out, then a break of the line joining the bounces between them.',
    start: [[107, 107.3, 103.4, 103.8], [103.8, 106, 103.5, 105.7], [105.7, 105.9, 101.2, 101.8], [101.8, 106.1, 101.6, 105.6], [105.6, 105.8, 103.5, 104], [104, 105.5, 103.8, 105.2], [105.2, 107.2, 105, 106.9]],
    win: [[106.9, 108.6, 106.3, 108.3], [108.3, 110, 107.9, 109.7], [109.7, 111.6, 109.4, 111.2]], fail: [[106.9, 107.3, 105.6, 105.9], [105.9, 106.1, 104.4, 104.8], [104.8, 105, 103, 103.4]], stop: 104.7, target: 111.3,
    marks: [{ type: 'line', from: 1, to: 6, price: 106.05, dashed: true, color: BLUE, label: '' }, { type: 'label', at: 0, price: 103.4, text: 'shoulder', short: 'shoulder', below: true }, { type: 'label', at: 2, price: 101.2, text: 'head', short: 'head', below: true }, { type: 'label', at: 4, price: 103.5, text: 'shoulder', short: 'shoulder', below: true }],
    happened: 'A shoulder, a head and a second shoulder formed.', now: 'Price has gone {above/below} the neckline at LEVEL and should stay there.', next: 'Price moves away from the neckline. Coming back to touch it once is normal.', fails: 'price closes back {below/above} the neckline at LEVEL.',
  },
  triangle: {
    name: ['Triangle breakout', 'Triangle breakdown'], what: 'Price squeezed into a tighter and tighter space, then broke out of it.',
    start: [[100, 105, 99.8, 104.4], [104.4, 104.6, 101.2, 101.6], [101.6, 104.8, 101.4, 104.4], [104.4, 104.6, 102.3, 102.7], [102.7, 104.6, 102.5, 104.3], [104.3, 106.2, 104.1, 105.9]],
    win: [[105.9, 107.4, 105.4, 107.1], [107.1, 108.8, 106.7, 108.5], [108.5, 110.2, 108.2, 109.8]], fail: [[105.9, 106.3, 104.6, 104.9], [104.9, 105.1, 103.5, 103.8], [103.8, 104.1, 102.2, 102.5]], stop: 103.9, target: 109.9,
    marks: [{ type: 'path', points: [[0, 105], [5, 104.5]], color: BLUE }, { type: 'path', points: [[1, 101.2], [5, 103.1]], color: BLUE }, { type: 'label', at: 5, price: 106.2, text: 'breaks out', short: 'breaks out' }],
    happened: 'The swings got smaller and smaller between two lines.', now: 'Price has gone {above/below} the line at LEVEL and should stay outside the triangle.', next: 'Candles get bigger in your direction, away from the triangle.', fails: 'a 15-minute candle closes back inside the triangle, {below/above} LEVEL.',
  },
  wedge: {
    name: ['Falling wedge breakout', 'Rising wedge breakdown'], what: 'Price was {falling/rising} between two closing lines and running out of push, then broke the other way.',
    start: [[110, 110.4, 107, 107.4], [107.4, 108.8, 105.9, 106.3], [106.3, 107.4, 104.9, 105.3], [105.3, 106, 103.9, 104.3], [104.3, 105, 102.9, 103.6], [103.6, 105.7, 103.4, 105.4]],
    win: [[105.4, 107.3, 105, 107], [107, 109.2, 106.6, 108.9], [108.9, 111, 108.5, 110.6]], fail: [[105.4, 105.8, 103.8, 104.1], [104.1, 104.4, 102.5, 102.8], [102.8, 103.1, 101.2, 101.6]], stop: 102.7, target: 110.8,
    marks: [{ type: 'path', points: [[0, 110.4], [5, 103.7]], color: BLUE }, { type: 'path', points: [[0, 107], [5, 101.9]], color: BLUE }, { type: 'label', at: 5, price: 105.7, text: 'breaks out', short: 'breaks out' }],
    happened: 'Price was {falling/rising} in a narrowing wedge.', now: 'Price has gone {above/below} the edge at LEVEL and should stay there.', next: 'Price moves {up/down} quickly at first and makes a {higher low/lower high}.', fails: 'a 15-minute candle closes back inside the wedge, {below/above} LEVEL.',
  },
  flag: {
    name: ['Bull flag', 'Bear flag'], what: 'A strong move, a short rest that gave back little, then the move carries on.',
    start: [[100, 102.4, 99.8, 102.2], [102.2, 105, 102, 104.8], [104.8, 107.4, 104.6, 107.1], [107.1, 107.3, 106, 106.2], [106.2, 106.6, 105.5, 105.8], [105.8, 106.2, 105.2, 105.6], [105.6, 107.9, 105.5, 107.7]],
    win: [[107.7, 109.6, 107.2, 109.3], [109.3, 111.3, 108.9, 111], [111, 113.1, 110.6, 112.8]], fail: [[107.7, 108, 106.4, 106.7], [106.7, 106.9, 104.9, 105.2], [105.2, 105.5, 103.6, 104]], stop: 105.1, target: 112.9,
    marks: [{ type: 'line', from: 2, to: 6, price: 107.4, dashed: true, color: BLUE, label: '' }, { type: 'label', at: 1, price: 102, text: 'strong move', short: 'strong move', below: true }, { type: 'label', at: 4, price: 105.5, text: 'rest', short: 'rest', below: true }],
    happened: 'A strong move {up/down}, then a small pause.', now: 'Price has gone past the end of the first move at LEVEL and should stay {above/below} it.', next: 'It moves off quickly. Flags that stall for long often fail.', fails: 'price falls back into the pause and closes beyond the far side of it.',
  },
  sweep: {
    name: ['Sweep of the lows', 'Sweep of the highs'], what: 'Price poked past a row of equal {lows/highs}, set off the stops there, and came straight back.',
    start: [[103, 104, 100, 101], [101, 103.5, 100.8, 103], [103, 104, 100.1, 100.8], [100.8, 102, 100.3, 101.5], [101.5, 102, 98.4, 101.2]],
    win: [[101.2, 103.4, 100.8, 103.1], [103.1, 105.5, 102.7, 105.2], [105.2, 107.6, 104.9, 107.3]], fail: [[101.2, 101.7, 99.4, 99.7], [99.7, 100.1, 97.8, 98.2], [98.2, 98.6, 96.4, 96.8]], stop: 98.1, target: 107.4,
    marks: [{ type: 'line', from: 0, to: 4, price: 100, dashed: true, color: BLUE, label: '' }, { type: 'label', at: 4, price: 98.4, text: 'pokes through, comes back', short: 'pokes through, comes back', below: true }],
    happened: 'Price went {below/above} the equal {lows/highs} at LEVEL and came back.', now: 'It should stay {above/below} LEVEL and not go back to the end of the spike.', next: 'A quick move away, then a break of the last small {high/low} on the 15-minute chart.', fails: 'price closes {below/above} LEVEL again. It was a real break, not a sweep.',
  },
  range: {
    name: ['Range bounce from the floor', 'Range bounce from the ceiling'], what: 'Price is going sideways and is at one edge, so the trade is back towards the other edge.',
    start: [[101, 103, 100.2, 102.8], [102.8, 105.8, 102.5, 105.5], [105.5, 106, 103, 103.4], [103.4, 104, 100.3, 101], [101, 103.5, 100.7, 103.2], [103.2, 105.9, 103, 105.4], [105.4, 105.7, 102, 102.4], [102.4, 102.6, 100.3, 101.4]],
    win: [[101.4, 103.2, 101, 102.9], [102.9, 104.6, 102.5, 104.3], [104.3, 105.6, 104, 105.3]], fail: [[101.4, 101.9, 100, 100.3], [100.3, 100.6, 99.2, 99.4], [99.4, 99.7, 97.9, 98.2]], stop: 99.5, target: 105.2,
    marks: [{ type: 'line', from: 0, to: 7, price: 106, color: BLUE, label: '' }, { type: 'line', from: 0, to: 7, price: 100.2, color: BLUE, label: '' }, { type: 'label', at: 3, price: 100.3, text: 'edge holds', short: 'edge holds', below: true }],
    happened: 'Price came back to the {floor/ceiling} of the range near LEVEL.', now: 'The {floor/ceiling} should hold again: candles reject it and close back inside.', next: 'Price crosses the middle of the range. If it stalls there, the trade is weaker.', fails: 'a 15-minute candle closes outside the range, {below/above} LEVEL.',
  },
  pullback: {
    name: ['Trend pullback', 'Trend pullback'], what: 'The trend is {up/down}. Price took a rest back to a level traders watch, and the trade is for the trend to carry on.',
    start: [[100, 102, 99.5, 101.8], [101.8, 104, 101.5, 103.7], [103.7, 106, 103.5, 105.6], [105.6, 106, 103.8, 104.2], [104.2, 104.6, 102.9, 103.4], [103.4, 105, 103.2, 104.8]],
    win: [[104.8, 106.6, 104.4, 106.3], [106.3, 108, 105.9, 107.7], [107.7, 109.5, 107.3, 109.2]], fail: [[104.8, 105.2, 103.4, 103.7], [103.7, 104, 102.3, 102.6], [102.6, 102.9, 101, 101.4]], stop: 102.6, target: 109.2,
    marks: [{ type: 'path', points: [[0, 99.3], [2, 101.2], [4, 102.8], [5, 103.3]], color: PINK }, { type: 'label', at: 2, price: 106, text: 'trend', short: 'trend' }, { type: 'label', at: 4, price: 102.9, text: 'rests, turns', short: 'rests, turns', below: true }],
    happened: 'Price came back against the trend to LEVEL.', now: 'It should stop there and turn: small candles, then one closing {up/down}.', next: 'Price goes past the last {high/low} of the trend.', fails: 'price closes clearly {below/above} LEVEL. The rest has turned into a change of trend.',
  },
  bounce: {
    name: ['Bounce off support', 'Bounce off resistance'], what: 'Price is at a level that has turned it before, without the bigger trend behind it.',
    start: [[106, 106.4, 103, 103.4], [103.4, 104, 100.4, 101.2], [101.2, 104.4, 101, 104.1], [104.1, 104.6, 102.3, 102.6], [102.6, 102.9, 100.3, 101], [101, 102.6, 100.7, 102.3]],
    win: [[102.3, 104.4, 102, 104.1], [104.1, 106, 103.7, 105.7], [105.7, 107.8, 105.4, 107.5]], fail: [[102.3, 102.7, 100.9, 101.2], [101.2, 101.5, 99.4, 99.7], [99.7, 100, 98, 98.4]], stop: 99.7, target: 107.5,
    marks: [{ type: 'box', from: 0, to: 5, top: 101, bottom: 100, color: WHITE, label: '' }, { type: 'label', at: 4, price: 100.3, text: 'turns here again', short: 'turns here again', below: true }],
    happened: 'Price reached a level near LEVEL that has turned it before.', now: 'It should reject the level: long {lower/upper} wicks, closing back {above/below} it.', next: 'A break of the last small {high/low} on the 15-minute chart. Without it, this is only a pause.', fails: 'a 15-minute candle closes {below/above} LEVEL.',
  },
};
export const KIND_IDS = Object.keys(KINDS) as KindId[];
export const isKind = (x: unknown): x is KindId => typeof x === 'string' && Object.hasOwn(KINDS, x);

const say = (text: string, d: Dir, level = '') => text.replace(/\{([^/{}]*)\/([^{}]*)\}/g, (_, a: string, b: string) => (d === 'long' ? a : b)).replaceAll('LEVEL', level);
export const kindName = (k: KindId, d: Dir) => KINDS[k].name[d === 'long' ? 0 : 1];
export const kindWhat = (k: KindId, d: Dir) => say(KINDS[k].what, d);
const FLOW = { with: 'with the 4-hour trend', against: 'against the 4-hour trend', flat: 'no clear 4-hour trend' };
const chartWords = (x: string, p: Play) => x.replace(/15-minute/g, p.chart ?? '15-minute').replace(/4-hour trend/g, `${p.big ?? '4-hour'} trend`);
/** "Breakout and retest, with the 4-hour trend" */
export const playTitle = (p: Play, d: Dir) => `${kindName(p.kind, d)}${p.forming ? ' (still forming)' : ''}, ${chartWords(FLOW[p.flow], p)}`;

export interface Step { when: string; text: string }
/** How this trade should go, in order, with its real prices. Without a stop and target yet, those are named and not priced. */
export function playSteps(p: Play, d: Dir, at: { stop?: number; target?: number }, fmt: (n: number) => string): { steps: Step[]; fail: string } {
  const k = KINDS[p.kind], lv = fmt(p.level), t = (x: string) => say(chartWords(x, p), d, lv), long = d === 'long';
  const now = p.forming ? `Not ready yet. It needs a ${p.chart ?? '15-minute'} candle to close ${long ? 'above' : 'below'} ${lv} first.` : t(k.now);
  return {
    steps: [{ when: 'Already happened', text: t(k.happened) }, { when: 'Now', text: now }, { when: 'Next', text: t(k.next) }, { when: 'Then', text: at.target !== undefined ? `Price reaches the target at ${fmt(at.target)}.` : 'Price reaches the target, at least twice as far away as the stop.' }],
    fail: `${p.forming ? `it closes the other way without ever getting ${long ? 'above' : 'below'} ${lv}` : t(k.fails).replace(/\.$/, '')}.${at.stop !== undefined ? ` The stop at ${fmt(at.stop)} gets you out.` : ''}`,
  };
}

const flipBar = ([o, h, l, c]: Bar): Bar => [200 - o, 200 - l, 200 - h, 200 - c].map((x) => +x.toFixed(4)) as unknown as Bar;
const flipMark = (m: Mark & { short?: string }): Mark => {
  const { short, ...x } = m, f = (n: number) => +(200 - n).toFixed(4);
  if (x.type === 'box') return { ...x, top: f(x.bottom), bottom: f(x.top) };
  if (x.type === 'line') return { ...x, price: f(x.price) };
  if (x.type === 'path') return { ...x, points: x.points.map(([i, p]) => [i, f(p)]) };
  return { ...x, price: f(x.price), below: !x.below, text: short ?? x.text };
};
/** The example picture of a type: the same start, then either the way it should go or the way it goes wrong. Made-up prices, for teaching. */
export function example(kind: KindId, d: Dir, ending: 'win' | 'fail'): Visual {
  const k = KINDS[kind], n = k.start.length, entry = k.start[n - 1][3], bars = [...k.start, ...k[ending]], long = d === 'long';
  const marks: (Mark & { short?: string })[] = [...k.marks,
    { type: 'line', from: n, price: k.target, color: GREEN, label: 'target' }, { type: 'line', from: n, price: entry, dashed: true, color: WHITE, label: 'entry' }, { type: 'line', from: n, price: k.stop, color: RED, label: 'stop' }];
  return { title: ending === 'win' ? 'If it works' : 'If it fails', bars: long ? bars : bars.map(flipBar), marks: long ? marks.map(({ short: _s, ...m }) => m as Mark) : marks.map(flipMark), looks: '' };
}

const pct = (x: number) => `${Math.abs(x) < 0.95 ? Math.abs(x).toFixed(2) : Math.abs(x).toFixed(1)}%`;
/**
 * What the trading-firm models say about this trade, most useful first. A second opinion on the target, the size and the
 * conditions. A model that failed its own check on days it had not seen is left out, so sometimes there is little to say.
 */
export function modelLines(m: MarketModels | null | undefined, d: Dir, entry: number, target?: number): string[] {
  if (!m || m.note || !(entry > 0)) return [];
  const out: string[] = [], f = m.forecast, long = d === 'long';
  if (f && f.tests >= 20 && f.inside / f.tests >= 0.7 && f.inside / f.tests <= 0.95) {
    const lo = f.mid - f.band, hi = f.mid + f.band, reach = long ? hi : -lo;
    if (target !== undefined && target > 0) { const need = (long ? 1 : -1) * 100 * Math.log(target / entry); out.push(need <= reach ? `Target is inside the usual five-day range (it needs ${pct(need)}, the range reaches ${pct(reach)}).` : `Target is outside the usual five-day range (it needs ${pct(need)}, the range reaches ${reach > 0 ? pct(reach) : 'nothing this way'}). It may be too far.`); }
    else if (reach > 0) out.push(`The usual five-day range reaches ${pct(reach)} ${long ? 'up' : 'down'} from here. A target past that may be too far.`);
    if (f.sure && f.mid > 0 !== long) out.push(`The five-day lean is ${f.mid > 0 ? 'up' : 'down'}, against this trade.`);
  }
  const c = m.calm, ok = !m.finish || Math.abs(m.finish.said - m.finish.happened) <= 10;
  if (c && ok && c.normal > 0) {
    const x = c.now / c.normal;
    out.push(x >= 1.3 ? `Market is wild: a usual day is ${pct(c.now)} now, ${pct(c.normal)} normally. Use a smaller size.` : x <= 0.75 ? `Market is quiet: a usual day is ${pct(c.now)} now, ${pct(c.normal)} normally. It may take longer to get there.` : `Market is about normal: a usual day is ${pct(c.now)}.`);
  }
  const b = m.burst;
  if (b?.better && b.now >= 1.5 * b.usual && b.now - b.usual >= 10) out.push(`A big candle in the next hour is likelier than usual (${b.now}% against ${b.usual}%).`);
  return out;
}
