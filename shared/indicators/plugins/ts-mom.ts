import { MOM } from 'trading-signals';
import { signalPlugin } from '../signals';

// Momentum (MOM), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-mom', name: 'Momentum (MOM)', group: 'Momentum', pane: 'sub',
  about: 'The close now minus the close N candles ago.',
  nums: [['n', 'Length', 10, 1, 500]],
  make: (p) => new MOM(p.n), guides: [0],
});
