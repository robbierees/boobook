import { VIDYA } from 'trading-signals';
import { signalPlugin } from '../signals';

// Variable average (VIDYA), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-vidya', name: 'Variable average (VIDYA)', group: 'Trend', pane: 'main',
  about: 'An average that follows faster when price is moving strongly.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new VIDYA(p.n),
});
