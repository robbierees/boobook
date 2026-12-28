import { describe, expect, it } from 'vitest';
import { runZone, zoneSessionFor } from '../shared/zone';
import { sessionsBetween } from '../shared/sessions';
import type { Candle } from '../shared/types';

// A pretend market in UTC with a 10:00-16:00 session, in 15-minute candles. Each day is flat at its
// opening price except for the candles named in `at` (minutes after the open -> price from then on).
const DAY0 = Date.UTC(2026, 0, 5) / 1000; // a Monday
function day(n: number, open: number, at: Record<number, number>, close?: number): Candle[] {
  const out: Candle[] = []; let p = open;
  const base = DAY0 + n * 86400 + 10 * 3600;
  for (let m = 0; m < 360; m += 15) {
    if (at[m] !== undefined) p = at[m];
    const c = m === 345 && close !== undefined ? close : p;
    out.push({ time: base + m * 60, open: p, high: Math.max(p, c) + 1, low: Math.min(p, c) - 1, close: c, volume: 1 });
  }
  return out;
}
const weekdays = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25];
const sess = (bars: Candle[]) => sessionsBetween(bars[0].time, bars[bars.length - 1].time + 900, 'UTC', '10:00', '16:00');
const OFF = { usual: 2, trend: 2, buffer: false, stop: false };

// Three quiet days that are 1% above the open at 10:30 and close 100, 102, 104 (so the trend is up on day four).
const lead = () => [...day(0, 100, { 30: 101, 45: 100 }, 100), ...day(1, 100, { 30: 101, 45: 100 }, 102), ...day(2, 100, { 30: 101, 45: 100 }, 104)];

describe('Daytrader Zone rules', () => {
  it('builds the zone from earlier sessions and goes long above it with the trend up', () => {
    const bars = [...lead(), ...day(3, 105, { 30: 107, 60: 104.5 })];
    const s = runZone(bars, sess(bars), OFF)[3];
    expect(s.trend).toBe(1);                       // 104 is above the average of 100 and 102
    expect(s.prevClose).toBe(104);
    expect(s.steps[0].upper).toBeCloseTo(105 * 1.01, 6); // higher of open 105 and close 104, plus the usual 1%
    expect(s.steps[0].lower).toBeCloseTo(104 * 0.99, 6);
    expect(s.trades).toHaveLength(1);
    const t = s.trades[0];
    expect([t.side, t.entryPrice, t.entryTime]).toEqual([1, 107, s.start + 1800]);
    expect([t.reason, t.exitPrice, t.exitTime]).toEqual(['zone', 104.5, s.start + 3600]); // back inside at 11:00
    expect(t.resultPct).toBeCloseTo((104.5 / 107 - 1) * 100, 6);
  });

  it('is flat at the session close', () => {
    const bars = [...lead(), ...day(3, 105, { 30: 107 }, 108), ...day(4, 108, {})];
    const t = runZone(bars, sess(bars), OFF)[3].trades[0];
    expect([t.reason, t.exitPrice]).toEqual(['close', 108]);
  });

  it('takes no trade against the daily trend, and none below the zone when the trend is up', () => {
    const bars = [...lead(), ...day(3, 105, { 30: 99 })]; // far below the zone, but the trend is up
    expect(runZone(bars, sess(bars), OFF)[3].trades).toHaveLength(0);
  });

  it('the exit buffer keeps a trade that is only just back inside the zone', () => {
    const bars = [...lead(), ...day(3, 105, { 30: 107, 60: 104.9 })]; // 0.1 inside the 105 edge; a quarter ATR is about 0.5
    expect(runZone(bars, sess(bars), OFF)[3].trades[0].reason).toBe('zone');
    expect(runZone(bars, sess(bars), { ...OFF, buffer: true })[3].trades[0].reason).not.toBe('zone');
  });

  it('with the stop on, waits for 14 session ranges, then stops a trade out at half the usual range', () => {
    const few = [...lead(), ...day(3, 105, { 30: 107 })];
    expect(runZone(few, sess(few), { ...OFF, stop: true })[3].trades).toHaveLength(0);
    // 16 rising days, each with a 2-point high-to-low range, then a day that breaks out and falls back hard
    let bars: Candle[] = [];
    for (let i = 0; i < 16; i++) bars = bars.concat(day(weekdays[i], 100 + i, { 30: (100 + i) * 1.01, 45: 100 + i }, 100 + i));
    bars = bars.concat(day(weekdays[16], 116, { 30: 119, 45: 110 }));
    const s = runZone(bars, sess(bars), { ...OFF, stop: true })[16];
    expect(s.stopDistance).toBeGreaterThan(0);
    const t = s.trades[0];
    expect(t.stop).toBeCloseTo(119 - s.stopDistance!, 6);
    expect(t.reason).toBe('stop');
    expect(t.exitTime).toBe(s.start + 2700);           // the very next candle
    expect(t.exitPrice).toBe(Math.min(110, t.stop!));   // gapped through: filled at that candle's open
  });

  it('never uses a candle that has not happened yet', () => {
    let bars: Candle[] = [];
    for (let i = 0; i < 12; i++) bars = bars.concat(day(weekdays[i], 100 + (i % 3) * 2, { 30: 103 + i, 90: 100 + i, 180: 104 + i }, 101 + i));
    const full = runZone(bars, sess(bars), OFF);
    for (const cut of [24 * 5 + 7, 24 * 8 + 3, 24 * 10 + 20]) {
      const part = runZone(bars.slice(0, cut), sess(bars), OFF);
      const done = part.slice(0, -1); // every finished session must match exactly
      expect(done).toEqual(full.slice(0, done.length));
      const last = part[part.length - 1], same = full[part.length - 1];
      expect(last.steps).toEqual(same.steps.filter((x) => x.time <= bars[cut - 1].time));
      expect(last.trades.map((t) => [t.entryTime, t.entryPrice])).toEqual(same.trades.filter((t) => t.entryTime <= bars[cut - 1].time).map((t) => [t.entryTime, t.entryPrice]));
    }
  });

  it('reads each index on its own cash session', () => {
    expect(zoneSessionFor('GER40', 'Auto')).toEqual({ tz: 'Europe/Berlin', open: '09:00', close: '17:30', tested: true });
    expect(zoneSessionFor('US500', 'Auto')).toEqual({ tz: 'America/New_York', open: '09:30', close: '16:00', tested: true });
    expect(zoneSessionFor('NAS100', 'Auto').tested).toBe(true);
    expect(zoneSessionFor('AUS200', 'Auto')).toEqual({ tz: 'Australia/Sydney', open: '10:00', close: '16:00', tested: false });
    expect(zoneSessionFor('AUS200', 'GER40: 09:00-17:30 Frankfurt').tz).toBe('Europe/Berlin');
  });
});
