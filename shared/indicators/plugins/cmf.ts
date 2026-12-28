import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Chaikin money flow: above zero = closes are landing in the top of their candles on volume (buying). TICK volume on index CFDs.
export default lineIndicator({ id: 'cmf', name: 'Chaikin money flow (tick volume)', pane: 'sub', guides: [0], params: [num('period', 'Length', 20, 2, 200), col('color', 'Colour', '#ffab91')],
  lines: (c, p) => { const n = int(p.period, 20, 2, 200); return [{ name: `CMF ${n} (tick vol)`, color: String(p.color), values: x.cmf(c, n) }]; } });
