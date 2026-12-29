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
import { cleanCountries, economy, economyUrl } from '../server/economy';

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
  it('only ever asks the World Bank for the three figures, for two-letter countries', () => {
    expect(cleanCountries('au, us;GB  xyz 12')).toEqual(['AU', 'US', 'GB']);
    expect(economyUrl(['AU', 'US'], 'FP.CPI.TOTL.ZG')).toBe('https://api.worldbank.org/v2/country/AU;US/indicator/FP.CPI.TOTL.ZG?format=json&per_page=400&mrv=22');
    expect(() => economyUrl(['AU'], 'SOMETHING.ELSE')).toThrow(); expect(() => economyUrl(['../x'], 'FP.CPI.TOTL.ZG')).toThrow(); expect(() => economyUrl([], 'FP.CPI.TOTL.ZG')).toThrow();
  });
  it('reads the service\'s answer, and reports a failed figure without losing the others', async () => {
    const asked: string[] = [];
    const fake = (async (url: string) => {
      asked.push(url);
      if (url.includes('SL.UEM')) return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => [{ page: 1 }, [{ country: { id: 'AU', value: 'Australia' }, date: '2025', value: 2.5 }, { country: { id: 'AU', value: 'Australia' }, date: '2024', value: 3.5 }, { country: { id: 'ZZ', value: 'Nowhere' }, date: '2025', value: 9 }]] };
    }) as unknown as typeof fetch;
    const d = await economy('AU', fake, 1e12);
    expect(asked).toHaveLength(4); // the failed figure is tried twice expect(asked.every((u) => u.startsWith('https://api.worldbank.org/v2/country/AU/indicator/'))).toBe(true);
    expect(d.countries).toHaveLength(1); expect(d.countries[0].name).toBe('Australia');
    expect(d.countries[0].series[0]).toMatchObject({ latest: 2.5, prev: 3.5, year: '2025' }); expect(d.countries[0].series[2].latest).toBeNull();
    expect(d.problems).toHaveLength(1); expect(d.problems[0]).toMatch(/Unemployment.*503/);
    expect((await economy('', fake)).note).toMatch(/No countries/);
  });
});
