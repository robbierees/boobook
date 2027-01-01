import { describe, expect, it } from 'vitest';
import { LEADS, daysOf, leadRow, nightsFor, openWords, overnight, sectorDays, sideOf, standing, strongest, sydneyDays, trendOf, type BeforeOpen, type Day } from '../shared/beforeopen';
import { exchangeFor, tradesOn } from '../shared/specialdays';
import type { Candle } from '../shared/types';

const day = (d: string, open: number, close: number): Day => ({ day: d, open, close }), T = (s: string) => Date.parse(s) / 1000, syd = exchangeFor('AUS200')!;
const c = (t: string, open: number, close: number): Candle => ({ time: T(t), open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 1 });
const dates = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2020, 0, 1) + i * 86400000).toISOString().slice(0, 10));

describe('before the open', () => {
  it('pairs each sector once, with at least three shares', () => {
    expect(new Set(LEADS.map((l) => l.us)).size).toBe(LEADS.length); const all = LEADS.flatMap((l) => l.shares); expect(new Set(all).size).toBe(all.length); for (const l of LEADS) expect(l.shares.length).toBeGreaterThanOrEqual(3);
  });
  it('dates each candle by its own exchange and leaves out the running day', () => {
    const a = [c('2026-12-29T23:00:00Z', 10, 11), c('2026-12-30T23:00:00Z', 11, 12)]; // 10am in Sydney, in summer, on the 30th and the 31st
    expect(daysOf(a, 'asx', T('2026-12-31T03:00:00Z')).done.map((x) => x.day)).toEqual(['2026-12-30']); expect(daysOf(a, 'asx', T('2026-12-31T03:00:00Z')).running?.day).toBe('2026-12-31');
    expect(daysOf(a, 'asx', T('2026-12-31T06:00:00Z')).done).toHaveLength(2);
    const u = [c('2026-12-31T14:30:00Z', 10, 11)]; expect(daysOf(u, 'us', T('2026-12-31T20:00:00Z')).done).toHaveLength(0); expect(daysOf(u, 'us', T('2026-12-31T21:30:00Z')).done).toHaveLength(1);
  });
  it('knows which Sydney day is next, over a weekend and a holiday', () => {
    const t = (d: string) => tradesOn(syd, d);
    expect(sydneyDays(T('2026-12-31T22:00:00Z'), t)).toEqual({ day: '2027-01-04', last: '2026-12-31' }); // New Year's Day
    expect(sydneyDays(T('2027-01-05T00:30:00Z'), t)).toEqual({ day: '2027-01-05', last: '2027-01-04' }); expect(sydneyDays(T('2027-01-05T06:00:00Z'), t)).toEqual({ day: '2027-01-06', last: '2027-01-05' });
    expect(sydneyDays(T('2027-01-25T22:00:00Z'), t)).toEqual({ day: '2027-01-27', last: '2027-01-25' }); // Australia Day
  });
  it('takes only the US days between the two Sydney ones, and none from later', () => {
    const us = [day('2027-01-04', 1, 100), day('2027-01-05', 1, 102), day('2027-01-06', 1, 51)];
    expect(overnight(us, '2027-01-05', '2027-01-06')).toEqual({ pct: expect.closeTo(2), day: '2027-01-05' }); // Tuesday night in New York is before Wednesday in Sydney; Wednesday's has not happened yet
    expect(overnight(us, '2027-01-07', '2027-01-08')).toBeUndefined();
    expect(overnight([day('2027-01-22', 1, 100), day('2027-01-25', 1, 103), day('2027-01-26', 1, 106)], '2027-01-25', '2027-01-27')!.pct).toBeCloseTo(6); // two US nights over one Sydney holiday
  });
  it('averages a sector, needs three shares and throws out a broken price', () => {
    const s = (g: number) => [day('2027-01-04', 100, 100), day('2027-01-05', 100 + g, (100 + g) * 1.01)];
    expect(sectorDays([s(1), s(2), s(3)])).toEqual([{ day: '2027-01-05', gap: expect.closeTo(2), after: expect.closeTo(1) }]); expect(sectorDays([s(1), s(2)])).toEqual([]); expect(sectorDays([s(1), s(2), s(900)])).toEqual([]); expect(sectorDays([s(1), s(2), s(0)])).toEqual([]); // an opening price that only repeats the last one
  });
  it('calls it carrying on only when it is well beyond luck in both halves', () => {
    const n = (f: (i: number) => number) => dates(400).map((d, i) => ({ day: d, us: i % 2 ? 1 : -1, gap: i % 2 ? 1 : -1, after: f(i) }));
    const yes = sideOf(n((i) => (i % 2 ? (i % 10 === 1 ? -1 : 1) : i % 4 ? 1 : -1)), 1, 0.5); expect(yes).toMatchObject({ n: 200, carries: true, usual: 65 }); expect(yes.opened.pct).toBe(100); expect(yes.went.pct).toBe(80);
    expect(sideOf(n((i) => (i % 4 < 2 ? 1 : -1)), 1, 0.5).carries).toBe(false); // 50 of 100, as on any day
    expect(sideOf(n((i) => (i % 2 ? (i < 260 ? 1 : -1) : i % 4 ? 1 : -1)), 1, 0.5).carries).toBe(false); // true once, not lately
  });
  it('builds a row from data up to the day, and today’s jump from the running one', () => {
    const d = dates(400), walk = (k: number) => { let p = 100; return d.map((x, i) => { const o = p * (1 + (i % 2 ? k : -k / 2)), cl = o * 1.0005; p = cl; return day(x, o, cl); }); }, us = (() => { let p = 100; return d.map((x, i) => { p *= i % 2 ? 0.995 : 1.01; return day(x, p, p); }); })();
    const sh = [walk(0.01), walk(0.012), walk(0.008)].map((x) => ({ done: x.slice(0, 399), running: { ...x[399], close: x[399].open * 1.02 } })), r = leadRow(LEADS[0], us, sh, d[398], d[399]);
    expect(r.move).toBeCloseTo(1); expect(r).toMatchObject({ big: true, trend: 'up' }); expect(standing(r)).toBe('with'); expect(r.gap).toBeCloseTo(1, 1); expect(r.since).toBeCloseTo(2); expect(r.side!.n).toBeGreaterThan(150); expect(r.side!.opened.pct).toBe(100);
    expect(strongest(LEADS[0], sh.map((x) => x.done)).map((x) => x.ticker)[0]).toBe('RIO.AX'); expect(trendOf([])).toBeUndefined();
  });
  it('says it in plain words, and says when it means nothing', () => {
    const row = (name: string, move: number, big: boolean, o = {}) => ({ id: name, name, us: '', usName: '', move, unit: 1, big, nights: 900, inGap: 0, inAfter: 0, strong: [], ...o }), b = (rows: any[]): BeforeOpen => ({ at: 0, rows, backdrop: [], problems: [], state: 'waiting' });
    const w = openWords(b([row('Miners', 3.5, true, { trend: 'up', side: { carries: false } }), row('Technology', -1.4, true, { trend: 'up', side: { carries: false } })])).join(' ');
    expect(w).toContain('miners +3.5%'); expect(w).toContain('technology −1.4%'); expect(w).toContain('own trend: miners (up)'); expect(w).toContain('no edge'); expect(openWords(b([row('Miners', 0.1, false)]))[0]).toContain('quiet night'); expect(openWords(b([]))).toEqual([]);
  });
});
