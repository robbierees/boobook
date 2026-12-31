// The ways a chart can be drawn. Most only change the look. Five are built from price and not from the clock (Renko,
// line break, Kagi, point and figure, range bars): time passes sideways only when price has moved far enough.
// Those five use finished candles only, so a brick that has been drawn is never taken back by the candle still forming.
// Our own code, from the standard published rules of each chart type.
import type { Candle, ChartStyle } from './types';

export interface StyleDef { id: ChartStyle; name: string; group: string; tip: string }
export const STYLES: StyleDef[] = [
  { id: 'candles', name: 'Candles', group: 'Candles and bars', tip: 'Ordinary candles' },
  { id: 'hollow', name: 'Hollow candles', group: 'Candles and bars', tip: 'Empty when the candle closed above its own open, filled when below. The colour says whether it closed above or below the candle before' },
  { id: 'heikin', name: 'Heikin Ashi', group: 'Candles and bars', tip: 'Smoothed candles that make trends easier to see. The numbers at the top of each chart stay the real prices' },
  { id: 'volume', name: 'Volume candles', group: 'Candles and bars', tip: 'Candles drawn wider when more was traded' },
  { id: 'bars', name: 'Bars', group: 'Candles and bars', tip: 'Open, high, low and close as thin bars' },
  { id: 'highlow', name: 'High-low', group: 'Candles and bars', tip: 'One block from the high to the low of each candle, with both prices when there is room' },
  { id: 'columns', name: 'Columns', group: 'Candles and bars', tip: 'A column up to each closing price' },
  { id: 'line', name: 'Line', group: 'Lines and areas', tip: 'One line through the closing prices' },
  { id: 'markers', name: 'Line with markers', group: 'Lines and areas', tip: 'A line with a dot on every close' },
  { id: 'step', name: 'Step line', group: 'Lines and areas', tip: 'A line that moves in steps from close to close' },
  { id: 'area', name: 'Area', group: 'Lines and areas', tip: 'A closing line with the space under it shaded' },
  { id: 'hlc', name: 'HLC area', group: 'Lines and areas', tip: 'Three lines, the high, the low and the close, with the space between them shaded' },
  { id: 'baseline', name: 'Baseline', group: 'Lines and areas', tip: 'One colour above the middle of what is on screen, the other below it' },
  { id: 'renko', name: 'Renko', group: 'Built from price, not time', tip: 'Equal bricks. A new one only when price has closed a full brick further on, so small moves disappear' },
  { id: 'linebreak', name: 'Line break', group: 'Built from price, not time', tip: 'A new block only on a new closing high or low. It turns when the last three blocks are broken' },
  { id: 'kagi', name: 'Kagi', group: 'Built from price, not time', tip: 'One line that turns when price comes back far enough. Thick after breaking the last high, thin after breaking the last low' },
  { id: 'pnf', name: 'Point and figure', group: 'Built from price, not time', tip: 'Columns of X while price rises and O while it falls. A new column after a turn of three boxes' },
  { id: 'range', name: 'Range bars', group: 'Built from price, not time', tip: 'Every bar covers the same distance from high to low. Worked out from candles, so it is close to, not the same as, one made from every trade' },
];
export const isBrick = (s: ChartStyle): boolean => s === 'renko' || s === 'linebreak' || s === 'kagi' || s === 'pnf' || s === 'range';

/** A candle on a price-built chart. `mark` is the Kagi price at which the line changes thickness, `thick` how it starts. */
export interface Brick extends Candle { up: boolean; mark?: number; thick?: boolean }
export interface BrickOptions { /** box size in price; left out, one average candle (ATR 14) */ box?: number; /** times the average candle */ times?: number; /** line break: how many blocks must be broken */ lines?: number; /** point and figure: boxes in a turn */ turn?: number }

/** One average candle: Wilder's average true range over the last finished candles. */
export function usualCandle(c: Candle[], n = 14): number {
  let a = 0, seen = 0;
  for (let i = 0; i < c.length; i++) {
    const tr = i ? Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close)) : c[i].high - c[i].low;
    seen++; a = seen <= n ? a + (tr - a) / seen : a + (tr - a) / n;
  }
  return a;
}
/** A box size people can read: two figures, never smaller than one step of the price. */
export function tidyBox(x: number, digits: number): number {
  const least = 1 / 10 ** digits; if (!(x > least)) return least;
  const p = 10 ** (Math.floor(Math.log10(x)) - 1), r = Math.round(x / p) * p;
  return Math.max(least, Number(r.toFixed(Math.max(0, digits))));
}
export function boxFor(c: Candle[], digits: number, o: BrickOptions = {}): number { return o.box && o.box > 0 ? o.box : tidyBox(usualCandle(c) * (o.times || 1), digits); }

