import { WAD } from 'trading-signals';
import { signalPlugin } from '../signals';

// Williams accumulation/distribution, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-williams-ad', name: 'Williams accumulation/distribution', group: 'Momentum', pane: 'sub',
  about: 'A running total of how far each close moved from the candle\'s true low (on up closes) or true high (on down closes). It uses no volume. If price makes a new high and this line does not, the move is weak.',
  make: () => new WAD(),
});
