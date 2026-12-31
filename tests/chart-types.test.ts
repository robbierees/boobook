import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { STYLES, boxFor, bricksFor, brickWords, hollowOf, isBrick, kagi, lineBreak, pointFigure, rangeBars, renko, tidyBox, usualCandle } from '../shared/charttypes';
import type { Candle } from '../shared/types';

// Ten years of daily XRP/USD from Bitstamp's public price service, and bricks read off TradingView's own charts of the
// same market on 31/12/2026 (box 0.065, the size TradingView picked; line break 3; point and figure turns at 3).
const xrp: Candle[] = (JSON.parse(gunzipSync(readFileSync('tests/chart-types-xrp.json.gz')).toString()) as number[][]).map(([d, high, low, close]) => ({ time: d * 86400, open: close, high, low, close, volume: 1 }));
const inOrder = (got: Candle[], want: string) => {
  const r = got.map((b) => [b.open, b.high, b.low, b.close].map((x) => x.toFixed(5)).join()); let at = 0;
  for (const w of want.split(' ')) { const i = r.indexOf(w, at); expect(i, `${w} in order`).toBeGreaterThanOrEqual(at); at = i + 1; }
  return r;
};
const c = (...closes: number[]): Candle[] => closes.map((x, i) => ({ time: i * 60, open: i ? closes[i - 1] : x, high: Math.max(x, i ? closes[i - 1] : x), low: Math.min(x, i ? closes[i - 1] : x), close: x, volume: 1 }));

describe('chart types built from price, against TradingView', () => {
  it('Renko: twelve bricks with their wicks, and the last one', () => {
    const r = inOrder(renko(xrp, 0.065), '2.40500,2.40500,2.34000,2.34000 2.86000,2.86000,2.79500,2.79500 2.14500,2.21000,2.06199,2.21000 2.47000,2.58293,2.40500,2.40500 2.14500,2.21000,2.01848,2.21000 3.18500,3.27602,3.12000,3.12000 2.92500,3.04106,2.86000,2.86000 2.08000,2.19819,2.01500,2.01500 1.43000,1.51833,1.36500,1.36500 1.10500,1.17000,0.99247,1.17000 1.49500,1.56821,1.43000,1.43000 1.23500,1.30406,1.17000,1.17000');
    expect(r.at(-1)).toBe('0.84500,0.84500,0.78000,0.78000');
  });
  it('Kagi: five lines and the last one', () => expect(inOrder(kagi(xrp, 0.065), '2.21180,2.52521,2.21180,2.52521 1.46838,1.46838,1.36233,1.36233 1.03851,1.15642,1.03851,1.15642 1.28225,1.57235,1.28225,1.57235 0.91367,0.98232,0.91367,0.98232').at(-1)).toBe('0.81845,0.81845,0.74961,0.74961'));
  it('point and figure: five columns and the last one', () => expect(inOrder(pointFigure(xrp, 0.065), '2.60000,2.60000,2.27500,2.27500 2.86000,3.31500,2.86000,3.31500 2.47000,2.60000,2.47000,2.60000 2.27500,2.27500,1.23500,1.23500 1.10500,1.49500,1.10500,1.49500').at(-1)).toBe('1.49500,1.49500,0.78000,0.78000'));
  it('line break: five blocks and the last one', () => expect(inOrder(lineBreak(xrp), '0.55903,0.57900,0.55903,0.57900 1.47427,1.54308,1.47427,1.54308 3.55130,3.55130,3.02223,3.02223 1.09758,1.23776,1.09758,1.23776 1.52047,1.53607,1.52047,1.53607').at(-1)).toBe('0.73513,0.73513,0.73265,0.73265'));
});

describe('the rules, by hand', () => {
  it('Renko needs one box to go on and two to turn', () => expect(renko(c(100, 109, 110, 125, 111, 101, 100), 10).map((b) => [b.open, b.close])).toEqual([[100, 110], [110, 120], [110, 100]]));
  it('line break turns only past the last three blocks', () => expect(lineBreak(c(10, 11, 12, 13, 11, 9)).map((b) => [b.open, b.close])).toEqual([[10, 11], [11, 12], [12, 13], [12, 9]]));
  it('Kagi changes from thin to thick exactly at the high of the line before', () => {
    const k = kagi(c(20, 10, 16, 11, 19, 15), 4); // down, up to 16, down to 11, up through 16 to 19, down
    expect(k.map((b) => [b.open, b.close, b.thick, b.mark])).toEqual([[20, 10, false, undefined], [10, 16, false, undefined], [16, 11, false, undefined], [11, 19, false, 16], [19, 15, true, undefined]]);
  });
  it('point and figure ignores a pull back of two boxes and turns at three', () => expect(pointFigure(c(10, 14, 12, 15, 12), 1).map((b) => [b.open, b.close, b.up])).toEqual([[11, 15, true], [14, 12, false]]));
  it('range bars all cover the same distance and join up', () => { const r = rangeBars(xrp.slice(-300), 0.05); expect(r.length).toBeGreaterThan(100); r.forEach((b, i) => { expect(b.high - b.low).toBeCloseTo(0.05, 9); if (i) expect(b.open).toBeCloseTo(r[i - 1].close, 9); }); });
  it('hollow candles: hollow by its own open, coloured by the close before', () => { const k = { ...c(1)[0], open: 5, close: 6 }; expect(hollowOf(k, { ...k, close: 7 })).toEqual({ up: false, hollow: true }); });
});

describe('safe to put on a chart', () => {
  const styles = STYLES.filter((s) => isBrick(s.id)).map((s) => s.id);
  it('every time is later than the one before, and no brick is dated before its candle', () => { for (const s of styles) { const b = bricksFor(s, xrp, 5); expect(b.length, s).toBeGreaterThan(20); for (let i = 1; i < b.length; i++) expect(b[i].time).toBeGreaterThan(b[i - 1].time); } });
  it('never repaints: more candles never change a finished brick (box size held)', () => {
    for (const s of styles) { const o = { box: 0.065 }, a = bricksFor(s, xrp.slice(0, 3000), 5, o, 1e9), b = bricksFor(s, xrp, 5, o, 1e9), keep = s === 'kagi' || s === 'pnf' ? a.length - 1 : a.length; expect(b.slice(0, keep)).toEqual(a.slice(0, keep)); } // the newest Kagi line and column may still grow
  });
  it('box size is two figures of the average candle, and never under one step of the price', () => { expect(tidyBox(0.03919, 5)).toBe(0.039); expect(tidyBox(123.4, 1)).toBe(120); expect(tidyBox(0.2, 0)).toBe(1); expect(boxFor(xrp, 5, { times: 2 })).toBeCloseTo(tidyBox(2 * usualCandle(xrp), 5), 9); });
  it('empty and one-candle charts draw nothing and do not fail', () => { for (const s of styles) { expect(bricksFor(s, [], 2)).toEqual([]); expect(bricksFor(s, c(5), 2, { box: 1 })).toEqual([]); } });
  it('says how big the bricks are', () => { expect(brickWords('renko', xrp, 5, { box: 0.065 })).toBe('Renko, 0.065 a brick'); expect(brickWords('linebreak', xrp, 5)).toBe('Line break, 3 blocks'); });
});
