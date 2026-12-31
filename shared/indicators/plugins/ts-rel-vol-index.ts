import { EMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// Relative volatility index (Donald Dorsey) as TradingView draws it: the spread of closes counted to one side when price rises and to the
// other when it does not, each smoothed with an exponential average (Dorsey used Wilder's slower one). Only the averages are the library's (MIT licence).
class RelVol {
  inputShape = 'price'; #c: number[] = []; #u: EMA; #d: EMA;
  constructor(n: number, private sd: number) { this.#u = new EMA(n); this.#d = new EMA(n); }
  add(x: number) {
    const before = this.#c.at(-1); this.#c.push(x); if (this.#c.length > this.sd) this.#c.shift();
    if (this.#c.length < this.sd || before === undefined) return null;
    const m = this.#c.reduce((a, b) => a + b, 0) / this.sd, s = Math.sqrt(this.#c.reduce((a, b) => a + (b - m) ** 2, 0) / this.sd);
    const u = this.#u.add(x > before ? s : 0), d = this.#d.add(x > before ? 0 : s);
    if (u === null || d === null || !this.#u.isStable || !this.#d.isStable) return null;
    return u + d > 0 ? (100 * u) / (u + d) : 50;
  }
}
export default signalPlugin({
  id: 'ts-rel-vol-index', name: 'Relative volatility index', group: 'Volatility', pane: 'sub',
  about: 'An RSI of volatility: it compares the spread of prices on up closes with the spread on down closes, 0 to 100. Over 60 says the volatility is on the upside; used to confirm other signals.',
  nums: [['n', 'Smoothing length', 14, 2, 400], ['sd', 'Spread length', 10, 2, 200]],
  make: (p) => new RelVol(p.n, p.sd), guides: [40, 60],
});
