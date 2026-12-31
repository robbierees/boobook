import { num, col, int, lineIndicator } from '../make';
import { ratings } from '../standard';

// Fifteen averages and eleven oscillators each vote buy, sell or nothing. Our own code.
export default lineIndicator({
  id: 'tech-rating', name: 'Technical rating', pane: 'sub', guides: [-0.5, -0.1, 0.1, 0.5],
  params: [{ key: 'parts', label: 'Also show the two halves', type: 'boolean', default: true }, col('color', 'Rating colour', '#ffffff'), col('avg', 'Averages colour', '#4fc3f7'), col('osc', 'Oscillators colour', '#ffb74d')],
  lines: (c, p) => { const r = ratings(c); return [{ name: 'Technical rating', color: String(p.color), values: r.all }, ...(p.parts === false ? [] : [{ name: 'Averages', color: String(p.avg), values: r.averages }, { name: 'Oscillators', color: String(p.osc), values: r.oscillators }])]; },
});
