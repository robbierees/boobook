import { EMA, SMI } from 'trading-signals';
import { signalPlugin, withSignal } from '../signals';

// Stochastic momentum (SMI), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-smi', name: 'Stochastic momentum (SMI)', group: 'Momentum', pane: 'sub',
  about: 'Where the close sits against the middle of the recent range, with a signal line.',
  nums: [['sig', 'Signal length', 3, 2, 200]], titles: { line: 'line', signal: 'signal' },
  make: (p) => withSignal(new SMI(), new EMA(p.sig)), guides: [-40, 40],
});
