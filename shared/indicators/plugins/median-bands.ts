import { num, col, int, lineIndicator } from '../make';
import { median, atr, emaFrom } from '../standard';

// The middle value of the last N mid prices, which ignores a single spike. Our own code.
export default lineIndicator({
  id: 'median-bands', name: 'Median with ATR bands', pane: 'main',
  params: [num('n', 'Length', 3, 1, 200), num('a', 'ATR length', 14, 2, 200), num('mult', 'ATR distance', 2, 0.1, 10), col('color', 'Median colour', '#ffffff'), col('avg', 'Average colour', '#ffb74d'), col('band', 'Band colour', '#4fc3f7')],
  lines: (c, p) => { const n = int(p.n, 3), m = median(c, n), a = atr(c, int(p.a, 14, 2)), k = Number(p.mult) || 2;
    return [{ name: 'Median', color: String(p.color), values: m }, { name: 'Median average', color: String(p.avg), values: emaFrom(m, n) }, { name: 'Median top', color: String(p.band), values: m.map((x, i) => x + k * a[i]) }, { name: 'Median bottom', color: String(p.band), values: m.map((x, i) => x - k * a[i]) }]; },
});
