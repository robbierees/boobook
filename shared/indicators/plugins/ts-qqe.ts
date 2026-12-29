import { QQE } from 'trading-signals';
import { signalPlugin } from '../signals';

// QQE, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-qqe', name: 'QQE', group: 'Momentum', pane: 'sub',
  about: 'A smoothed RSI with its own trailing stop line.',
  nums: [['n', 'RSI length', 14, 2, 200], ['s', 'Smoothing', 5, 1, 100]],
  make: (p) => new QQE({ rsiInterval: p.n, smoothInterval: p.s }), guides: [50], titles: { rsiMa: 'RSI', trailingStop: 'stop' },
});
