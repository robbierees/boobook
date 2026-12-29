import { PPO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Percentage price oscillator (PPO), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-ppo', name: 'Percentage price oscillator (PPO)', group: 'Momentum', pane: 'sub',
  about: 'MACD as a percentage, so markets can be compared.',
  nums: [['f', 'Fast', 12, 2, 200], ['s', 'Slow', 26, 3, 400]],
  make: (p) => new PPO({ fastPeriod: p.f, slowPeriod: p.s }), guides: [0],
});
