import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Aroon: how recently the highest high and lowest low happened. Up above down = an up-trend.
export default lineIndicator({ id: 'aroon', name: 'Aroon', pane: 'sub', guides: [30, 70], params: [num('period', 'Length', 25, 2, 200), col('up', 'Up colour', '#3ee08f'), col('down', 'Down colour', '#ff6b81')],
  lines: (c, p) => { const n = int(p.period, 25, 2, 200), a = x.aroon(c, n); return [{ name: `Aroon up ${n}`, color: String(p.up), values: a.up }, { name: 'Aroon down', color: String(p.down), values: a.down }]; } });
