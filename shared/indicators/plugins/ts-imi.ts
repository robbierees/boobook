import { IMI } from 'trading-signals';
import { signalPlugin } from '../signals';

// Intraday momentum index (Tushar Chande), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-imi', name: 'Intraday momentum index (IMI)', group: 'Momentum', pane: 'sub',
  about: 'An RSI built from each candle\'s open-to-close move instead of close-to-close, 0 to 100. Over 70 means candles have mostly closed above their opens; under 30 the opposite.',
  nums: [['n', 'Length', 14, 1, 400]],
  make: (p) => new IMI(p.n), guides: [30, 70],
});
