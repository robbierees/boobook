import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Accumulation/distribution line: a running total of where each candle closed in its range, weighted by TICK volume.
export default lineIndicator({ id: 'ad-line', name: 'Accumulation/distribution (tick volume)', pane: 'sub', params: [col('color', 'Colour', '#b39ddb')],
  lines: (c, p) => [{ name: 'A/D line (tick vol)', color: String(p.color), values: x.adLine(c) }] });
