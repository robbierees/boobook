import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Double exponential moving average: follows price more closely than a plain EMA.
export default lineIndicator({ id: 'dema', name: 'DEMA (double exponential average)', pane: 'main', params: [num('period', 'Length', 21, 2), col('color', 'Colour', '#80deea')],
  lines: (c, p) => { const n = int(p.period, 21, 2); return [{ name: `DEMA ${n}`, color: String(p.color), values: x.dema(cl(c), n) }]; } });
