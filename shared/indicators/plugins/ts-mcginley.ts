import { signalPlugin } from '../signals';

// McGinley dynamic as TradingView draws it: each candle moves the line by (close - line) / (length x (close / line)^4), started from
// a plain average. (John McGinley's own notes also multiply the length by 0.6, which makes a quicker line.) Our own code.
class McGinley {
  inputShape = 'price'; #first: number[] = []; #v = NaN;
  constructor(private n: number) {}
  add(x: number) {
    if (Number.isFinite(this.#v)) { this.#v += (x - this.#v) / (this.n * (x / this.#v) ** 4); return this.#v; }
    this.#first.push(x); if (this.#first.length < this.n) return null;
    return (this.#v = this.#first.reduce((a, b) => a + b, 0) / this.n);
  }
}
export default signalPlugin({
  id: 'ts-mcginley', name: 'McGinley dynamic', group: 'Trend', pane: 'main',
  about: 'A moving average that speeds up when price falls away from it and slows when price runs ahead, so it hugs price with fewer whipsaws than an EMA.',
  nums: [['n', 'Length', 14, 2, 400]],
  make: (p) => new McGinley(p.n),
});
