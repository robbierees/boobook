import type { IndicatorPlugin, LineOut, MarkOut } from '../api';
import { num, col, int } from '../make';
import { toPoints } from '../math';
import { bandBreakout } from '../trend';

// Band breakout: a long-term trend-following rule. A trend starts when a candle closes above a wide band around a long average,
// and it is held until a candle closes below a closer band under the average. Few signals, long holds, small losses cut early.
const plugin: IndicatorPlugin = {
  id: 'band-breakout', name: 'Band breakout (trend start and end)',
  params: [
    num('period', 'Average length', 100, 10, 400), num('enter', 'Entry band (spreads from the average)', 3, 0.5, 6), num('exit', 'Exit band (spreads from the average)', 1, 0, 6),
    { key: 'shorts', label: 'Also mark down-trends', type: 'boolean', default: false },
    col('enterColor', 'Entry band colour', '#3ee08f'), col('exitColor', 'Exit band colour', '#ff6b81'), col('midColor', 'Average colour', '#ffffff'),
  ],
  compute: ({ candles, params }) => {
    const len = int(params.period, 100, 10, 400), shorts = params.shorts === true;
    const b = bandBreakout(candles, len, Number(params.enter) || 3, Number.isFinite(Number(params.exit)) ? Number(params.exit) : 1, shorts);
    const lines: LineOut[] = [
      { name: `Breakout entry band ${len}`, title: 'Entry band', color: String(params.enterColor), pane: 'main', points: toPoints(candles, b.upper) },
      { name: 'Breakout exit band', title: 'Exit band', color: String(params.exitColor), pane: 'main', points: toPoints(candles, b.lower) },
      { name: 'Breakout average', title: 'Average', color: String(params.midColor), pane: 'main', points: toPoints(candles, b.mid), dashed: true },
    ];
    if (shorts) lines.push(
      { name: 'Breakout sell entry band', title: 'Sell entry band', color: String(params.exitColor), pane: 'main', points: toPoints(candles, b.lowerEntry), dashed: true },
      { name: 'Breakout sell exit band', title: 'Sell exit band', color: String(params.enterColor), pane: 'main', points: toPoints(candles, b.upperExit), dashed: true },
    );
    const text = { 'start-up': 'Up-trend starts', 'end-up': 'Up-trend ends', 'start-down': 'Down-trend starts', 'end-down': 'Down-trend ends' } as const;
    const marks: MarkOut[] = b.events.filter((e) => e.i < candles.length - 1).slice(-40).map((e) => {
      const good = e.kind === 'start-up' || e.kind === 'end-down', below = e.kind === 'start-up' || e.kind === 'end-down';
      return { time: candles[e.i].time, price: below ? candles[e.i].low : candles[e.i].high, text: text[e.kind], color: String(good ? params.enterColor : params.exitColor), above: !below };
    });
    return { lines, marks };
  },
};
export default plugin;
