import { FRAMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// Fractal adaptive average (FRAMA), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-frama', name: 'Fractal adaptive average (FRAMA)', group: 'Trend', pane: 'main',
  about: 'Speeds up in trends and slows down in choppy markets.',
  nums: [['n', 'Length', 16, 4, 500]],
  make: (p) => new FRAMA(p.n),
});
