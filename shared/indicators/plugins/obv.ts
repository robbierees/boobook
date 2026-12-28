import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// On-balance volume. Index CFDs have no real traded volume, so this adds up TICK volume (the number of price updates).
export default lineIndicator({ id: 'obv', name: 'OBV (on-balance tick volume)', pane: 'sub', params: [col('color', 'Colour', '#80cbc4')],
  lines: (c, p) => [{ name: 'OBV (tick vol)', color: String(p.color), values: x.obv(c) }] });
