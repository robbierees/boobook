import { GatorOscillator } from 'trading-signals';
import { signalPlugin } from '../signals';

// Gator oscillator, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-gator', name: 'Gator oscillator', group: 'Trend', pane: 'sub',
  about: 'How far apart the Alligator lines are. Growing = trend awake.',
  nums: [],
  make: (p) => new GatorOscillator(), guides: [0],
});
