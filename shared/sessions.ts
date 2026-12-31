// Exchange session times with daylight saving handled by the system's timezone database.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], QUARTER = 900_000, clocks = new Map<string, { f: Intl.DateTimeFormat; off: Map<number, number> }>();
/** Clock time in a zone. Asking the system is slow and one market-hours answer needs thousands, so the offset is kept for each quarter hour (clocks only ever change on one). */
export function partsIn(tz: string, ms: number) {
  let c = clocks.get(tz);
  if (!c) {
    c = { f: new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }), off: new Map() };
    clocks.set(tz, c);
  }
  const block = Math.floor(ms / QUARTER); let off = c.off.get(block);
  if (off === undefined) {
    const p: Record<string, string> = {}; for (const x of c.f.formatToParts(new Date(block * QUARTER))) p[x.type] = x.value;
    off = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - block * QUARTER;
    if (c.off.size > 20_000) c.off.clear(); c.off.set(block, off);
  }
  const d = new Date(ms + off);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), s: d.getUTCSeconds(), weekday: DAYS[d.getUTCDay()] };
}

/** Offset (seconds) of `tz` from UTC at the given instant. Sydney is +36000 in winter, +39600 in summer. */
export function tzOffsetSeconds(tz: string, unixSec: number): number {
  const p = partsIn(tz, unixSec * 1000);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) / 1000;
  return Math.round(asUtc - unixSec);
}

/** Convert a wall-clock time in `tz` to Unix seconds. */
export function zonedToUnix(tz: string, y: number, m: number, d: number, hh: number, mm: number): number {
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0) / 1000;
  let t = guess - tzOffsetSeconds(tz, guess);
  t = guess - tzOffsetSeconds(tz, t); // second pass settles times near a daylight-saving change
  return t;
}

export function localDate(tz: string, unixSec: number) {
  return partsIn(tz, unixSec * 1000);
}

export interface Session { open: number; close: number; } // Unix seconds

/** The cash session (e.g. ASX 10:00-16:00 Sydney) for every weekday touching [from, to]. */
export function sessionsBetween(from: number, to: number, tz: string, openHHMM: string, closeHHMM: string, everyDay = false): Session[] {
  const [oh, om] = openHHMM.split(':').map(Number);
  const [ch, cm] = closeHHMM.split(':').map(Number);
  const out: Session[] = [];
  const start = localDate(tz, from - 86400);
  // walk calendar days in the exchange timezone
  let day = Date.UTC(start.y, start.m - 1, start.d);
  for (let i = 0, days = Math.ceil((to - from) / 86400) + 4; i < days; i++) { // as many days as were asked for: a fixed limit once left the newest year out of a long history
    const dt = new Date(day);
    const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate();
    const dow = dt.getUTCDay();
    const open = zonedToUnix(tz, y, m, d, oh, om);
    if (open > to) break;
    if (everyDay || (dow !== 0 && dow !== 6)) { // everyDay: windows on another city's clock can fall on its Sunday (New York's Sunday evening is Monday morning in Asia)
      const close = zonedToUnix(tz, y, m, d, ch, cm);
      if (close >= from) out.push({ open, close });
    }
    day += 86400000;
  }
  return out;
}

/** The session that contains `t`, or the most recent one that started before it. */
export function sessionFor(t: number, tz: string, openHHMM: string, closeHHMM: string): Session | null {
  const list = sessionsBetween(t - 5 * 86400, t, tz, openHHMM, closeHHMM).filter((s) => s.open <= t);
  return list.length ? list[list.length - 1] : null;
}

export function formatTime(unixSec: number, tz: string, withDate = true): string {
  const p = partsIn(tz, unixSec * 1000);
  const hm = `${String(p.h).padStart(2, '0')}:${String(p.min).padStart(2, '0')}`;
  return withDate ? `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y} ${hm}` : hm;
}

/**
 * Rough "is the index CFD market open" check: closed from Friday 22:00 UTC to Sunday 22:00 UTC.
 * Used only to decide whether a quiet feed deserves a FEED DOWN warning.
 */
export function marketOpenAt(unixSec: number): boolean {
  const d = new Date(unixSec * 1000);
  const dow = d.getUTCDay();
  const secs = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60;
  if (dow === 6) return false;
  if (dow === 5 && secs >= 22 * 3600) return false;
  if (dow === 0 && secs < 22 * 3600) return false;
  return true;
}

/** A market's own weekly trading hours, as the broker gives them: seconds counted from Sunday 00:00 in `tz`. */
export interface TradingHours { tz: string; intervals: { start: number; end: number }[]; holidays?: MarketHoliday[] }
/** A stretch the broker keeps a market shut: `day` counts days from 1 January 1970, `start` and `end` are seconds from that day's midnight in `tz`. */
export interface MarketHoliday { name: string; tz: string; day: number; yearly: boolean; start: number; end: number }
const partsOf = (tz: string, unixSec: number) => { try { return partsIn(tz || 'UTC', unixSec * 1000); } catch { return partsIn('UTC', unixSec * 1000); } };
/** The holiday a market is shut for at this moment, if there is one. */
export function holidayAt(h: TradingHours, unixSec: number): MarketHoliday | null {
  for (const x of h.holidays ?? []) {
    const p = partsOf(x.tz, unixSec), s = p.h * 3600 + p.min * 60 + p.s, d = new Date(x.day * 86400000);
    const same = x.yearly ? p.m === d.getUTCMonth() + 1 && p.d === d.getUTCDate() : Date.UTC(p.y, p.m - 1, p.d) === x.day * 86400000;
    if (same && s >= x.start && s < x.end) return x;
  }
  return null;
}
/**
 * The broker's holidays end at midnight in its own zone, up to an hour or so before the trading day does. That leftover is on paper only:
 * after Christmas 2026 not one of the markets checked had a price in it. True when `unixSec` is in such a leftover of a session with `left` seconds to run.
 */
