import { KVO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Klinger oscillator, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-kvo', name: 'Klinger oscillator', group: 'Volume', pane: 'sub',
  about: 'Volume flowing in against volume flowing out.',
  nums: [['f', 'Fast', 34, 2, 200], ['s', 'Slow', 55, 3, 400]],
  make: (p) => new KVO(p.f, p.s), guides: [0],
});
