import { APO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Absolute price oscillator (APO), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-apo', name: 'Absolute price oscillator (APO)', group: 'Momentum', pane: 'sub',
  about: 'The gap between a fast and a slow average.',
  nums: [['f', 'Fast', 12, 2, 200], ['s', 'Slow', 26, 3, 400]],
  make: (p) => new APO({ fastPeriod: p.f, slowPeriod: p.s }), guides: [0],
});
