import { LaguerreRSI } from 'trading-signals';
import { signalPlugin } from '../signals';

// Laguerre RSI, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-laguerre-rsi', name: 'Laguerre RSI', group: 'Momentum', pane: 'sub',
  about: 'A quick, smooth RSI from 0 to 1. Above 0.8 stretched up, below 0.2 stretched down.',
  nums: [],
  make: (p) => new LaguerreRSI(), guides: [0.2, 0.8],
});
