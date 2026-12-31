import { expect, it } from 'vitest';
import { opensOf, openWords, cashHours, OWN_OPEN } from '../shared/opens';
import { CASH_START } from '../shared/sessions';
import { timeStats } from '../shared/engine/scan';
import hour from '../shared/indicators/plugins/first-hour';
import gap from '../shared/indicators/plugins/gap';
import { defaultParams } from '../shared/indicators/api';
const u = (s: string) => Date.parse(`${s}Z`) / 1000, iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16), S = { tz: 'Australia/Sydney', open: '10:00', close: '16:00' };
/** Made-up 15-minute candles, one point higher each time, left out where `shut` says so. */
function bars(from: string, to: string, shut: (t: number, d: Date) => boolean = () => false) {
  const out = []; let p = 1000; for (let t = u(from); t < u(to); t += 900) { p++; if (!shut(t, new Date(t * 1000))) out.push({ time: t, open: p, high: p + 2, low: p - 2, close: p + 0.5, volume: 1 }); } return out;
}
const opens = (s: string, from: string, to: string) => opensOf(s, bars(from, to), 900, 'hour', OWN_OPEN, S).map((x) => iso(x.open)).filter((x) => x >= from && x < to);
const run = (p: typeof hour, symbol: string, candles: ReturnType<typeof bars>, more = {}) => p.compute({ symbol, tf: '15m', candles, params: { ...defaultParams(p), ...more }, other: () => [], session: S }).levels!;
const weekend = (_: number, d: Date) => d.getUTCDay() === 6 || (d.getUTCDay() === 5 && d.getUTCHours() >= 22) || (d.getUTCDay() === 0 && d.getUTCHours() < 22);

