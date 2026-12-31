import { describe, expect, it } from 'vitest';
import { findIct, inIctHours } from '../shared/engine/ict'; import { ictKind } from '../server/ict'; import type { Candle } from '../shared/types';
const path = (raw: string, t: number, base: number, unit: number): Candle[] => raw.split(' ').map((x, i) => { const [open, high, low, close] = x.split('/').map((v) => base + Number(v) * unit); return { time: t + i * 60, open, high, low, close, volume: 1 }; });
/** Quiet 15-minute candles for the days before, with chosen highs and lows put in at chosen times. */
const quiet = (until: number, mid: number, size: number, set: Record<number, { high?: number; low?: number }> = {}): Candle[] => Array.from({ length: 200 }, (_, i) => { const time = until - (200 - i) * 900, s = set[time] ?? {}; return { time, open: mid, high: s.high ?? mid + size / 2, low: s.low ?? mid - size / 2, close: mid, volume: 1 }; });
const T = Date.UTC(2026, 5, 3, 13) / 1000; // 9am New York
const LEAD = Array(60).fill('0/4/-4/0').join(' ');
// up through an old high at 30, back under the last small low at 8, leaving a gap between 20 and 26
const RUN = '0/8/-1/7 7/16/6/15 15/22/14/21 21/22/12/13 13/14/8/10 10/18/9/17 17/27/16/26 26/36/25/34 34/35/26/27 27/27/9/10 10/20/2/4 4/8/1/3 3/7/0/2';
const Q = quiet(T, 100, 12, { [T - 8 * 900]: { high: 130 }, [T - 20 * 900]: { low: 40 } });
const at = (n: number, extra = '') => findIct([...path(LEAD, T, 100, 1), ...path(RUN + extra, T + 3600, 100, 1)].slice(0, 60 + n), Q, [], 'index').setups;

describe("finding ICT's sequence", () => {
  it('needs every step, in order, and never knows it early', () => {
    expect(at(9)).toEqual([]); // the high is taken, nothing has broken
    const s = at(11); expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ direction: 'short', status: 'waiting for price to come back', taken: { name: '15-minute high', level: 130 }, extreme: { price: 136 }, broke: { level: 108, closedBeyond: true }, gap: { top: 126, bottom: 120, flipped: false }, entry: 120, stop: 135, target: { price: 40 }, inHours: true });
  });
  it('follows it: back in the gap, then stopped', () => {
    expect(at(14, ' 2/21/2/18')[0].status).toBe('in the gap now'); expect(at(15, ' 2/21/2/18 18/40/17/39')[0].status).toBe('failed');
  });
  it('the mirror for a buy', () => {
    const flip = (c: Candle[]): Candle[] => c.map((x) => ({ ...x, open: 200 - x.open, close: 200 - x.close, high: 200 - x.low, low: 200 - x.high }));
    const s = findIct(flip([...path(LEAD, T, 100, 1), ...path(RUN, T + 3600, 100, 1)]), flip(Q), [], 'index').setups;
    expect(s[0]).toMatchObject({ direction: 'long', taken: { level: 70 }, gap: { top: 80, bottom: 74 }, entry: 80, stop: 65 });
  });
  it('says no trade when the move leaves no gap', () => {
    const s = findIct([...path(LEAD, T, 100, 1), ...path(RUN.replace('10/20/2/4', '10/27/2/4').replace('0/8/-1/7', '0/14/-1/7').replace('10/18/9/17', '10/26/9/17') + Array(8).fill(' 2/6/0/2').join(''), T + 3600, 100, 1)], Q, [], 'index').setups; expect(s[0]?.status).toBe('no gap, no trade'); expect(s[0].entry).toBeUndefined();
  });
  it('uses an older gap price has broken through when the move leaves none of its own', () => {
    const s = findIct([...path(LEAD, T, 100, 1), ...path(RUN.replace('10/20/2/4', '10/27/2/4'), T + 3600, 100, 1)], Q, [], 'index').setups; expect(s[0].gap).toMatchObject({ bottom: 118, top: 125, flipped: true }); expect(s[0].stop).toBe(136);
  });
  it('knows his hours, summer and winter, and which markets are pairs', () => {
    expect(inIctHours(Date.UTC(2026, 6, 1, 13) / 1000, 'index')).toBe(true); expect(inIctHours(Date.UTC(2026, 0, 5, 13) / 1000, 'index')).toBe(false); // 9am, then 8am New York
    expect(inIctHours(Date.UTC(2026, 0, 5, 7) / 1000, 'forex')).toBe(true); expect(inIctHours(Date.UTC(2026, 0, 5, 11) / 1000, 'forex')).toBe(false);
    expect(['EURUSD', 'GBPJPY', 'NAS100', 'XAUUSD', 'BTCUSD', 'AUS200', 'BHP.AU', 'NATGAS'].map(ictKind)).toEqual(['forex', 'forex', 'index', 'other', 'other', 'other', 'other', 'other']);
    expect(inIctHours(Date.UTC(2026, 6, 1, 13) / 1000, 'other')).toBe(null); // no documented hours: not yes, not no
  });
  it('works the same on any other market, with the hours left open', () => {
    const c = [...path(LEAD, T, 100, 1), ...path(RUN, T + 3600, 100, 1)], a = findIct(c, Q, [], 'index').setups[0], b = findIct(c, Q, [], 'other'); expect(a).toBeDefined();
    expect(b.setups[0]).toMatchObject({ direction: a.direction, entry: a.entry, stop: a.stop, status: a.status, inHours: null }); expect(b.inHoursNow).toBe(null); expect(b.readTo).toBe(c[c.length - 1].time + 60);
  });
  it('does not take the jump over a night for his sharp move', () => {
    const c = [...path(LEAD, T, 100, 1), ...path(RUN, T + 3600, 100, 1)], a = findIct(c, Q, [], 'other').setups[0], i = c.findIndex((x) => x.time === a.broke.at);
    const night = c.map((x, n) => (n >= i ? { ...x, time: x.time + 12 * 3600 } : x)); expect(findIct(night, Q, [], 'other', { back: 24 * 3600 }).setups.some((s) => s.taken.at === a.taken.at && s.extreme.at === a.extreme.at)).toBe(false);
  });
});
