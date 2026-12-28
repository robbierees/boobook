import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Connors RSI: a short RSI, the RSI of the up/down streak and the rank of today's change, averaged. Under 10 or over 90 is stretched.
export default lineIndicator({ id: 'connors-rsi', name: 'Connors RSI', pane: 'sub', guides: [10, 90], params: [num('rsi', 'RSI length', 3, 2, 50), num('streak', 'Streak length', 2, 2, 50), num('rank', 'Rank length', 100, 5, 300), col('color', 'Colour', '#ce93d8')],
  lines: (c, p) => [{ name: 'Connors RSI', color: String(p.color), values: x.connorsRsi(cl(c), int(p.rsi, 3, 2, 50), int(p.streak, 2, 2, 50), int(p.rank, 100, 5, 300)) }] });
