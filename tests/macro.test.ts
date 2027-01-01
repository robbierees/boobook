import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { BANKS, bankMarks, bankRows, decisions, lastStep, newest, nextDecision, parseBis } from '../shared/banks';
import { EXCHANGES, daysAhead, nextOpen, specialDays, tradesOn } from '../shared/specialdays';
import { against, amount, lookAgain, measureOf, parseEurostat, parseFredDays, parseOns, periodFor, savedForecasts, valueFor } from '../shared/results';
import { linkWord, pairCountries, pairYields, parseBundesbank, parseMof, parseRbaDaily, parseTreasury, parseValet, together } from '../shared/yields';
import { bandOf, bandsOf, handoverNow, nightsOf } from '../shared/handover';
import { goodSince } from '../shared/historyaudit';
import { earlyClose, exchangeFor as exOf, lastSessions } from '../shared/specialdays';
import { Macro, firstInZip, parseBoe } from '../server/macro';
import { partsIn } from '../shared/sessions';

const u = (s: string) => Date.parse(s) / 1000, bank = (id: string) => BANKS.find((b) => b.id === id)!, ex = (id: string) => EXCHANGES.find((e) => e.id === id)!;
describe('central banks', () => {
  it('gives every decision in the bank’s own clock, through daylight saving', () => {
    for (const b of BANKS) for (const t of decisions(b)) { const p = partsIn(b.tz, t * 1000) as any; expect([p.h ?? p.hour, p.mi ?? p.minute ?? p.min].map(Number)).toEqual([b.h, b.m]); }
    const fed = decisions(bank('fed')); expect(fed[0]).toBe(u('2027-01-27T19:00:00Z')); expect(fed.some((t) => new Date(t * 1000).getUTCHours() === 18)).toBe(true); // 2pm New York, winter then summer
  });
  it('moves on to the next one only after this one', () => { const b = bank('rba'), d = decisions(b); expect(nextDecision(b, d[0] - 1)).toBe(d[0]); expect(nextDecision(b, d[0])).toBe(d[1]); expect(nextDecision(b, u('2028-01-01T00:00:00Z'))).toBeUndefined(); });
  it('lists the soonest first', () => { const r = bankRows({}, {}, u('2027-01-01T00:00:00Z')); expect(r).toHaveLength(8); for (let i = 1; i < r.length; i++) expect(r[i].next!).toBeGreaterThanOrEqual(r[i - 1].next!); });
  it('reads the BIS file: the rate at the start, then each change', () => {
    const r = parseBis('FREQ,Frequency,REF_AREA,Reference area,TITLE,2026-01-01,2026-01-02,2026-01-03,2026-01-04\nD,Daily,AU,Australia,"Cash, target",4,4,4.25,\nM,Monthly,AU,Australia,x,9,9,9,9', '2026-01-02');
    expect(r).toEqual({ rba: { asOf: '2026-01-03', rate: 4.25, steps: [{ day: '2026-01-02', rate: 4 }, { day: '2026-01-03', rate: 4.25 }] } });
  });
  it('finds the last change and prefers the newer reading', () => {
    expect(lastStep([{ day: 'a', v: 1 }, { day: 'b', v: 2 }, { day: 'c', v: 2 }])).toEqual({ rate: 2, asOf: 'c', since: 'b', was: 1 });
    expect(newest({ rate: 2, asOf: '2026-02-01', source: 'x' }, { rate: 2, asOf: '2026-01-01', since: '2025-12-01', was: 3, source: 'y' })).toMatchObject({ asOf: '2026-02-01', since: '2025-12-01', was: 3 });
  });
  it('does not flag a decision the calendar already has', () => {
    const t = decisions(bank('fed'))[0], all = bankMarks([]), less = bankMarks([{ currency: 'USD', time: t, title: 'Federal Funds Rate' }]);
    expect(less).toHaveLength(all.length - 1); expect(bankMarks([{ currency: 'USD', time: t, title: 'Crude Oil Inventories' }])).toHaveLength(all.length);
  });
});
describe('special days', () => {
  it('moves an expiry that lands on a holiday to the day before', () => {
    const on = (e: string, k: string) => specialDays().filter((d) => d.ex === e && d.kind === k).map((d) => d.day);
    expect(on('US', 'expiry')).toEqual(['2027-03-19', '2027-06-17', '2027-09-17', '2027-12-17']); // 18 June 2027 is the Juneteenth holiday
    expect(on('AU', 'expiry')).toEqual(['2027-03-18', '2027-06-17', '2027-09-16', '2027-12-16']);
    for (const d of specialDays()) if (d.kind !== 'closed') expect(tradesOn(ex(d.ex), d.day), `${d.ex} ${d.day} ${d.name}`).toBe(true);
  });
  it('never lists a closed day on a weekend, and judges today by each market’s own clock', () => {
    for (const d of specialDays()) if (d.kind === 'closed') expect([0, 6]).not.toContain(new Date(`${d.day}T00:00:00Z`).getUTCDay());
    expect(daysAhead(u('2027-01-26T14:00:00Z'), 'AU', 1)[0].day > '2027-01-26').toBe(true); // already the 27th in Sydney
  });
  it('finds the next open past a weekend and a holiday', () => { expect(nextOpen(ex('AU'), u('2027-01-01T01:00:00Z'))).toBe(u('2027-01-03T23:00:00Z')); expect(nextOpen(ex('US'), u('2027-06-17T21:00:00Z'))).toBe(u('2027-06-21T13:30:00Z')); });
});
describe('results against forecasts', () => {
  const m = (currency: string, title: string) => measureOf({ currency, title })!;
  it('knows which period a release is about', () => {
    expect(periodFor(m('USD', 'CPI y/y'), u('2027-01-13T13:30:00Z'))).toBe('2026-12-01'); expect(periodFor(m('USD', 'Unemployment Claims'), u('2026-12-31T13:30:00Z'))).toBe('2026-12-26');
    expect(periodFor(m('EUR', 'CPI Flash Estimate y/y'), u('2027-01-06T10:00:00Z'))).toBe('2026-12-01'); expect(periodFor(m('EUR', 'CPI Flash Estimate y/y'), u('2027-04-30T09:00:00Z'))).toBe('2027-04-01'); expect(periodFor(m('EUR', 'Final CPI y/y'), u('2027-02-25T10:00:00Z'))).toBe('2027-01-01');
  });
  it('shows nothing until the right period is out', () => {
    const s = [{ day: '2025-12-01', v: 100 }, { day: '2026-11-01', v: 102 }]; expect(valueFor(m('USD', 'CPI y/y'), s, '2026-12-01')).toBeNull();
    expect(valueFor(m('USD', 'CPI y/y'), [...s, { day: '2026-12-01', v: 103.14 }], '2026-12-01')).toBe(3.1);
    expect(valueFor(m('USD', 'Non-Farm Employment Change'), [{ day: '2026-11-01', v: 159000 }, { day: '2026-12-01', v: 158994 }], '2026-12-01')).toBe(-6);
    expect(valueFor(m('USD', 'CPI y/y'), [{ day: '2026-12-01', v: 103 }], '2026-12-01')).toBeNull(); // no year before to compare with
  });
  it('never uses a forecast written down at or after the release', () => {
    const e = { title: 'CPI y/y', currency: 'USD', time: 1000, impact: 'High' };
    expect(savedForecasts([{ ...e, forecast: '3.0%', seen: 500 }, { ...e, forecast: '3.1%', seen: 900 }, { ...e, forecast: '3.7%', seen: 1000 }, { ...e, forecast: '3.8%', seen: 4000 }], 0, 2000).map((x) => x.e.forecast)).toEqual(['3.1%']);
    expect(savedForecasts([{ ...e, title: 'Something else', seen: 1 }], 0, 2000)).toEqual([]);
  });
  it('reads amounts only in the right unit', () => { expect(amount('188K', 'K')).toBe(188); expect(amount('-0.1%', '%')).toBe(-0.1); expect(amount('7.55M', 'K')).toBeNull(); expect(amount('', '%')).toBeNull(); expect(against({ actual: 3.7, forecast: 3.5, digits: 1 })).toBe(0.2); expect(against({ forecast: 3.5, digits: 1 })).toBeNull(); });
  it('looks less often as time passes', () => { expect(lookAgain(60)).toBe(120); expect(lookAgain(4 * 3600)).toBe(3600); expect(lookAgain(9e6)).toBe(6 * 3600); });
  it('reads the three offices’ files', () => {
    expect(parseFredDays('observation_date,X\n2026-12-26,188000\n2027-01-02,.')).toEqual([{ day: '2026-12-26', v: 188000 }]);
    expect(parseOns({ months: [{ date: '2026 NOV', value: '3.6' }, { date: '2026 DEC', value: '' }] })).toEqual([{ day: '2026-11-01', v: 3.6 }]);
    expect(parseEurostat({ size: [1, 2], value: { 0: 2.1, 1: 2.2 }, dimension: { time: { category: { index: { '2026-11': 0, '2026-12': 1 } } } } })).toEqual([{ day: '2026-11-01', v: 2.1 }, { day: '2026-12-01', v: 2.2 }]);
    expect(parseEurostat({ size: [2, 2], value: {}, dimension: {} })).toEqual([]);
  });
});
describe('bond yields', () => {
  it('reads each country’s file', () => {
    expect(parseTreasury('Date,"1 Yr","2 Yr","10 Yr"\n12/31/2026,4.1,4.98,5.21')).toEqual([{ day: '2026-12-31', two: 4.98, ten: 5.21 }]);
    expect([...parseBundesbank('"x",y\n2026-12-29,.,No value\n2026-12-30,3.07,')]).toEqual([['2026-12-30', 3.07]]);
    expect(parseMof('Interest Rate\nDate,1Y,2Y,10Y\n2026/12/5,1,1.892,2.765\n2026/12/6,-,-,-')).toEqual([{ day: '2026-12-05', two: 1.892, ten: 2.765 }]);
    expect(parseValet('"OBSERVATIONS"\n"date","TEN","TWO"\n"2026-12-30","3.72","3.23"', { two: 'TWO', ten: 'TEN' })).toEqual([{ day: '2026-12-30', two: 3.23, ten: 3.72 }]);
    expect(parseRbaDaily('Series ID,A,B\n23-Dec-2026,1,4.583', 'B')).toEqual([{ day: '2026-12-23', v: 4.583 }]); expect(() => parseRbaDaily('Series ID,A', 'B')).toThrow();
    expect(parseBoe('DATE,X\n31 Dec 2026,4')).toEqual([{ day: '2026-12-31', v: 4 }]);
  });
  it('covers only pairs it has both countries for', () => { expect(pairCountries('AUDUSD')).toEqual(['AU', 'US']); expect(pairCountries('GBPUSD')).toBeNull(); expect(pairCountries('XAUUSD')).toBeNull(); });
  it('measures whether the pair follows the gap, and needs enough days', () => {
    const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), w = (i: number) => Math.sin(i * 1.7) + Math.sin(i * 0.31), n = 90, base = Array.from({ length: n }, (_, i) => ({ day: day(i), two: 4 + w(i) / 10 })), quote = base.map((x) => ({ day: x.day, two: 3 })), up = base.map((x) => ({ day: x.day, close: Math.exp(x.two! / 50) }));
    const p = pairYields('AUDUSD', base, quote, up); expect(p.link!.word).toBe('strong'); expect(p.link!.n).toBe(60); expect(p.gap).toBeCloseTo(base[n - 1].two! - 3, 3);
    expect(pairYields('AUDUSD', base, quote, up.map((x) => ({ ...x, close: 1 / x.close }))).link!.word).toBe('opposite');
    expect(pairYields('AUDUSD', base.slice(0, 20), quote, up).link).toBeUndefined(); expect(pairYields('AUDUSD', base, [], up).note).toBeTruthy(); expect(together([1], [1])).toBeNull(); expect([0.6, 0.3, 0, -0.3].map(linkWord)).toEqual(['strong', 'loose', 'none', 'opposite']);
  });
});
describe('overnight handover', () => {
  // two local sessions with one US session between them
  const H = 3600, book = (symbol: string, days: { open: number; close: number; o: number; c: number }[], t: number[], c: number[]) => ({ symbol, days: days.map((d) => ({ ...d, whole: true })), x: { t, c, o: c, h: c, l: c } }) as any;
  const local = book('AUS200', [{ open: 0, close: 6 * H, o: 100, c: 100 }, { open: 24 * H, close: 30 * H, o: 101, c: 100.5 }], [5 * H, 24 * H], [100, 101]), us = (close: number) => book('US500', [{ open: 14 * H, close, o: 200, c: 204 }], [5.5 * H, 14 * H, 20 * H], [200, 201, 204]);
  it('pairs one night with one US session', () => { const n = nightsOf(local, us(20 * H), 0); expect(n).toHaveLength(1); expect(n[0].us).toBeCloseTo(2); expect(n[0].gap).toBeCloseTo(1); expect(n[0].day).toBeCloseTo((100.5 / 101 - 1) * 100); });
  it('never uses a US session still running when the local market opened', () => expect(nightsOf(local, us(25 * H), 0)).toHaveLength(0));
  it('leaves out a day whose candles do not add up', () => { const bad = { ...us(20 * H), bad: [0] }, here = { ...local, bad: [24 * H] }; expect(nightsOf(local, bad, 0)).toHaveLength(0); expect(nightsOf(here, us(20 * H), 0)).toHaveLength(0); });
  it('judges old history only on the years it uses', () => {
    const D = 86400, a = { from: 0, to: 2000 * D, candles: 1e5, days: 1400, bad: Array.from({ length: 300 }, (_, i) => i * D), broken: 0, empty: 0, ok: false, version: 2 };
    expect(goodSince(a, 1000 * D)).toBe(true); expect(goodSince(a, 100 * D)).toBe(false); expect(goodSince({ ...a, broken: 500 }, 1000 * D)).toBe(false); expect(goodSince(a, 1990 * D)).toBe(false);
  });
  it('counts a short day before a holiday, and skips a day the exchange was shut', () => {
    const now = u('2027-01-01T01:40:00Z'), ends = (tz: string, h: number) => (o: number) => o + h * H, last = (s: string, h: number) => lastSessions(exOf(s)!, now, ends(s, h))[0].close;
    expect(last('AUS200', 6)).toBe(u('2026-12-31T03:10:00Z')); expect(last('HK50', 6.5)).toBe(u('2026-12-31T04:00:00Z')); expect(last('JPN225', 6.5)).toBe(u('2026-12-30T06:30:00Z')); expect(last('US500', 6.5)).toBe(u('2026-12-31T21:00:00Z'));
    expect(earlyClose(exOf('AUS200')!, '2027-12-24')).toBe('14:10'); expect(earlyClose(exOf('AUS200')!, '2027-06-01')).toBeUndefined(); expect(earlyClose(exOf('JPN225')!, '2027-06-01')).toBeUndefined();
  });
  it('still gives the US move when every market is shut for a holiday', () => {
    const t0 = u('2026-12-31T03:00:00Z'), mk = (symbol: string, t: number[], c: number[], days: any[]) => ({ symbol, days, x: { t, c, o: c, h: c, l: c } }) as any, now = u('2027-01-01T05:00:00Z');
    const d = handoverNow(mk('AUS200', [t0, t0 + 20 * H], [100, 99], []), mk('US500', [t0, u('2026-12-31T20:45:00Z')], [200, 202], [{ open: u('2026-12-31T14:30:00Z'), close: u('2026-12-31T21:00:00Z'), o: 200, c: 202, whole: true }]), exOf('AUS200')!, now, (o) => o + 6 * H);
    expect(d.state).toBe('waiting'); expect(d.us).toBeCloseTo(1); expect(d.usDone).toBe(true); expect(d.moved).toBeCloseTo(-1); expect(d.opens).toBe(u('2027-01-03T23:00:00Z'));
  });
  it('puts each move in one band and counts the direction', () => { expect([-1, -0.3, 0, 0.3, 1].map(bandOf)).toEqual([0, 1, 2, 3, 4]); const b = bandsOf([{ t: 1, us: -2, gap: -1, day: 0.5 }, { t: 2, us: -1.5, gap: 1, day: -0.5 }]); expect(b[0].n).toBe(2); expect(b[0].gap).toBe(0); expect(b[2].opened).toBeUndefined(); });
});
describe('the reader', () => {
  it('opens a one-file zip', () => {
    const data = Buffer.from('hello,rates'), z = zlib.deflateRawSync(data), name = Buffer.from('a.csv'), lh = Buffer.alloc(30), cd = Buffer.alloc(46), end = Buffer.alloc(22);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(name.length, 26); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(z.length, 20); cd.writeUInt16LE(name.length, 28);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt32LE(30 + name.length + z.length, 16); expect(firstInZip(Buffer.concat([lh, name, z, cd, name, end]))).toBe('hello,rates'); expect(() => firstInZip(Buffer.from('not a zip at all, nothing here'))).toThrow();
  });
  it('keeps the last figures when a source fails, says so, and does not hammer it', async () => {
    let asks = 0; const saved = { yields: { US: { at: 1, days: Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, two: 4, ten: 5 })) } } };
    const m = new Macro({ load: () => saved as any, save: () => undefined, kept: () => [], candles: async () => [], now: () => u('2027-01-04T00:00:00Z'), fetch: (async () => { asks++; throw new Error('down'); }) as any });
    const a = await m.yields(), first = asks; expect(a.rows.map((r) => r.country)).toEqual(['US']); expect(a.problems.length).toBe(5); await m.yields(); expect(asks).toBe(first);
  });
});
