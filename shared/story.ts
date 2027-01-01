// What a chart is saying, in one or two plain sentences. Every part is measured from finished candles: which way it is going and since when,
// what it has just done, what is next to it, and the close that would change the story. It never says what price will do.
import type { Candle, Tf } from './types';
import { TF_SECONDS } from './timeframes';
import { ema, atr } from './indicators/math';
import { findSwings } from './engine/index';

export interface StoryLevel { price: number; name: string }
export interface Story { way: 'up' | 'down' | 'flat'; head: string; parts: string[]; text: string }
const NAME = { up: 'Rising', down: 'Falling', flat: 'Sideways' } as const;

function since(t: number, tf: Tf, tz: string): string {
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-AU', { timeZone: tz, ...o }).format(t * 1000);
  if (TF_SECONDS[tf] >= 7 * 86400) return f({ month: 'short', year: 'numeric' });
  return TF_SECONDS[tf] >= 4 * 3600 ? f({ day: 'numeric', month: 'short' }) : `${f({ weekday: 'short' })} ${f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
}

/** `closed` is finished candles only, oldest first; `now` the latest price; `levels` the support and resistance lines on the chart, if it has any. */
export function storyOf(closed: Candle[], tf: Tf, now: number, levels: StoryLevel[], digits: number, tz: string): Story | null {
  if (closed.length < 60 || !Number.isFinite(now)) return null;
  // the same trend rule as the Scan and the checklist: price and the 20 average on the same side of the 50 average
  const closes = closed.map((c) => c.close), e20 = ema(closes, 20), e50 = ema(closes, 50), n = closed.length - 1;
  const wayAt = (i: number) => (closes[i] > e50[i] && e20[i] > e50[i] ? 'up' : closes[i] < e50[i] && e20[i] < e50[i] ? 'down' : 'flat');
  const way = wayAt(n), px = (x: number) => x.toFixed(digits), away = (x: number) => { const p = Math.abs((x / now - 1) * 100); return `${p.toFixed(p < 1 ? 2 : 1)}%`; };
  let i = n; while (i > 54 && wayAt(i - 1) === way) i--;
  const pct = (now / closes[i] - 1) * 100, whole = i <= 54, fits = way === 'flat' || (way === 'up' ? pct > 0 : pct < 0);
  const head = `${NAME[way]} ${whole ? 'all through this chart' : `since ${since(closed[i].time, tf, tz)}`}${way !== 'flat' && fits ? ` (${pct > 0 ? '+' : '−'}${Math.abs(pct).toFixed(Math.abs(pct) < 1 ? 2 : 1)}%)` : ''}`;

  const parts: string[] = [], swings = findSwings(closed, tf, 3), usual = atr(closed, 14)[n] || 0;
  const known = levels.length ? levels : [...swings].reverse().filter((s) => !swings.some((q) => q.index > s.index && q.kind === s.kind && Math.abs(q.price - s.price) < usual * 0.5)).slice(0, 8).map((s) => ({ price: s.price, name: s.kind === 'high' ? 'an earlier high' : 'an earlier low' }));
  const near = (up: boolean) => known.filter((l) => l !== broke?.l && (up ? l.price > now : l.price <= now)).sort((a, b) => Math.abs(a.price - now) - Math.abs(b.price - now))[0];
  // the newest close that crossed one of the lines in the last three candles, still on that side
  let broke: { l: StoryLevel; up: boolean; k: number } | null = null;
  // when one candle went through several, the nearest one is named; once price has run well past it, it is old news
  for (let k = n; k > n - 3 && !broke; k--) {
    const crossed = known.flatMap((l) => { const up = closes[k] > l.price && closes[k - 1] <= l.price, down = closes[k] < l.price && closes[k - 1] >= l.price; return ((up && now > l.price) || (down && now < l.price)) && Math.abs(now - l.price) <= 2 * usual ? [{ l, up, k }] : []; });
    broke = crossed.sort((a, b) => Math.abs(a.l.price - now) - Math.abs(b.l.price - now))[0] ?? null;
  }
  const above = near(true), below = near(false), plain = (l: StoryLevel) => l.name.replace(/ (support|resistance)$/, ' line');
  if (broke) parts.push(`${broke.k === n ? 'Just closed' : 'Closed'} ${broke.up ? 'above' : 'below'} ${plain(broke.l)} ${px(broke.l.price)}${broke.k === n ? '' : ` ${n - broke.k + 1} candles ago`}`);
  const touch = [above, below].filter((l): l is StoryLevel => !!l && Math.abs(l.price - now) <= Math.min(usual * 0.35, now * 0.01))[0];
  if (touch) parts.push(`Right ${touch.price > now ? 'under' : 'on top of'} ${touch.name} ${px(touch.price)}`);
  else if (way === 'up' && above) parts.push(`${away(above.price)} to ${above.name} ${px(above.price)}`);
  else if (way === 'down' && below) parts.push(`${away(below.price)} to ${below.name} ${px(below.price)}`);
  else if (above && below) parts.push(`Between ${px(below.price)} and ${px(above.price)}`);
  // the last turning point on the other side: a finished close beyond it is the first sign the story has changed
  if (way !== 'flat') { const s = [...swings].reverse().find((q) => (way === 'up' ? q.kind === 'low' && q.price < Math.min(now, closes[n]) : q.kind === 'high' && q.price > Math.max(now, closes[n]))); if (s) parts.push(`Turning if it closes ${way === 'up' ? 'below' : 'above'} ${px(s.price)}`); }
  else if (above && below && touch) parts.push(`A close outside ${px(below.price)} to ${px(above.price)} picks a side`);
  return { way, head, parts, text: [head, ...parts].join('. ') + '.' };
}
