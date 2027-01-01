// The overnight handover: what Wall Street did while an Asian share market was shut, how much of that is already in the price before it opens,
// and what usually happened next. The point it makes is that the night shows up in the opening price, and says much less about the day after that.
import { FEW, odds, type Odds } from './analytics';
import { at, type Book, type Sess } from './happened';
import { lastSessions, nextOpen, type Exchange } from './specialdays';

export const HANDOVER = ['AUS200', 'JPN225', 'HK50'], LEAD = 'US500';
export interface Night { /** when the local market opened */ t: number; us: number; gap: number; day: number }
export const BANDS: { name: string; lo: number; hi: number }[] = [{ name: 'Down 1% or more', lo: -Infinity, hi: -1 }, { name: 'Down 0.3 to 1%', lo: -1, hi: -0.3 }, { name: 'Within 0.3%', lo: -0.3, hi: 0.3 }, { name: 'Up 0.3 to 1%', lo: 0.3, hi: 1 }, { name: 'Up 1% or more', lo: 1, hi: Infinity }];
export const bandOf = (us: number) => (us <= -1 ? 0 : us <= -0.3 ? 1 : us < 0.3 ? 2 : us < 1 ? 3 : 4);
export interface Band { n: number; /** average, % */ gap: number; day: number; /** opened the same way as the US, and went on the same way after the open */ opened?: Odds; went?: Odds }
export interface Handover {
  symbol: string; at: number; note?: string; wait?: boolean; state?: 'waiting' | 'trading'; /** next or latest open */ opens?: number; closedAt?: number; usName: string;
  /** US move since the local market closed, %; whether the US session in it has finished */ us?: number; usDone?: boolean; /** local price against its last close, % */ moved?: number; /** once open: the jump at the open, and the move since */ gap?: number; since?: number; price?: number;
  band?: number; bands?: Band[]; nights?: number; from?: number; /** how much of the day's outcome the night explained, 0 to 100 */ inGap?: number; inDay?: number;
}
const pct = (a: number, b: number) => (b > 0 ? (a / b - 1) * 100 : 0);
const priceAt = (b: Book, t: number): number | undefined => { const i = at(b.x.t, t) - 1; return i >= 0 && t - b.x.t[i] < 4 * 3600 ? b.x.c[i] : undefined; }; // the last candle that had finished by then
/** Every past night with a full US session between one local close and the next open. */
export function nightsOf(local: Book, us: Book, from: number): Night[] {
  const out: Night[] = [], off = (b: Book) => (d: Sess) => b.bad?.some((t) => d.open >= t && d.open < t + 86400), offHere = off(local), offUs = off(us), u = us.days.filter((d) => d.whole && !offUs(d)); let k = 0; // a day whose candles do not add up is left out
  for (let i = 1; i < local.days.length; i++) {
    const a = local.days[i - 1], b = local.days[i]; if (b.open < from || !a.whole || !b.whole || offHere(a) || offHere(b)) continue; while (k < u.length && u[k].open < a.close) k++; let last: Sess | undefined; for (let j = k; j < u.length && u[j].close <= b.open; j++) last = u[j]; if (!last) continue;
    const start = priceAt(us, a.close); if (!start) continue; out.push({ t: b.open, us: pct(last.c, start), gap: pct(b.o, a.c), day: pct(b.c, b.o) });
  }
  return out;
}
export const shared = (a: number[], b: number[]) => { const n = a.length, m = (x: number[]) => x.reduce((s, v) => s + v, 0) / n, p = m(a), q = m(b); let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { ab += (a[i] - p) * (b[i] - q); aa += (a[i] - p) ** 2; bb += (b[i] - q) ** 2; } return aa && bb ? (ab * ab) / (aa * bb) * 100 : 0; };
export function bandsOf(n: Night[]): Band[] {
  return BANDS.map((_, i) => { const l = n.filter((x) => bandOf(x.us) === i), avg = (f: (x: Night) => number) => (l.length ? l.reduce((s, x) => s + f(x), 0) / l.length : 0), way = i < 2 ? -1 : 1; return { n: l.length, gap: avg((x) => x.gap), day: avg((x) => x.day), ...(i === 2 ? {} : { opened: odds(l.filter((x) => x.gap * way > 0).length, l.length), went: odds(l.filter((x) => x.day * way > 0).length, l.length) }) }; });
}
export type Past = Pick<Handover, 'bands' | 'nights' | 'from' | 'inGap' | 'inDay'>;
/** The record of past nights, or null when there are too few to count. */
export function pastOf(local: Book, us: Book, from: number): Past | null {
  const n = nightsOf(local, us, from); if (n.length < FEW) return null;
  return { bands: bandsOf(n), nights: n.length, from: n[0].t, inGap: Math.round(shared(n.map((x) => x.us), n.map((x) => x.gap))), inDay: Math.round(shared(n.map((x) => x.us), n.map((x) => x.day))) };
}
/** Where things stand now, from the last week or two of candles. `closeAt` gives the close of a session from its open. */
export function handoverNow(local: Book, us: Book, e: Exchange, now: number, closeAt: (open: number) => number): Handover {
  const base: Handover = { symbol: local.symbol, at: Math.floor(now), usName: us.symbol }, n = local.x.t.length; if (!n || !us.x.t.length) return { ...base, note: 'There are no recent prices for this yet.' };
  const held = lastSessions(e, now, closeAt), run = held.find((s) => now < s.close)?.open; // a session running now
  const next = nextOpen(e, now), price = local.x.c[n - 1], j = run === undefined ? n : at(local.x.t, run), opened = run !== undefined && j < n && local.x.t[j] === run, end = opened ? run! : now;
  // the last close comes from the exchange's own calendar, so a short day before a holiday counts and a day the exchange was shut does not
  const shut = held.find((s) => s.close <= now)?.close, was = shut === undefined ? undefined : priceAt(local, shut); if (shut === undefined || was === undefined) return { ...base, note: 'There are no recent prices for this yet.' };
  const start = priceAt(us, shut), usNow = priceAt(us, end), full = [...us.days].reverse().find((d) => d.whole && d.close <= end && d.open >= shut), usEnd = full?.c ?? usNow, us1 = start && usEnd ? pct(usEnd, start) : undefined;
  return { ...base, state: opened ? 'trading' : 'waiting', opens: opened ? run : next, closedAt: shut, us: us1, usDone: !!full, price, band: us1 === undefined ? undefined : bandOf(us1), ...(opened ? { gap: pct(local.x.o[j], was), since: pct(price, local.x.o[j]) } : { moved: pct(price, was) }) };
}
