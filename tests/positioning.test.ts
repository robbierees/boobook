import { describe, expect, it } from 'vitest';
import { contractsFor, cotUrl, cotView, parseCot, swapFromCtrader, volView } from '../shared/positioning';
import { Outside } from '../server/outside';

describe('positioning: which weekly report covers a market', () => {
  it('matches indices, metals, energy and crypto to one contract', () => {
    expect(contractsFor('US500').map((c) => c.code)).toEqual(['13874A']);
    expect(contractsFor('nas100')[0].name).toBe('E-mini Nasdaq 100');
    expect(contractsFor('XAUUSD')[0].code).toBe('088691');
    expect(contractsFor('JPN225')[0].code).toBe('240743');
    expect(contractsFor('BTCUSD')[0].code).toBe('133741');
  });
  it('gives a currency pair the currency that is not the dollar, and says which way round it is', () => {
    const aud = contractsFor('AUDUSD'); expect(aud.map((c) => c.code)).toEqual(['232741']); expect(aud[0].note).toMatch(/long AUD are betting AUDUSD rises/);
    const jpy = contractsFor('USDJPY'); expect(jpy.map((c) => c.code)).toEqual(['097741']); expect(jpy[0].note).toMatch(/long JPY are betting USDJPY falls/);
    expect(contractsFor('EURJPY').map((c) => c.code)).toEqual(['099741', '097741']);   // a cross: both sides
  });
  it('gives nothing for markets with no US futures contract, or a pair it only half knows', () => {
    expect(contractsFor('AUS200')).toEqual([]); expect(contractsFor('GER40')).toEqual([]); expect(contractsFor('HK50')).toEqual([]);
    expect(contractsFor('EURSEK')).toEqual([]); expect(contractsFor('')).toEqual([]);
  });
  it('asks the regulator for one contract, newest first', () => {
    const u = new URL(cotUrl("13874A' OR 1=1", 10));
    expect(u.host).toBe('publicreporting.cftc.gov'); expect(u.pathname).toBe('/resource/6dca-aqww.json');
    expect(u.searchParams.get('$where')).toBe("cftc_contract_market_code='13874AOR11'");   // anything that is not a letter or digit is stripped
    expect(u.searchParams.get('$order')).toBe('report_date_as_yyyy_mm_dd DESC'); expect(u.searchParams.get('$limit')).toBe('10');
  });
});

describe('positioning: reading the report', () => {
  // the real answer for the E-mini S&P 500 on 21/12/2026, as the service sent it (numbers as text)
  const real = { report_date_as_yyyy_mm_dd: '2026-12-21T00:00:00.000', open_interest_all: '1873642', change_in_open_interest_all: '-774763', noncomm_positions_long_all: '256862', noncomm_positions_short_all: '369013', comm_positions_long_all: '1348113', comm_positions_short_all: '1346275' };
  it('reads a real row and works out the nets by hand', () => {
    const v = cotView(parseCot([real]))!;
    expect(v.date).toBe('2026-12-21'); expect(v.openInterest).toBe(1873642); expect(v.oiChange).toBe(-774763);
    expect(v.specNet).toBe(256862 - 369013);            // -112,151: net short
    expect(v.commNet).toBe(1348113 - 1346275);          // +1,838
    expect(v.netPctOfOi).toBe(-6);                      // -112151 / 1873642 = -5.99%
    expect(v.rank).toBeNull(); expect(v.specNetChange).toBeNull();   // one week: no history to rank against
  });
  it('ranks this week against the weeks loaded, and drops broken rows', () => {
    const wk = (i: number, long: number, short: number) => ({ report_date_as_yyyy_mm_dd: `2026-${String(1 + Math.floor(i / 4)).padStart(2, '0')}-${String(1 + (i % 4) * 7).padStart(2, '0')}T00:00:00.000`, open_interest_all: '1000', change_in_open_interest_all: '5', noncomm_positions_long_all: String(long), noncomm_positions_short_all: String(short), comm_positions_long_all: '10', comm_positions_short_all: '20' });
    const rows = Array.from({ length: 30 }, (_, i) => wk(i, 100 + i * 10, 100));   // net 0, 10, 20 ... 290; the newest (i=29) is the biggest
    rows.push({ ...wk(3, 1, 1), noncomm_positions_long_all: '' } as any, { nonsense: true } as any);
    const weeks = parseCot(rows); expect(weeks).toHaveLength(30); expect(weeks[0].specLong).toBe(390);   // sorted newest first
    const top = cotView(weeks)!; expect(top.specNet).toBe(290); expect(top.rank).toBe(100); expect(top.specNetChange).toBe(10); expect(top.read).toMatch(/as long as they have been/);
    const low = cotView([...weeks].reverse().map((w, i, a) => ({ ...w, date: a[a.length - 1 - i].date })))!;   // same numbers, oldest value now newest
    expect(low.specNet).toBe(0); expect(low.rank).toBe(0); expect(low.read).toMatch(/as short as they have been/);
    const mid = cotView([{ ...weeks[15] }, ...weeks.filter((_, i) => i !== 15)])!;   // net 140: 14 weeks below it out of 29 others
    expect(mid.rank).toBe(Math.round((100 * 14) / 29)); expect(mid.read).toMatch(/net long, within their usual range/);
    expect(cotView([])).toBeNull(); expect(parseCot({ error: true })).toEqual([]);
  });
  it('fetches each contract once and keeps it, and says so plainly when a market has no report', async () => {
    let calls = 0, clock = 1e12;
    const fake = (async (url: string) => { calls++; expect(String(url)).toContain('publicreporting.cftc.gov'); return { ok: true, status: 200, json: async () => [real] } as any; }) as any;
    const o = new Outside(fake, () => clock);
    const a = await o.positioning('US500'); expect(a.rows[0].view!.specNet).toBe(-112151); expect(calls).toBe(1);
    await o.positioning('US500'); expect(calls).toBe(1);                  // kept
    clock += 7 * 3600 * 1000; await o.positioning('US500'); expect(calls).toBe(2);   // six hours on: asked again
    const none = await o.positioning('AUS200'); expect(none.rows).toEqual([]); expect(none.note).toMatch(/No weekly positioning report covers AUS200/); expect(calls).toBe(2);
    const down = new Outside((async () => ({ ok: false, status: 503 })) as any);
    expect((await down.positioning('XAUUSD')).rows[0].problem).toMatch(/503/);
  });
});

