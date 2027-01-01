import type { IndicatorPlugin } from '../api';
import { col, int, num } from '../make';
import { BREAKS, breakReads, type BreakEnd } from '../../engine/boobook';

// Breaks and retests: what price did after closing through each recent high and low. Our own design. Only finished candles are read.
const plugin: IndicatorPlugin = {
  id: 'breaks-retests', name: 'Breaks and retests', group: 'Structure',
  about: 'Marks each standing high or low that price closed through, and says what happened next. Came back: it closed back inside, which is common and does not mean the move is over. Retest held: it came back to the line and closed away again. Kept going: no retest in the next 16 candles. Until one of those happens the line is white. It shows what price did and does not predict.',
  params: [num('strength', 'Candles each side of a high or low', BREAKS.strength, 2, 30), { key: 'wait', label: 'Candles to wait for the answer', type: 'number', default: BREAKS.wait, min: 4, max: 60 }, num('show', 'How many to show', 6, 1, 20),
    col('back', 'Came back', '#ffb224'), col('held', 'Retest held', '#b794ff'), col('going', 'Kept going', '#4d84ff'), col('open', 'Just broke', '#ffffff')],
  compute: ({ candles, params }) => {
    const all = breakReads(candles.slice(0, -1), { ...BREAKS, strength: int(params.strength, BREAKS.strength, 2, 30), wait: int(params.wait, BREAKS.wait, 4, 60) }), colour: Record<BreakEnd, string> = { 'Came back': String(params.back), 'Retest held': String(params.held), 'Kept going': String(params.going) };
    const done = all.filter((b) => b.end).slice(-int(params.show, 6, 1, 20)), now = all.filter((b) => !b.end);
    return { segments: done.map((b) => ({ from: { time: b.from, price: b.price }, to: { time: b.to!, price: b.price }, color: colour[b.end!], label: b.end!, noDots: true, width: 2, alone: true, under: !b.high })), levels: now.map((b) => ({ price: b.price, from: b.from, label: b.high ? 'Just broke above' : 'Just broke below', color: String(params.open), solid: true })) };
  },
};
export default plugin;
