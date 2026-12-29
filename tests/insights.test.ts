// Currency strength and seasons, on hand-made prices where the right answer is obvious.
import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { changeOver, currencyStrength, majorPair, seasons } from '../shared/insights';

const bars = (closes: number[], step = 86400, start = 0): Candle[] => closes.map((c, i) => ({ time: start + i * step, open: c, high: c, low: c, close: c, volume: 1 }));

describe('currency strength', () => {
  it('reads pair names however the broker writes them', () => {
    expect(majorPair('EURUSD')).toEqual(['EUR', 'USD']); expect(majorPair('EUR_USD')).toEqual(['EUR', 'USD']); expect(majorPair('aud/jpy')).toEqual(['AUD', 'JPY']); expect(majorPair('GBPUSD.a')).toEqual(['GBP', 'USD']);
    for (const n of ['AUS200', 'XAUUSD', 'USDMXN', 'BTCUSDT', 'USDUSD', 'EURUSDX']) expect(majorPair(n)).toBeNull();
  });
  it('a currency that rose against everything comes out on top, and the scores balance out', () => {
    const flat = Array(30).fill(1), up = [...Array(29).fill(1), 1.01], down = [...Array(29).fill(1), 0.99];
    const rows = currencyStrength([
      { base: 'AUD', quote: 'USD', candles: bars(up) }, { base: 'AUD', quote: 'JPY', candles: bars(up) }, { base: 'EUR', quote: 'AUD', candles: bars(down) },
      { base: 'EUR', quote: 'USD', candles: bars(flat) }, { base: 'USD', quote: 'JPY', candles: bars(flat) },
    ]);
    const s = Object.fromEntries(rows.map((r) => [r.currency, r.scores[0]]));
    expect(s.AUD).toBeCloseTo(1, 1); expect(s.USD).toBeCloseTo(-1 / 3, 2); expect(s.EUR).toBeCloseTo(-0.5, 2); expect(s.JPY).toBeCloseTo(-0.5, 2);
    expect(rows.find((r) => r.currency === 'AUD')!.pairs).toBe(3);
    expect(rows.some((r) => r.currency === 'CHF')).toBe(false); // no pair, no row
  });
  it('change over N candles, and none when the history is too short', () => {
    expect(changeOver(bars([100, 110, 121]), 2)).toBeCloseTo(21, 8); expect(changeOver(bars([100, 110]), 5)).toBeNull();
  });
});

describe('seasons', () => {
  const day = (y: number, m: number, d: number) => Date.UTC(y, m, d) / 1000;
  it('each month is its last close against the last close of the month before, and the running month is left out', () => {
    const c: Candle[] = [];
    let price = 100;
    for (let y = 2015; y <= 2024; y++) for (let m = 0; m < 12; m++) { price *= m === 6 ? 1.03 : m === 8 ? 0.98 : 1; for (const d of [5, 15, 25]) c.push({ time: day(y, m, d), open: price, high: price, low: price, close: price, volume: 1 }); }
    c.push({ time: day(2025, 0, 5), open: 999, high: 999, low: 999, close: 999, volume: 1 }); // January 2025 is still running
    const s = seasons('X', c, day(2025, 0, 10));
    expect(s.years).toBe(10);
    const jul = s.months[6], sep = s.months[8], jan = s.months[0];
    expect(jul).toMatchObject({ avgPct: 3, upPct: 100, years: 10, holds: true }); expect(sep).toMatchObject({ avgPct: -2, upPct: 0, holds: true });
    expect(jan).toMatchObject({ avgPct: 0, upPct: 0, years: 9, holds: false }); // the first January has no month before it; the 2025 one is not finished
    expect(s.normalPct).toBeCloseTo((10 * 3 - 10 * 2) / 119, 1);
  });
  it('says so when the history is short, and skips a gap in the months', () => {
    const c = [...bars([100, 110], 86400, day(2024, 0, 20)), ...bars([200], 86400, day(2024, 5, 20))]; // Jan, then nothing until June
    const s = seasons('X', c, day(2024, 8, 1));
    expect(s.note).toMatch(/Fewer than 5 years/); expect(s.months.every((m) => m.years === 0)).toBe(true);
  });
});

