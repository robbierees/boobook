import type { IndicatorPlugin, SegmentOut } from '../api';
import { usual } from '../../engine/reallevels';
import type { Candle, Tf } from '../../types';
import { TF_SECONDS, finished } from '../../timeframes';
import { analyse, DEFAULT_ENGINE } from '../../engine';

// Automatic trend lines: the best-scoring lines the measuring engine finds through confirmed swing points,
// extended to the right. Closed candles only, so a line never moves because of the candle still forming.
// A higher timeframe's line is drawn on the lower charts at the very same prices, so the charts match each other, and each
// chart shows only the main ones (see `choose`). Colours and thickness are those of the support and resistance levels.
/** Timeframes whose best lines are carried down onto every lower-timeframe chart, so the same line is seen everywhere. */
export const CARRY: Tf[] = ['W', 'D', '4h', '1h'];
/** With "weekly and daily only" on, these are the only timeframes that make lines. */
export const MAJOR: Tf[] = ['W', 'D'];
const makers = (p: Record<string, unknown>): Tf[] => (p.majorOnly === false ? CARRY : MAJOR);

const waiting = (m: { touches: number }, tf: Tf) => !MAJOR.includes(tf) && m.touches < 3;

function found(c: Candle[], tf: Tf, minScore: number, max: number) {
  if (c.length < 40) return [];
  // two swings make a line and a third confirms it: on the 4-hour and 1-hour a confirmed line always comes first, and one still waiting for its third is drawn dashed
  // the main line first: the one that has held longest with the most touches, whether it is rising or falling
  const weight = (m: { span?: number; touches: number }) => (m.span || 0) * Math.min(m.touches, 5);
  const all = analyse(c, tf, DEFAULT_ENGINE).measures.filter((m) => m.type === 'trendline' && m.anchors.length >= 2 && m.score >= minScore).sort((x, y) => Number(waiting(x, tf)) - Number(waiting(y, tf)) || weight(y) - weight(x));
  // both sides: the best rising line under price and the best falling line above it. One line in all would let an old one hide the trend that is running now
  return ['support', 'resistance'].flatMap((side) => all.filter((m) => m.subtype === side).slice(0, max));
}

/**
 * A higher-timeframe line redrawn for a lower-timeframe chart. The line is straight when counted in the higher
 * timeframe's candles, so it is rebuilt as one short piece per higher candle. That way it passes through exactly
 * the same price at the same moment on every chart, even across weekends and short sessions.
 */
export function carryDown(c: Candle[], a: { time: number; price: number }, b: { time: number; price: number }, tfSeconds: number): { time: number; price: number }[] {
  const i0 = c.findIndex((x) => x.time === a.time), i1 = c.findIndex((x) => x.time === b.time);
  if (i0 < 0 || i1 <= i0) return [];
  const slope = (b.price - a.price) / (i1 - i0), pts: { time: number; price: number }[] = [];
  for (let i = i0; i < c.length; i++) pts.push({ time: c[i].time, price: a.price + slope * (i - i0) });
  pts.push({ time: c[c.length - 1].time + tfSeconds, price: a.price + slope * (c.length - i0) }); // the end of the last closed candle
  return pts;
}

const LOOK: Record<string, { key: string; color: string; width: number; name: string }> = {
  W: { key: 'colorW', color: '#ff7a1a', width: 1.67, name: 'Weekly' },
  D: { key: 'colorD', color: '#ffd166', width: 1.33, name: 'Daily' },
  '4h': { key: 'color4h', color: '#22d3ee', width: 1.15, name: '4h' },
  '1h': { key: 'color1h', color: '#c084fc', width: 1, name: '1h' },
};
const OTHER = { key: '', color: '#ffffff', width: 1, name: '' };

interface Line { tf: Tf; side?: string; touches: number; rising: boolean; dashed: boolean; anchors: { time: number; price: number }[]; /** the line itself, one point per candle of its own timeframe */ pts: { time: number; price: number }[]; /** where it is now */ now: number }

const priceAt = (l: Line, time: number) => { const p = l.pts; let i = p.findIndex((x) => x.time >= time); if (i < 0) i = p.length - 1; if (i === 0 || p[i].time === time) return p[i].price; const a = p[i - 1], b = p[i]; return a.price + ((b.price - a.price) * (time - a.time)) / (b.time - a.time); };

/**
 * What one chart shows, so it stays easy to read: two lines on each side at most, four in all. Weekly chart: its support and its
 * resistance line. Daily and faster: the weekly and the daily ones. With the 4-hour and 1-hour lines switched on, a side that has one
 * shows it with the nearer of the two bigger ones. Under an hour a weekly or daily line shows only when it is within a normal day's
 * move of price. A smaller line that runs along a bigger one is left out.
 */
