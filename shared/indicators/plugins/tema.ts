import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Triple exponential moving average: the quickest of the smoothed averages.
export default lineIndicator({ id: 'tema', name: 'TEMA (triple exponential average)', pane: 'main', params: [num('period', 'Length', 21, 2), col('color', 'Colour', '#a5d6a7')],
  lines: (c, p) => { const n = int(p.period, 21, 2); return [{ name: `TEMA ${n}`, color: String(p.color), values: x.tema(cl(c), n) }]; } });
