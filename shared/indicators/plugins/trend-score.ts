import { num, col, int, lineIndicator } from '../make';
import { trendScore } from '../trend';

// Trend score, 0 to 100, from five plain yes/no checks (see ../trend.ts). 80 or more = strong up-trend, 20 or less = strong down-trend,
// in between = no clear trend, which is when trend-following rules lose money.
export default lineIndicator({
  id: 'trend-score', name: 'Trend score (0 to 100)', pane: 'sub', guides: [20, 80],
  params: [num('fast', 'Quick average', 50, 5, 200), num('slow', 'Slow average', 200, 10, 400), num('look', 'Look-back (candles)', 100, 10, 400), col('color', 'Colour', '#d4ff3a')],
  lines: (c, p) => [{ name: 'Trend score', color: String(p.color), values: trendScore(c, int(p.fast, 50, 5, 200), int(p.slow, 200, 10, 400), int(p.look, 100, 10, 400)) }],
});
