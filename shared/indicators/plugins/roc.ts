import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Rate of change: the percentage move over the last N candles.
export default lineIndicator({ id: 'roc', name: 'ROC (rate of change)', pane: 'sub', guides: [0], params: [num('period', 'Length', 12, 1, 400), col('color', 'Colour', '#80cbc4')],
  lines: (c, p) => { const n = int(p.period, 12, 1, 400); return [{ name: `ROC ${n}`, color: String(p.color), values: x.roc(cl(c), n) }]; } });
