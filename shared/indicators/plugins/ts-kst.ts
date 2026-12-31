import { KST, SMA } from 'trading-signals';
import { signalPlugin, withSignal } from '../signals';

// Know sure thing (KST), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-kst', name: 'Know sure thing (KST)', group: 'Momentum', pane: 'sub',
  about: 'Four rates of change blended into one momentum line, with a signal line. A cross of the two shows a turn.',
  nums: [['sig', 'Signal length', 9, 2, 200]], titles: { line: 'line', signal: 'signal' },
  make: (p) => withSignal(new KST(), new SMA(p.sig)), guides: [0],
});
