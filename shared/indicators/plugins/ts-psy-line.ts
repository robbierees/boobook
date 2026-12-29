import { PSL } from 'trading-signals';
import { signalPlugin } from '../signals';

// Psychological line, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-psy-line', name: 'Psychological line', group: 'Momentum', pane: 'sub',
  about: 'The per cent of the last N candles that closed higher than the one before. Over 75 is a crowd that has bought for too long; under 25 one that has sold for too long.',
  nums: [['n', 'Length', 12, 2, 400]],
  make: (p) => new PSL({ interval: p.n }), guides: [25, 75],
});
