import type { BoxOut, IndicatorPlugin, LevelOut, LineOut, SegmentOut } from '../api';
import { sessionsBetween } from '../../sessions';
import { runZone, zoneSessionFor } from '../../zone';

// Daytrader Zone: the usual zone around the cash-session open, the daily trend, and the trades the
// rules would have taken. Built for GER40, US500 and NAS100. Works on 1, 5 and 15 minute charts
// (the rules always run on 15-minute candles). It draws the rules. It places no orders.
const AUTO = 'Auto (from the market)', US = 'US index: 09:30-16:00 New York', GER = 'GER40: 09:00-17:30 Frankfurt';
const UP = '#2bb5a3', DOWN = '#f0605a';

const plugin: IndicatorPlugin = {
  id: 'zone',
  name: 'Daytrader Zone (opening zone strategy)',
  params: [
    { key: 'session', label: 'Session', type: 'select', default: AUTO, options: [AUTO, US, GER] },
    { key: 'usual', label: 'Sessions in the usual zone', type: 'number', default: 14, min: 2, max: 20 },
    { key: 'trend', label: 'Sessions in the daily trend average', type: 'number', default: 20, min: 2, max: 20 },
    { key: 'trades', label: 'Show entries and exits', type: 'boolean', default: true },
    { key: 'buffer', label: 'Exit buffer: keep a trade until a quarter ATR inside the zone', type: 'boolean', default: true },
    { key: 'stop', label: 'Stop: half the usual session range', type: 'boolean', default: true },
    { key: 'color', label: 'Zone colour', type: 'color', default: '#f2b84b' },
  ],
  needs: (_p, tf) => (tf === '1m' || tf === '5m' || tf === '15m' ? ['15m'] : []),
  needsCount: 2400, // about 25 sessions of 15-minute candles: the daily trend needs 21 session closes
  compute: ({ symbol, candles, tf, params, other }) => {
    if (!candles.length || (tf !== '1m' && tf !== '5m' && tf !== '15m')) return {};
    const deep = other('15m');
    const bars = deep.length ? deep : tf === '15m' ? candles : [];
    if (bars.length < 3) return {};
    const cfg = zoneSessionFor(symbol, String(params.session));
    const sessions = sessionsBetween(bars[0].time, bars[bars.length - 1].time + 900, cfg.tz, cfg.open, cfg.close);
    const usual = Math.max(2, Math.round(Number(params.usual)) || 14), trend = Math.max(2, Math.round(Number(params.trend)) || 20);
    const run = runZone(bars, sessions, { usual, trend, buffer: !!params.buffer, stop: !!params.stop });

    const from = candles[0].time, lastTime = candles[candles.length - 1].time, color = String(params.color);
    const shown = run.filter((s) => s.close > from).slice(-30);
    const lines: LineOut[] = [], levels: LevelOut[] = [], boxes: BoxOut[] = [], segments: SegmentOut[] = [];
    let ci = 0;
    for (const s of shown) {
      const trendText = s.trend > 0 ? 'trend up' : s.trend < 0 ? 'trend down' : 'no trend';
      levels.push({ price: s.sessionOpen, from: s.start, to: s.close, label: `Open · ${trendText}${cfg.tested ? '' : ' · not tested on this market'}`, color: '#6fb1ff' });
      if (s.prevClose !== undefined) levels.push({ price: s.prevClose, from: s.start, to: s.close, label: 'Prev close', color: '#ffffff' });
      if (s.steps.length) {
        // one point per chart candle, so the zone holds flat between half-hour checks
        const up: { time: number; value: number }[] = [], dn: { time: number; value: number }[] = [];
        while (ci < candles.length && candles[ci].time < s.steps[0].time) ci++;
        let k = 0;
        for (; ci < candles.length && candles[ci].time < s.close; ci++) {
          while (k + 1 < s.steps.length && s.steps[k + 1].time <= candles[ci].time) k++;
          up.push({ time: candles[ci].time, value: s.steps[k].upper });
          dn.push({ time: candles[ci].time, value: s.steps[k].lower });
        }
        if (up.length) {
          lines.push({ name: `Zone top from ${s.open}`, title: 'Zone top', color, pane: 'main', points: up });
          lines.push({ name: `Zone bottom from ${s.open}`, title: 'Zone bottom', color, pane: 'main', points: dn });
        }
      }
      if (!params.trades) continue;
      for (const t of s.trades) {
        const open = t.exitTime === undefined;
        const end = open ? candles[candles.length - 1].close : t.exitPrice!;
        const pct = open ? t.side * (end / t.entryPrice - 1) * 100 : t.resultPct!;
        const how = open ? 'open' : t.reason === 'stop' ? 'stopped' : t.reason === 'close' ? 'closed at session end' : 'exit';
        const c = t.side > 0 ? UP : DOWN;
        if ((open ? lastTime : t.exitTime!) < from) continue;
        boxes.push({
          top: Math.max(t.entryPrice, end), bottom: Math.min(t.entryPrice, end), from: t.entryTime, to: open ? undefined : Math.max(t.exitTime!, t.entryTime + 900),
          label: `${t.side > 0 ? 'Long' : 'Short'} ${t.entryPrice} · ${how} ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`, color: c, border: true,
        });
        if (t.stop !== undefined) segments.push({ from: { time: t.entryTime, price: t.stop }, to: { time: open ? lastTime : Math.max(t.exitTime!, t.entryTime + 900), price: t.stop }, color: DOWN, label: 'Stop', noDots: true });
      }
    }
    return { lines, levels, boxes, segments };
  },
};
export default plugin;
