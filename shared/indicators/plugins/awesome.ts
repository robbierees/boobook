import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Awesome oscillator (Bill Williams): a fast average of the candle mid-point minus a slow one. Above zero = momentum is up.
export default lineIndicator({ id: 'awesome', name: 'Awesome oscillator', pane: 'sub', guides: [0], params: [num('fast', 'Fast length', 5, 1, 100), num('slow', 'Slow length', 34, 2, 300), col('color', 'Colour', '#81c784')],
  lines: (c, p) => [{ name: 'Awesome osc', color: String(p.color), values: x.awesome(c, int(p.fast, 5, 1, 100), int(p.slow, 34, 2, 300)) }] });
