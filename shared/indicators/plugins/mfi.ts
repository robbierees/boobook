import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Money flow index: an RSI that also weighs volume. On index CFDs that is TICK volume.
export default lineIndicator({ id: 'mfi', name: 'MFI (money flow index, tick volume)', pane: 'sub', guides: [20, 80], params: [num('period', 'Length', 14, 2, 200), col('color', 'Colour', '#a5d6a7')],
  lines: (c, p) => { const n = int(p.period, 14, 2, 200); return [{ name: `MFI ${n} (tick vol)`, color: String(p.color), values: x.mfi(c, n) }]; } });
