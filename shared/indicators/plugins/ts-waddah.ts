import { WaddahAttarExplosion } from 'trading-signals';
import { signalPlugin } from '../signals';

// Waddah Attar explosion, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-waddah', name: 'Waddah Attar explosion', group: 'Momentum', pane: 'sub',
  about: 'Trend strength against an explosion line. Strength above the line = a move with force.',
  nums: [],
  make: (p) => new WaddahAttarExplosion(), titles: { deadZone: 'dead zone' },
});
