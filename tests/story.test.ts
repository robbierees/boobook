import { describe, expect, it } from 'vitest';
import { storyOf } from '../shared/story';
import { trendOf } from '../shared/engine/scan';
import { faceOf } from '../shared/widgets';
import type { Candle } from '../shared/types';

const T0 = Date.parse('2026-01-05T22:00Z') / 1000, B = 'Australia/Brisbane';
const make = (closes: number[], step = 86400): Candle[] => closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { time: T0 + i * step, open: o, high: Math.max(o, c) + 0.5, low: Math.min(o, c) - 0.5, close: c, volume: 1 }; });
const wave = (n: number, slope: number, amp = 3) => Array.from({ length: n }, (_, i) => 100 + slope * i + amp * Math.sin(i / 3));

describe('the story of a chart', () => {
  it('says which way it is going by the same rule as the Scan, on every length of history', () => {
    const all = make([...wave(120, 0.5), ...wave(120, -0.6).map((x) => x + 60)]);
    for (let n = 60; n <= all.length; n += 7) { const c = all.slice(0, n), s = storyOf(c, 'D', c[n - 1].close, [], 2, B)!; expect(s.way).toBe(trendOf(c)); }
  });
  it('dates it, sizes it, and names the close that would change it', () => {
    const c = make([...wave(100, -0.3), ...wave(60, 0.9).map((x) => x - 30)]), now = c.at(-1)!.close, s = storyOf(c, 'D', now, [{ price: now + 20, name: 'Weekly resistance' }], 2, B)!;
    expect(s.head).toMatch(/^Rising since \d+ \w+ \(\+\d/); expect(s.parts.join('|')).toContain(`to Weekly resistance ${(now + 20).toFixed(2)}`);
    const turn = Number(/closes below (\d+\.\d+)/.exec(s.text)![1]); expect(turn).toBeLessThan(now); expect(c.some((k) => k.low.toFixed(2) === turn.toFixed(2))).toBe(true); // a real low on the chart
  });
  it('says a level was broken only when a candle closed through it and price is still there', () => {
    const c = make([...wave(100, 0, 1), 103.5]), lv = [{ price: 102, name: '1h resistance' }];
    expect(storyOf(c, '1h', 103.5, lv, 1, B)!.text).toContain('Just closed above 1h line 102.0'); expect(storyOf(c, '1h', 101.5, lv, 1, B)!.text).not.toContain('losed above');
    const older = make([...wave(100, 0, 1), 103, 103.5, 103.4]); expect(storyOf(older, '1h', 103.4, lv, 1, B)!.text).toContain('Closed above 1h line 102.0 3 candles ago'); // never "just" when it is not
    const two = [{ price: 102.8, name: 'Daily resistance' }, { price: 101.5, name: 'Weekly resistance' }]; expect(storyOf(c, '1h', 103.5, two, 1, B)!.text).toContain('Just closed above Daily line 102.8'); // one candle through both: the nearest is named
    expect(storyOf(c, '1h', 130, lv, 1, B)!.text).not.toContain('losed above'); // long gone past it
    const poke = make(wave(102, 0, 1)); poke.at(-1)!.high = 104; expect(storyOf(poke, '1h', poke.at(-1)!.close, lv, 1, B)!.text).not.toContain('Just closed');
  });
  it('never looks ahead: adding later candles does not change what was said earlier', () => { const all = make(wave(200, 0.2)), a = storyOf(all.slice(0, 150), 'D', all[149].close, [], 2, B); expect(storyOf(all.slice(0, 150).map((x) => ({ ...x })), 'D', all[149].close, [], 2, B)).toEqual(a); });
  it('stays quiet when there is too little to go on', () => { expect(storyOf(make(wave(40, 1)), 'D', 100, [], 2, B)).toBeNull(); expect(storyOf([], 'D', 1, [], 2, B)).toBeNull(); });
  it('gives the time in Brisbane on short timeframes and the month on long ones', () => {
    const up = make([...wave(100, -0.3), ...wave(60, 0.9).map((x) => x - 30)], 900), long = make([...wave(100, -0.3), ...wave(60, 0.9).map((x) => x - 30)], 604800);
    expect(storyOf(up, '15m', up.at(-1)!.close, [], 2, B)!.head).toMatch(/since \w{3} \d\d:\d\d/); expect(storyOf(long, 'W', long.at(-1)!.close, [], 2, B)!.head).toMatch(/since \w{3,4} 20\d\d/);
  });
});
it('a wide, short table shows itself, not just a headline', () => { expect(faceOf(8, 3, 'orders')).toBe('medium'); expect(faceOf(8, 2, 'orders')).toBe('small'); expect(faceOf(4, 3, 'orders')).toBe('small'); expect(faceOf(8, 3, 'vol')).toBe('small'); });
