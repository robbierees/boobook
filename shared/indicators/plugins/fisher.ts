import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Fisher transform (Ehlers): makes turning points sharp. A cross of the two lines marks a possible turn.
export default lineIndicator({ id: 'fisher', name: 'Fisher transform', pane: 'sub', guides: [0], params: [num('period', 'Length', 9, 2, 200), col('color', 'Colour', '#4fc3f7'), col('trigger', 'Trigger colour', '#ffb74d')],
  lines: (c, p) => { const f = x.fisher(c, int(p.period, 9, 2, 200)); return [{ name: 'Fisher', color: String(p.color), values: f.fisher }, { name: 'Fisher trigger', color: String(p.trigger), values: f.trigger }]; } });
