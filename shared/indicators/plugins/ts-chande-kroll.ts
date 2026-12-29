import { ChandeKrollStop } from 'trading-signals';
import { signalPlugin } from '../signals';

// Chande Kroll stop, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-chande-kroll', name: 'Chande Kroll stop', group: 'Trend', pane: 'main',
  about: 'Two stop lines from the average true range. Price above both = up-trend.',
  nums: [['n', 'Length', 10, 2, 500], ['m', 'Multiplier', 1, 0.5, 10], ['s', 'Stop length', 9, 2, 200]],
  make: (p) => new ChandeKrollStop({ interval: p.n, multiplier: p.m, stopInterval: p.s }), titles: { longStop: 'long stop', shortStop: 'short stop' },
});
