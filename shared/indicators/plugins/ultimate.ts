import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Ultimate oscillator (Larry Williams): buying pressure over three windows at once, 0 to 100.
export default lineIndicator({ id: 'ultimate', name: 'Ultimate oscillator', pane: 'sub', guides: [30, 70], params: [num('p1', 'Short length', 7, 1, 100), num('p2', 'Middle length', 14, 2, 200), num('p3', 'Long length', 28, 3, 400), col('color', 'Colour', '#ce93d8')],
  lines: (c, p) => { const a = int(p.p1, 7, 1, 100), b = Math.max(a, int(p.p2, 14, 2, 200)), d = Math.max(b, int(p.p3, 28, 3, 400)); return [{ name: 'Ultimate osc', color: String(p.color), values: x.ultimate(c, a, b, d) }]; } });
