import type { BoxOut, IndicatorPlugin } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { sessionsBetween } from '../../sessions';

// Session boxes and kill zones: a box over each trading session, from its high to its low.
// Sessions are the three main trading days. Kill zones are the busiest windows, in New York time.
// Tokyo has closed at 3:30pm since 5 November 2024 (it was 3:00pm).
// Daylight saving is handled in each city's own clock. Intraday charts only (1 hour and under).
const SESSIONS = 'Sessions (Asia, London, New York)', KILL = 'Kill zones (New York time)';
const ZONES: Record<string, { name: string; tz: string; open: string; close: string; key: string }[]> = {
  [SESSIONS]: [
    { name: 'Asia', tz: 'Asia/Tokyo', open: '09:00', close: '15:30', key: 'asia' },
    { name: 'London', tz: 'Europe/London', open: '08:00', close: '16:30', key: 'london' },
    { name: 'New York', tz: 'America/New_York', open: '09:30', close: '16:00', key: 'ny' },
  ],
  [KILL]: [
    { name: 'Asia KZ', tz: 'America/New_York', open: '20:00', close: '23:59', key: 'asia' },
    { name: 'London KZ', tz: 'America/New_York', open: '02:00', close: '05:00', key: 'london' },
    { name: 'NY KZ', tz: 'America/New_York', open: '07:00', close: '10:00', key: 'ny' },
  ],
};
const plugin: IndicatorPlugin = {
  id: 'killzones',
  name: 'Session boxes and kill zones',
  params: [
    { key: 'mode', label: 'Show', type: 'select', default: SESSIONS, options: [SESSIONS, KILL] },
    { key: 'days', label: 'Days shown', type: 'number', default: 5, min: 1, max: 30 },
    { key: 'asia', label: 'Asia colour', type: 'color', default: '#ba68c8' },
    { key: 'london', label: 'London colour', type: 'color', default: '#4fc3f7' },
    { key: 'ny', label: 'New York colour', type: 'color', default: '#ffb74d' },
  ],
  compute: ({ candles, tf, params }) => {
    if (!candles.length || TF_SECONDS[tf] > 3600) return {};
    const zones = ZONES[String(params.mode)] || ZONES[SESSIONS];
    const days = Math.max(1, Math.min(30, Math.round(Number(params.days)) || 5));
    const first = candles[0].time, last = candles[candles.length - 1].time;
    const boxes: BoxOut[] = [];
    for (const z of zones) {
      // Kill zones are on the New York clock, so the Asian one for Monday starts on New York's Sunday evening:
      // every calendar day is tried and only windows that hold candles are kept and counted.
      const kill = String(params.mode) === KILL;
      const sess = sessionsBetween(Math.max(first, last - Math.ceil(days * 1.5 + 5) * 86400), last, z.tz, z.open, z.close, kill);
      let i = 0;
      const made: BoxOut[] = [];
      for (const s of sess) {
        let hi = -Infinity, lo = Infinity;
        while (i < candles.length && candles[i].time < s.open) i++;
        for (; i < candles.length && candles[i].time < s.close; i++) { hi = Math.max(hi, candles[i].high); lo = Math.min(lo, candles[i].low); }
        if (hi > -Infinity) made.push({ top: hi, bottom: lo, from: s.open, to: s.close, label: z.name, color: String(params[z.key]), border: true, faded: true });
      }
      boxes.push(...made.slice(-days));
    }
    return { boxes };
  },
};
export default plugin;
