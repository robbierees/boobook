import { localDate } from './sessions';

/** The hours the AI watcher may spend its looks in. The day's looks are released evenly across them, so they cannot all go in the first hour. */
export interface LookHours { open: boolean; /** minutes since the hours opened */ elapsed: number; /** how long the hours are, in minutes */ length: number; /** looks begun since this moment (Unix seconds) count towards the day's most */ countFrom: number }

const minutes = (hhmm: string | undefined): number | null => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim()); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };

/** Hours are HH:MM in the owner's timezone and may run past midnight. Empty, unreadable or equal times mean the whole day. */
export function lookHours(from: string | undefined, to: string | undefined, tz: string, now: number): LookHours {
  const d = localDate(tz, now), at = d.h * 60 + d.min, a = minutes(from), b = minutes(to), all = a === null || b === null || a === b;
  const start = all ? 0 : a!, length = all ? 1440 : (b! - a! + 1440) % 1440, elapsed = (at - start + 1440) % 1440;
  // hours that run past midnight count from when they opened; otherwise the count starts at midnight, as the screen says "today"
  const back = !all && b! < a! ? elapsed : at;
  return { open: elapsed < length, elapsed, length, countFrom: now - (now % 60) - back * 60 };
}

/** How many of the day's looks may have been used by now. Ones not used earlier stay available later. */
export function looksReleased(h: LookHours, most: number): number {
  const cap = Math.max(0, Math.floor(most) || 0);
  return h.open && cap ? Math.min(cap, Math.floor((h.elapsed / h.length) * cap) + 1) : 0;
}

/** How long after its time the daily paper pick may still be made (minutes), when the server was busy, off or the markets were shut. */
export const PICK_LATE = 240;
/** Is the once-a-day paper pick due? Weekdays only, once, from its time until four hours later. `last` is when the last one began (Unix seconds). */
export function pickDue(time: string | undefined, tz: string, now: number, last: number): boolean {
  const at = minutes(time || '18:00') ?? 1080, d = localDate(tz, now), m = d.h * 60 + d.min, late = (m - at + 1440) % 1440;
  const day = localDate(tz, now - late * 60).weekday; // the day it belongs to, when the four hours run past midnight
  return day !== 'Sat' && day !== 'Sun' && late < PICK_LATE && last < now - late * 60 - (now % 60);
}
