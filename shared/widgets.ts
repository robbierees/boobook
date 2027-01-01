// Widgets: where each one sits on a screen, and the clock the Sessions widget shows. Plain arithmetic, no screen code.
// A screen is 12 columns wide and 12 rows to one screen height. A widget is a box: x, y (top-left cell), w, h (cells).

export interface Box { id: string; x: number; y: number; w: number; h: number }
export const COLS = 12, ROWS = 12, MIN_W = 2, MIN_H = 1, MAX_H = 24;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(n) ? n : lo)));
const hit = (a: Box, b: Box) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const tidy = <T extends Box>(b: T): T => { const w = clamp(b.w, MIN_W, COLS); return { ...b, w, h: clamp(b.h, MIN_H, MAX_H), x: clamp(b.x, 0, COLS - w), y: clamp(b.y, 0, 9999) }; };

/**
 * Settles a screen: no two widgets overlap, and each one slides up until it meets the top or another widget.
 * Widgets are taken top to bottom, left to right. `first` (the one being dragged or resized) wins a tie, so the
 * others make room for it. The list comes back in the order it went in.
 */
export function settle<T extends Box>(items: T[], first?: string): T[] {
  const order = items.map(tidy).sort((a, b) => a.y - b.y || (a.id === first ? -1 : b.id === first ? 1 : 0) || a.x - b.x);
  const done: T[] = [];
  for (const b of order) {
    while (done.some((d) => hit(b, d))) b.y++;
    while (b.y > 0 && !done.some((d) => hit({ ...b, y: b.y - 1 }, d))) b.y--;
    done.push(b);
  }
  return items.map((i) => done.find((d) => d.id === i.id)!);
}
/** Drag: put one widget's top-left corner on a cell. The others move out of its way. */
export function moveTo<T extends Box>(items: T[], id: string, x: number, y: number): T[] {
  return settle(items.map((i) => (i.id === id ? { ...i, x, y } : i)), id);
}
/** Corner resize: give one widget a new width and height. The others move out of its way. */
export function resizeTo<T extends Box>(items: T[], id: string, w: number, h: number): T[] {
  return settle(items.map((i) => (i.id === id ? { ...i, w: clamp(w, MIN_W, COLS - clamp(i.x, 0, COLS - MIN_W)), h } : i)), id);
}
/** The first free spot for a new widget of this size: rows from the top, columns from the left. */
export function freeSpot(items: Box[], w: number, h: number): { x: number; y: number } {
  const width = clamp(w, MIN_W, COLS);
  for (let y = 0; ; y++) for (let x = 0; x + width <= COLS; x++) { const b = { id: '\u0000new', x, y, w: width, h }; if (!items.some((i) => hit(b, i))) return { x, y }; }
}
/**
 * Screens saved before widgets could be dragged have no x and y, and their height counts quarter-screens (1 to 4).
 * Those are given a spot here, in the order they were listed, three rows to the old quarter. Widgets that already have a spot keep it.
 */
export function arrange<T extends { id: string; w: number; h: number; x?: number; y?: number }>(items: T[]): (T & Box)[] {
  const placed: (T & Box)[] = [];
  for (const i of items) {
    if (Number.isFinite(i.x) && Number.isFinite(i.y)) { placed.push(tidy(i as T & Box)); continue; }
    const h = clamp(i.h, 1, 4) * 3, w = clamp(i.w, MIN_W, COLS);
    placed.push({ ...i, w, h, ...freeSpot(placed, w, h) });
  }
  return settle(placed);
}
/** How much a widget should show for its size: just the headline, the usual view, or everything. */
export type Face = 'small' | 'medium' | 'large';
/** Lists and tables read well in a short, wide box, so they show themselves there and not just a headline. */
const SHORT_OK = new Set(['orders', 'trades', 'favourites', 'alerts', 'drawings', 'headlines', 'news', 'calendar', 'heat', 'scan', 'strength', 'screener', 'markets', 'account', 'movers', 'looks', 'best', 'paper', 'tracker', 'anns', 'banks', 'yields', 'results', 'days', 'handover', 'beforeopen', 'asxall', 'asxetfs', 'asxday', 'divs']);
export const faceOf = (w: number, h: number, type = ''): Face => (SHORT_OK.has(type) && h === 3 && w >= 5 ? 'medium' : h <= 3 || w * h <= 12 ? 'small' : w >= 6 && h >= 6 ? 'large' : 'medium');
/** A dragged-to size back in the old pack units (width from a fixed list, height in quarter-screens), for sharing a screen as a pack. */
export const packSize = (w: number, h: number) => ({ w: [3, 4, 6, 8, 12].reduce((best, n) => (Math.abs(n - w) < Math.abs(best - w) ? n : best), 4), h: clamp(h / 3, 1, 4) });