const near = (n: number) => Math.round(n * 1e7) / 1e7; // so 12.999999 boxes counts as 13
/** Puts bricks on the clock: each starts when its candle did, and several from one candle sit a second apart. */
function timed(list: { b: Omit<Brick, 'time'>; i: number }[], c: Candle[]): Brick[] {
  const out: Brick[] = []; let last = -Infinity;
  for (const { b, i } of list) { const time = Math.max(c[i].time, last + 1); last = time; out.push({ time, ...b }); }
  return out;
}

export function renko(c: Candle[], box: number): Brick[] {
  const out: { b: Omit<Brick, 'time'>; i: number }[] = []; if (!c.length || !(box > 0)) return [];
  let level = Math.round(near(c[0].close / box)), dir = 0, hi = c[0].close, lo = c[0].close, vol = 0;
  for (let i = 0; i < c.length; i++) {
    const k = c[i]; hi = Math.max(hi, k.close); lo = Math.min(lo, k.close); vol += k.volume; // a wick shows how far closes went the other way since the brick before
    const put = (from: number, to: number) => {
      const up = to > from, open = from * box, close = to * box;
      out.push({ i, b: { open, close, high: Math.max(open, close, up ? -Infinity : hi), low: Math.min(open, close, up ? lo : Infinity), volume: vol, up } });
      vol = 0; hi = -Infinity; lo = Infinity; dir = up ? 1 : -1; level = to; // only the first brick of a run carries the wick
    };
    const x = near(k.close / box);
    // a turn needs two boxes: the brick after a turn starts one box back from the end of the last one
    if (dir > 0 && x <= level - 2) put(level - 1, level - 2); else if (dir < 0 && x >= level + 2) put(level + 1, level + 2);
    while (dir >= 0 && x >= level + 1) put(level, level + 1);
    while (dir <= 0 && x <= level - 1) put(level, level - 1);
  }
  return timed(out, c);
}

export function lineBreak(c: Candle[], lines = 3): Brick[] {
  const out: { b: Omit<Brick, 'time'>; i: number }[] = []; let vol = 0;
  const put = (i: number, open: number, close: number) => { out.push({ i, b: { open, close, high: Math.max(open, close), low: Math.min(open, close), volume: vol, up: close > open } }); vol = 0; };
  for (let i = 0; i < c.length; i++) {
    const x = c[i].close; vol += c[i].volume;
    if (!out.length) { if (i && x !== c[0].close) put(i, c[0].close, x); continue; }
    const last = out[out.length - 1].b, back = out.slice(-lines).map((o) => o.b);
    if (last.up ? x > last.high : x < last.low) put(i, last.close, x);
    else if (last.up ? x < Math.min(...back.map((b) => b.low)) : x > Math.max(...back.map((b) => b.high))) put(i, last.open, x);
  }
  return timed(out, c);
}

export function kagi(c: Candle[], turn: number): Brick[] {
  const out: { b: Omit<Brick, 'time'>; i: number }[] = []; if (c.length < 2 || !(turn > 0)) return [];
  let i = 1; while (i < c.length && Math.abs(c[i].close - c[0].close) < turn) i++;
  if (i >= c.length) return [];
  let up = c[i].close > c[0].close, open = c[0].close, close = c[i].close, start = i, vol = 0;
  const end = () => { out.push({ i: start, b: { open, close, high: Math.max(open, close), low: Math.min(open, close), volume: vol, up } }); vol = 0; };
  for (; i < c.length; i++) {
    const x = c[i].close; vol += c[i].volume;
    if (up ? x >= close : x <= close) close = x;
    else if (Math.abs(x - close) >= turn) { end(); open = close; close = x; up = !up; start = i; }
  }
  end();
  // thick once it passes the high of the line before (yang), thin once it passes the low of the line before (yin)
  let thick = out[0].b.up;
  out.forEach((o, k) => {
    o.b.thick = thick; const before = out[k - 2]?.b; if (!before) return;
    if (o.b.up && !thick && o.b.high > before.high) { o.b.mark = before.high; thick = true; }
    else if (!o.b.up && thick && o.b.low < before.low) { o.b.mark = before.low; thick = false; }
  });
  return timed(out, c);
}

