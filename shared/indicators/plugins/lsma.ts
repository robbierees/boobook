import { num, col, int, lineIndicator } from '../make';
import { linreg, closes } from '../standard';

// Where the best straight line through the last N closes ends. Our own code.
export default lineIndicator({
  id: 'lsma', name: 'Least squares average (LSMA)', pane: 'main',
  params: [num('n', 'Length', 25, 2, 400), col('color', 'Colour', '#4fc3f7')],
  lines: (c, p) => { return [{ name: 'LSMA', color: String(p.color), values: linreg(closes(c), int(p.n, 25, 2)).value }]; },
});
