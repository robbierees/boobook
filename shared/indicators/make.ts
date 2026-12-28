// Small helpers so a simple indicator file stays a few lines long.
import type { Candle } from '../types';
import type { IndicatorPlugin, LineOut, ParamDef } from './api';
import { toPoints } from './math';

export const num = (key: string, label: string, def: number, min = 1, max = 400): ParamDef => ({ key, label, type: 'number', default: def, min, max });
export const col = (key: string, label: string, def: string): ParamDef => ({ key, label, type: 'color', default: def });
/** A whole-number setting, kept inside its limits. */
export const int = (v: unknown, def: number, min = 1, max = 400) => Math.max(min, Math.min(max, Math.round(Number(v)) || def));

type P = Record<string, number | string | boolean>;
/** An indicator made of plain lines. */
export function lineIndicator(o: {
  id: string; name: string; pane: 'main' | 'sub'; params: ParamDef[]; guides?: number[];
  lines: (c: Candle[], p: P) => { name: string; color: string; values: number[]; dashed?: boolean }[];
}): IndicatorPlugin {
  return {
    id: o.id, name: o.name, params: o.params,
    compute: ({ candles, params }) => ({
      lines: o.lines(candles, params).map((l) => ({ name: l.name, color: l.color, pane: o.pane, points: toPoints(candles, l.values), dashed: l.dashed })),
      guides: o.guides,
    }),
  };
}
/** A line that flips side (a trailing stop): one separate line per stretch, so a flip is a clean break. */
export function stretches(c: Candle[], v: { value: number; dir: 1 | -1 }[], label: string, upColor: string, downColor: string, dashed = false): LineOut[] {
  const lines: LineOut[] = [];
  let cur: LineOut | null = null, dir = 0;
  for (let i = 0; i < c.length; i++) {
    if (!Number.isFinite(v[i].value)) continue;
    if (!cur || v[i].dir !== dir) { dir = v[i].dir; cur = { name: `${label} ${dir === 1 ? 'up' : 'down'} from ${c[i].time}`, title: label, color: dir === 1 ? upColor : downColor, pane: 'main', points: [], dashed }; lines.push(cur); }
    cur.points.push({ time: c[i].time, value: v[i].value });
  }
  return lines.slice(-60);
}
