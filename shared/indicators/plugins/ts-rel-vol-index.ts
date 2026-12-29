import { RelativeVolatilityIndex } from 'trading-signals';
import { signalPlugin } from '../signals';

// Relative volatility index (Donald Dorsey), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-rel-vol-index', name: 'Relative volatility index', group: 'Volatility', pane: 'sub',
  about: 'An RSI of volatility: it compares the spread of prices on up closes with the spread on down closes, 0 to 100. Over 60 says the volatility is on the upside; used to confirm other signals.',
  nums: [['n', 'Smoothing length', 14, 2, 400], ['sd', 'Spread length', 10, 2, 200]],
  make: (p) => new RelativeVolatilityIndex({ interval: p.n, stddevInterval: p.sd }), guides: [40, 60],
});
