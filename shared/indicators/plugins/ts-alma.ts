import { ALMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// Arnaud Legoux average (ALMA), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-alma', name: 'Arnaud Legoux average (ALMA)', group: 'Trend', pane: 'main',
  about: 'A smooth average with very little lag.',
  nums: [['n', 'Length', 9, 2, 500]],
  make: (p) => new ALMA(p.n),
});
