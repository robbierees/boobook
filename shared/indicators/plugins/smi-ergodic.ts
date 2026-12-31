import { num, col, int, lineIndicator } from '../make';
import { smiErgodic, closes } from '../standard';

// William Blau’s twice-smoothed momentum with a quick signal line. Our own code.
export default lineIndicator({
  id: 'smi-ergodic', name: 'SMI ergodic', pane: 'sub', guides: [0],
  params: [num('long', 'Long length', 20, 1, 200), num('short', 'Short length', 5, 1, 200), num('sig', 'Signal length', 5, 1, 200), { key: 'gap', label: 'Show the gap (oscillator)', type: 'boolean', default: true }, col('color', 'Colour', '#4fc3f7'), col('signal', 'Signal colour', '#ffb74d'), col('gapColor', 'Gap colour', '#ce93d8')],
  lines: (c, p) => { const v = smiErgodic(closes(c), int(p.short, 5), int(p.long, 20), int(p.sig, 5));
    return [{ name: 'SMI ergodic', color: String(p.color), values: v.line }, { name: 'SMI ergodic signal', color: String(p.signal), values: v.signal }, ...(p.gap === false ? [] : [{ name: 'SMI ergodic gap', color: String(p.gapColor), values: v.gap }])]; },
});
