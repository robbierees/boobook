import { num, col, int, lineIndicator } from '../make';
import { trendStrength, closes } from '../standard';

// How closely the last N closes follow a straight line. Our own code.
export default lineIndicator({
  id: 'trend-strength', name: 'Trend strength index', pane: 'sub', guides: [-0.5, 0, 0.5],
  params: [num('n', 'Length', 14, 3, 400), col('color', 'Colour', '#4fc3f7')],
  lines: (c, p) => { return [{ name: 'Trend strength', color: String(p.color), values: trendStrength(closes(c), int(p.n, 14, 3)) }]; },
});
