// The results tracker: announcements (or your own documents) you chose to keep, with your notes, and what the share price did afterwards.
import type { Candle } from './types';
import { localDate } from './sessions';

export const TRACK_MAX = 500, TRACK_FILE_MAX = 8_000_000;
export interface TrackEntry {
  id: string; code: string; /** when it was announced, unix seconds */ time: number; headline: string; url?: string; sensitive?: boolean;
  project: string; /** the key intercepts, typed by you, e.g. "42 m at 3.1 g/t gold from 18 m" */ intercepts: string; note: string; /** your own rating, 0 (none) to 5 */ rating: number;
  /** a PDF you uploaded for this entry */ file?: { name: string; size: number };
}
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '');
/** Tidies an entry from the screen or a backup. Throws a plain reason when it has no company code or headline. */
export function cleanTrack(raw: unknown, now: number): TrackEntry {
  const r = (raw ?? {}) as Record<string, unknown>, code = str(r.code, 8).toUpperCase().replace(/\.AX$/, '');
  if (!/^[A-Z0-9]{3,6}$/.test(code)) throw new Error('The company code should be 3 to 6 letters or numbers, like BHP');
  const headline = str(r.headline, 200); if (!headline) throw new Error('Give it a headline');
  const id = /^[A-Za-z0-9_-]{1,40}$/.test(String(r.id ?? '')) ? String(r.id) : `t-${Math.floor(now)}-${Math.floor((now % 1) * 1000)}`;
  const time = typeof r.time === 'number' && r.time > 946684800 && r.time < now + 86400 ? Math.floor(r.time) : Math.floor(now);
  const url = str(r.url, 300), f = r.file as { name?: unknown; size?: unknown } | undefined;
  return { id, code, time, headline, url: /^https:\/\/www\.asx\.com\.au\//.test(url) ? url : undefined, sensitive: r.sensitive === true ? true : undefined,
    project: str(r.project, 80), intercepts: str(r.intercepts, 1000), note: str(r.note, 2000), rating: Math.max(0, Math.min(5, Math.round(Number(r.rating) || 0))),
    file: f && typeof f.name === 'string' && typeof f.size === 'number' ? { name: str(f.name, 120), size: f.size } : undefined };
}

export interface FollowUp {
  /** the close the move is measured from: the last close before the announcement could be traded */ base: number | null; baseDate: string | null;
  /** per cent change from the base to the close of the first day it could be traded, then 5 and 21 trading days after that day */ day: number | null; week: number | null; month: number | null;
  /** per cent change from the base to the latest close */ now: number | null; lastDate: string | null;
}
const iso = (d: { y: number; m: number; d: number }) => `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
/**
 * What the price did after an announcement, from daily closes (oldest first). The ASX closes at 4:10 pm Sydney time, so an announcement
 * after that is first tradable the next trading day. Nothing is guessed: a figure is null until that day's close exists.
 */
export function followUp(daily: Candle[], time: number): FollowUp {
  const none: FollowUp = { base: null, baseDate: null, day: null, week: null, month: null, now: null, lastDate: null };
  if (!daily.length) return none;
  const days = daily.map((c) => iso(localDate('Australia/Sydney', c.time))), at = localDate('Australia/Sydney', time), annDay = iso(at);
  const late = at.h > 16 || (at.h === 16 && at.min >= 10);
  const first = days.findIndex((d) => (late ? d > annDay : d >= annDay));     // the first trading day it could move the price
  const baseAt = first === -1 ? (days[days.length - 1] < annDay || (late && days[days.length - 1] === annDay) ? days.length - 1 : -1) : first - 1;
  if (baseAt < 0) return none;
  const base = daily[baseAt].close, pct = (i: number) => (first !== -1 && i < daily.length && base > 0 ? +((100 * (daily[i].close - base)) / base).toFixed(2) : null);
  return { base: +base.toFixed(4), baseDate: days[baseAt], day: first === -1 ? null : pct(first), week: first === -1 ? null : pct(first + 5), month: first === -1 ? null : pct(first + 21),
    now: first === -1 ? null : pct(daily.length - 1), lastDate: first === -1 ? null : days[days.length - 1] };
}

/**
 * Daily candles with an unfinished day taken off: today's candle counts only from 5:00 pm Sydney time,
 * by when the ASX closing auction (4:10 pm) has shown up even in a delayed price feed.
 */
export function finishedDays(daily: Candle[], now: number): Candle[] {
  const n = localDate('Australia/Sydney', now), today = iso(n);
  return daily.filter((c) => { const d = iso(localDate('Australia/Sydney', c.time)); return d < today || (d === today && n.h >= 17); });
}
