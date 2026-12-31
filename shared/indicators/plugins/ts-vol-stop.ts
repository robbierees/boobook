import { ATR } from 'trading-signals';
import type { Candle } from '../../types';
import { signalPlugin } from '../signals';

// Volatility stop, after Welles Wilder: the stop hangs a set number of average true ranges behind the BEST close of the
// move so far, never steps back, and changes sides when a close crosses it. Our own; only the average range comes from the library.
class VolStop {
  inputShape = 'candle'; #atr: ATR; #m: number; #up = true; #best = NaN; #stop = NaN;
  constructor(n: number, m: number) { this.#atr = new ATR(n); this.#m = m; }
  add(c: Candle) {
    const r = this.#atr.add(c); if (r === null) return null;
    const x = c.close, gap = this.#m * r;
    if (Number.isNaN(this.#stop)) { this.#best = x; return (this.#stop = x - gap); }
    this.#best = this.#up ? Math.max(this.#best, x) : Math.min(this.#best, x);
    this.#stop = this.#up ? Math.max(this.#stop, this.#best - gap) : Math.min(this.#stop, this.#best + gap);
    if (this.#up ? x < this.#stop : x > this.#stop) { this.#up = !this.#up; this.#best = x; this.#stop = this.#up ? x - gap : x + gap; }
    return this.#stop;
  }
}
export default signalPlugin({
  id: 'ts-vol-stop', name: 'Volatility stop', group: 'Trend', pane: 'main',
  about: 'A trailing stop set by how much price normally moves.',
  nums: [['n', 'Length', 20, 2, 500], ['m', 'Multiplier', 2, 0.5, 10]],
  make: (p) => new VolStop(p.n, p.m),
});
