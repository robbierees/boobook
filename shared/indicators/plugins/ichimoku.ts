import type { IndicatorPlugin } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { highest, lowest, toPoints } from '../math';

/** Ichimoku cloud (Goichi Hosoda). The two cloud lines are drawn ahead of price by the base length counting the candle itself, so 25 further on for 26, as TradingView draws them. */
const plugin: IndicatorPlugin = {
  id: 'ichimoku',
  name: 'Ichimoku cloud',
  params: [
    { key: 'conv', label: 'Conversion length', type: 'number', default: 9, min: 2, max: 100 },
    { key: 'base', label: 'Base length (also how far ahead the cloud is drawn)', type: 'number', default: 26, min: 2, max: 200 },
    { key: 'span', label: 'Cloud B length', type: 'number', default: 52, min: 2, max: 400 },
    { key: 'convColor', label: 'Conversion line colour', type: 'color', default: '#4fc3f7' },
    { key: 'baseColor', label: 'Base line colour', type: 'color', default: '#ff8a65' },
    { key: 'aColor', label: 'Cloud A colour', type: 'color', default: '#3ee08f' },
    { key: 'bColor', label: 'Cloud B colour', type: 'color', default: '#ff6b81' },
  ],
  compute: ({ candles, params, tf }) => {
    const cn = Math.round(Number(params.conv) || 9), bn = Math.round(Number(params.base) || 26), sn = Math.round(Number(params.span) || 52);
    const hi = candles.map((c) => c.high), lo = candles.map((c) => c.low);
    const mid = (n: number) => { const h = highest(hi, n), l = lowest(lo, n); return h.map((v, i) => (v + l[i]) / 2); };
    const conv = mid(cn), base = mid(bn), b = mid(sn), a = conv.map((v, i) => (v + base[i]) / 2);
    const step = TF_SECONDS[tf], last = candles.length - 1;
    // a value worked out at candle i is drawn `bn - 1` candles later; past the last candle the times are counted on in whole candles
    const ahead = (v: number[]) => { const out: { time: number; value: number }[] = []; for (let i = 0; i < v.length; i++) { if (!Number.isFinite(v[i])) continue; const j = i + bn - 1; out.push({ time: j <= last ? candles[j].time : candles[last].time + (j - last) * step, value: v[i] }); } return out; };
    return { lines: [
      { name: `Conversion ${cn}`, color: String(params.convColor), pane: 'main', points: toPoints(candles, conv) },
      { name: `Base ${bn}`, color: String(params.baseColor), pane: 'main', points: toPoints(candles, base) },
      { name: 'Cloud A', color: String(params.aColor), pane: 'main', points: ahead(a) },
      { name: `Cloud B ${sn}`, color: String(params.bColor), pane: 'main', points: ahead(b), dashed: true },
    ] };
  },
};
export default plugin;
