import { EMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// TRIX: the one-candle percentage change of a triple-smoothed average, measured from the candle before
// (100 × (now − before) ÷ before), as StockCharts and eSignal publish it. Our own; only the averages come from the library.
class Trix {
  inputShape = 'price'; #e: EMA[]; #last?: number;
  constructor(n: number) { this.#e = [new EMA(n), new EMA(n), new EMA(n)]; }
  add(x: number) {
    let v: number | null = x;
    for (const e of this.#e) { v = e.add(v); if (v === null || !e.isStable) return null; }
    const before = this.#last; this.#last = v;
    return before ? (100 * (v - before)) / before : null;
  }
}
export default signalPlugin({
  id: 'ts-trix', name: 'TRIX', group: 'Momentum', pane: 'sub',
  about: 'The rate of change of a triple-smoothed average. Above zero = rising.',
  nums: [['n', 'Length', 15, 2, 500]],
  make: (p) => new Trix(p.n), guides: [0],
});
