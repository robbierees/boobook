import { MarketFacilitationIndex } from 'trading-signals';
import { signalPlugin } from '../signals';

// Market facilitation index (Bill Williams), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-market-fi', name: 'Market facilitation index (tick volume)', group: 'Volume', pane: 'sub',
  about: 'The candle\'s range divided by its tick volume: how far price moved for each unit of activity. Rising with rising volume means a move with real interest behind it.',
  make: () => new MarketFacilitationIndex(),
});
