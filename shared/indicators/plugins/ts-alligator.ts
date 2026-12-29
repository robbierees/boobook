import { Alligator } from 'trading-signals';
import { signalPlugin } from '../signals';

// Alligator, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-alligator', name: 'Alligator', group: 'Trend', pane: 'main',
  about: 'Three averages (jaw, teeth, lips). Spread apart = trending. Tangled = resting.',
  nums: [],
  make: (p) => new Alligator(),
});