function leftover(h: TradingHours, unixSec: number, left: number): boolean {
  const TAIL = 5400, x = holidayAt(h, unixSec - TAIL); if (!x || x.start > 0 || x.end < 86400) return false;
  const p = partsOf(x.tz, unixSec - TAIL), ended = unixSec - TAIL + 86400 - (p.h * 3600 + p.min * 60 + p.s);
  return unixSec >= ended && unixSec + left - ended <= TAIL;
}
/** The hour after New York's 5pm close, when currency pairs have few prices and wide spreads. Jumps in it mostly undo themselves. */
export const isChangeover = (unixSec: number): boolean => partsOf('America/New_York', unixSec).h === 17;
export interface MarketState { open: boolean; /** when that changes next, within ten days */ changes?: number; /** why it is shut, when it is a holiday */ holiday?: string; /** open: when it opened, breaks under 15 minutes ignored */ since?: number }
/** Is this market open now, and when does it next open or shut? From the broker's own hours and holidays. */
export function marketState(h: TradingHours, unixSec: number): MarketState {
  const on = (t: number) => sessionOpenSince(h, t) !== null, now = Math.floor(unixSec), open = on(now), STEP = 900;
  const turn = (dir: 1 | -1, days: number) => {
    for (let t = now; Math.abs(t - now) < days * 86400; t += dir * STEP) if (on(t + dir * STEP) !== open) { let a = t, b = t + dir * STEP; while (Math.abs(b - a) > 1) { const m = Math.floor((a + b) / 2); if (on(m) === open) a = m; else b = m; } return dir > 0 ? b : a; }
    return undefined;
  };
  const changes = turn(1, 10), since = open ? turn(-1, 7) : undefined, holiday = open ? null : holidayAt(h, now);
  return { open, ...(changes ? { changes } : {}), ...(holiday ? { holiday: holiday.name || 'holiday' } : {}), ...(since ? { since } : {}) };
}
/** The next seven days as open and shut times, breaks under 15 minutes left out. */
export function openSpells(h: TradingHours, from: number, days = 7): { open: number; shut: number }[] {
  const out: { open: number; shut: number }[] = [], end = from + days * 86400; let t = Math.floor(from);
  while (t < end && out.length < 40) { const s = marketState(h, t); if (!s.changes) { if (s.open) out.push({ open: t, shut: end }); break; } if (s.open) out.push({ open: t, shut: s.changes }); t = s.changes; }
  return out;
}

/**
 * When the trading session a market is in right now began (Unix seconds), or null when the market is shut.
 * Index markets shut for a short break every day, so a quiet feed in that break is not a fault.
 */
export function sessionOpenSince(h: TradingHours, unixSec: number): number | null {
  let p;
  try { p = partsIn(h.tz || 'UTC', unixSec * 1000); } catch { p = partsIn('UTC', unixSec * 1000); }
  if (holidayAt(h, unixSec)) return null;
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  const w = dow * 86400 + p.h * 3600 + p.min * 60 + p.s, WEEK = 7 * 86400;
  for (const i of h.intervals) {
    if (w >= i.start && w < i.end) return leftover(h, unixSec, i.end - w) ? null : unixSec - (w - i.start);
    if (i.end > WEEK && w + WEEK < i.end) return unixSec - (w + WEEK - i.start); // a session that runs past Saturday midnight
  }
  return null;
}

/**
 * When the trading day that holds `t` began, for this market. `daily` is the broker's own daily candles: most brokers start the day at
 * 5pm New York time (so the hour moves with New York's daylight saving), crypto exchanges at midnight UTC. With no daily candles, 5pm New York.
 */
export function tradingDayStart(daily: { time: number }[]): (t: number) => number {
  const NY = 'America/New_York', last = daily[daily.length - 1], five = !last || partsIn(NY, last.time * 1000).h === 17 && partsIn(NY, last.time * 1000).min === 0;
  if (!five) { const off = ((last.time % 86400) + 86400) % 86400; return (t) => Math.floor((t - off) / 86400) * 86400 + off; }
  let from = 0, to = 0; // the day last worked out: candles come in order, so most fall in it
  return (t) => {
    if (t >= from && t < to) return from;
    const p = partsIn(NY, t * 1000), day = new Date(Date.UTC(p.y, p.m - 1, p.d - (p.h < 17 ? 1 : 0))), at = (k: number) => { const d = new Date(day.getTime() + k * 86400000); return zonedToUnix(NY, d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 17, 0); };
    from = at(0); to = at(1); return from;
  };
}
/** For lines that restart each session: when each candle's session began, or undefined before the first. `starts` is the add-on's own setting. */
export const DAY_START = 'the market’s trading day', CASH_START = 'the session in Settings';
export function sessionStarts(candles: { time: number }[], starts: unknown, daily: { time: number }[], cash: { tz: string; open: string; close: string }): (t: number) => number | undefined {
  if (starts !== CASH_START) return tradingDayStart(daily);
  const list = sessionsBetween(candles[0].time, candles[candles.length - 1].time, cash.tz, cash.open, cash.close); let i = -1;
  return (t) => { while (i + 1 < list.length && list[i + 1].open <= t) i++; return list[i]?.open; };
}
