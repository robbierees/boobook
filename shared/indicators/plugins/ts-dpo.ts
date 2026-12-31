import { signalPlugin } from '../signals';

// Detrended price as TradingView draws it: the close less the plain average as it stood half a length (and one) ago. Our own code.
class Dpo {
  inputShape = 'price'; #c: number[] = []; #back: number;
  constructor(private n: number) { this.#back = Math.floor(n / 2) + 1; }
  add(x: number) {
    this.#c.push(x); if (this.#c.length > this.n + this.#back) this.#c.shift();
    if (this.#c.length < this.n + this.#back) return null;
    return x - this.#c.slice(0, this.n).reduce((a, b) => a + b, 0) / this.n;
  }
}
export default signalPlugin({
  id: 'ts-dpo', name: 'Detrended price (DPO)', group: 'Momentum', pane: 'sub',
  about: 'Price with the trend removed, to show the cycles.',
  nums: [['n', 'Length', 21, 2, 500]],
  make: (p) => new Dpo(p.n), guides: [0],
});