describe('volatility and costs', () => {
  it('ranks today against the past and names it', () => {
    const rising = Array.from({ length: 100 }, (_, i) => 0.5 + i * 0.01);    // today is the jumpiest of 100
    expect(volView(rising)).toEqual({ atrPct: 1.49, rank: 100, days: 100, label: 'wild' });
    expect(volView([...rising].reverse())).toMatchObject({ atrPct: 0.5, rank: 0, label: 'quiet' });
    const mid = [...rising.slice(0, 99), rising[49]];                          // 49 days below it, one equal, of 99 others
    expect(volView(mid)).toMatchObject({ rank: Math.round((100 * 49.5) / 99), label: 'normal' });
    expect(volView(rising.slice(0, 59))).toBeNull();                           // fewer than 60 days: says nothing
    expect(volView([NaN, 0, -1])).toBeNull();
  });
  it('reads the overnight charge from the broker\'s symbol details, enum as number or name', () => {
    expect(swapFromCtrader({ swapLong: -6.2, swapShort: 1.4, swapCalculationType: 0, swapRollover3Days: 3, swapPeriod: 24, chargeSwapAtWeekends: false })).toEqual({ long: -6.2, short: 1.4, unit: 'pips', tripleDay: 'Wednesday', everyHours: 24, weekends: false });
    expect(swapFromCtrader({ swapLong: -4.5, swapShort: -1, swapCalculationType: 'PERCENTAGE', swapRollover3Days: 'FRIDAY' })).toMatchObject({ unit: 'percent', tripleDay: 'Friday' });
    expect(swapFromCtrader({ swapLong: -3, swapShort: 2, swapCalculationType: 2 })).toMatchObject({ unit: 'points', tripleDay: 'Monday' });   // the documented default day
    expect(swapFromCtrader({ swapLong: -3 })).toBeNull(); expect(swapFromCtrader(null)).toBeNull();
  });
  it('the fear index comes from the last year of closes and is kept for half an hour', async () => {
    let calls = 0, clock = 1e12;
    const ts = Array.from({ length: 300 }, (_, i) => 1700000000 + i * 86400), close = ts.map((_, i) => 12 + (i % 50) * 0.2);   // last close: i=299 -> 12 + 49*0.2 = 21.8, the top of the range
    const fake = (async () => { calls++; return { ok: true, status: 200, json: async () => ({ chart: { result: [{ timestamp: ts, indicators: { quote: [{ open: close, high: close, low: close, close }] } }] } }) } as any; }) as any;
    const o = new Outside(fake, () => clock);
    const f = (await o.fearIndex())!; expect(f.level).toBe(21.8); expect(f.view!.days).toBe(252); expect(f.view!.rank).toBeGreaterThanOrEqual(98);
    await o.fearIndex(); expect(calls).toBe(1); clock += 31 * 60 * 1000; await o.fearIndex(); expect(calls).toBe(2);
    expect(await new Outside((async () => { throw new Error('offline'); }) as any).fearIndex()).toBeNull();
  });
});
