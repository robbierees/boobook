import { KST } from 'trading-signals';
import { signalPlugin } from '../signals';

// Know sure thing (KST), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-kst', name: 'Know sure thing (KST)', group: 'Momentum', pane: 'sub',
  about: 'Four rates of change blended into one momentum line.',
  nums: [],
  make: (p) => new KST(), guides: [0],
});
