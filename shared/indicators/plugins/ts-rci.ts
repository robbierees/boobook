import { RCI } from 'trading-signals';
import { signalPlugin } from '../signals';

// Rank correlation index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-rci', name: 'Rank correlation index (RCI)', group: 'Momentum', pane: 'sub',
  about: 'How closely the order of the last N closes matches a steady rise, from -100 to 100. +100 means every close was higher than the last; beyond 80 either way is stretched. Popular in Japan.',
  nums: [['n', 'Length', 9, 2, 200]],
  make: (p) => new RCI(p.n), guides: [-80, 80],
});
