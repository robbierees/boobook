import type { BoxOut, IndicatorPlugin } from '../api';
import { atr } from '../math';
import { findSwings } from '../../engine';
import { findFvgs, findOrderBlocks, type SmcZone } from '../../engine/smc';

// Fair value gaps and order blocks, drawn the way the published references mark them (see ../../engine/smc):
// - gap: shaded band from candle 1's wick to candle 3's wick, starting at candle 1, with a dashed 50% line
//   ("consequent encroachment"). Fades once price has traded back into it. Gone when price closes through it.
// - order block: outlined box over the last opposite candle(s) before the break, high to low, with a dashed
//   50% line ("mean threshold"). Fades once mitigated. Gone when price closes through it.
// - optional: a failed gap / block re-read the other way round (inversion gap, breaker block), dashed outline.
// Closed candles only, so a box never appears and then vanishes because the live candle changed its mind.
const plugin: IndicatorPlugin = {
  id: 'smc',
  name: 'Fair value gaps and order blocks',
  params: [
    { key: 'showFvg', label: 'Show fair value gaps', type: 'boolean', default: true },
    { key: 'showOb', label: 'Show order blocks', type: 'boolean', default: true },
    { key: 'showFailed', label: 'Show failed ones flipped (inversion gaps, breaker blocks)', type: 'boolean', default: false },
    { key: 'untestedOnly', label: 'Hide ones price has already come back to', type: 'boolean', default: false },
    { key: 'max', label: 'Most boxes of each kind', type: 'number', default: 3, min: 1, max: 20 },
    { key: 'minGap', label: 'Smallest gap (× ATR)', type: 'number', default: 0.3, min: 0.05, max: 3 },
    { key: 'minBody', label: 'Smallest displacement candle body (× ATR)', type: 'number', default: 0.5, min: 0, max: 3 },
    { key: 'bullFvg', label: 'Bullish gap colour', type: 'color', default: '#00e676' },
    { key: 'bearFvg', label: 'Bearish gap colour', type: 'color', default: '#ff5252' },
    { key: 'bullOb', label: 'Bullish order block colour', type: 'color', default: '#448aff' },
    { key: 'bearOb', label: 'Bearish order block colour', type: 'color', default: '#ff9100' },
  ],
  compute: ({ candles, tf, params }) => {
    const c = candles.slice(0, -1); // leave out the candle that may still be forming
    if (c.length < 30) return {};
    const atrs = atr(c, 14), swings = findSwings(c, tf, 3);
    const max = Math.max(1, Math.min(20, Number(params.max) || 3));
    const keep = (z: SmcZone) => (params.showFailed || !z.inverted) && (!params.untestedOnly || !z.tested);
    const boxes: BoxOut[] = [];
    const add = (z: SmcZone, name: string, failedName: string, bull: unknown, bear: unknown, border: boolean) => boxes.push({
      top: z.top, bottom: z.bottom, from: c[z.inverted ? z.invertedIndex! : z.startIndex].time, midline: true,
      border: border || !!z.inverted, dashed: !!z.inverted, faded: z.tested,
      label: `${z.inverted ? failedName : name} ${z.direction === 'up' ? '▲' : '▼'}`, color: String(z.direction === 'up' ? bull : bear),
    });
    if (params.showFvg) for (const z of findFvgs(c, atrs, swings, Number(params.minGap) || 0.3, Number(params.minBody) || 0).filter(keep).slice(-max)) add(z, 'FVG', 'IFVG', params.bullFvg, params.bearFvg, false);
    if (params.showOb) for (const z of findOrderBlocks(c, atrs, swings).filter(keep).slice(-max)) add(z, 'OB', 'Breaker', params.bullOb, params.bearOb, true);
    return { boxes };
  },
};
export default plugin;
