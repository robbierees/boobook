import { BOP } from 'trading-signals';
import { signalPlugin } from '../signals';

// Balance of power, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-bop', name: 'Balance of power', group: 'Momentum', pane: 'sub',
  about: 'Who won each candle: +1 all buyers, -1 all sellers.',
  nums: [],
  make: (p) => new BOP(), guides: [0],
});
