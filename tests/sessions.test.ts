import { describe, expect, it } from 'vitest';
import { formatTime, marketOpenAt, sessionsBetween, tzOffsetSeconds, zonedToUnix } from '../shared/sessions';

const iso = (t: number) => new Date(t * 1000).toISOString();
const SYD = 'Australia/Sydney', BRIS = 'Australia/Brisbane';
const one = (y: number, m: number, d: number) => {
  const noon = Date.UTC(y, m - 1, d, 2, 0) / 1000;
  return sessionsBetween(noon - 3600, noon + 3600, SYD, '10:00', '16:00').find((s) => s.open <= noon + 6 * 3600 && s.close >= noon - 6 * 3600)!;
};

describe('daylight saving (ASX cash session 10:00-16:00 Sydney)', () => {
  it('summer (AEDT, UTC+11): opens 23:00 UTC the day before = 09:00 Brisbane', () => {
    const s = one(2026, 1, 15);
    expect(iso(s.open)).toBe('2026-01-14T23:00:00.000Z');
    expect(iso(s.close)).toBe('2026-01-15T05:00:00.000Z');
    expect(formatTime(s.open, BRIS, false)).toBe('09:00');
    expect(formatTime(s.close, BRIS, false)).toBe('15:00');
  });
  it('winter (AEST, UTC+10): opens 00:00 UTC = 10:00 Brisbane', () => {
    const s = one(2026, 7, 15);
    expect(iso(s.open)).toBe('2026-07-15T00:00:00.000Z');
    expect(iso(s.close)).toBe('2026-07-15T06:00:00.000Z');
    expect(formatTime(s.open, BRIS, false)).toBe('10:00');
  });
  it('switches on the right days: clocks go back Sun 5 Apr 2026, forward Sun 4 Oct 2026', () => {
    expect(iso(one(2026, 4, 2).open)).toBe('2026-04-01T23:00:00.000Z'); // Thu before: still summer time
    expect(iso(one(2026, 4, 6).open)).toBe('2026-04-06T00:00:00.000Z'); // Mon after: winter time
    expect(iso(one(2026, 10, 2).open)).toBe('2026-10-02T00:00:00.000Z'); // Fri before: winter time
    expect(iso(one(2026, 10, 5).open)).toBe('2026-10-04T23:00:00.000Z'); // Mon after: summer time
  });
  it('Brisbane never changes its clocks', () => {
    expect(tzOffsetSeconds(BRIS, Date.UTC(2026, 0, 15) / 1000)).toBe(36000);
    expect(tzOffsetSeconds(BRIS, Date.UTC(2026, 6, 15) / 1000)).toBe(36000);
    expect(tzOffsetSeconds(SYD, Date.UTC(2026, 0, 15) / 1000)).toBe(39600);
    expect(tzOffsetSeconds(SYD, Date.UTC(2026, 6, 15) / 1000)).toBe(36000);
  });
  it('skips weekends and every session is exactly six hours', () => {
    const from = Date.UTC(2026, 2, 20) / 1000, to = Date.UTC(2026, 3, 20) / 1000; // spans the April change
    const list = sessionsBetween(from, to, SYD, '10:00', '16:00');
    expect(list.length).toBeGreaterThan(18);
    for (const s of list) {
      expect(s.close - s.open).toBe(6 * 3600);
      const dow = new Date((s.open + tzOffsetSeconds(SYD, s.open)) * 1000).getUTCDay();
      expect(dow).not.toBe(0); expect(dow).not.toBe(6);
    }
  });
  it('zonedToUnix round-trips', () => {
    const t = zonedToUnix(BRIS, 2026, 12, 28, 14, 30);
    expect(formatTime(t, BRIS)).toBe('28/12/2026 14:30');
  });
  it('knows the weekend close', () => {
    expect(marketOpenAt(Date.UTC(2026, 10, 14, 12) / 1000)).toBe(false); // Saturday
    expect(marketOpenAt(Date.UTC(2026, 10, 11, 12) / 1000)).toBe(true); // Wednesday
  });
});
