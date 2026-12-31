import { EMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// TRIX as TradingView shows it: the one-candle change of a triple-smoothed average of the price's logarithm, times 10,000,
// so 1.00 is a hundredth of a per cent a candle. Our own; only the averages come from the library (MIT licence).
class Trix {
  inputShape = 'price'; #e: EMA[]; #last: number | null = null;
  constructor(n: number) { this.#e = [new EMA(n), new EMA(n), new EMA(n)]; }
  add(x: number) {
    if (!(x > 0)) return null; // a price of zero or less has no logarithm
    let v: number | null = Math.log(x);
    for (const e of this.#e) { v = e.add(v); if (v === null || !e.isStable) return null; }
    const before = this.#last; this.#last = v;
    return before === null ? null : 10000 * (v - before);
  }
}
export default signalPlugin({
  id: 'ts-trix', name: 'TRIX', group: 'Momentum', pane: 'sub',
  about: 'The rate of change of a triple-smoothed average. Above zero = rising.',
  nums: [['n', 'Length', 18, 2, 500]],
  make: (p) => new Trix(p.n), guides: [0],
});
