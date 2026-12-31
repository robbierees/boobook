import { describe, expect, it } from 'vitest';
import { lookHours, looksReleased } from '../shared/looks';
import { nextAlertLook } from '../server/watch';

const TZ = 'Australia/Brisbane';
const at = (h: number, m = 0, day = 31) => Date.UTC(2026, 11, day, h - 10, m) / 1000; // Brisbane clock time
/** Walk a whole day minute by minute with something always waiting, and note when each look goes. */
const spend = (from: string, to: string, most: number, startH = 0) => {
  const times: number[] = [];
  for (let i = 0; i < 1440; i++) { const now = at(startH, i), h = lookHours(from, to, TZ, now); if (times.filter((t) => t >= h.countFrom).length < looksReleased(h, most)) times.push(now); }
  return times.map((t) => new Date(t * 1000).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }));
};

describe('the AI watcher spreads its looks', () => {
  it('spends 8 looks evenly from 7am to 11pm, none overnight', () => {
    expect(spend('07:00', '23:00', 8)).toEqual(['07:00', '09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00']);
    expect(spend('07:00', '23:00', 6)).toEqual(['07:00', '09:40', '12:20', '15:00', '17:40', '20:20']);
  });
  it('works for hours that run past midnight, without a second helping at midnight', () => {
    expect(spend('18:00', '02:00', 4, 12)).toEqual(['18:00', '20:00', '22:00', '00:00']);
    expect(lookHours('18:00', '02:00', TZ, at(1)).open).toBe(true);
    expect(lookHours('18:00', '02:00', TZ, at(3)).open).toBe(false);
  });
  it('looks already used before the hours opened still count', () => {
    expect(lookHours('07:00', '23:00', TZ, at(9)).countFrom).toBe(at(0));
    expect(lookHours('07:00', '23:00', TZ, at(6, 59)).open).toBe(false);
    expect(lookHours('07:00', '23:00', TZ, at(23)).open).toBe(false);
  });
  it('unused looks stay available, and never more than the most', () => {
    const h = lookHours('07:00', '23:00', TZ, at(22, 59));
    expect(looksReleased(h, 6)).toBe(6); expect(looksReleased(h, 0)).toBe(0); expect(looksReleased(h, NaN)).toBe(0);
  });
  it('empty, broken or equal hours mean the whole day', () => {
    for (const [f, t] of [['', ''], ['x', '23:00'], ['25:00', '23:00'], ['09:00', '09:00']]) expect(lookHours(f, t, TZ, at(3))).toMatchObject({ open: true, length: 1440, elapsed: 180, countFrom: at(0) });
  });
  it('an alert that waited too long for a look is dropped', () => {
    const a = { symbol: 'US500', owner: 'ai', active: false, triggeredAt: 10000 };
    expect(nextAlertLook([a], new Map(), 0, 10000 + 44 * 60)).toBe(a);
    expect(nextAlertLook([a], new Map(), 0, 10000 + 46 * 60)).toBeUndefined();
  });
});