import { breadth, econSeries, moodLabel, rotation } from '../shared/insights';
import { cleanCountries, economy, economyUrl, forgetEconomy, fredUrl, monthEnd, parseFred, parseRba, rbaUrl, yearOnYear } from '../server/economy';
import { econPeriod } from '../shared/insights';

describe('market mood and rotation', () => {
  const line = (from: number, step: number, n = 260) => bars(Array.from({ length: n }, (_, i) => from + i * step));
  it('a list where everything is rising reads as extreme greed, falling as extreme fear, and half and half as neutral', () => {
    const up = Array.from({ length: 10 }, (_, i) => line(100 + i, 0.5)), down = Array.from({ length: 10 }, (_, i) => line(400 + i, -0.5));
    const g = breadth(up)!, f = breadth(down)!, mix = breadth([...up.slice(0, 5), ...down.slice(0, 5)])!;
    expect(g).toMatchObject({ markets: 10, above50: 100, above200: 100, highs: 100, lows: 0, score: 100, label: 'Extreme greed' });
    expect(f).toMatchObject({ above50: 0, highs: 0, lows: 100, score: 0, label: 'Extreme fear' });
    expect(mix).toMatchObject({ above50: 50, score: 50, label: 'Neutral' });
  });
  it('"a week ago" only uses candles up to then, and too few markets gives no reading', () => {
    const flip = Array.from({ length: 6 }, () => bars([...Array.from({ length: 255 }, (_, i) => 300 - i * 0.5), ...Array(5).fill(500)])); // fell all year, jumped in the last 5 days
    expect(breadth(flip)!.score).toBeGreaterThan(90); expect(breadth(flip, 5)!.score).toBe(0);
    expect(breadth(flip.slice(0, 4))).toBeNull();
    expect([10, 30, 50, 70, 90].map(moodLabel)).toEqual(['Extreme fear', 'Fear', 'Neutral', 'Greed', 'Extreme greed']);
  });
  it('rotation: strong and growing leads, strong but fading weakens, weak and turning up improves, weak and falling lags', () => {
    // flat at 100, then `a` for the five days up to a week ago and `b` for the last five: change over 20 days was a-100 a week ago and is b-100 now
    const make = (a: number, b: number) => bars([...Array(251).fill(100), ...Array(5).fill(a), ...Array(5).fill(b)]);
    const rows = rotation([
      { symbol: 'LEAD', candles: make(102, 110) }, { symbol: 'FADE', candles: make(110, 104) },
      { symbol: 'FLAT1', candles: make(100, 100) }, { symbol: 'FLAT2', candles: make(100, 100) }, { symbol: 'FLAT3', candles: make(100, 100) },
      { symbol: 'TURN', candles: make(90, 96) }, { symbol: 'LAG', candles: make(98, 90) },
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.symbol, r.rotation]));
    expect(by).toMatchObject({ LEAD: 'leading', FADE: 'weakening', TURN: 'improving', LAG: 'lagging' });
    expect(rows[0].symbol).toBe('LEAD'); expect(rows[rows.length - 1].symbol).toBe('LAG');
  });
});

