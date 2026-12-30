import type { IndicatorPlugin, SegmentOut } from '../api';
import type { Candle, Tf } from '../../types';
import { TF_SECONDS, finished } from '../../timeframes';
import { analyse, DEFAULT_ENGINE } from '../../engine';

// Automatic trend lines: the best-scoring lines the measuring engine finds through confirmed swing points,
// extended to the right. Closed candles only, so a line never moves because of the candle still forming.
// Every line of each higher timeframe (W, D, 4h, 1h) is also drawn on every lower-timeframe chart,
// so the charts match each other.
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
  // the 4-hour and 1-hour give both sides: the best support line under price and the best resistance line above it
  return MAJOR.includes(tf) ? all.slice(0, max) : ['support', 'resistance'].flatMap((side) => all.filter((m) => m.subtype === side).slice(0, max));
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

const plugin: IndicatorPlugin = {
  id: 'trendlines',
  name: 'Trend lines (automatic)',
  params: [
    { key: 'max', label: 'Lines found on each timeframe (4-hour and 1-hour: this many support and this many resistance)', type: 'number', default: 1, min: 1, max: 8 },
    { key: 'majorOnly', label: 'Weekly and daily lines only (untick to add the 4-hour and 1-hour lines: dashed until a third swing touches them)', type: 'boolean', default: true },
    { key: 'carry', label: 'Show every higher-timeframe line on the lower charts too, so all charts match', type: 'boolean', default: true },
    { key: 'minScore', label: 'Lowest quality score to show (0-100)', type: 'number', default: 40, min: 0, max: 100 },
    { key: 'labels', label: 'Show labels', type: 'boolean', default: false },
    { key: 'upColor', label: 'Rising line colour', type: 'color', default: '#00e676' },
    { key: 'downColor', label: 'Falling line colour', type: 'color', default: '#ff5252' },
  ],
  // the chart's own timeframe is asked for too, so this chart and the lower ones work from the very same candles
  needs: (p, tf) => (p.carry === false ? [] : makers(p).filter((t) => TF_SECONDS[t] >= TF_SECONDS[tf])),
  compute: ({ candles, tf, params, other }) => {
    // One rule for every chart: each timeframe gives its best `n` lines, and every one of them is drawn on that
    // timeframe's chart AND on every lower chart. So a line you see on the weekly is on the daily, 4h, 1h and 15m too.
    const minScore = Number(params.minScore) || 0, n = Math.max(1, Math.min(8, Number(params.max) || 1));
    const col = (rising: boolean) => String(rising ? params.upColor : params.downColor);
    const segments: SegmentOut[] = [];
    const higher = params.carry === false ? [] : makers(params).filter((t) => TF_SECONDS[t] >= TF_SECONDS[tf]);
    const own = makers(params).includes(tf) || (params.majorOnly === false && params.carry === false); // does this chart make lines of its own? Never the 15-minute, unless it is asked to stand alone
    const c = candles.slice(0, -1); // leave out the candle that may still be forming
    // this chart's own lines, from the very same candles the lower charts use for it
    for (const m of own ? found(higher.includes(tf) ? finished(other(tf), tf, candles) : c, tf, minScore, n) : []) {
      const rising = m.anchors[1].price >= m.anchors[0].price;
      segments.push({ from: m.anchors[0], to: m.anchors[1], extend: true, dashed: waiting(m, tf), color: col(rising), label: params.labels ? `${rising ? 'Rising' : 'Falling'} trend line · ${m.touches} touches` : '' });
    }
    for (const t of higher) {
      if (t === tf) continue;
      const hc = finished(other(t), t, candles);
      for (const m of found(hc, t, minScore, n)) {
        const pts = carryDown(hc, m.anchors[0], m.anchors[1], TF_SECONDS[t]);
        const rising = m.anchors[1].price >= m.anchors[0].price, n = pts.length;
        for (let k = 0; k + 1 < n; k++) {
          const last = k === n - 2;
          segments.push({ from: pts[k], to: pts[k + 1], extend: last, noDots: true, dashed: waiting(m, t), color: col(rising), label: last ? (params.labels ? `${t} ${rising ? 'rising' : 'falling'} trend line · ${m.touches} touches` : t) : '' });
        }
      }
    }
    return { segments };
  },
};
export default plugin;
