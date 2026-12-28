import { lineIndicator, num, col, int } from '../make';
import * as x from '../extra';
const cl = (c: { close: number }[]) => c.map((k) => k.close);

// Stochastic RSI: where the RSI sits inside its own recent range. Quicker than RSI, and noisier.
export default lineIndicator({ id: 'stoch-rsi', name: 'Stochastic RSI', pane: 'sub', guides: [20, 80], params: [num('rsi', 'RSI length', 14, 2, 200), num('stoch', 'Stochastic length', 14, 2, 200), num('k', '%K smoothing', 3, 1, 50), num('d', '%D smoothing', 3, 1, 50), col('color', '%K colour', '#4fc3f7'), col('dColor', '%D colour', '#ffb74d')],
  lines: (c, p) => { const s = x.stochRsi(cl(c), int(p.rsi, 14, 2, 200), int(p.stoch, 14, 2, 200), int(p.k, 3, 1, 50), int(p.d, 3, 1, 50)); return [{ name: 'Stoch RSI %K', color: String(p.color), values: s.k }, { name: 'Stoch RSI %D', color: String(p.dColor), values: s.d }]; } });
