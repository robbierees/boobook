import { MAMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// MESA adaptive average (MAMA), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-mama', name: 'MESA adaptive average (MAMA)', group: 'Trend', pane: 'main',
  about: 'Two adaptive lines; the fast one crossing the slow one marks a trend change.',
  nums: [],
  make: (p) => new MAMA(), titles: { mama: 'fast', fama: 'slow' },
});
