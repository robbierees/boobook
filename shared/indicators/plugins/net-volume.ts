import { num, col, int, lineIndicator } from '../make';
import { netVolume } from '../standard';

// The candle’s volume, counted up on a rise and down on a fall. Our own code.
export default lineIndicator({
  id: 'net-volume', name: 'Net volume (tick volume)', pane: 'sub', guides: [0],
  params: [col('color', 'Colour', '#4fc3f7')],
  lines: (c, p) => { return [{ name: 'Net volume (tick)', color: String(p.color), values: netVolume(c) }]; },
});
