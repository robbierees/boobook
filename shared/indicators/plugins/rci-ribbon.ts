import { num, col, int, lineIndicator } from '../make';
import { rci, closes } from '../standard';

// Three rank correlation lines together. Our own code.
export default lineIndicator({
  id: 'rci-ribbon', name: 'RCI ribbon', pane: 'sub', guides: [-80, 0, 80],
  params: [num('a', 'Short', 10, 2, 100), num('b', 'Middle', 30, 2, 150), num('c', 'Long', 50, 2, 200), col('ca', 'Short colour', '#ff8a80'), col('cb', 'Middle colour', '#4fc3f7'), col('cc', 'Long colour', '#80e8a6')],
  lines: (c, p) => { const v = closes(c); return [{ name: 'RCI short', color: String(p.ca), values: rci(v, int(p.a, 10, 2, 100)) }, { name: 'RCI middle', color: String(p.cb), values: rci(v, int(p.b, 30, 2, 150)) }, { name: 'RCI long', color: String(p.cc), values: rci(v, int(p.c, 50, 2, 200)) }]; },
});
