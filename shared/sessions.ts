// Exchange session times with daylight saving handled by the system's timezone database.

function partsIn(tz: string, ms: number) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second, weekday: p.weekday };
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
  for (let i = 0; i < 4000; i++) {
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
export interface TradingHours { tz: string; intervals: { start: number; end: number }[] }

/**
 * When the trading session a market is in right now began (Unix seconds), or null when the market is shut.
 * Index markets shut for a short break every day, so a quiet feed in that break is not a fault.
 */
export function sessionOpenSince(h: TradingHours, unixSec: number): number | null {
  let p;
  try { p = partsIn(h.tz || 'UTC', unixSec * 1000); } catch { p = partsIn('UTC', unixSec * 1000); }
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  const w = dow * 86400 + p.h * 3600 + p.min * 60 + p.s, WEEK = 7 * 86400;
  for (const i of h.intervals) {
    if (w >= i.start && w < i.end) return unixSec - (w - i.start);
    if (i.end > WEEK && w + WEEK < i.end) return unixSec - (w + WEEK - i.start); // a session that runs past Saturday midnight
  }
  return null;
}
