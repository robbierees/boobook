import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Choppiness index: above 61.8 = going sideways, below 38.2 = trending. It says nothing about direction.
export default lineIndicator({ id: 'choppiness', name: 'Choppiness index', pane: 'sub', guides: [38.2, 61.8], params: [num('period', 'Length', 14, 2, 200), col('color', 'Colour', '#ffe082')],
  lines: (c, p) => { const n = int(p.period, 14, 2, 200); return [{ name: `Choppiness ${n}`, color: String(p.color), values: x.choppiness(c, n) }]; } });
