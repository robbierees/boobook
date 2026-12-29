import { ADXR } from 'trading-signals';
import { signalPlugin } from '../signals';

// ADX rating (ADXR), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-adxr', name: 'ADX rating (ADXR)', group: 'Trend', pane: 'sub',
  about: 'A smoother ADX. Above 25 = a trend worth following.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new ADXR(p.n), guides: [25],
});
