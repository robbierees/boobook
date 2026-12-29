import { IBS } from 'trading-signals';
import { signalPlugin } from '../signals';

// Internal bar strength, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-ibs', name: 'Internal bar strength (IBS)', group: 'Momentum', pane: 'sub',
  about: 'Where the close sits inside its own candle, from 0 (closed on the low) to 1 (closed on the high). Under 0.2 is a weak close, over 0.8 a strong one; used for short-term bounces on daily charts.',
  make: () => new IBS(), guides: [0.2, 0.8],
});
