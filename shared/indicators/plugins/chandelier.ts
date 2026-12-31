import { num, col, int, lineIndicator } from '../make';
import { chandelier } from '../extra';

// Chandelier exit, both lines as TradingView draws them: a multiple of ATR below the highest high (the stop for a long) and above the lowest low (for a short).
export default lineIndicator({
  id: 'chandelier', name: 'Chandelier exit', pane: 'main',
  params: [num('period', 'Length', 22, 2, 200), num('mult', 'Distance (× ATR)', 3, 0.5, 10), col('upColor', 'Long stop colour', '#3ee08f'), col('downColor', 'Short stop colour', '#ff6b81')],
  lines: (c, p) => { const v = chandelier(c, int(p.period, 22, 2, 200), Number(p.mult) || 3); return [{ name: 'Chandelier long stop', color: String(p.upColor), values: v.long }, { name: 'Chandelier short stop', color: String(p.downColor), values: v.short }]; },
});
