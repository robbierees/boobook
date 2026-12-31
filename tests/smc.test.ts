import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { atr } from '../shared/indicators/math';
import { analyse, findSwings } from '../shared/engine';
import { findFvgs, findOrderBlocks } from '../shared/engine/smc';

const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: 1_700_000_000 + i * 900, open: o, high: h, low: l, close: c, volume: 10 });
const flat = (n: number, start = 0, p = 100): Candle[] => Array.from({ length: n }, (_, i) => bar(start + i, p, p + 1, p - 1, i % 2 ? p + 0.5 : p - 0.5));
const ones = (n: number) => Array(n).fill(2);

/** A wandering price series (fixed seed) with the odd sharp move, to exercise the detectors. */
function wander(n: number, seed = 7): Candle[] {
  let x = seed, p = 5000; const out: Candle[] = [];
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  for (let i = 0; i < n; i++) {
    const jump = rnd() < 0.06 ? (rnd() - 0.5) * 60 : (rnd() - 0.5) * 12;
    const o = p, c = p + jump, h = Math.max(o, c) + rnd() * 4, l = Math.min(o, c) - rnd() * 4;
    out.push(bar(i, o, h, l, c)); p = c;
  }
  return out;
}

describe('fair value gaps', () => {
  it('finds a bullish gap between the 1st and 3rd candle, and reports it only once the 3rd has closed', () => {
    const c = [...flat(20), bar(20, 100, 101, 99.5, 100.8), bar(21, 101, 109, 100.9, 108.5), bar(22, 108.5, 112, 105, 111)];
    const g = findFvgs(c, ones(c.length), []);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ kind: 'fvg', direction: 'up', bottom: 101, top: 105, startIndex: 20, confirmedIndex: 22, tested: false });
    expect(findFvgs(c.slice(0, 22), ones(22), [])).toHaveLength(0); // the 3rd candle has not closed yet: nothing to report
  });
  it('fades a gap when price dips in, flips it when price closes through, and drops it when price closes back', () => {
    const base = [...flat(20), bar(20, 100, 101, 99.5, 100.8), bar(21, 101, 109, 100.9, 108.5), bar(22, 108.5, 112, 105, 111)];
    expect(findFvgs([...base, bar(23, 111, 111.5, 103, 110)], ones(24), [])[0].tested).toBe(true);
    expect(findFvgs([...base, bar(23, 111, 111.5, 100.5, 102)], ones(24), [])[0]).toMatchObject({ tested: true, inverted: false }); // a wick through is not a close through
    const failed = findFvgs([...base, bar(23, 111, 111.5, 99, 100)], ones(24), []); // closed below it: now read as resistance
    expect(failed[0]).toMatchObject({ inverted: true, direction: 'down', invertedIndex: 23, top: 105, bottom: 101 });
    expect(findFvgs([...base, bar(23, 111, 111.5, 99, 100), bar(24, 100, 107, 99.5, 106)], ones(25), [])).toHaveLength(0); // closed back above: gone
  });
  it('finds bearish gaps and ignores gaps that are too small', () => {
    const c = [...flat(20), bar(20, 100, 100.5, 99, 99.2), bar(21, 99, 99.1, 91, 91.5), bar(22, 91.5, 95, 89, 90)];
    expect(findFvgs(c, ones(c.length), [])[0]).toMatchObject({ direction: 'down', top: 99, bottom: 95 });
    expect(findFvgs(c, Array(c.length).fill(50), [])).toHaveLength(0); // 4 points is tiny next to a 50-point ATR
  });
  it('needs a real displacement candle in the middle', () => {
    const wicky = [...flat(20), bar(20, 100, 101, 99.5, 100.8), bar(21, 106, 112, 100.9, 107), bar(22, 108.5, 112, 105, 111)]; // middle candle is mostly wick
    expect(findFvgs(wicky, ones(23), [])).toHaveLength(0);
    const weakClose = [...flat(20), bar(20, 100, 101, 99.5, 100.8), bar(21, 100.2, 109, 100.1, 100.9), bar(22, 108.5, 112, 105, 111)]; // middle closes back inside candle 1
    expect(findFvgs(weakClose, ones(23), [])).toHaveLength(0);
  });
});

