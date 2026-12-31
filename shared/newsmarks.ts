// The big economic announcements marked along the bottom of the charts: this week's calendar, and the ones written down in earlier weeks.
export interface NewsMark { title: string; currency: string; time: number; impact: string; forecast?: string; previous?: string }
type Kept = NewsMark & { /** when this copy read it */ seen?: number };
const key = (e: NewsMark) => `${e.time}|${e.currency}|${e.title}`;

/**
 * One list, oldest first, high impact only. Inside the week the calendar covers now, the calendar is right and anything it no longer has was
 * moved or cancelled. Before that, an announcement that turned up again at a new time while its old time was still ahead was moved: the old one goes.
 */
export function newsMarks(kept: Kept[], calendar: NewsMark[]): NewsMark[] {
  const all = new Map<string, { e: NewsMark; first: number }>();
  for (const { seen = 0, ...e } of kept) { const had = all.get(key(e)); all.set(key(e), { e, first: Math.min(had?.first ?? seen, seen) }); }
  const from = Math.min(...calendar.map((e) => e.time)), to = Math.max(...calendar.map((e) => e.time)), old = [...all.values()].filter(({ e }) => !calendar.length || e.time < from || e.time > to);
  const stays = old.filter((a) => !old.some((b) => b !== a && b.e.title === a.e.title && b.e.currency === a.e.currency && b.first > a.first && b.first < a.e.time && Math.abs(b.e.time - a.e.time) < 3 * 86400));
  const out = new Map([...stays.map(({ e }) => e), ...calendar].map((e) => [key(e), e]));
  return [...out.values()].filter((e) => e.impact === 'High').sort((a, b) => a.time - b.time);
}

export interface Flag { x: number; w: number; label: string; events: NewsMark[] }
/** Puts the marks on a chart. Ones that would sit on top of each other share a flag. `at` gives the place of a moment, `width` that of some words. */
export function flags(events: NewsMark[], at: (time: number) => number | null, right: number, width: (words: string) => number): Flag[] {
  const out: Flag[] = [], label = (l: NewsMark[]) => { const c = [...new Set(l.map((e) => e.currency))]; return `${c.length > 2 ? 'News' : c.join(' ')}${l.length > 1 ? ` ${l.length}` : ''}`; };
  for (const e of events) {
    const x = at(e.time); if (x === null || x < 0 || x > right) continue;
    const last = out[out.length - 1], w = width(label([e])) + 12;
    if (last && x - w / 2 < last.x + last.w / 2 + 3) { last.events.push(e); last.label = label(last.events); last.w = width(last.label) + 12; } else out.push({ x, w, label: label([e]), events: [e] });
  }
  return out;
}
