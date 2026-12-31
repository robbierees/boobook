import { num, col, int, lineIndicator } from '../make';
import { cciOf, closes } from '../standard';

// Two CCI lines of the close, one slow and one quick. Our own code.
export default lineIndicator({
  id: 'woodies-cci', name: 'Woodies CCI', pane: 'sub', guides: [-100, 0, 100],
  params: [num('n', 'CCI length', 14, 2, 200), num('turbo', 'Turbo length', 6, 2, 100), col('color', 'CCI colour', '#4fc3f7'), col('fast', 'Turbo colour', '#80e8a6')],
  lines: (c, p) => { const v = closes(c); return [{ name: 'Woodies CCI', color: String(p.color), values: cciOf(v, int(p.n, 14, 2)) }, { name: 'Turbo CCI', color: String(p.fast), values: cciOf(v, int(p.turbo, 6, 2)) }]; },
});
