import type { IndicatorPlugin } from '../api';
import { col, int, num } from '../make';
import { finished, TF_SECONDS } from '../../timeframes';
import type { Tf } from '../../types';
import { LEVELS, isStrong, scoredZones } from '../../engine/boobook';

// Held levels: support and resistance zones with a count of how often price CLOSED back out of them, not how often it touched. Our own design.
const source = (tf: Tf): Tf => (TF_SECONDS[tf] < 14400 ? '4h' : TF_SECONDS[tf] < 86400 ? 'D' : tf === 'D' ? 'W' : tf);
const plugin: IndicatorPlugin = {
  id: 'held-levels', name: 'Held levels', group: 'Structure',
  about: 'Support and resistance zones, each with its record: "held 5 of 6" means price came in six times and closed back out the same side five times. Only zones that held most of the time are shown, the nearest ones above and below price. It is a record, not a forecast: on past candles these zones held no more often than a zone drawn at random, so watch how price closes there.',
  params: [
    num('each', 'Zones above and below price', 2, 1, 4), num('held', 'Least times it held', LEVELS.minHeld, 2, 10), num('share', 'Least share that held (%)', 70, 50, 100),
    { key: 'labels', label: 'Show labels', type: 'boolean', default: true }, col('upColor', 'Zones above price', '#ff6b81'), col('downColor', 'Zones below price', '#3ee08f'),
  ],
  needs: (_p, tf) => (source(tf) === tf ? [] : [source(tf)]), needsCount: LEVELS.look + 1,
  compute: ({ candles, tf, params, other }) => {
    if (!candles.length) return {};
    const t = source(tf), src = t === tf ? candles.slice(0, -1) : finished(other(t), t, candles), price = candles[candles.length - 1].close, each = int(params.each, 2, 1, 4), held = int(params.held, LEVELS.minHeld, 2, 10), share = Number(params.share) || 70;
    const good = scoredZones(src, t).filter((z) => isStrong(z) && z.held >= held && (100 * z.held) / (z.held + z.broke) >= share);
    const up = good.filter((z) => z.mid > price).sort((a, b) => a.mid - b.mid).slice(0, each), down = good.filter((z) => z.mid <= price).sort((a, b) => b.mid - a.mid).slice(0, each);
    return { boxes: [...up, ...down].map((z) => ({ top: z.top, bottom: z.bottom, from: Math.max(z.since, candles[0].time), color: String(z.mid > price ? params.upColor : params.downColor), faded: true, label: params.labels === false ? '' : `${({ W: 'Weekly', D: 'Daily', '4h': '4-hour' } as Record<string, string>)[t] ?? t} zone, held ${z.held} of ${z.held + z.broke}` })) };
  },
};
export default plugin;
