import type { IndicatorPlugin, LevelOut, SegmentOut } from '../api';
import { atr } from '../math';
import { findSwings } from '../../engine';
import { findLiquidity } from '../../engine/structure';

// Liquidity pools: equal highs (EQH, stops resting above) and equal lows (EQL, stops resting below).
// A pool still standing is drawn as a level. One that has been taken is drawn as a short line ending at the
// candle that took it: "Sweep" when that candle closed back inside (a stop run), "Taken" when it closed beyond.
const plugin: IndicatorPlugin = {
  id: 'liquidity',
  name: 'Liquidity pools and sweeps',
  params: [
    { key: 'strength', label: 'Swing strength (candles each side)', type: 'number', default: 3, min: 2, max: 20 },
    { key: 'tol', label: 'How equal the highs or lows must be (× ATR)', type: 'number', default: 0.15, min: 0.02, max: 1 },
    { key: 'max', label: 'Most pools shown', type: 'number', default: 6, min: 1, max: 30 },
    { key: 'showTaken', label: 'Show pools that have been swept or taken', type: 'boolean', default: true },
    { key: 'high', label: 'Equal highs colour', type: 'color', default: '#ffd54f' },
    { key: 'low', label: 'Equal lows colour', type: 'color', default: '#4fc3f7' },
  ],
  compute: ({ candles, tf, params }) => {
    const c = candles.slice(0, -1);
    if (c.length < 30) return {};
    const n = Math.max(2, Math.min(20, Math.round(Number(params.strength)) || 3));
    const pools = findLiquidity(c, findSwings(c, tf, n), atr(c, 14), Number(params.tol) || 0.15);
    const max = Math.max(1, Math.round(Number(params.max)) || 6);
    const levels: LevelOut[] = [], segments: SegmentOut[] = [];
    for (const p of pools.filter((x) => x.takenIndex === undefined).slice(-max)) {
      levels.push({ price: p.price, from: p.from, label: `${p.kind === 'high' ? 'EQH' : 'EQL'} ×${p.members.length}`, color: String(p.kind === 'high' ? params.high : params.low) });
    }
    if (params.showTaken) for (const p of pools.filter((x) => x.takenIndex !== undefined).slice(-max)) {
      segments.push({ from: { time: p.from, price: p.price }, to: { time: p.takenTime!, price: p.price }, color: String(p.kind === 'high' ? params.high : params.low), label: `${p.swept ? 'Sweep' : 'Taken'} ${p.kind === 'high' ? '▼' : '▲'}`, noDots: true });
    }
    return { levels, segments };
  },
};
export default plugin;
