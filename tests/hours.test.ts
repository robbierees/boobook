import { expect, it } from 'vitest';
import { groupHours, groupMarkets, hourName, onMyClock, pulse, waitName, type HourBar } from '../shared/hours';
import { profile } from '../shared/profile';
import type { Candle } from '../shared/types';
const day = (f: (h: number) => number, n = 50): HourBar[] => Array.from({ length: 24 }, (_, hour) => ({ hour, x: f(hour), n }));
it('moves a market\'s own hours to the reader\'s clock, half hours and midnight included', () => {
  const b = [{ hour: 9, x: 2, n: 40 }, { hour: 20, x: 1, n: 40 }]; // New York in January is UTC-5, Brisbane UTC+10
  expect(onMyClock(b, -5 * 3600, 10 * 3600).map((x) => x.hour)).toEqual([0, 11]); expect(onMyClock(b, -4 * 3600, 10 * 3600).map((x) => x.hour)).toEqual([10, 23]); expect(onMyClock(b, 0, 9.5 * 3600).map((x) => x.hour)).toEqual([5.5, 18.5]);
});
it('says what this hour is like and when that changes', () => {
  const b = day((h) => (h === 23 || h < 2 ? 1.5 : h === 14 ? 0.5 : 1));
  expect(pulse(b, 14.5)).toEqual({ kind: 'quiet', x: 0.5, at: 23, inHours: 8.5 }); expect(pulse(b, 23.25)).toEqual({ kind: 'busy', x: 1.5, at: 2, inHours: 2.75 }); expect(pulse(b, 1)).toMatchObject({ kind: 'busy', at: 2, inHours: 1 }); expect(pulse(b, 2).kind).toBe('usual');
});
it('never makes up an hour a market does not trade, and never loops for ever', () => {
  expect(pulse(day(() => 1).slice(8, 20), 3)).toEqual({ kind: 'shut', x: undefined }); expect(pulse(day((h) => (h === 10 ? 2 : 1)).slice(10, 12), 3.5)).toEqual({ kind: 'shut', x: undefined, at: 10, inHours: 6.5 }); expect(pulse([], 5)).toEqual({ kind: 'shut', x: undefined });
});
it('half hour clocks: the bar that started at 9:30 covers 10:15', () => { const b = [{ hour: 9.5, x: 1.4, n: 40 }, { hour: 10.5, x: 1, n: 40 }]; expect(pulse(b, 10.25)).toEqual({ kind: 'busy', x: 1.4, at: 10.5, inHours: 0.25 }); });
it('a group counts each market once and leaves out hours most of it does not trade', () => {
  const g = groupHours([day(() => 1, 400), day(() => 2, 40), day(() => 3, 40).slice(0, 5)]); expect(g[0].x).toBe(2); expect(g[12].x).toBe(1.5); expect(groupHours([day(() => 1), day(() => 1).slice(0, 3), day(() => 1).slice(0, 3)]).length).toBe(3);
});
it('picks the known markets whatever the broker calls them, then favourites', () => {
  const g = groupMarkets([{ name: 'EUR_USD', section: 'Forex' }, { name: 'NZDCAD', section: 'Forex' }, { name: 'USDJPY', section: 'Forex' }, { name: 'BTCUSD', section: 'Crypto' }, { name: 'BHP.AX', section: 'Shares and other' }], ['NZDCAD', 'BHP.AX']);
  expect(g[1].name).toBe('Crypto'); expect(g.map((x) => [x.id, x.markets])).toEqual([['fx', ['EUR_USD', 'USDJPY', 'NZDCAD']], ['other', ['BTCUSD']]]);
});
it('plain names', () => { expect([0, 9.5, 12, 23].map(hourName)).toEqual(['12 am', '9:30 am', '12 pm', '11 pm']); expect([0.5, 2, 8.25].map(waitName)).toEqual(['30 min', '2 h', '8 h 15 min']); });
it('the profile\'s hours come from the candles: an hour twice as big reads twice as big', () => {
  const t0 = Date.UTC(2026, 0, 5) / 1000, h1: Candle[] = [], d: Candle[] = [];
  for (let k = 0; k < 160; k++) { const s = t0 + k * 86400; d.push({ time: s, open: 100, high: 102, low: 98, close: 100 + (k % 2), volume: 1 }); for (let h = 0; h < 24; h++) { const r = h === 14 ? 1 : 0.5; h1.push({ time: s + h * 3600, open: 100, high: 100 + r, low: 100 - r, close: 100, volume: 1 }); } }
  const c = profile(d, h1, 'UTC')!.clock!; expect(c.byHour.length).toBe(24); const big = c.byHour.find((b) => b.hour === 14)!, rest = c.byHour.find((b) => b.hour === 3)!; expect(big.x / rest.x).toBeCloseTo(2, 5); expect(c.byHour.reduce((s, b) => s + b.x, 0) / 24).toBeCloseTo(1, 5); expect(big.n).toBeGreaterThan(100);
});
