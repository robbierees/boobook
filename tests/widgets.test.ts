import { describe, expect, it } from 'vitest';
import { COLS, arrange, cityClock, faceOf, freeSpot, moveTo, packSize, resizeTo, settle, span, weekMinute, zoneClocks, type Box } from '../shared/widgets';

const b = (id: string, x: number, y: number, w: number, h: number): Box => ({ id, x, y, w, h });
const overlap = (l: Box[]) => l.some((p) => l.some((q) => p.id !== q.id && p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h));
const at = (l: Box[], id: string) => { const i = l.find((x) => x.id === id)!; return [i.x, i.y, i.w, i.h]; };

describe('widgets: where each one sits', () => {
  it('slides widgets up and never leaves two overlapping', () => {
    const out = settle([b('a', 0, 5, 6, 3), b('b', 6, 9, 6, 2), b('c', 0, 20, 12, 2)]);
    expect(at(out, 'a')).toEqual([0, 0, 6, 3]);      // nothing above it: goes to the top
    expect(at(out, 'b')).toEqual([6, 0, 6, 2]);      // beside a, also to the top
    expect(at(out, 'c')).toEqual([0, 3, 12, 2]);     // full width: stops under the taller of the two (a ends at row 3)
    expect(overlap(out)).toBe(false);
  });
  it('dragging one onto another pushes the other down, and gives the list back in the same order', () => {
    const start = [b('a', 0, 0, 6, 3), b('b', 6, 0, 6, 3), b('c', 0, 3, 6, 2)];
    const out = moveTo(start, 'c', 6, 0);               // drop c on b's top-left corner
    expect(out.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(at(out, 'c')).toEqual([6, 0, 6, 2]);        // the dragged one takes the spot
    expect(at(out, 'b')).toEqual([6, 2, 6, 3]);        // b sits straight under it
    expect(at(out, 'a')).toEqual([0, 0, 6, 3]);        // a was not in the way
    expect(overlap(out)).toBe(false);
  });
  it('keeps a dragged widget on the board and resizing pushes neighbours', () => {
    expect(at(moveTo([b('a', 0, 0, 4, 2)], 'a', 99, -5), 'a')).toEqual([COLS - 4, 0, 4, 2]);   // past the right edge and above the top
    const out = resizeTo([b('a', 0, 0, 4, 2), b('b', 0, 2, 4, 2), b('c', 4, 0, 4, 2)], 'a', 8, 4);
    expect(at(out, 'a')).toEqual([0, 0, 8, 4]);
    expect(at(out, 'b')).toEqual([0, 4, 4, 2]);        // under the now taller a
    expect(at(out, 'c')).toEqual([4, 4, 4, 2]);        // a grew over it, so it drops below too
    expect(at(resizeTo([b('a', 8, 0, 4, 2)], 'a', 30, 0), 'a')).toEqual([8, 0, 4, 1]); // cannot grow past the edge or shrink to nothing
    expect(overlap(out)).toBe(false);
  });
  it('never overlaps, whatever is dragged where (1,000 random boards)', () => {
    let seed = 7; const r = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let k = 0; k < 1000; k++) {
      const list = settle(Array.from({ length: 2 + r(9) }, (_, i) => b(`w${i}`, r(12), r(20), 1 + r(12), 1 + r(8))));
      expect(overlap(list)).toBe(false);
      const id = `w${r(list.length)}`, moved = r(2) ? moveTo(list, id, r(14) - 1, r(24) - 2) : resizeTo(list, id, r(14), r(10));
      expect(overlap(moved)).toBe(false);
      expect(moved.every((x) => x.x >= 0 && x.x + x.w <= COLS && x.y >= 0 && x.w >= 2 && x.h >= 1)).toBe(true);
      expect(moved.map((x) => x.id)).toEqual(list.map((x) => x.id));
      expect(settle(moved)).toEqual(moved);             // already settled: settling again changes nothing
    }
  });
  it('finds the first free spot for a new widget', () => {
    const list = [b('a', 0, 0, 8, 3), b('b', 8, 0, 4, 6)];
    expect(freeSpot(list, 4, 2)).toEqual({ x: 0, y: 3 });   // nothing fits beside them on rows 0-2
    expect(freeSpot([b('a', 0, 0, 8, 3)], 4, 2)).toEqual({ x: 8, y: 0 });
    expect(freeSpot([], 3, 2)).toEqual({ x: 0, y: 0 });
  });
  it('gives older screens (no x and y, heights in quarter-screens) their spots, and leaves placed widgets alone', () => {
    const old = [{ id: 'charts', w: 8, h: 3 }, { id: 'depth', w: 4, h: 2 }, { id: 'trades', w: 4, h: 2 }, { id: 'orders', w: 8, h: 1 }];
    const out = arrange(old);
    expect(at(out, 'charts')).toEqual([0, 0, 8, 9]);   // 3 quarters = 9 of 12 rows
    expect(at(out, 'depth')).toEqual([8, 0, 4, 6]);
    expect(at(out, 'trades')).toEqual([8, 6, 4, 6]);
    expect(at(out, 'orders')).toEqual([0, 9, 8, 3]);
    expect(overlap(out)).toBe(false);
    expect(arrange(out)).toEqual(out);                 // a second pass changes nothing
    const mixed = arrange([...out, { id: 'new', w: 3, h: 1 }]);
    expect(at(mixed, 'charts')).toEqual([0, 0, 8, 9]);
    expect(overlap(mixed)).toBe(false);
  });
  it('picks how much a widget shows from its size, and turns a size back into pack units', () => {
    expect(faceOf(3, 3)).toBe('small'); expect(faceOf(12, 2)).toBe('small'); expect(faceOf(2, 6)).toBe('small');
    expect(faceOf(4, 5)).toBe('medium'); expect(faceOf(3, 6)).toBe('medium');
    expect(faceOf(6, 6)).toBe('large'); expect(faceOf(12, 12)).toBe('large');
    expect(packSize(8, 9)).toEqual({ w: 8, h: 3 }); expect(packSize(5, 1)).toEqual({ w: 4, h: 1 }); expect(packSize(11, 30)).toEqual({ w: 12, h: 4 });
  });
});