it('each index opens with its own exchange, in summer and in winter time', () => {
  const day = (s: string, d: string) => opens(s, `${d}T00:00`, `${d}T23:45`)[0]?.slice(11);
  expect(['AUS200', 'HK50', 'JPN225', 'US500', 'GER40', 'UK100', 'CA60', 'CN50', 'SCI25', 'HSTECH'].map((s) => day(s, '2026-12-15'))).toEqual(['23:00', '01:30', '00:00', '14:30', '08:00', '08:00', '14:30', '01:30', '01:00', '01:30']);
  expect(['AUS200', 'US500', 'GER40', 'UK100'].map((s) => day(s, '2026-07-15'))).toEqual(['00:00', '13:30', '07:00', '07:00']);
});
it('currencies, metals and energy open with London, and crypto with the new day, weekends too', () => {
  for (const s of ['AUDUSD', 'XAUUSD', 'SpotCrude', 'USDX', 'EURX']) expect(opens(s, '2026-12-18T00:00', '2026-12-21T12:00'), s).toEqual(['2026-12-18T08:00', '2026-12-21T08:00']);
  expect(opens('BTCUSD', '2026-12-18T00:00', '2026-12-21T12:00')).toEqual(['2026-12-18T00:00', '2026-12-19T00:00', '2026-12-20T00:00', '2026-12-21T00:00']);
});
it('a share whose code starts like an index is still a share', () => { expect(cashHours('GERN.US')).toBe(null); expect(opens('GERN.US', '2026-12-15T00:00', '2026-12-15T23:00')).toEqual(['2026-12-15T14:30']); });
it('anything else opens when it starts trading again, and a lunch break is not an open', () => {
  const c = bars('2026-12-14T00:00', '2026-12-16T12:00', (_, d) => d.getUTCHours() < 8 || d.getUTCHours() >= 16 || d.getUTCHours() === 12);
  expect(opensOf('ABC.SE', c, 900, 'hour', OWN_OPEN, S).map((x) => iso(x.open))).toEqual(['2026-12-15T08:00', '2026-12-16T08:00']);
});
it('Tokyo closed at 3pm until November 2024 and at 3:30pm since', () => {
  const o = opensOf('JPN225', bars('2024-10-31T00:00', '2024-11-07T00:00'), 900, 'hour', OWN_OPEN, S).map((x) => `${iso(x.open).slice(5, 10)} ${iso(x.close!).slice(11)}`);
  expect(o).toContain('11-01 06:00'); expect(o).toContain('11-06 06:30');
});
it('first-hour range: US500 from 9:30am New York, drawn only once the hour is over', () => {
  const c = bars('2026-12-14T20:00', '2026-12-15T20:00'), i = c.findIndex((k) => k.time === u('2026-12-15T14:30')), lv = run(hour, 'US500', c);
  expect(lv.map((l) => [iso(l.from), l.price])).toEqual([['2026-12-15T15:30', c[i + 3].high], ['2026-12-15T15:30', c[i].low]]);
  expect(run(hour, 'US500', c.slice(0, i + 4))).toEqual([]);
  expect(iso(run(hour, 'US500', c, { starts: CASH_START })[0].from)).toBe('2026-12-15T00:00');
});
it('opening gap: a currency only has one after the weekend', () => {
  const c = bars('2026-12-16T00:00', '2026-12-22T12:00', weekend), lv = run(gap, 'AUDUSD', c), i = c.findIndex((k) => k.time === u('2026-12-20T22:00'));
  expect(lv.map((l) => [l.price, iso(l.from)])).toEqual([[c[i - 1].close, '2026-12-20T22:00'], [c[i].open, '2026-12-20T22:00']]);
  expect(lv[1].label).toBe(`Open (gap +${((c[i].open / c[i - 1].close - 1) * 100).toFixed(2)}%)`);
  expect(run(gap, 'BTCUSD', bars('2026-12-16T00:00', '2026-12-22T12:00'))).toEqual([]);
});
it('opening gap: after a holiday it is measured from the last session that traded', () => {
  const c = bars('2026-12-22T00:00', '2026-12-29T20:00', (t, d) => weekend(t, d) || (t >= u('2026-12-24T22:00') && t < u('2026-12-27T22:00'))), lv = run(gap, 'US500', c).filter((l) => iso(l.from) === '2026-12-28T14:30');
  expect(lv.map((l) => l.price)).toEqual([c.find((k) => k.time === u('2026-12-24T20:45'))!.close, c.find((k) => k.time === u('2026-12-28T14:30'))!.open]);
});
it('no candle from the future: cutting the chart short never changes a line already drawn', () => {
  const c = bars('2026-12-14T00:00', '2026-12-22T12:00', weekend);
  for (const p of [hour, gap]) for (const s of ['US500', 'AUDUSD', 'AUS200', 'ABC.SE']) { const all = run(p, s, c); for (const cut of [200, 333, 420]) { const part = run(p, s, c.slice(0, cut)); expect(part.map((l) => [l.price, l.from, l.label])).toEqual(all.slice(0, part.length).map((l) => [l.price, l.from, l.label])); } }
});
it('first-hour figures: counted from the market\'s own open, finished whole sessions only', () => {
  // US500, July: New York opens at 13:30 UTC and shuts at 20:00. The hour from 13:30 runs 99 to 101.
  const day = (d: number, after: (h: number) => [number, number, number], from = 0, to = 24) => { const o = []; for (let t = u('2026-07-01T00:00') + d * 86400 + from * 3600, e = t + (to - from) * 3600; t < e; t += 900) { const h = ((t % 86400) / 3600), [high, low, close] = h >= 14.5 && h < 20 ? after(h) : h >= 13.5 && h < 14.5 ? [101, 99, 100] : [150, 50, 100]; o.push({ time: t, open: 100, high, low, close, volume: 1 }); } return o; };
  const quiet = (): [number, number, number] => [100.5, 99.5, 100], upHeld = (h: number): [number, number, number] => h >= 16 ? [103, 100, 102] : quiet(), upFailed = (h: number): [number, number, number] => h === 16 ? [103, 100, 102] : quiet(), downThenUp = (h: number): [number, number, number] => h === 16 ? [100, 97, 98] : h === 17 ? [103, 100, 102] : quiet(), oneCandle = (h: number): [number, number, number] => h === 16 ? [103, 97, 100] : quiet();
  // Wed 1 to Fri 10 July; the 4th and 5th are a weekend. The 9th stops at 17:00 UTC (a half day) and the 10th has not finished.
  const m15 = [...day(0, upHeld), ...day(1, upFailed), ...day(2, downThenUp), ...day(5, oneCandle), ...day(6, quiet), ...day(7, upHeld), ...day(8, upHeld, 0, 17), ...day(9, upHeld, 0, 18)];
  const h1 = Array.from({ length: 220 }, (_, i) => ({ time: u('2026-07-01T00:00') + i * 3600, open: 1, high: 2, low: 0, close: 1, volume: 1 }));
  expect(timeStats(h1, h1, 'UTC', 'US500', m15)!.firstHour).toEqual({ when: 'New York opens', sessions: 6, upOnlyPct: 50, downOnlyPct: 0, bothPct: 33, neitherPct: 17, firstBreakHeldPct: 50 });
  expect(timeStats(h1, h1, 'UTC', 'US500', [])!.firstHour).toBe(null);
});
it('says in words what opens', () => { expect(['AUS200', 'HK50', 'GER40', 'AUDUSD', 'XAUUSD', 'BTCUSD', 'Cocoa', 'BHP.AU', 'SAP.DE'].map(openWords)).toEqual(['Sydney opens', 'Hong Kong opens', 'Europe’s exchanges open', 'London opens', 'London opens', 'the new day begins (midnight UTC)', 'it opens', 'Sydney opens', 'it opens']); });
