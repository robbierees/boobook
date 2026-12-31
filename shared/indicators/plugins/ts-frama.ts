import type { Candle } from '../../types';
import { signalPlugin } from '../signals';

// Fractal adaptive average, John Ehlers' own steps: the highs and lows of the older half, the newer half and the whole
// stretch say how "rough" price is, and that sets how fast the average follows the middle of each candle. Our own code.
class Frama {
  inputShape = 'candle'; #k: Candle[] = []; #n: number; #v?: number;
  constructor(n: number) { this.#n = 2 * Math.ceil(n / 2); } // the length has to be even
  add(c: Candle) {
    const k = this.#k, n = this.#n, h = n / 2, mid = (c.high + c.low) / 2;
    k.push(c); if (k.length > n) k.shift(); if (k.length < n) return null;
    if (this.#v === undefined) return (this.#v = mid);
    const range = (a: Candle[]) => Math.max(...a.map((x) => x.high)) - Math.min(...a.map((x) => x.low));
    const n1 = range(k.slice(h)) / h, n2 = range(k.slice(0, h)) / h, n3 = range(k) / n;
    const rough = n1 > 0 && n2 > 0 && n3 > 0 ? Math.log((n1 + n2) / n3) / Math.LN2 : 1;
    const a = Math.min(1, Math.max(0.01, Math.exp(-4.6 * (rough - 1))));
    return (this.#v += a * (mid - this.#v));
  }
}
export default signalPlugin({
  id: 'ts-frama', name: 'Fractal adaptive average (FRAMA)', group: 'Trend', pane: 'main',
  about: 'Speeds up in trends and slows down in choppy markets.',
  nums: [['n', 'Length', 16, 4, 500]],
  make: (p) => new Frama(p.n),
});
