import type { IndicatorPlugin, LineOut } from '../api';
import { col } from '../make';
import { toPoints } from '../math';
import { ribbon, RIBBON_FAST, RIBBON_SLOW } from '../trend';

// Moving-average ribbon: a quick group of six averages (short-term traders) and a slow group of six (longer-term money).
// Both groups fanned out and well apart = a strong trend. Groups squeezing together or crossing = the trend is tiring or turning.
const plugin: IndicatorPlugin = {
  id: 'ma-ribbon', name: 'Moving-average ribbon (quick and slow groups)',
  params: [col('fastColor', 'Quick group colour', '#4da3ff'), col('slowColor', 'Slow group colour', '#ff9f43')],
  compute: ({ candles, params }) => {
    const lines: LineOut[] = [];
    const add = (periods: number[], color: string, group: string) => ribbon(candles, periods).forEach((v, k) => lines.push({ name: `${group} ${periods[k]}`, title: k === 0 ? `${group} group` : '', color, pane: 'main', points: toPoints(candles, v) }));
    add(RIBBON_FAST, String(params.fastColor), 'Quick');
    add(RIBBON_SLOW, String(params.slowColor), 'Slow');
    return { lines };
  },
};
export default plugin;
