import { PVT } from 'trading-signals';
import { signalPlugin } from '../signals';

// Price volume trend, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-pvt', name: 'Price volume trend', group: 'Volume', pane: 'sub',
  about: 'A running total of volume scaled by each price change.',
  nums: [],
  make: (p) => new PVT(),
});
