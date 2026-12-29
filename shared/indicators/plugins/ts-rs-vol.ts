import { RogersSatchellVolatility } from 'trading-signals';
import { signalPlugin } from '../signals';

// Rogers-Satchell volatility, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-rs-vol', name: 'Rogers-Satchell volatility', group: 'Volatility', pane: 'sub',
  about: 'Volatility per candle worked out from the open, high, low and close together, so a steady trend does not inflate it the way it inflates close-to-close measures. 0.01 means about 1% per candle.',
  nums: [['n', 'Length', 14, 1, 400]],
  make: (p) => new RogersSatchellVolatility(p.n),
});
