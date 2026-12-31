import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.MYCHARTS_DATA = `${process.env.TEMP || process.env.TMPDIR || '/tmp'}/mycharts-hours-${process.pid}`; }); // never the real data folder
import { holidayAt, marketState, openSpells, sessionOpenSince, type TradingHours } from '../shared/sessions';
import { holidaysOf } from '../server/feed/ctrader';

const t = (iso: string) => Date.parse(iso) / 1000, H = 3600, D = 86400, day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
// a Sydney index: 9:50 to 16:30, then 17:10 to 7:00 the next morning, Monday to Friday
const week = [1, 2, 3, 4, 5].flatMap((d) => [{ start: d * D + 9 * H + 3000, end: d * D + 16 * H + 1800 }, { start: d * D + 17 * H + 600, end: (d + 1) * D + 7 * H }]);
const syd: TradingHours = { tz: 'Australia/Sydney', intervals: week, holidays: holidaysOf([
  { holidayId: 1, name: 'New Year half day', scheduleTimeZone: 'Australia/Sydney', holidayDate: day('2026-12-31'), isRecurring: false, startSecond: 14 * H + 1800, endSecond: D },
  { holidayId: 2, name: 'New Year', scheduleTimeZone: 'Australia/Sydney', holidayDate: day('2024-01-01'), isRecurring: true },
  { holidayId: 3, name: 'New Year night', scheduleTimeZone: 'Australia/Sydney', holidayDate: day('2027-01-02'), isRecurring: false }, // Friday's night session would otherwise run on after midnight
]) };

