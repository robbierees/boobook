import type { IndicatorPlugin, SegmentOut } from '../api';
import type { Candle, Tf } from '../../types';
import { TF_SECONDS } from '../../timeframes';
import { analyse, DEFAULT_ENGINE } from '../../engine';

// Automatic trend lines: the best-scoring lines the measuring engine finds through confirmed swing points,
// extended to the right. Closed candles only, so a line never moves because of the candle still forming.
// The best line of each higher timeframe (W, D, 4h, 1h) is also drawn on every lower-timeframe chart,
// so the charts agree with each other.
/** Timeframes whose best lines are carried down onto every lower-timeframe chart, so the same line is seen everywhere. */
export const CARRY: Tf[] = ['W', 'D', '4h', '1h'];

function found(c: Candle[], tf: Tf, minScore: number, max: number) {
  if (c.length < 40) return [];
  return analyse(c, tf, DEFAULT_ENGINE).measures.filter((m) => m.type === 'trendline' && m.anchors.length >= 2 && m.score >= minScore).slice(0, max);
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
    { key: 'max', label: 'Most lines from this chart\'s own timeframe', type: 'number', default: 2, min: 1, max: 8 },
    { key: 'carry', label: 'Show the same higher-timeframe lines on every chart', type: 'boolean', default: true },
    { key: 'carryMax', label: 'Lines carried down from each higher timeframe', type: 'number', default: 1, min: 1, max: 3 },
    { key: 'minScore', label: 'Lowest quality score to show (0-100)', type: 'number', default: 40, min: 0, max: 100 },
    { key: 'labels', label: 'Show labels', type: 'boolean', default: false },
    { key: 'upColor', label: 'Rising line colour', type: 'color', default: '#00e676' },
    { key: 'downColor', label: 'Falling line colour', type: 'color', default: '#ff5252' },
  ],
  // the chart's own timeframe is asked for too, so this chart and the lower ones work from the very same candles
  needs: (p, tf) => (p.carry === false ? [] : CARRY.filter((t) => TF_SECONDS[t] >= TF_SECONDS[tf])),
  compute: ({ candles, tf, params, other }) => {
    const minScore = Number(params.minScore) || 0, own = Math.max(1, Math.min(8, Number(params.max) || 2)), carryMax = Math.max(1, Math.min(3, Number(params.carryMax) || 1));
    const col = (rising: boolean) => String(rising ? params.upColor : params.downColor);
    const segments: SegmentOut[] = [];
    const higher = params.carry === false ? [] : CARRY.filter((t) => TF_SECONDS[t] >= TF_SECONDS[tf]);
    const seen = new Set<string>();
    const c = candles.slice(0, -1); // leave out the candle that may still be forming
    const shared = higher.includes(tf) ? found(other(tf).slice(0, -1), tf, minScore, carryMax) : []; // the line(s) the lower charts also show
    for (const m of [...shared, ...found(c, tf, minScore, own)]) {
      const key = `${m.anchors[0].time}:${m.anchors[1].time}`; if (seen.has(key) || seen.size >= Math.max(own, shared.length)) continue; seen.add(key);
      const rising = m.anchors[1].price >= m.anchors[0].price;
      segments.push({ from: m.anchors[0], to: m.anchors[1], extend: true, color: col(rising), label: params.labels ? `${rising ? 'Rising' : 'Falling'} trend line · ${m.touches} touches` : '' });
    }
    for (const t of higher) {
      if (t === tf) continue;
      const hc = other(t).slice(0, -1);
      for (const m of found(hc, t, minScore, carryMax)) {
        const pts = carryDown(hc, m.anchors[0], m.anchors[1], TF_SECONDS[t]);
        const rising = m.anchors[1].price >= m.anchors[0].price, n = pts.length;
        for (let k = 0; k + 1 < n; k++) {
          const last = k === n - 2;
          segments.push({ from: pts[k], to: pts[k + 1], extend: last, noDots: true, color: col(rising), label: last ? (params.labels ? `${t} ${rising ? 'rising' : 'falling'} trend line · ${m.touches} touches` : t) : '' });
        }
      }
    }
    return { segments };
  },
};
export default plugin;
