import { sectionOf } from './markets';
import { barEnd } from './timeframes';
import type { Tf } from './types';

/**
 * When the candle forming at `now` closes (Unix seconds). Works forward from the start of the newest candle on the chart, so
 * it keeps the broker's own alignment even before the new candle has arrived. A week counts to Friday's close, as the
 * weekend is shut; crypto, and anything still trading at the weekend, counts to the end of the full week.
 */
export function candleCloses(last: number, tf: Tf, now: number, symbol: string): number {
  let start = last;
  for (let i = 0; i < 5000 && barEnd(start, tf) <= now; i++) start = barEnd(start, tf);
  const end = barEnd(start, tf), friday = end - 2 * 86400;
  return tf === 'W' && now < friday && sectionOf(symbol) !== 'Crypto' ? friday : end;
}

/**
 * Where the countdown goes for a crosshair at `cross` (pixels from the top): straight under its price, or above it at the foot of
 * the chart. Nowhere when it would sit on top of the current price or that price's own countdown, which is then right beside it anyway.
 */
export function crossLabel(cross: number, price: number, height: number): number | undefined {
  const at = cross + 32 > height ? cross - 20 : cross + 20;
  return at > price - 20 && at < price + 40 ? undefined : at;
}

/** 4:07, 2:31:09 or 3d 14h: short enough for the price scale. */
export function timeLeft(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds)), two = (n: number) => String(n).padStart(2, '0');
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