describe('order blocks', () => {
  // quiet, a swing high at 105, a dip, then a last down candle followed by a strong close above the swing
  const build = () => [
    ...flat(10),
    bar(10, 100, 103, 99.5, 102.5), bar(11, 102.5, 105, 102, 104), bar(12, 104, 104.2, 101, 101.5), bar(13, 101.5, 102, 99.8, 100.2),
    bar(14, 100.2, 101, 99.5, 100.5), bar(15, 100.5, 101, 99.6, 100), bar(16, 100, 100.6, 98.8, 99.2), // 16 = last down candle
    bar(17, 99.2, 103, 99.1, 102.8), bar(18, 102.8, 109, 102.6, 108.5), // 18 closes above 105: break of structure
  ];
  it('marks the last down candle before a close above a confirmed swing high', () => {
    const c = build();
    const sw = findSwings(c, '15m', 3);
    expect(sw.some((s) => s.kind === 'high' && s.price === 105)).toBe(true);
    const ob = findOrderBlocks(c, ones(c.length), sw);
    expect(ob).toHaveLength(1);
    expect(ob[0]).toMatchObject({ kind: 'order-block', direction: 'up', top: 100.6, bottom: 98.8, startIndex: 16, confirmedIndex: 18, tested: false, inverted: false }); // one candle, the last down one at the turn, as published guides mark it
    expect(findOrderBlocks(c.slice(0, 18), ones(18), findSwings(c.slice(0, 18), '15m', 3))).toHaveLength(0); // before the break closed: nothing
  });
  it('flips the block to a breaker once price closes right through it, and drops it if price closes back', () => {
    const c = [...build(), bar(19, 108.5, 109, 97, 97.5)];
    const z = findOrderBlocks(c, ones(c.length), findSwings(c, '15m', 3));
    expect(z[0]).toMatchObject({ inverted: true, direction: 'down' }); // a failed bullish block is re-read as a bearish breaker
    const back = [...c, bar(20, 97.5, 103, 97, 102)];
    expect(findOrderBlocks(back, ones(back.length), findSwings(back, '15m', 3))).toHaveLength(0);
  });
  it('fades the block once price trades back into it (mitigated)', () => {
    const c = [...build(), bar(19, 108.5, 109, 100, 104)];
    expect(findOrderBlocks(c, ones(c.length), findSwings(c, '15m', 3))[0]).toMatchObject({ tested: true, inverted: false });
  });
});

describe('no future candles', () => {
  it('everything known at an earlier moment was already found with only the candles up to that moment', () => {
    const all = wander(400);
    let checked = 0;
    for (const cut of [150, 220, 300, 360]) {
      const part = all.slice(0, cut);
      const past = { f: findFvgs(part, atr(part, 14), findSwings(part, '15m', 3)), o: findOrderBlocks(part, atr(part, 14), findSwings(part, '15m', 3)) };
      const now = { f: findFvgs(all, atr(all, 14), findSwings(all, '15m', 3)), o: findOrderBlocks(all, atr(all, 14), findSwings(all, '15m', 3)) };
      for (const [a, b] of [[now.f, past.f], [now.o, past.o]] as const) {
        for (const z of a) {
          if (z.confirmedIndex >= cut) continue; // not knowable yet at the earlier moment
          const twin = b.find((y) => y.startIndex === z.startIndex && y.confirmedIndex === z.confirmedIndex);
          expect(twin, `${z.kind} at ${z.startIndex} missing at cut ${cut}`).toBeTruthy();
          expect([twin!.top, twin!.bottom, twin!.confirmedIndex]).toEqual([z.top, z.bottom, z.confirmedIndex]); // its edges never move afterwards
          checked++;
        }
        for (const y of b) expect(y.confirmedIndex).toBeLessThan(cut);
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
  it('the measuring engine offers them with a box, a score, reasons and an invalidation level', () => {
    const a = analyse(wander(400), '15m');
    const smc = a.measures.filter((m) => m.type === 'fvg' || m.type === 'order-block');
    expect(smc.length).toBeGreaterThan(0);
    for (const m of smc) {
      expect(m.top!).toBeGreaterThan(m.bottom!);
      expect(m.reasons.length).toBeGreaterThan(1);
      expect(m.direction === 'up' ? m.invalidation < m.bottom! : m.invalidation > m.top!).toBe(true);
      expect(m.confirmedAt).toBeLessThanOrEqual(a.lastTime + 900);
    }
  });
});