// ---- the Sessions widget's clock ----

export interface CityClock { name: string; open: boolean; /** the local holiday today, if it is one */ holiday?: string; /** minutes until it closes (when open) or opens (when shut) */ mins: number }
export interface ZoneClock { name: string; on: boolean; /** minutes until it ends (when on) or starts (when not) */ mins: number }
export const CITIES: [string, string, number, number][] = [['Sydney', 'Australia/Sydney', 7, 16], ['Tokyo', 'Asia/Tokyo', 9, 18], ['London', 'Europe/London', 8, 17], ['New York', 'America/New_York', 8, 17]];
/** The three kill zones, in New York clock time: [name, start minute of the day, end minute of the day]. */
export const ZONES: [string, number, number][] = [['Asian kill zone', 20 * 60, 24 * 60], ['London kill zone', 2 * 60, 5 * 60], ['New York kill zone', 7 * 60, 10 * 60]];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], WEEK = 7 * 1440;

/** Minutes since Sunday 00:00 on that city's own clock, so daylight saving is already in it. */
export function weekMinute(now: Date, tz: string): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const v = (t: string) => p.find((x) => x.type === t)?.value || '';
  return DAYS.indexOf(v('weekday')) * 1440 + Number(v('hour')) * 60 + Number(v('minute'));
}
/** A city's trading day: Monday to Friday, from `from` o'clock to `to` o'clock on its own clock. */
export function cityClock(name: string, t: number, from: number, to: number, /** when currency trading restarts after the weekend, on this city's clock: Sydney's Monday starts then, not at its usual hour */ restart = 0): CityClock {
  const day = Math.floor(t / 1440), min = t % 1440, week = day >= 1 && day <= 5, opens = (d: number) => (d === 1 && restart > 1440 && restart < 2880 ? Math.max(from * 60, restart - 1440) : from * 60);
  if (week && min >= opens(day) && min < to * 60) return { name, open: true, mins: to * 60 - min };
  for (let d = 0; d <= 7; d++) { const dd = (day + d) % 7, start = (day + d) * 1440 + opens(dd); if (dd >= 1 && dd <= 5 && start > t) return { name, open: false, mins: start - t }; }
  return { name, open: false, mins: 0 };
}
/**
 * The kill zones for a moment on the New York clock (`t` = minutes since Sunday 00:00 there).
 * Markets are shut from Friday 17:00 to Sunday 17:00 New York, so a zone inside that gap does not count.
 */
export function zoneClocks(t: number): ZoneClock[] {
  const trading = (m: number) => { const x = ((m % WEEK) + WEEK) % WEEK; return x >= 17 * 60 && x < 5 * 1440 + 17 * 60; };
  return ZONES.map(([name, from, to]) => {
    for (let d = -1; d <= 8; d++) {
      const a = Math.floor(t / 1440) * 1440 + d * 1440 + from, b = a + (to - from);
      if (!trading(a)) continue;
      if (t >= a && t < b) return { name, on: true, mins: b - t };
      if (a > t) return { name, on: false, mins: a - t };
    }
    return { name, on: false, mins: 0 };
  });
}
/** "2h 05m", "45m" */
export const span = (mins: number) => { const m = Math.max(0, Math.round(mins)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60; return d ? `${d}d ${h}h` : h ? `${h}h ${String(r).padStart(2, '0')}m` : `${r}m`; };
