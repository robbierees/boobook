import { DeMarker } from 'trading-signals';
import { signalPlugin } from '../signals';

// DeMarker, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-demarker', name: 'DeMarker', group: 'Momentum', pane: 'sub',
  about: 'Buying against selling pressure, 0 to 1. Above 0.7 stretched up, below 0.3 stretched down.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new DeMarker({ interval: p.n }), guides: [0.3, 0.7],
});
