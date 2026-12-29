import { CoppockCurve } from 'trading-signals';
import { signalPlugin } from '../signals';

// Coppock curve, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-coppock', name: 'Coppock curve', group: 'Momentum', pane: 'sub',
  about: 'A slow momentum line. Turning up from below zero is the classic long-term buy sign.',
  nums: [],
  make: (p) => new CoppockCurve(), guides: [0],
});
