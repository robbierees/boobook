import { describe, expect, it } from 'vitest';
import { sessionsBetween } from '../shared/sessions';

describe('sessionsBetween over many years', () => {
  it('reaches the last day asked for, however long the stretch', () => {
    const from = Date.UTC(2015, 0, 1) / 1000, to = Date.UTC(2031, 5, 13, 12) / 1000; // a Friday evening in Sydney
    const s = sessionsBetween(from, to, 'Australia/Sydney', '10:00', '16:00');
    expect(new Date(s[s.length - 1].open * 1000).toISOString()).toBe('2031-06-13T00:00:00.000Z');
    expect(s.length).toBeGreaterThan(16.4 * 260);
    // and a short stretch is no different from the same days inside the long one
    const week = sessionsBetween(to - 7 * 86400, to, 'Australia/Sydney', '10:00', '16:00');
    expect(week).toEqual(s.slice(-week.length));
  });
});
