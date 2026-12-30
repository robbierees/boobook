import { barEnd } from './timeframes';
import { tzOffsetSeconds } from './sessions';
import type { Candle, Tf } from './types';

/** The start of the broker's day `n` days on. That day turns over at 5pm in New York, so it moves by an hour when the clocks change there. A day that turns over at any other time is taken as 24 hours. */
function daysOn(start: number, n: number): number {
  const ny = (t: number) => tzOffsetSeconds('America/New_York', t), was = ny(start), plain = start + n * 86400;
  return (((start + was) % 86400) + 86400) % 86400 === 61200 ? plain + was - ny(plain + 7200) : plain;
}

/** The finished days (or weeks) with the one that is running now put on the end, built from the alert's own finished candles: today's levels start today, not tomorrow. */
export function withToday(done: Candle[], tf: Tf, candles: Candle[]): Candle[] {
  const last = done[done.length - 1]; if (!last) return done;
  const since = candles.filter((x) => x.time >= (tf === 'D' ? daysOn(last.time, 1) : barEnd(last.time, tf))); if (!since.length) return done;
  let n = 1; if (tf === 'D') while (daysOn(last.time, n + 1) <= since[0].time) n++;
  return [...done, since.slice(1).reduce((t, x) => ({ ...t, high: Math.max(t.high, x.high), low: Math.min(t.low, x.low), close: x.close, volume: t.volume + x.volume }), { ...since[0], time: tf === 'D' ? daysOn(last.time, n) : since[0].time })]; // the day begins when the broker's day does, even where trading starts an hour later (US500, gold)
}
