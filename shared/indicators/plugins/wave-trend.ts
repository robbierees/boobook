import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Wave trend oscillator: an overbought/oversold wave with a signal line. Crosses beyond the outer guides are the ones watched.
export default lineIndicator({ id: 'wave-trend', name: 'Wave trend oscillator', pane: 'sub', guides: [-60, 0, 60], params: [num('channel', 'Channel length', 10, 2, 100), num('average', 'Average length', 21, 2, 200), col('color', 'Colour', '#4fc3f7'), col('signalColor', 'Signal colour', '#ffb74d')],
  lines: (c, p) => { const w = x.waveTrend(c, int(p.channel, 10, 2, 100), int(p.average, 21, 2, 200)); return [{ name: 'Wave trend', color: String(p.color), values: w.wt1 }, { name: 'Wave trend signal', color: String(p.signalColor), values: w.wt2 }]; } });
