import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Candle } from '../shared/types';

// Key levels: "today" must be today even when the broker's daily history stops at an earlier day (seen live on 29/12/2026,
// when the newest daily candle handed over was the one before Christmas).
describe('key levels use today, not the last daily candle the broker happened to send', () => {
  it('builds today from the 1-hour candles when the daily history stops short, and leaves it alone when it does not', async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-kl-'));
    const { App } = await import('../server/app'); const app: any = new App(); app.feed.stop();
    const day0 = Date.UTC(2026, 11, 23, 22) / 1000, bar = (time: number, o: number, h: number, l: number, c: number): Candle => ({ time, open: o, high: h, low: l, close: c, volume: 1 });
    const d = [bar(day0 - 86400, 8920.8, 9042.3, 8912.1, 9042.3), bar(day0, 9029.8, 9045, 9003.4, 9038.3)];   // stops at 23/12
    const w = [bar(Date.UTC(2026, 11, 20, 22) / 1000, 8900, 9045, 8890, 9038.3)];
    const start = Date.UTC(2026, 11, 28, 22) / 1000, now = start + 14.8 * 3600;                                   // 29/12, 12:48 UTC
    const h1 = [bar(start - 3600, 1, 99999, 0, 1) /* the day before: must not be counted */, bar(start, 9056.6, 9070, 9049.6, 9066), bar(start + 3600, 9066, 9116.1, 9060, 9101), bar(start + 13 * 3600, 9101, 9104, 9083.8, 9086.3)];
    app.addToday(d, w, h1, now);
    expect(d[d.length - 1]).toMatchObject({ time: start, open: 9056.6, high: 9116.1, low: 9049.6, close: 9086.3 }); // worked out by hand from the three candles above
    expect(d).toHaveLength(3);
    expect(w[w.length - 1]).toMatchObject({ time: start, high: 9116.1, low: 9049.6 }); // a new week began, so it gets its own candle
    const again = d.map((c) => ({ ...c })); app.addToday(d, w, h1, now); expect(d).toEqual(again);                  // today is already there: nothing changes
    const shut = [bar(day0, 1, 2, 0, 1)], n = shut.length; app.addToday(shut, [], [], now); expect(shut).toHaveLength(n); // nothing traded today: yesterday stays the latest
    // same week: this week's candle takes today's high and low in
    const d2 = [bar(start - 86400, 9000, 9010, 8990, 9005)], w2 = [bar(start - 86400, 9000, 9010, 8990, 9005)];
    app.addToday(d2, w2, h1, now); expect(w2).toHaveLength(1); expect(w2[0]).toMatchObject({ high: 9116.1, low: 8990, close: 9086.3 });
  });
});