export function choose(lines: Line[], seconds: number, price: number, day: number, max = 1): Line[] {
  const big = lines.filter((l) => MAJOR.includes(l.tf) && (seconds >= 3600 || !(day > 0) || Math.abs(l.now - price) <= day)), small = lines.filter((l) => !MAJOR.includes(l.tf));
  const hour = seconds <= 3600 ? small.filter((l) => l.tf === '1h') : [], rest = small.filter((l) => l.tf !== '1h' && !hour.some((h) => h.side === l.side)), out: Line[] = [];
  for (const l of [...big, ...hour, ...rest]) {
    const same = (b: Line) => b.tf !== l.tf && [l.now - b.now, priceAt(l, l.anchors[0].time) - priceAt(b, l.anchors[0].time)].every((d) => Math.abs(d) <= 0.15 * day);
    if (!out.some(same)) out.push(l);
  }
  const close = (a: Line, b: Line) => Math.abs(a.now - price) - Math.abs(b.now - price);
  return out.filter((l) => {
    const side = out.filter((x) => x.side === l.side), bigs = side.filter((x) => MAJOR.includes(x.tf)), smalls = side.length - bigs.length;
    return !MAJOR.includes(l.tf) || !smalls || [...bigs].sort(close).slice(0, max).includes(l);
  });
}

const plugin: IndicatorPlugin = {
  id: 'trendlines',
  name: 'Trend lines (automatic)',
  params: [
    { key: 'max', label: 'Lines from each timeframe, above price and below', type: 'number', default: 1, min: 1, max: 8 },
    { key: 'majorOnly', label: 'Weekly and daily lines only (untick to add the 4-hour and 1-hour lines: dashed until a third swing touches them)', type: 'boolean', default: true },
    { key: 'carry', label: 'Show the main higher-timeframe lines on the lower charts too, so all charts match', type: 'boolean', default: true },
    { key: 'minScore', label: 'Lowest quality score to show (0-100)', type: 'number', default: 40, min: 0, max: 100 },
    { key: 'labels', label: 'Add the number of touches to each name', type: 'boolean', default: false },
    { key: 'thick', label: 'Line thickness (1 is normal, 2 is double)', type: 'number', default: 1, min: 0.5, max: 3 },
    { key: 'colorW', label: 'Weekly colour', type: 'color', default: '#ff7a1a' },
    { key: 'colorD', label: 'Daily colour', type: 'color', default: '#ffd166' },
    { key: 'color4h', label: '4-hour colour', type: 'color', default: '#22d3ee' },
    { key: 'color1h', label: '1-hour colour', type: 'color', default: '#c084fc' },
  ],
  // the chart's own timeframe is asked for too, so this chart and the lower ones work from the very same candles
  needs: (p, tf) => (p.carry === false ? [] : makers(p).filter((t) => TF_SECONDS[t] >= TF_SECONDS[tf])),
  compute: ({ candles, tf, params, other }) => {
    if (!candles.length) return { segments: [] };
    const minScore = Number(params.minScore) || 0, max = Math.max(1, Math.min(8, Number(params.max) || 1));
    const higher = params.carry === false ? [] : makers(params).filter((t) => TF_SECONDS[t] >= TF_SECONDS[tf]);
    const own = makers(params).includes(tf) || (params.majorOnly === false && params.carry === false); // does this chart make lines of its own? Never the 15-minute, unless it is asked to stand alone
    const lines: Line[] = [];
    for (const t of new Set<Tf>([...higher, ...(own ? [tf] : [])])) {
      const c = higher.includes(t) ? finished(other(t), t, candles) : candles.slice(0, -1); // the candle that may still be forming is left out
      for (const m of found(c, t, minScore, max)) {
        const pts = carryDown(c, m.anchors[0], m.anchors[1], TF_SECONDS[t]); if (pts.length < 2) continue;
        lines.push({ tf: t, side: m.subtype, touches: m.touches, rising: m.anchors[1].price >= m.anchors[0].price, dashed: waiting(m, t), anchors: m.anchors, pts, now: pts[pts.length - 1].price });
      }
    }
    const segments: SegmentOut[] = [], D = higher.includes('D') ? finished(other('D'), 'D', candles) : [];
    for (const l of choose(lines, TF_SECONDS[tf], candles[candles.length - 1].close, usual(D) || 0, max)) {
      const k = LOOK[l.tf] ?? { ...OTHER, name: l.tf }, look = { color: String(params[k.key] || k.color), width: k.width * Math.max(0.5, Math.min(3, Number(params.thick) || 1)), dashed: l.dashed };
      const label = `${k.name} trend${params.labels ? ` · ${l.touches} touches` : ''}`;
      if (l.tf === tf) { segments.push({ from: l.anchors[0], to: l.anchors[1], extend: true, ...look, label }); continue; }
      for (let i = 0; i + 1 < l.pts.length; i++) { const last = i === l.pts.length - 2; segments.push({ from: l.pts[i], to: l.pts[i + 1], extend: last, noDots: true, ...look, label: last ? label : '' }); }
    }
    return { segments };
  },
};
export default plugin;
