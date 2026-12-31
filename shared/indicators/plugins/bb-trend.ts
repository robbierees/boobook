import { num, col, int, lineIndicator } from '../make';
import { bbTrend, closes } from '../standard';

// John Bollinger’s trend reading: the gap between a short and a long set of bands, below against above. Our own code.
export default lineIndicator({
  id: 'bb-trend', name: 'BBTrend (Bollinger band trend)', pane: 'sub', guides: [0],
  params: [num('a', 'Short length', 20, 2, 400), num('b', 'Long length', 50, 3, 400), num('mult', 'Band width', 2, 0.1, 10), col('color', 'Colour', '#4fc3f7')],
  lines: (c, p) => { return [{ name: 'BBTrend', color: String(p.color), values: bbTrend(closes(c), int(p.a, 20, 2), int(p.b, 50, 3), Number(p.mult) || 2) }]; },
});
