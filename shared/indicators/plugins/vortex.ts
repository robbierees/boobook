import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Vortex indicator: VI+ above VI- means up-moves are winning; a cross marks a possible trend change.
export default lineIndicator({ id: 'vortex', name: 'Vortex', pane: 'sub', guides: [1], params: [num('period', 'Length', 14, 2, 200), col('plus', 'VI+ colour', '#3ee08f'), col('minus', 'VI- colour', '#ff6b81')],
  lines: (c, p) => { const n = int(p.period, 14, 2, 200), v = x.vortex(c, n); return [{ name: `VI+ ${n}`, color: String(p.plus), values: v.plus }, { name: 'VI-', color: String(p.minus), values: v.minus }]; } });