describe('the economy figures', () => {
  it('keeps the last 20 years, skips gaps and places the latest figure in its own range', () => {
    const s = econSeries('x', 'Inflation', '%', [{ year: '2025', value: 3 }, { year: '2024', value: null }, { year: '2023', value: 5 }, { year: '2022', value: 1 }]);
    expect(s).toMatchObject({ latest: 3, year: '2025', prev: 5, low: 1, high: 5, place: 50 }); expect(s.history.map((h) => h.year)).toEqual(['2022', '2023', '2025']);
    expect(econSeries('x', 'n', '%', []).latest).toBeNull();
  });
  it('only ever asks its three services, at fixed addresses', () => {
    expect(cleanCountries('au, us;GB  xyz 12')).toEqual(['AU', 'US', 'GB']);
    expect(economyUrl(['AU', 'US'], 'FP.CPI.TOTL.ZG')).toBe('https://api.worldbank.org/v2/country/AU;US/indicator/FP.CPI.TOTL.ZG?format=json&per_page=400&mrv=22');
    expect(() => economyUrl(['AU'], 'SOMETHING.ELSE')).toThrow(); expect(() => economyUrl(['../x'], 'FP.CPI.TOTL.ZG')).toThrow(); expect(() => economyUrl([], 'FP.CPI.TOTL.ZG')).toThrow();
    expect(rbaUrl('h5')).toBe('https://www.rba.gov.au/statistics/tables/csv/h5-data.csv'); expect(() => rbaUrl('../x')).toThrow(); expect(() => rbaUrl('a1')).toThrow();
    expect(fredUrl('UNRATE', 2005)).toBe('https://fred.stlouisfed.org/graph/fredgraph.csv?id=UNRATE&cosd=2005-01-01'); expect(() => fredUrl('x&y=1', 2005)).toThrow(); expect(() => fredUrl('UNRATE', 1.5)).toThrow();
  });
  const RBA_CSV = '\uFEFFH5 LABOUR FORCE\r\nTitle,Labour force,Unemployment rate\r\nDescription,"Labour force, persons",Unemployment rate\r\nSeries ID,GLFSLFSA,GLFSURSA\r\n31/10/2026,15000.1,4.9\r\n30/11/2026,15010.2,4.8\r\n31/12/2026,,\r\n';
  it('reads a Reserve Bank table by series id and skips months that are not out yet', () => {
    expect(parseRba(RBA_CSV, 'GLFSURSA')).toEqual([{ year: '2026-10', value: 4.9 }, { year: '2026-11', value: 4.8 }]);
    expect(() => parseRba(RBA_CSV, 'NOPE')).toThrow();
  });
  it('reads a FRED download, works out year-on-year change and month-end values', () => {
    expect(parseFred('observation_date,UNRATE\n2026-10-01,4.1\n2026-11-01,.\n2026-12-01,4.0\n')).toEqual([{ year: '2026-10', value: 4.1 }, { year: '2026-12', value: 4 }]);
    expect(yearOnYear([{ year: '2025-11', value: 100 }, { year: '2026-10', value: 102 }, { year: '2026-11', value: 103 }])).toEqual([{ year: '2026-11', value: expect.closeTo(3, 6) }]);
    expect(monthEnd([{ year: '2026-11', value: 4.5 }, { year: '2026-11', value: 4.25 }, { year: '2026-12', value: 4.25 }])).toEqual([{ year: '2026-11', value: 4.25 }, { year: '2026-12', value: 4.25 }]);
    expect(econPeriod('2026-11', 'monthly')).toBe('Nov 2026'); expect(econPeriod('2026-09', 'quarterly')).toBe('Sep quarter 2026'); expect(econPeriod('2025')).toBe('2025');
  });
  const NOW = Date.UTC(2026, 11, 29);
  const service = (fail: (url: string) => boolean = () => false) => {
    const asked: string[] = [];
    const fake = (async (url: string) => {
      asked.push(url);
      const reply = (status: number, body: string, json?: unknown) => ({ ok: status < 400, status, text: async () => body, json: async () => json });
      if (fail(url)) return reply(503, '');
      if (url.includes('worldbank')) return reply(200, '', [{ page: 1 }, ['AU', 'US', 'NZ'].flatMap((c) => { const country = { id: c, value: c === 'AU' ? 'Australia' : c === 'US' ? 'United States' : 'New Zealand' }; return [{ country, date: '2025', value: 2.5 }, { country, date: '2024', value: 3.5 }]; })]);
      if (url.includes('rba.gov.au')) return reply(200, 'Series ID,GGDPCVGDPY,GCPIAGYP,GLFSURSA,FIRMMCRT\n31/10/2026,1.8,3.8,4.9,4.6\n30/11/2026,1.9,3.9,4.8,4.83\n');
      if (url.includes('id=CPIAUCSL')) return reply(200, 'observation_date,CPIAUCSL\n2025-11-01,300\n2026-11-01,309\n');
      if (url.includes('id=IRSTCI01NZ')) return reply(200, 'observation_date,X\n2024-12-01,4.33\n'); // abandoned two years ago
      if (url.includes('id=LRHUTTTTNZ')) return reply(404, '<html>');
      if (url.includes('fred.stlouisfed.org')) return reply(200, 'observation_date,X\n2026-10-01,4.1\n2026-11-01,4.0\n');
      return reply(404, '');
    }) as unknown as typeof fetch;
    return { asked, fake };
  };
  it('Australia comes from the Reserve Bank, the US from FRED, and both are fresher than the yearly figures', async () => {
    forgetEconomy();
    const { asked, fake } = service(), d = await economy('AU,US', fake, NOW);
    const au = d.countries[0], us = d.countries[1];
    expect(au.name).toBe('Australia'); expect(au.series.map((s) => [s.latest, s.year, s.freq])).toEqual([[1.9, '2026-11', 'quarterly'], [3.9, '2026-11', 'quarterly'], [4.8, '2026-11', 'monthly'], [4.83, '2026-11', 'monthly']]);
    expect(au.series.every((s) => s.source === 'Reserve Bank of Australia')).toBe(true);
    expect(us.series[1]).toMatchObject({ latest: 3, year: '2026-11', name: 'Inflation (CPI, year on year)' }); expect(us.series[3]).toMatchObject({ latest: 4, prev: 4.1 });
    expect(d.problems).toEqual([]); expect(d.sources!.map((s) => `${s.name}:${s.ok}`).sort()).toEqual(['FRED:true', 'Reserve Bank of Australia:true', 'World Bank:true']);
    expect(asked.filter((u) => u.includes('rba.gov.au'))).toHaveLength(4); // each table once
    expect(asked.every((u) => /^https:\/\/(api\.worldbank\.org|www\.rba\.gov\.au|fred\.stlouisfed\.org)\//.test(u))).toBe(true);
    const again = asked.length; await economy('AU,US', fake, NOW + 60000); expect(asked).toHaveLength(again); // kept, not fetched again
  });
  it('a country FRED does not cover, or covers with a dead series, falls back to yearly figures and no rate', async () => {
    forgetEconomy();
    const d = await economy('NZ', service().fake, NOW), s = d.countries[0].series;
    expect(s.map((x) => x.freq)).toEqual(['yearly', 'yearly', 'yearly', 'monthly']); expect(s[2]).toMatchObject({ latest: 2.5, year: '2025', source: 'World Bank' });
    expect(s[3].latest).toBeNull(); expect(d.problems).toEqual([]);
  });
  it('when the Reserve Bank is down, Australia still shows yearly figures and the screen says which source failed', async () => {
    forgetEconomy();
    const d = await economy('AU', service((u) => u.includes('rba.gov.au')).fake, NOW);
    expect(d.countries[0].series.slice(0, 3).map((s) => [s.latest, s.source])).toEqual([[2.5, 'World Bank'], [2.5, 'World Bank'], [2.5, 'World Bank']]);
    expect(d.sources!.find((s) => s.name === 'Reserve Bank of Australia')!.ok).toBe(false); expect(d.problems.length).toBeGreaterThan(0);
    expect((await economy('', service().fake)).note).toMatch(/No countries/);
  });
  it('the try-it site asks the World Bank only', async () => {
    forgetEconomy();
    const { asked, fake } = service(); await economy('AU,US', fake, NOW, { yearlyOnly: true });
    expect(asked).toHaveLength(3); expect(asked.every((u) => u.includes('worldbank'))).toBe(true);
  });
});
