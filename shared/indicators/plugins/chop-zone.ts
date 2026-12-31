import { num, col, int, lineIndicator } from '../make';
import { chopZone } from '../standard';

// The angle of the 34 EMA, scaled by the range of the last 30 candles. Our own code.
export default lineIndicator({
  id: 'chop-zone', name: 'Chop zone', pane: 'sub', guides: [-5, 0, 5],
  params: [col('color', 'Colour', '#4fc3f7')],
  lines: (c, p) => { return [{ name: 'Chop zone angle', color: String(p.color), values: chopZone(c) }]; },
});
