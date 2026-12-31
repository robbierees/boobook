import { signalPlugin } from '../signals';

// Ulcer index, as StockCharts publishes it: how far each close sits below the highest close of the N candles up to it,
// in percent, then the root of the average square of those over N candles. Our own code.
class Ulcer {
  inputShape = 'price'; #c: number[] = []; #d: number[] = []; #n: number;
  constructor(n: number) { this.#n = Math.round(n); }
  add(x: number) {
    this.#c.push(x); if (this.#c.length > this.#n) this.#c.shift();
    if (this.#c.length < this.#n) return null;
    const top = Math.max(...this.#c); this.#d.push(top ? (100 * (x - top)) / top : 0); if (this.#d.length > this.#n) this.#d.shift();
    return this.#d.length < this.#n ? null : Math.sqrt(this.#d.reduce((a, b) => a + b * b, 0) / this.#n);
  }
}
export default signalPlugin({
  id: 'ts-ulcer', name: 'Ulcer index', group: 'Volatility', pane: 'sub',
  about: 'How deep and long the recent pullbacks were. Higher = more painful to hold.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new Ulcer(p.n),
});
