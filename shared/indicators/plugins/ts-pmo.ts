import { PMO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Price momentum oscillator (PMO), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-pmo', name: 'Price momentum oscillator (PMO)', group: 'Momentum', pane: 'sub',
  about: 'A double-smoothed rate of change with a signal line.',
  nums: [],
  make: (p) => new PMO(), guides: [0], titles: { pmo: 'PMO' },
});
