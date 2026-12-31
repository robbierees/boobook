import { num, col, int, lineIndicator } from '../make';
import { aroonOsc } from '../standard';

// Aroon Up less Aroon Down. Our own code.
export default lineIndicator({
  id: 'aroon-osc', name: 'Aroon oscillator', pane: 'sub', guides: [-50, 0, 50],
  params: [num('n', 'Length', 14, 2, 400), col('color', 'Colour', '#4fc3f7')],
  lines: (c, p) => { return [{ name: 'Aroon oscillator', color: String(p.color), values: aroonOsc(c, int(p.n, 14, 2)) }]; },
});
