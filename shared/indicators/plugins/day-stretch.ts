import type { IndicatorPlugin } from '../api';
import { col, int, num } from '../make';
import { mapToChart } from '../math';
import { TF_SECONDS } from '../../timeframes';
import { STRETCH, stretchRank } from '../../engine/boobook';

// Day stretch: how far today has gone from its open beside what was normal by this hour on past days. Our own design.
const plugin: IndicatorPlugin = {
  id: 'day-stretch', name: 'Day stretch', group: 'Volatility',
  about: 'How far price is from the day\'s open, beside what was normal by the same hour over the last 60 days. 90 means further up than on 90% of those days, -90 the same but down. Works on charts under one day. It measures, it does not predict: on past candles a stretched day, on average, neither kept going nor turned back.',
  params: [num('days', 'Days to compare with', STRETCH.days, 20, 80), num('far', 'Stretched from (guide lines)', STRETCH.far, 50, 99), col('color', 'Colour', '#4fc3f7')],
  needs: (_p, tf) => (TF_SECONDS[tf] < 86400 ? ['1h', 'D'] : []), needsCount: 2500, wantsToday: true,
  compute: ({ candles, tf, params, other }) => {
    const far = int(params.far, STRETCH.far, 50, 99), guides = [-far, 0, far]; if (TF_SECONDS[tf] >= 86400 || !candles.length) return {};
    const h = other('1h'), D = other('D'), keep = int(params.days, STRETCH.days, 20, 80), past: { open: number; at: number[] }[] = [], values = new Array<number>(h.length).fill(NaN); let p = 0;
    // the daily candle still running is not always handed over, so today's start is worked out from the last one when it is missing
    const starts = D.map((x) => x.time), last = starts[starts.length - 1], newest = h[h.length - 1]?.time; if (last !== undefined && newest >= last + 86400) starts.push(last + Math.floor((newest - last) / 86400) * 86400);
    for (let d = 0; d < starts.length; d++) {
      const s = starts[d], e = starts[d + 1] ?? s + 86400; while (p < h.length && h[p].time < s) p++; if (p >= h.length || h[p].time >= e) continue;
      // the day's first hour may be missing from the oldest day only, which then has no true open
      if (p === 0 && h[0].time > s + 3600) { while (p < h.length && h[p].time < e) p++; continue; }
      const day = { open: h[p].open, at: [] as number[] };
      for (; p < h.length && h[p].time < e; p++) {
        const k = Math.floor((h[p].time - s) / 3600), then = past.slice(-keep).flatMap((q) => (q.at[k] === undefined ? [] : [q.at[k] - q.open])); day.at[k] = h[p].close;
        if (k >= 1 && then.length >= Math.min(30, keep)) values[p] = stretchRank(h[p].close - day.open, then);
      }
      past.push(day);
    }
    return { lines: [{ name: 'Day stretch', color: String(params.color), pane: 'sub', points: mapToChart(candles, tf, h, '1h', values) }], guides };
  },
};
export default plugin;
