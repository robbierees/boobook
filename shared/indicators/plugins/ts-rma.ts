import { RMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// Wilder average (RMA), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-rma', name: 'Wilder average (RMA)', group: 'Trend', pane: 'main',
  about: 'The slow average used inside RSI and ATR.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new RMA(p.n),
});
