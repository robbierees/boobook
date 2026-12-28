import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Kaufman's adaptive moving average: hugs price in a trend and goes flat in chop.
export default lineIndicator({ id: 'kama', name: 'KAMA (adaptive moving average)', pane: 'main', params: [num('period', 'Length', 10, 2), num('fast', 'Fastest', 2, 1, 50), num('slow', 'Slowest', 30, 2, 200), col('color', 'Colour', '#ffcc80')],
  lines: (c, p) => { const n = int(p.period, 10, 2); return [{ name: `KAMA ${n}`, color: String(p.color), values: x.kama(cl(c), n, int(p.fast, 2, 1, 50), int(p.slow, 30, 2, 200)) }]; } });
