import type { Candle } from '../../types';
import { signalPlugin } from '../signals';

// Random walk index, after Michael Poulos: for every look-back from 2 candles to N, how far price has come from the low
// (or high) that many candles ago, against how far a random walk would have got (average true range × square root of the
// look-back). The biggest answer counts. Our own code.
class Rwi {
  inputShape = 'candle'; #k: Candle[] = []; #tr: number[] = []; #n: number;
  constructor(n: number) { this.#n = Math.round(n); }
  add(c: Candle) {
    const k = this.#k, tr = this.#tr, n = this.#n, p = k[k.length - 1];
    tr.push(p ? Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)) : c.high - c.low); if (tr.length > n) tr.shift();
    k.push(c); if (k.length > n + 1) k.shift(); if (k.length <= n) return null;
    let high = 0, low = 0, sum = tr[n - 1];
    for (let b = 2; b <= n; b++) {
      sum += tr[n - b]; const usual = (sum / b) * Math.sqrt(b), then = k[n - b]; if (!(usual > 0)) continue;
      high = Math.max(high, (c.high - then.low) / usual); low = Math.max(low, (then.high - c.low) / usual);
    }
    return { high, low };
  }
}
export default signalPlugin({
  id: 'ts-rwi', name: 'Random walk index', group: 'Trend', pane: 'sub',
  about: 'Is the move more than chance? Above 1 = a real trend.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new Rwi(p.n), guides: [1],
});
