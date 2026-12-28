import type { BoxOut, IndicatorPlugin, LevelOut } from '../api';

/**
 * Volume profile: how much trading happened at each price over the last N candles, drawn as bars growing
 * from the left of that stretch. Uses TICK volume (the broker's count of price changes), not exchange volume.
 * Each candle's volume is spread evenly across the prices between its low and high.
 * POC = the busiest price. Value area = the band around it holding 70% of the volume.
 */
export function profile(candles: { high: number; low: number; volume: number }[], rows: number) {
  let lo = Infinity, hi = -Infinity;
  for (const c of candles) { if (c.low < lo) lo = c.low; if (c.high > hi) hi = c.high; }
  if (!candles.length || !(hi > lo)) return null;
  const step = (hi - lo) / rows, bins = new Array<number>(rows).fill(0);
  for (const c of candles) {
    const a = Math.min(rows - 1, Math.max(0, Math.floor((c.low - lo) / step))), b = Math.min(rows - 1, Math.max(a, Math.ceil((c.high - lo) / step - 1e-9) - 1)); // a high exactly on a row edge belongs to the row below
    const share = (c.volume || 0) / (b - a + 1);
    for (let i = a; i <= b; i++) bins[i] += share;
  }
  const total = bins.reduce((x, y) => x + y, 0); if (!(total > 0)) return null;
  let poc = 0; for (let i = 1; i < rows; i++) if (bins[i] > bins[poc]) poc = i;
  let from = poc, to = poc, sum = bins[poc]; // grow the value area outwards, taking the bigger neighbour each time
  while (sum < total * 0.7 && (from > 0 || to < rows - 1)) {
    const down = from > 0 ? bins[from - 1] : -1, up = to < rows - 1 ? bins[to + 1] : -1;
    if (up >= down) { to++; sum += bins[to]; } else { from--; sum += bins[from]; }
  }
  return { lo, step, bins, max: bins[poc], poc, vaFrom: from, vaTo: to, pocPrice: lo + (poc + 0.5) * step, val: lo + from * step, vah: lo + (to + 1) * step };
}

const plugin: IndicatorPlugin = {
  id: 'volume-profile',
  name: 'Volume profile (tick volume)',
  params: [
    { key: 'bars', label: 'Candles to cover', type: 'number', default: 150, min: 20, max: 1000 },
    { key: 'rows', label: 'Price rows', type: 'number', default: 30, min: 8, max: 80 },
    { key: 'width', label: 'Widest bar (% of the stretch)', type: 'number', default: 35, min: 10, max: 90 },
    { key: 'color', label: 'Colour', type: 'color', default: '#64b5f6' },
    { key: 'levels', label: 'Show POC and value area lines', type: 'boolean', default: true },
  ],
  compute: ({ candles, params }) => {
    const n = Math.min(candles.length, Math.max(20, Math.round(Number(params.bars) || 150)));
    const rows = Math.max(8, Math.min(80, Math.round(Number(params.rows) || 30)));
    const win = candles.slice(-n), p = profile(win, rows);
    if (!p) return {};
    const span = Math.max(2, Math.round((n - 1) * (Number(params.width) || 35) / 100)), from = win[0].time, color = String(params.color);
    const boxes: BoxOut[] = [];
    for (let i = 0; i < rows; i++) {
      if (!(p.bins[i] > 0)) continue;
      const k = Math.max(1, Math.round((p.bins[i] / p.max) * span));
      boxes.push({ bottom: p.lo + i * p.step, top: p.lo + (i + 1) * p.step, from, to: win[Math.min(win.length - 1, k)].time, label: '', color: i === p.poc ? '#ffffff' : color, faded: i < p.vaFrom || i > p.vaTo });
    }
    const levels: LevelOut[] = params.levels === false ? [] : [
      { price: p.pocPrice, from, label: 'POC', color: '#ffffff' },
      { price: p.vah, from, label: 'VAH', color },
      { price: p.val, from, label: 'VAL', color },
    ];
    return { boxes, levels };
  },
};
export default plugin;
