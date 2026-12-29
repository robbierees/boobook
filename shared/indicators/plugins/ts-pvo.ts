import { PVO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Percentage volume oscillator, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-pvo', name: 'Percentage volume oscillator', group: 'Volume', pane: 'sub',
  about: 'Fast volume average against slow, in percent. Above zero = volume picking up.',
  nums: [['f', 'Fast', 12, 2, 200], ['s', 'Slow', 26, 3, 400]],
  make: (p) => new PVO({ fastPeriod: p.f, slowPeriod: p.s }), guides: [0],
});
