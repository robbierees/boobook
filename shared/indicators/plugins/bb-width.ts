import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Bollinger band width, as a percentage of price. Low = the market is quiet and coiled; high = it is stretched.
export default lineIndicator({ id: 'bb-width', name: 'Bollinger band width', pane: 'sub', params: [num('period', 'Length', 20, 2, 300), num('mult', 'Width (standard deviations)', 2, 0.5, 5), col('color', 'Colour', '#90caf9')],
  lines: (c, p) => { const n = int(p.period, 20, 2, 300); return [{ name: `BB width % ${n}`, color: String(p.color), values: x.bbWidth(cl(c), n, Number(p.mult) || 2) }]; } });
