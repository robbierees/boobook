import type { BoxOut, IndicatorPlugin, LevelOut } from '../api';
import { findSwings } from '../../engine';
import { dealingRange } from '../../engine/structure';

// Premium and discount: the latest swing high to swing low is the dealing range. Its top half is premium
// (expensive: where sellers look), its bottom half discount (cheap: where buyers look), with equilibrium
// at 50%. The optimal trade entry zone is the 62% to 79% pull-back of the last leg.
const plugin: IndicatorPlugin = {
  id: 'premium-discount',
  name: 'Premium, discount and optimal entry zone',
  params: [
    { key: 'strength', label: 'Swing strength (candles each side)', type: 'number', default: 8, min: 2, max: 30 },
    { key: 'showOte', label: 'Show the optimal entry zone (62% to 79%)', type: 'boolean', default: true },
    { key: 'premium', label: 'Premium colour', type: 'color', default: '#ff5252' },
    { key: 'discount', label: 'Discount colour', type: 'color', default: '#00e676' },
    { key: 'ote', label: 'Entry zone colour', type: 'color', default: '#ffd54f' },
  ],
  compute: ({ candles, tf, params }) => {
    const c = candles.slice(0, -1);
    if (c.length < 30) return {};
    const r = dealingRange(findSwings(c, tf, Math.max(2, Math.min(30, Math.round(Number(params.strength)) || 8))));
    if (!r) return {};
    const from = Math.min(r.high.time, r.low.time);
    const boxes: BoxOut[] = [
      { top: r.high.price, bottom: r.mid, from, label: 'Premium', color: String(params.premium), faded: true },
      { top: r.mid, bottom: r.low.price, from, label: 'Discount', color: String(params.discount), faded: true },
    ];
    if (params.showOte) boxes.push({ top: r.oteTop, bottom: r.oteBottom, from: Math.max(r.high.time, r.low.time), label: `Entry zone ${r.up ? '▲' : '▼'}`, color: String(params.ote), border: true, dashed: true });
    const levels: LevelOut[] = [{ price: r.mid, from, label: 'Equilibrium 50%', color: '#ffffff' }];
    return { boxes, levels };
  },
};
export default plugin;
