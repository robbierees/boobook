import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CandleStore, storeMarkets } from '../server/candlestore';
import type { Candle } from '../shared/types';

const START = 1_700_000_100 - (1_700_000_100 % 900);
const bar = (time: number): Candle => ({ time, open: 1, high: 2, low: 0.5, close: 1.5 + (time % 7) / 10, volume: 3 });
describe('the memory of past candles', () => {
  const make = (clock: { t: number }) => {
    const asked: number[] = [], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'));
    const feed = { history: async (_s: string, _tf: string, to: number, count: number) => { asked.push(count); const out: Candle[] = []; for (let t = Math.ceil(to / 900) * 900 - 900; out.length < count && t >= START; t -= 900) if (t < to) out.unshift(bar(t)); return out; } };
    return { asked, store: new CandleStore({ feed } as any, dir, () => clock.t, async () => undefined) };
  };
  it('gathers everything once, with no gaps, repeats or unfinished candle, then only asks for what is new', async () => {
    const clock = { t: START + 900 * 5000 + 400 }, { asked, store } = make(clock);
    await store.top('EURUSD', '15m'); const a = store.read('EURUSD', '15m');
    expect(a.length).toBe(5000); expect(a[0].time).toBe(START); expect(a.every((c, i) => !i || c.time - a[i - 1].time === 900)).toBe(true);
    expect(a[a.length - 1].time + 900).toBeLessThanOrEqual(clock.t); // the candle still forming is never kept
    expect(a[17]).toEqual(bar(START + 17 * 900));
    const before = asked.length; await store.top('EURUSD', '15m'); expect(asked.length).toBe(before); // nothing new has finished
    clock.t += 900 * 96; await store.top('EURUSD', '15m'); const b = store.read('EURUSD', '15m');
    expect(b.length).toBe(5096); expect(asked.length).toBe(before + 1); expect(asked[asked.length - 1]).toBeLessThan(110); expect(b.every((c, i) => !i || c.time - b[i - 1].time === 900)).toBe(true);
  });
  it('picks the main markets and leaves the odd ones out', () => {
    const s = ['EURUSD', 'AUDNZD', 'USDTRY', 'AUS200', 'XAUUSD', 'XAUAUD', 'BTCUSD', 'DOGUSD', 'BHP.AU', 'SpotCrude'].map((name) => ({ name, digits: 2 })) as any, got = storeMarkets(s, ['BHP.AU', '$CBA.AX', 'GONE']);
    expect(got).toEqual(expect.arrayContaining(['EURUSD', 'AUDNZD', 'AUS200', 'XAUUSD', 'BTCUSD', 'BHP.AU'])); for (const no of ['USDTRY', 'XAUAUD', 'DOGUSD', '$CBA.AX', 'GONE']) expect(got).not.toContain(no);
  });
});
