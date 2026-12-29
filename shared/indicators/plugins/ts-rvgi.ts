import { RelativeVigorIndex } from 'trading-signals';
import { signalPlugin } from '../signals';

// Relative vigor (RVGI), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-rvgi', name: 'Relative vigor (RVGI)', group: 'Momentum', pane: 'sub',
  about: 'Compares closes with opens. Rising = buyers closing candles strongly.',
  nums: [['n', 'Length', 10, 2, 500]],
  make: (p) => new RelativeVigorIndex(p.n), guides: [0], titles: { rvgi: 'RVGI' },
});
