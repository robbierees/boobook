import { lineIndicator, num, col, int } from '../make';
import { awesome } from '../extra';
import { sma } from '../math';

// Accelerator oscillator (Bill Williams): the awesome oscillator minus its own short average.
// Written here, not taken from the library: the library leaves a hole in the line whenever the awesome
// oscillator is exactly zero (a dead-flat stretch), which then skews the candles after it.
const plugin = lineIndicator({
  id: 'accelerator', name: 'Accelerator oscillator', pane: 'sub', guides: [0],
  params: [num('fast', 'Fast length', 5, 1, 100), num('slow', 'Slow length', 34, 2, 400), num('signal', 'Average length', 5, 1, 100), col('color', 'Colour', '#4fc3f7')],
  lines: (c, p) => {
    const ao = awesome(c, int(p.fast, 5, 1, 100), int(p.slow, 34, 2, 400)), n = int(p.signal, 5, 1, 100), first = ao.findIndex((v) => Number.isFinite(v));
    const avg = first < 0 ? [] : sma(ao.slice(first), n); // the average starts where the awesome oscillator starts
    return [{ name: 'Accelerator', color: String(p.color), values: ao.map((v, i) => (first >= 0 && i >= first ? v - avg[i - first] : NaN)) }];
  },
});
plugin.group = 'Momentum';
plugin.about = 'The awesome oscillator minus its own 5-candle average. It turns before the awesome oscillator does: above zero and rising means momentum is speeding up.';
export default plugin;
