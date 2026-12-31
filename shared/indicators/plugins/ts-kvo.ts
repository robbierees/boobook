import { EMA } from 'trading-signals';
import type { Candle } from '../../types';
import { signalPlugin } from '../signals';

// Klinger oscillator as TradingView draws it: volume counted up when the middle price rises (or holds) and down when it falls, a quick
// average of that less a slow one, and a 13-candle signal line. Our own; only the averages come from the library (MIT licence).
class Klinger {
  inputShape = 'candle'; #f: EMA; #s: EMA; #g = new EMA(13); #last = NaN;
  constructor(f: number, s: number) { this.#f = new EMA(f); this.#s = new EMA(s); }
  add(c: Candle) {
    const m = (c.high + c.low + c.close) / 3, before = this.#last; this.#last = m; if (Number.isNaN(before)) return null;
    const v = m >= before ? c.volume : -c.volume, a = this.#f.add(v), b = this.#s.add(v);
    if (a === null || b === null || !this.#f.isStable || !this.#s.isStable) return null;
    const line = a - b, signal = this.#g.add(line);
    return signal !== null && this.#g.isStable ? { line, signal } : { line };
  }
}
export default signalPlugin({
  id: 'ts-kvo', name: 'Klinger oscillator', group: 'Volume', pane: 'sub',
  about: 'Volume flowing in against volume flowing out, with its signal line.',
  nums: [['f', 'Fast', 34, 2, 200], ['s', 'Slow', 55, 3, 400]], titles: { line: 'line', signal: 'signal' },
  make: (p) => new Klinger(p.f, p.s), guides: [0],
});
