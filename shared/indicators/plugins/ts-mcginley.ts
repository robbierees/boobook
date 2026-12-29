import { McGinleyDynamic } from 'trading-signals';
import { signalPlugin } from '../signals';

// McGinley dynamic, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-mcginley', name: 'McGinley dynamic', group: 'Trend', pane: 'main',
  about: 'A moving average that speeds up when price falls away from it and slows when price runs ahead, so it hugs price with fewer whipsaws than an EMA.',
  nums: [['n', 'Length', 14, 2, 400]],
  make: (p) => new McGinleyDynamic(p.n),
});
