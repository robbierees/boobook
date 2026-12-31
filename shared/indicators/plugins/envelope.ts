import { num, col, int, lineIndicator } from '../make';
import { sma, ema, closes } from '../standard';

// An average with a line a set per cent above and below it. Our own code.
export default lineIndicator({
  id: 'envelope', name: 'Envelope', pane: 'main',
  params: [num('n', 'Length', 20, 1, 400), num('pct', 'Distance in %', 10, 0.01, 50), { key: 'kind', label: 'Average', type: 'select', default: 'simple', options: ['simple', 'exponential'] }, col('color', 'Middle colour', '#ffffff'), col('band', 'Band colour', '#4fc3f7')],
  lines: (c, p) => { const m = (p.kind === 'exponential' ? ema : sma)(closes(c), int(p.n, 20)), k = (Number(p.pct) || 10) / 100;
    return [{ name: 'Envelope middle', color: String(p.color), values: m }, { name: 'Envelope top', color: String(p.band), values: m.map((x) => x * (1 + k)) }, { name: 'Envelope bottom', color: String(p.band), values: m.map((x) => x * (1 - k)) }]; },
});
