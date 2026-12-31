import { num, col, int, lineIndicator } from '../make';
import { specialK, smaFrom, closes } from '../standard';

// Martin Pring’s sum of short, middle and long momentum. Needs about 725 candles before it starts. The signal is an average of an average, as he sets it. Our own code.
export default lineIndicator({
  id: 'special-k', name: 'Special K (Pring)', pane: 'sub', guides: [0],
  params: [num('sig', 'Signal length', 100, 2, 400), col('color', 'Colour', '#4fc3f7'), col('signal', 'Signal colour', '#ffb74d')],
  lines: (c, p) => { const v = specialK(closes(c)); return [{ name: 'Special K', color: String(p.color), values: v }, { name: 'Special K signal', color: String(p.signal), values: smaFrom(smaFrom(v, int(p.sig, 100, 2)), int(p.sig, 100, 2)) }]; },
});
