import { ElderRay } from 'trading-signals';
import { signalPlugin } from '../signals';

// Elder ray, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-elder-ray', name: 'Elder ray', group: 'Momentum', pane: 'sub',
  about: 'Bull power and bear power: how far highs and lows sit from the average.',
  nums: [['n', 'Length', 13, 2, 500]],
  make: (p) => new ElderRay(p.n), guides: [0], titles: { bullPower: 'bull power', bearPower: 'bear power' },
});