describe('widgets: the sessions clock', () => {
  const M = (day: number, h: number, m = 0) => day * 1440 + h * 60 + m; // day 0 = Sunday
  it('reads the week minute on a city\'s own clock, daylight saving included', () => {
    // Wed 1 July 2026 12:00 UTC = 08:00 in New York (summer, UTC-4); Wed 13 January 2027 12:00 UTC = 07:00 there (winter, UTC-5)
    expect(weekMinute(new Date(Date.UTC(2026, 6, 1, 12)), 'America/New_York')).toBe(M(3, 8));
    expect(weekMinute(new Date(Date.UTC(2027, 0, 13, 12)), 'America/New_York')).toBe(M(3, 7));
    expect(weekMinute(new Date(Date.UTC(2026, 6, 1, 12)), 'Australia/Sydney')).toBe(M(3, 22));   // UTC+10 in July
    expect(weekMinute(new Date(Date.UTC(2027, 0, 13, 12)), 'Australia/Sydney')).toBe(M(3, 23));  // UTC+11 in January
  });
  it('counts down a city\'s day: open, shut for the night, shut for the weekend', () => {
    expect(cityClock('London', M(2, 9, 30), 8, 17)).toEqual({ name: 'London', open: true, mins: 450 });      // Tue 09:30: 7h30 to 17:00
    expect(cityClock('London', M(2, 17), 8, 17)).toEqual({ name: 'London', open: false, mins: 15 * 60 });   // closing minute: opens 08:00 Wed
    expect(cityClock('London', M(2, 6), 8, 17)).toEqual({ name: 'London', open: false, mins: 120 });        // before the open, same day
    expect(cityClock('London', M(5, 18), 8, 17)).toEqual({ name: 'London', open: false, mins: 6 * 60 + 2 * 1440 + 8 * 60 }); // Fri 18:00 to Mon 08:00
    expect(cityClock('London', M(6, 12), 8, 17).open).toBe(false);                                           // Saturday noon is shut
    expect(cityClock('London', M(0, 10), 8, 17)).toEqual({ name: 'London', open: false, mins: 22 * 60 });   // Sun 10:00 to Mon 08:00
  });
  it('knows which kill zone is on and how long to the next, skipping the weekend gap', () => {
    const z = (t: number) => Object.fromEntries(zoneClocks(t).map((x) => [x.name.split(' ')[0], [x.on, x.mins]]));
    expect(z(M(3, 8))).toEqual({ Asian: [false, 12 * 60], London: [false, 18 * 60], New: [true, 120] });   // Wed 08:00 New York
    expect(z(M(3, 3, 30))).toMatchObject({ London: [true, 90], New: [false, 210] });
    expect(z(M(3, 21))).toMatchObject({ Asian: [true, 180] });
    // Friday 20:00 New York: markets shut at 17:00, so the Asian zone tonight and Saturday's do not count. Next is Sunday 20:00.
    expect(z(M(5, 20))).toMatchObject({ Asian: [false, 2 * 1440] });
    expect(z(M(5, 20)).London).toEqual([false, 6 * 60 + 2 * 1440]);                                         // Monday 02:00
    expect(z(M(0, 21))).toMatchObject({ Asian: [true, 180] });                                               // Sunday evening is Monday in Asia: on
    expect(z(M(6, 8)).New).toEqual([false, 2 * 1440 - 60]);                                                 // Sat 08:00 to Mon 07:00
  });
  it('writes a countdown people can read', () => {
    expect(span(45)).toBe('45m'); expect(span(125)).toBe('2h 05m'); expect(span(2 * 1440 + 90)).toBe('2d 1h'); expect(span(-5)).toBe('0m');
  });
});
