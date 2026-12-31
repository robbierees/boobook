import { expect, it } from 'vitest';
import { CASH_START, sessionStarts, tradingDayStart } from '../shared/sessions';
import vwap from '../shared/indicators/plugins/vwap';
import { defaultParams } from '../shared/indicators/api';
const u = (s: string) => Date.parse(`${s}Z`) / 1000, iso = (t?: number) => new Date(t! * 1000).toISOString().slice(0, 16);
it('starts the day at 5pm New York, in winter and in summer', () => {
  const f = tradingDayStart([{ time: u('2026-12-30T22:00') }]);
  expect(iso(f(u('2026-12-31T21:59')))).toBe('2026-12-30T22:00'); expect(iso(f(u('2026-12-31T22:00')))).toBe('2026-12-31T22:00');
  expect(iso(f(u('2026-07-15T20:59')))).toBe('2026-07-14T21:00'); expect(iso(f(u('2026-07-15T21:00')))).toBe('2026-07-15T21:00');
  // the night New York's clocks change: one day, one start
  expect(iso(f(u('2026-03-08T03:00')))).toBe('2026-03-07T22:00'); expect(iso(f(u('2026-03-08T20:30')))).toBe('2026-03-07T22:00'); expect(iso(f(u('2026-03-08T21:00')))).toBe('2026-03-08T21:00');
});
it('follows an exchange whose day starts at midnight UTC, weekends too', () => {
  const f = tradingDayStart([{ time: u('2026-12-25T00:00') }]);
  expect(iso(f(u('2026-12-26T00:15')))).toBe('2026-12-26T00:00'); expect(iso(f(u('2026-12-27T23:45')))).toBe('2026-12-27T00:00');
});
it('can still start with the session chosen in Settings', () => {
  const c = [{ time: u('2026-12-29T20:00') }, { time: u('2026-12-31T05:00') }], f = sessionStarts(c, CASH_START, [], { tz: 'Australia/Sydney', open: '10:00', close: '16:00' });
  expect(iso(f(u('2026-12-29T23:00')))).toBe('2026-12-29T23:00'); expect(iso(f(u('2026-12-30T22:45')))).toBe('2026-12-29T23:00'); expect(iso(f(u('2026-12-30T23:00')))).toBe('2026-12-30T23:00');
});
it('VWAP by hand: a new line at the new day, weighted by volume', () => {
  const k = (time: number, p: number, volume: number) => ({ time, open: p, high: p + 3, low: p - 3, close: p, volume });
  const candles = [k(u('2026-12-30T21:45'), 50, 9), k(u('2026-12-30T22:00'), 100, 1), k(u('2026-12-30T22:15'), 200, 3)];
  const out = vwap.compute({ symbol: 'X', tf: '15m', candles, params: defaultParams(vwap), other: () => [{ time: u('2026-12-29T22:00') }] as never, session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } }).lines!;
  expect(out.map((l) => l.points.map((p) => p.value))).toEqual([[50], [100, 175]]);
});
