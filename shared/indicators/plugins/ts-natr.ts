import { NATR } from 'trading-signals';
import { signalPlugin } from '../signals';

// ATR in percent (NATR), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-natr', name: 'ATR in percent (NATR)', group: 'Volatility', pane: 'sub',
  about: 'The average true range as a percentage of price, so markets can be compared.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new NATR(p.n),
});
