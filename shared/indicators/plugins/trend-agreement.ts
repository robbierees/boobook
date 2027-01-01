import type { IndicatorPlugin, LineOut } from '../api';
import { col, int, num } from '../make';
import { finished, barEnd } from '../../timeframes';
import type { Candle, Tf } from '../../types';
import { TREND, trendAgree, trendLadder, trendSide } from '../../engine/boobook';

// Trend agreement: one average, coloured only when this chart and the slower charts are on the same side of theirs. Our own design.
const plugin: IndicatorPlugin = {
  id: 'trend-agreement', name: 'Trend agreement', group: 'Trend',
  about: 'One line that turns green when this chart and the slower charts all point up, red when they all point down, and white when they disagree. It tells you whether the timeframes agree now. It does not predict: on past candles, trading each colour change did no better than picking at random.',
  params: [
    num('length', 'Length', TREND.length, 5, 300),
    { key: 'room', label: 'How clearly price must close past the line (candle sizes)', type: 'number', default: TREND.room, min: 0, max: 5 },
    col('upColor', 'All up colour', '#3ee08f'), col('downColor', 'All down colour', '#ff6b81'), col('mixColor', 'No agreement colour', '#ffffff'),
  ],
  needs: (_p, tf) => trendLadder(tf), needsCount: 1000,
  compute: ({ candles, tf, params, other }) => {
    const len = int(params.length, TREND.length, 5, 300), room = Number.isFinite(Number(params.room)) ? Math.max(0, Number(params.room)) : TREND.room;
    const pack = (c: Candle[], t: Tf) => { const s = trendSide(c, len, room); return { line: s.line, sides: s.side.map((side, i) => ({ end: Math.min(barEnd(c[i].time, t), c[i + 1]?.time ?? Infinity), side })) }; };
    const own = pack(candles, tf), agree = trendAgree(own.sides, trendLadder(tf).map((t) => pack(finished(other(t), t, candles), t).sides)), n = candles.length;
    if (n > 1) agree[n - 1] = agree[n - 2]; // the newest candle has not closed, so it keeps the last closed colour
    const look = { '1': ['All up', params.upColor], '-1': ['All down', params.downColor], '0': ['No agreement', params.mixColor] } as Record<string, [string, string]>, lines: LineOut[] = [];
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(own.line[i])) continue; const here = { time: candles[i].time, value: own.line[i] }, last = lines[lines.length - 1];
      if (!last || agree[i] !== agree[i - 1]) { const [title, color] = look[agree[i]]; if (last) last.points.push(here); lines.push({ name: `Trend agreement ${title} from ${here.time}`, title, color: String(color), pane: 'main', points: [here] }); } else last.points.push(here);
    }
    return { lines: lines.slice(-80) };
  },
};
export default plugin;
