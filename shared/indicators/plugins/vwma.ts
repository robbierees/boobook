import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Volume-weighted moving average. Index CFDs have no real traded volume, so this is weighted by TICK volume.
export default lineIndicator({ id: 'vwma', name: 'VWMA (tick-volume weighted average)', pane: 'main', params: [num('period', 'Length', 20, 2), col('color', 'Colour', '#f48fb1')],
  lines: (c, p) => { const n = int(p.period, 20, 2); return [{ name: `VWMA ${n} (tick vol)`, color: String(p.color), values: x.vwma(c, n) }]; } });