describe('trading hours with holidays', () => {
  it('open, and shuts early on a half day', () => {
    const s = marketState(syd, t('2026-12-31T02:00:00Z')); // 1pm Sydney
    expect(s).toEqual({ open: true, changes: t('2026-12-31T03:30:00Z'), since: t('2026-12-30T22:50:00Z') });
  });
  it('shut by the holiday, right through the yearly one and the weekend', () => {
    const s = marketState(syd, t('2026-12-31T07:03:00Z')); // 6:03pm Sydney: open on a normal Thursday
    expect(s.open).toBe(false); expect(s.holiday).toBe('New Year half day'); expect(s.changes).toBe(t('2027-01-03T22:50:00Z')); // Monday 9:50
    expect(sessionOpenSince({ ...syd, holidays: [] }, t('2026-12-31T07:03:00Z'))).not.toBeNull();
    expect(holidayAt(syd, t('2027-01-01T01:00:00Z'))?.name).toBe('New Year'); // yearly, entered for 2024
    expect(holidayAt(syd, t('2027-01-03T01:00:00Z'))).toBeNull();
  });
  it('lists the week, and follows daylight saving', () => {
    const w = openSpells({ ...syd, holidays: [] }, t('2026-07-05T00:00:00Z')); expect(w).toHaveLength(10); expect(w[0]).toEqual({ open: t('2026-07-05T23:50:00Z'), shut: t('2026-07-06T06:30:00Z') }); // Sydney winter
    expect(openSpells({ ...syd, holidays: [] }, t('2026-01-04T00:00:00Z'))[0].open).toBe(t('2026-01-04T22:50:00Z')); // summer, one hour earlier
  });
  it('a market that never shuts has no next change, and one-minute breaks are left out', () => {
    expect(marketState({ tz: 'UTC', intervals: [{ start: 0, end: 7 * D }] }, t('2026-12-31T07:00:00Z'))).toMatchObject({ open: true }); expect(marketState({ tz: 'UTC', intervals: [{ start: 0, end: 7 * D }] }, t('2026-12-31T07:00:00Z')).changes).toBeUndefined();
    expect(openSpells({ tz: 'UTC', intervals: [{ start: 0, end: 7 * D }] }, t('2026-12-31T07:00:00Z'))).toHaveLength(1);
  });
  it('reads what the broker sends, and drops what makes no sense', () => {
    expect(holidaysOf(undefined)).toEqual([]); expect(holidaysOf([{ name: 'x' }, { holidayDate: 'soon' }])).toEqual([]);
    expect(holidaysOf([{ name: 'All day', holidayDate: '20818', isRecurring: false, startSecond: 0, endSecond: 0, scheduleTimeZone: 'UTC' }])[0]).toEqual({ name: 'All day', tz: 'UTC', day: 20818, yearly: false, start: 0, end: D });
  });
  it('says it in one sentence, and says nothing when the connection gives no hours', async () => {
    const { App } = await import('../server/app'), app = Object.create(App.prototype) as any; app.settings = { timezone: 'Australia/Brisbane' };
    const now = vi.spyOn(Date, 'now').mockReturnValue(t('2026-12-31T07:03:00Z') * 1000);
    app.feed = { tradingHours: async () => syd }; expect(await app.hoursInWords('AUS200')).toBe('AUS200 is SHUT (New Year half day) and opens again 04/01/2027 08:50. Nothing can be traded on it until then.');
    app.feed = {}; expect(await app.hoursInWords('AUS200')).toBe(''); expect(await app.marketHours('AUS200')).toBe(null); now.mockRestore();
  });
  it('inside its hours but silent for half an hour is not called open', async () => {
    const { App } = await import('../server/app'), app = Object.create(App.prototype) as any; app.settings = { timezone: 'Australia/Brisbane' }; app.feed = { tradingHours: async () => ({ ...syd, holidays: [] }) };
    const now = vi.spyOn(Date, 'now').mockReturnValue(t('2026-12-31T07:50:00Z') * 1000); let last = '2026-12-31T03:25:00Z'; app.closedCandles = async () => [{ time: t(last) }];
    expect((await app.marketHours('AUS200')).quiet).toBe(t('2026-12-31T03:30:00Z')); expect(await app.hoursInWords('AUS200')).toMatch(/no price since 31\/12\/2026 13:30: treat it as SHUT/);
    last = '2026-12-31T07:40:00Z'; expect((await app.marketHours('AUS200')).quiet).toBeUndefined(); expect(await app.hoursInWords('AUS200')).toMatch(/^AUS200 is open since/); now.mockRestore();
  });
  it('matches when prices really stopped and started at Christmas 2026 (Pepperstone, 5-minute candles)', () => {
    // as the broker sends it: New York hours, holidays in Moscow time
    const daily = (open: number) => [0, 1, 2, 3, 4].map((d) => ({ start: d * D + open, end: (d + 1) * D + 17 * H - 60 })), tz = 'Europe/Moscow';
    const closed = { name: 'Closed', tz, day: day('2026-12-25'), yearly: false, start: 0, end: D };
    const eur: TradingHours = { tz: 'America/New_York', intervals: daily(17 * H + 60), holidays: [{ name: 'EC 22:55', tz, day: day('2026-12-24'), yearly: false, start: 22 * H + 3300, end: D }, closed] };
    expect(marketState(eur, t('2026-12-24T12:00:00Z')).changes).toBe(t('2026-12-24T19:55:00Z'));
    expect(marketState(eur, t('2026-12-24T19:56:00Z')).changes).toBe(t('2026-12-27T22:01:00Z')); // not the leftover hour from 9pm UTC on the 25th
    const us: TradingHours = { tz: 'America/New_York', intervals: daily(18 * H), holidays: [closed] }; expect(marketState(us, t('2026-12-25T21:30:00Z')).open).toBe(false); expect(marketState(us, t('2026-12-23T22:30:00Z'))).toMatchObject({ open: false, changes: t('2026-12-23T23:00:00Z') });
    expect(marketState({ ...us, holidays: [{ ...closed, start: 0, end: 9 * H }] }, t('2026-12-25T07:00:00Z')).open).toBe(true); // a late open is a real open
  });
  it('a jump in the hour after New York closes is not a break on a currency pair, but is on an index', async () => {
    const { App } = await import('../server/app'), app = new App() as any; app.feed.stop?.();
    const end = t('2026-12-30T22:30:00Z'), S: Record<string, number> = { '15m': 900, '1h': 3600, '4h': 14400, D: D, W: 7 * D };
    app.closedCandles = async (_s: string, tf: string, n: number) => Array.from({ length: n }, (_, i) => { const time = Math.floor(end / S[tf]) * S[tf] - (n - i) * S[tf], v = 100 + 3 * Math.sin(i / 5), low = tf === '15m' && i >= n - 2 ? 90 : v; return { time, open: v, close: low, high: Math.max(v, low) + 0.2, low: Math.min(v, low) - 0.2, volume: 1 }; });
    app.settings.watchlist = ['EURAUD', 'US500']; const rows = (await app.scan(true)).rows, of = (x: string) => rows.find((r: any) => r.symbol === x)!.events.filter((e: any) => e.tf === '15m' && e.time >= t('2026-12-30T22:00:00Z'));
    expect(of('EURAUD')).toHaveLength(0); expect(of('US500').length).toBeGreaterThan(0);
  });
});
