import { describe, expect, it } from 'vitest';
import { marketState, openSpells, partsIn } from '../shared/sessions';

/** The slow way: ask the system for every single moment. */
function asked(tz: string, ms: number) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }), p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second, weekday: p.weekday };
}
const ZONES = ['Australia/Brisbane', 'Australia/Sydney', 'Australia/Lord_Howe', 'Australia/Eucla', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Tokyo', 'Pacific/Auckland', 'UTC'];

describe('clock times', () => {
  it('match the system in every zone, at random moments and around every clock change', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, from = Date.UTC(2000, 0, 1), to = Date.UTC(2030, 0, 1);
    for (const tz of ZONES) {
      for (let i = 0; i < 400; i++) { const ms = Math.floor(from + rnd() * (to - from)); expect(partsIn(tz, ms)).toEqual(asked(tz, ms)); }
      let last: number | undefined;
      for (let h = Date.UTC(2025, 0, 1); h < Date.UTC(2027, 0, 1); h += 6 * 3600000) {
        const p = asked(tz, h), off = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - h;
        if (last !== undefined && off !== last) for (let m = h - 6 * 3600000; m <= h; m += 61000) expect(partsIn(tz, m)).toEqual(asked(tz, m));
        last = off;
      }
    }
    expect(() => partsIn('Not/AZone', 0)).toThrow();
  }, 60000);

  it('answers a week of trading hours quickly', () => {
    const day = 86400, h = { tz: 'America/New_York', intervals: [0, 1, 2, 3, 4].map((d) => ({ start: d * day + 17 * 3600, end: (d + 1) * day + 17 * 3600 - 60 })), holidays: [{ name: 'x', day: 20812, tz: 'America/New_York', start: 0, end: day, yearly: false }] } as never;
    const a = performance.now(); for (let i = 0; i < 5; i++) { marketState(h, 1798700000 + i); openSpells(h, 1798700000 + i); }
    expect(performance.now() - a).toBeLessThan(1500);
  });
});
