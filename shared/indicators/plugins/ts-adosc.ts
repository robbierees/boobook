import { ADOSC } from 'trading-signals';
import { signalPlugin } from '../signals';

// Chaikin oscillator, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-adosc', name: 'Chaikin oscillator', group: 'Volume', pane: 'sub',
  about: 'Momentum of the accumulation and distribution line.',
  nums: [],
  make: (p) => new ADOSC(), guides: [0],
});