export function pointFigure(c: Candle[], box: number, turn = 3): Brick[] {
  const out: { b: Omit<Brick, 'time'>; i: number }[] = []; if (!c.length || !(box > 0)) return [];
  let up: boolean | null = null, from = Math.round(near(c[0].close / box)), to = from, start = 0, vol = 0;
  const end = () => { const a = from * box, b = to * box; out.push({ i: start, b: { open: a, close: b, high: Math.max(a, b), low: Math.min(a, b), volume: vol, up: up === true } }); vol = 0; };
  for (let i = 0; i < c.length; i++) {
    const x = near(c[i].close / box), f = Math.floor(x), g = Math.ceil(x); vol += c[i].volume; // a box counts only once price has gone all the way through it
    if (up === null) { if (f > to) { up = true; from = to + 1; to = f; start = i; } else if (g < to) { up = false; from = to - 1; to = g; start = i; } continue; }
    if (up) { if (f > to) to = f; else if (g <= to - turn) { end(); up = false; from = to - 1; to = g; start = i; } }
    else if (g < to) to = g; else if (f >= to + turn) { end(); up = true; from = to + 1; to = f; start = i; }
  }
  if (up !== null) end();
  return timed(out, c);
}

/** Bars that each cover exactly `size`. A candle does not say which way it went first: a rising one is taken as open, low, high, close and a falling one as open, high, low, close. */
export function rangeBars(c: Candle[], size: number): Brick[] {
  const out: { b: Omit<Brick, 'time'>; i: number }[] = []; if (!c.length || !(size > 0)) return [];
  let open = c[0].open, hi = open, lo = open, vol = 0; const slack = size * 1e-9;
  const go = (x: number, i: number) => {
    for (;;) {
      if (x - lo > size + slack) { const close = lo + size; out.push({ i, b: { open, high: close, low: lo, close, volume: vol, up: close >= open } }); open = hi = lo = close; vol = 0; }
      else if (hi - x > size + slack) { const close = hi - size; out.push({ i, b: { open, high: hi, low: close, close, volume: vol, up: close >= open } }); open = hi = lo = close; vol = 0; }
      else { hi = Math.max(hi, x); lo = Math.min(lo, x); return; }
    }
  };
  for (let i = 0; i < c.length; i++) { const k = c[i]; vol += k.volume; for (const x of k.close >= k.open ? [k.open, k.low, k.high, k.close] : [k.open, k.high, k.low, k.close]) go(x, i); }
  return timed(out, c);
}

/** The bricks for a style, from finished candles. At most `most` of the latest. */
export function bricksFor(style: ChartStyle, c: Candle[], digits: number, o: BrickOptions = {}, most = 6000): Brick[] {
  const box = style === 'linebreak' ? 0 : boxFor(c, digits, o);
  const r = style === 'renko' ? renko(c, box) : style === 'linebreak' ? lineBreak(c, o.lines || 3) : style === 'kagi' ? kagi(c, box) : style === 'pnf' ? pointFigure(c, box, o.turn || 3) : style === 'range' ? rangeBars(c, box) : [];
  return r.slice(-most);
}
/** What the chart's heading adds: "Renko, 25 a brick". */
export function brickWords(style: ChartStyle, c: Candle[], digits: number, o: BrickOptions = {}): string {
  const n = STYLES.find((s) => s.id === style)?.name ?? '', b = style === 'linebreak' ? '' : String(boxFor(c, digits, o));
  return style === 'linebreak' ? `${n}, ${o.lines || 3} blocks` : style === 'pnf' ? `${n}, ${b} a box, turns at ${o.turn || 3}` : `${n}, ${b} ${style === 'renko' ? 'a brick' : style === 'kagi' ? 'to turn' : 'a bar'}`;
}

/** Hollow candles: colour from the close before, hollow when it closed above its own open. */
export const hollowOf = (c: Candle, before?: Candle) => ({ up: before ? c.close >= before.close : c.close >= c.open, hollow: c.close > c.open });
