import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// True strength index: double-smoothed momentum from -100 to 100, with a signal line.
export default lineIndicator({ id: 'tsi', name: 'TSI (true strength index)', pane: 'sub', guides: [0], params: [num('long', 'Long length', 25, 2, 200), num('short', 'Short length', 13, 2, 100), num('signal', 'Signal length', 7, 1, 100), col('color', 'Colour', '#4fc3f7'), col('signalColor', 'Signal colour', '#ffb74d')],
  lines: (c, p) => { const t = x.tsi(cl(c), int(p.long, 25, 2, 200), int(p.short, 13, 2, 100)); return [{ name: 'TSI', color: String(p.color), values: t }, { name: 'TSI signal', color: String(p.signalColor), values: x.emaFrom(t, int(p.signal, 7, 1, 100)) }]; } });
