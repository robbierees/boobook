// The contract every indicator add-on file follows. To add an indicator, drop a new file in
// ./plugins that default-exports an IndicatorPlugin. Nothing else needs to change.
import type { Candle, Tf } from '../types';

export interface ParamDef {
  key: string;
  label: string;
  type: 'number' | 'color' | 'boolean' | 'select';
  default: number | string | boolean;
  options?: string[];
  min?: number;
  max?: number;
  /** it counts candles, so it must be a whole number. Left out, it is worked out from the default and the label: see `isWhole` */
  whole?: boolean;
}

export interface LineOut {
  name: string; // must be unique within the indicator
  /** What to show as the line's label, when the unique name is not fit to read (a line split into stretches). */
  title?: string;
  color: string;
  pane: 'main' | 'sub';
  points: { time: number; value: number; /** this bar's own colour */ color?: string; /** a word about this candle, for the AI */ note?: string }[];
  dashed?: boolean;
  /** Draw it as bars from zero instead of a line, on a scale that always runs between these two numbers. */
  bars?: [number, number];
}

/** A horizontal level drawn from `from` to `to` (Unix seconds; `to` missing = up to the latest bar). */
export interface LevelOut {
  /** how thick to draw it, in pixels */ width?: number;
  price: number;
  from: number;
  to?: number;
  label: string;
  color: string;
  /** An unbroken, slightly heavier line instead of the usual fine dots. */
  solid?: boolean;
}

/** A shaded price band from `from` to `to` (Unix seconds; `to` missing = up to the latest bar). */
export interface BoxOut { top: number; bottom: number; from: number; to?: number; label: string; color: string; midline?: boolean; border?: boolean; dashed?: boolean; faded?: boolean }

/** A straight line between two chart points; `extend` carries it on to the right edge. */
/** Our own set. Each needs to be on the charts only once. */
export const OUR_OWN = ['push', 'breaks-retests', 'trend-agreement', 'held-levels', 'day-stretch'];
/** What is worth drawing: switched on, and each of our own once however many identical copies are saved (the same goes for the levels, whatever their settings). */
export function drawnOnce<T extends { plugin: string; visible: boolean; params?: Record<string, unknown> }>(all: T[]): T[] {
  const same = (a: T, b: T) => a.plugin === b.plugin && (a.plugin === 'support-resistance' || (OUR_OWN.includes(a.plugin) && JSON.stringify(a.params) === JSON.stringify(b.params)));
  return all.filter((i) => i.visible).filter((i, k, on) => on.findIndex((z) => z === i || same(z, i)) === k);
}
export interface SegmentOut { from: { time: number; price: number }; to: { time: number; price: number }; extend?: boolean; color: string; label: string; /** leave out the dots at the two ends (for a line built from many short pieces) */ noDots?: boolean; /** a line only two swings have made so far */ dashed?: boolean; /** thickness, 1.25 unless said */ width?: number; /** put the name under the line rather than over it */ under?: boolean; /** a line of its own, never the next piece of the one before it */ alone?: boolean }

/** A small mark on one candle (a candlestick pattern, a count): an arrow with a short text, above or below the candle. */
export interface MarkOut { time: number; price: number; text: string; color: string; above: boolean }

export interface IndicatorOutput {
  marks?: MarkOut[];
  boxes?: BoxOut[];
  segments?: SegmentOut[];
  lines?: LineOut[];
  levels?: LevelOut[];
  guides?: number[]; // fixed guide values in the sub pane (e.g. RSI 30/70)
}

export interface SessionCfg { tz: string; open: string; close: string }

export interface IndicatorCtx {
  symbol: string;
  tf: Tf;
  candles: Candle[]; // chart candles, oldest first; the last one may still be forming
  params: Record<string, number | string | boolean>;
  /** Candles of another timeframe (only those listed in `needs`). */
  other: (tf: Tf) => Candle[];
  session: SessionCfg;
}

export interface IndicatorPlugin {
  id: string;
  name: string;
  /** Which heading it sits under in the Indicators menu, and a one-line plain description. */
  group?: string;
  about?: string;
  params: ParamDef[];
  needs?: (params: Record<string, number | string | boolean>, tf: Tf) => Tf[];
  /** How many candles of each needed timeframe this indicator wants (default 1500, or 400 for daily and weekly). */
  needsCount?: number;
  /** Set this when the lines for today come from YESTERDAY's day or week candle: alerts are then also given the day or week that is still running, only so the indicator knows it has begun. Never read its high, low or close. */
  wantsToday?: boolean;
  compute: (ctx: IndicatorCtx) => IndicatorOutput;
}

export function defaultParams(p: IndicatorPlugin): Record<string, number | string | boolean> {
  const o: Record<string, number | string | boolean> = {};
  for (const d of p.params) o[d.key] = d.default;
  return o;
}

/** Does this setting count candles? A length of 14.5 candles means nothing, and the sums would come out empty. Widths and distances may have decimals. */
export const isWhole = (d: ParamDef): boolean => d.type === 'number' && (d.whole ?? (Number.isInteger(d.default) && /length|period|candle|look ?back|smooth|signal|quick|slow|fast|count|how many|days|bars|average|window|steps?\b|shift|base|conversion|span|line|rsi|streak|rank|jaw|teeth|lips/i.test(d.label) && !/%|width|distance|spreads\b|times|multipl|band |size|weight/i.test(d.label)));
/** The same settings with every length rounded to whole candles. */
export function wholeParams(p: IndicatorPlugin, params: Record<string, number | string | boolean>): Record<string, number | string | boolean> {
  const o = { ...params };
  for (const d of p.params) if (isWhole(d)) { const n = Number(o[d.key]); o[d.key] = Number.isFinite(n) ? Math.max(d.min ?? -1e9, Math.round(n)) : d.default; }
  return o;
}
/** Settings from anywhere (a saved alert, the AI) made safe: only this indicator's own settings, each kept inside its limits. */
export function cleanParams(p: IndicatorPlugin, asked: Record<string, unknown> | undefined): Record<string, number | string | boolean> {
  const o = defaultParams(p);
  for (const d of p.params) {
    const v = asked?.[d.key]; if (v == null || d.type === 'color') continue;
    if (d.type === 'number') { const n = Number(v); if (Number.isFinite(n)) o[d.key] = Math.max(d.min ?? -1e9, Math.min(d.max ?? 1e9, n)); }
    else if (d.type === 'boolean') o[d.key] = v === true || v === 'true';
    else if (d.options?.includes(String(v))) o[d.key] = String(v);
  }
  return wholeParams(p, o);
}
