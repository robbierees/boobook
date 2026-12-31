import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyse } from '../shared/engine';
import { patternBreaks, recentEvents } from '../shared/engine/scan';
import { levelEvents, realLevels } from '../shared/engine/reallevels';
import { eventTitle, eventWords, seeOf, withTrend } from '../shared/events';
import type { Candle } from '../shared/types';

// A breakout must look like one on the chart, and its message must say what broke and draw it.
/** 15-minute candles through these closes, a small wick each way. */
const make = (closes: number[]): Candle[] => closes.map((v, i) => { const o = i ? closes[i - 1] : v; return { time: 1_798_000_200 + i * 900, open: o, close: v, high: Math.max(o, v) + 0.2, low: Math.min(o, v) - 0.2, volume: 1 }; });
const leg = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n);
/** Four trips up to a ceiling near 110, each turned back. */
const under = [103, 102, 101, 100, 101, 100, ...leg(100, 110, 8), ...leg(110, 101, 8), ...leg(101, 110, 8), ...leg(110, 102, 8), ...leg(102, 110, 8), ...leg(110, 101, 8), ...leg(101, 109, 8)];
const breaks = (c: Candle[], dir = 'up') => analyse(c, '15m').measures.filter((m) => (m.type === 'breakout' || m.type === 'retest') && m.direction === dir && Math.abs(m.level - 110) < 2);

describe('what counts as a breakout', () => {
  const broke = [...under, 112.5];
  it('a first close through the ceiling after closing under it counts', () => { const b = breaks(make(broke)); expect(b).toHaveLength(1); expect(b[0].type).toBe('breakout'); });
  it('a dip back to the level and a bounce, with price above it all along, is not a new break (EURAUD, 30/12/2026)', () => {
    // breaks out, drifts above the level for hours, dips to its top, bounces: the old rule called the bounce a breakout
    const c = make([...broke, ...leg(112.5, 116, 6), ...leg(116, 113, 8), ...leg(113, 115, 10), ...leg(115, 113, 8), 110.4, 112]);
    const last = c[c.length - 1].time;
    expect(breaks(c).filter((m) => m.id.endsWith(`:${last}`))).toHaveLength(0);
    expect(recentEvents(c, '15m', 1).filter((e) => e.kind === 'breakout')).toHaveLength(0);
  });
  it('popping back through the level inside a sideways mess is not a break either', () => {
    const c = make([...broke, 113.5, 112, 108, 106, 107, 108, 112.6]);
    expect(breaks(c).filter((m) => m.id.endsWith(`:${c[c.length - 1].time}`))).toHaveLength(0);
  });
  it('a level that only ever held price UP is not resistance, so closing above it is no breakout', () => {
    const floor = make([125, ...leg(125, 110, 10), ...leg(110, 120, 9), ...leg(120, 110, 9), ...leg(110, 119, 9), ...leg(119, 110, 9), ...leg(110, 118, 9), ...leg(118, 106, 8), 107, 106, 112.5]);
    expect(breaks(floor).filter((m) => m.id.endsWith(`:${floor[floor.length - 1].time}`))).toHaveLength(0);
  });
  it('closing straight into the next resistance is not a breakout: there is no room', () => {
    const wall = [100, ...leg(100, 113.6, 8), ...leg(113.6, 104, 8), ...leg(104, 113.6, 8), ...leg(113.6, 101, 9)]; // resistance just overhead, tested twice
    const c = make([...wall, ...under.slice(6), 112.5]); expect(breaks(c).filter((m) => m.id.endsWith(`:${c[c.length - 1].time}`))).toHaveLength(0);
  });
  it('works the same upside down', () => {
    const flip = (v: number[]) => make(v.map((x) => 220 - x)), b = breaks(flip(broke), 'down'); expect(b).toHaveLength(1);
    const c = flip([...broke, ...leg(112.5, 116, 6), ...leg(116, 113, 22), 110.4, 112]); expect(breaks(c, 'down').filter((m) => m.id.endsWith(`:${c[c.length - 1].time}`))).toHaveLength(0);
  });
});

describe('breaks out of chart patterns', () => {
  const pre = Array.from({ length: 40 }, (_, i) => 100 + (i % 2));
  const tri = [...pre, ...leg(101, 120, 8), ...leg(120, 102, 8), ...leg(102, 117, 7), ...leg(117, 105, 6), ...leg(105, 114, 5), 112, 110, 109.5];
  it('a triangle says nothing until a candle closes outside it, then says which way', () => {
    expect(analyse(make(tri), '15m').measures.some((m) => m.type === 'triangle')).toBe(true);
    expect(patternBreaks(make(tri), '15m', 1)).toHaveLength(0);
    const up = patternBreaks(make([...tri, 117]), '15m', 1); expect(up.map((x) => [x.text, x.direction])).toContainEqual(['Triangle breakout', 'up']); expect(up[0].close!).toBeGreaterThan(up[0].price); expect(up[0].wrong!).toBeLessThan(up[0].price);
    const dn = patternBreaks(make([...tri, 103]), '15m', 1); expect(dn.map((x) => [x.text, x.direction])).toContainEqual(['Triangle breakdown', 'down']);
    expect(patternBreaks(make([...tri, 117, 118]), '15m', 1).filter((x) => x.text.startsWith('Triangle'))).toHaveLength(0); // only the first close counts
  });
  it('lines that have already met at the tip are no longer a triangle to break', () => {
    const tip = [...pre, ...leg(101, 120, 8), ...leg(120, 102, 8), ...leg(102, 117, 7), ...leg(117, 105, 6), ...leg(105, 114, 5), ...leg(114, 108.5, 4), 110.5, 111, 110.8];
    expect(patternBreaks(make([...tip, 114]), '15m', 1).filter((x) => x.text.startsWith('Triangle'))).toHaveLength(0);
  });
  const named = (v: number[], what: string) => analyse(make(v), '15m').measures.filter((m) => m.type === what);
  it('a triangle needs both sides to start together and five touches: a long line and a short one are not a triangle', () => {
    expect(named(tri, 'triangle').length).toBeGreaterThan(0);
    const four = [...pre, ...leg(101, 120, 8), ...leg(120, 104, 8), ...leg(104, 115, 7), ...leg(115, 107, 6), ...leg(107, 111, 4)]; expect([...named(four, 'triangle'), ...named(four, 'wedge')]).toHaveLength(0);
    const late = [...leg(120, 90, 12), ...leg(90, 100, 6), ...leg(100, 96, 5), ...leg(96, 112, 20), ...leg(112, 104, 5), ...leg(104, 111, 5), ...leg(111, 106, 5), ...leg(106, 109, 4)], w = make([...pre, ...late]);
    for (const m of analyse(w, '15m').measures.filter((x) => x.type === 'triangle' || x.type === 'wedge')) { const at = (k: number) => w.findIndex((x) => x.time === m.anchors[k].time); expect(Math.abs(at(0) - at(2))).toBeLessThanOrEqual(0.35 * (w.length - 1 - Math.min(at(0), at(2)))); }
  });
  it('a flag needs a sharp move made by candle bodies and a quiet, shallow rest', () => {
    const rest = [118.6, 118.2, 118.5, 118, 118.3, 117.8, 118.1], pole = [99.5, 98, ...leg(98, 120, 5)]; // up 22 in five candles, then drifting down
    expect(named([...pre, ...pole, ...rest], 'flag').map((m) => m.subtype)).toEqual(['bull']); expect(named([...pre, ...pole, ...rest].map((x) => 220 - x), 'flag').map((m) => m.subtype)).toEqual(['bear']);
    expect(named([...pre, ...pole, 117, 114, 112, 110.5, 111, 111.5, 111], 'flag')).toHaveLength(0); // gave back half
    expect(named([...pre, ...pole, 116, 119.5, 115.5, 119.4, 115.6, 119.3, 116], 'flag')).toHaveLength(0); // the rest is as wild as the move
    const wick = make([...pre, 99.5, 98, 101, 100.6, 101, 100.7, 101, 100.8]); wick[pre.length + 2] = { ...wick[pre.length + 2], high: 120 }; expect(analyse(wick, '15m').measures.filter((m) => m.type === 'flag')).toHaveLength(0); // one long wick
  });
  it('a flag pole ends at its furthest point and does not drift: no wick beyond the tip, no pole that is half sideways', () => {
    const rest = [118.6, 118.2, 118.5, 118, 118.3, 117.8, 118.1], pole = [99.5, 98, ...leg(98, 120, 5)], flags = (c: Candle[]) => analyse(c, '15m').measures.filter((m) => m.type === 'flag').length;
    const poked = make([...pre, ...pole, ...rest]); expect(flags(poked)).toBe(1); const k = poked.length - 1; poked[k] = { ...poked[k], high: 122 }; expect(flags(poked)).toBe(0);
    const even = [...pre, 99.5, 98, ...leg(98, 120, 10), ...rest], drift = [...pre, 99.5, 98, ...leg(98, 117.5, 4), ...leg(117.5, 120, 6), ...rest]; expect(flags(make(even))).toBe(1); expect(flags(make(drift))).toBe(0);
  });
  it('no triangle or wedge is mostly empty: price never stays away from a line for over 55% of the shape', () => {
    let seed = 3, p = 100, seen = 0; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), v = Array.from({ length: 9000 }, () => (p += (rnd() - 0.5) * 2 - (p - 100) * 0.005)), all = make(v);
    for (let i = 250; i <= all.length; i += 7) { const c = all.slice(i - 250, i); for (const m of analyse(c, '15m').measures) if (m.type === 'triangle' || m.type === 'wedge') {
      const at = m.anchors.map((a) => c.findIndex((x) => x.time === a.time)), P = m.anchors.map((a) => a.price), on = (a: number, b: number, k: number) => P[a] + ((P[b] - P[a]) * (k - at[a])) / (at[b] - at[a]), start = Math.min(at[0], at[2]); seen++;
      for (const top of [true, false]) { let run = 0; for (let k = at[top ? 0 : 2]; k < c.length; k++) { const u = on(0, 1, k), l = on(2, 3, k); run = (top ? u - c[k].high : c[k].low - l) < 0.2 * (u - l) ? 0 : run + 1; expect(run).toBeLessThanOrEqual(0.55 * (c.length - 1 - start)); } }
    } } expect(seen).toBeGreaterThan(5);
  });
  it('a double bottom needs a fall before it: a pause part way up a climb is not one (USDX, 31/12/2026)', () => {
    const lows = [...leg(104, 110, 5), ...leg(110, 104, 5), ...leg(104, 109, 9)], still = Array.from({ length: 30 }, (_, i) => 90 + (i % 2));
    expect(named([...still, ...leg(91, 107, 14), ...leg(107, 104, 4), ...lows, 112], 'double-bottom')).toHaveLength(0); // climbing, a rest, climbing again
    const high = Array.from({ length: 30 }, (_, i) => 119 + (i % 2)), d = named([...high, ...leg(119, 104, 12), ...lows, 112], 'double-bottom'); expect(d.length).toBeGreaterThan(0); expect(d[0].reasons.join(' ')).toMatch(/fallen/);
    expect(patternBreaks(make([...high, ...leg(119, 104, 12), ...lows, 112]), '15m', 1).map((x) => x.text)).toContain('Double bottom breakout');
    expect(named([...high, ...leg(119, 104, 12), ...lows, 112].map((x) => 220 - x), 'double-top').length).toBeGreaterThan(0);
    expect(named([...still, ...leg(91, 107, 14), ...leg(107, 104, 4), ...lows, 112].map((x) => 220 - x), 'double-top')).toHaveLength(0);
  });
  it('a head and shoulders needs a rise before it and a neckline that is not steep (EURAUD, 31/12/2026)', () => {
    const shape = (n1: number, n2: number) => [...leg(n1 - 8, 112, 10), ...leg(112, n1, 6), ...leg(n1, 118, 7), ...leg(118, n2, 7), ...leg(n2, 112, 6), ...leg(112, 107, 5)], low = Array.from({ length: 25 }, (_, i) => 95 + (i % 2));
    expect(named([...low, ...shape(106, 106)], 'head-shoulders').length).toBeGreaterThan(0);
    expect(named([...low, ...shape(109, 101)], 'head-shoulders')).toHaveLength(0); // steep neckline
    expect(named([...Array.from({ length: 25 }, (_, i) => 111 + (i % 2)), ...leg(111, 107, 4), ...leg(107, 112, 4), ...shape(106, 106).slice(10)], 'head-shoulders')).toHaveLength(0); // drifting sideways into it
    expect(named([...low, ...shape(106, 106)].map((x) => 220 - x), 'inverse-head-shoulders').length).toBeGreaterThan(0);
  });
  it('knows the hour after New York closes, summer and winter', async () => {
    const { isChangeover } = await import('../shared/sessions'), t = (x: string) => Date.parse(x) / 1000;
    expect(isChangeover(t('2026-12-30T22:15:00Z'))).toBe(true); expect(isChangeover(t('2026-12-30T23:00:00Z'))).toBe(false); expect(isChangeover(t('2026-07-01T21:15:00Z'))).toBe(true); expect(isChangeover(t('2026-07-01T22:15:00Z'))).toBe(false);
  });
  it('a double top needs a close under the middle low', () => {
    const top = [...pre, ...leg(101, 120, 10), ...leg(120, 110, 6), ...leg(110, 120, 6), ...leg(120, 112, 5)];
    expect(patternBreaks(make(top), '15m', 1).filter((x) => x.text.startsWith('Double'))).toHaveLength(0);
    expect(patternBreaks(make([...top, 107]), '15m', 1).map((x) => [x.text, x.direction])).toContainEqual(['Double top breakdown', 'down']);
  });
});

describe('real support and resistance', () => {
  /** candles of `sec` seconds through these closes */
  const bars = (v: number[], sec: number, t0 = 1_797_004_800): Candle[] => v.map((x, i) => { const o = i ? v[i - 1] : x; return { time: t0 + i * sec, open: o, close: x, high: Math.max(o, x) + 0.3, low: Math.min(o, x) - 0.3, volume: 1 }; });
  // the 4-hour chart turns at 120 three times and at 100 three times; 110 is only passed through
  const h4v = [110, ...leg(110, 120, 6), ...leg(120, 100, 9), ...leg(100, 120, 9), ...leg(120, 100, 9), ...leg(100, 120, 9), ...leg(120, 100, 9), ...leg(100, 112, 6)], h4 = bars(h4v, 14400);
  const h1 = bars(h4v.flatMap((x, i) => leg(i ? h4v[i - 1] : x, x, 4)), 3600), end = h4[h4.length - 1].time + 14400;
  const m = (v: number[]) => bars(v, 900, end - v.length * 900 + 900 * 8), lv = realLevels(h4, h1);
  it('finds the prices where the 4-hour chart turned, and nothing in between', () => {
    expect(lv.map((l) => Math.round(l.price)).sort((a, b) => a - b)).toEqual([100, 120]); for (const l of lv) { expect(l.turns).toBeGreaterThanOrEqual(3); expect(l.tf).toBe('4h'); }
  });
  const calm = Array.from({ length: 30 }, (_, i) => 118 + (i % 2) * 0.4), up = m([...calm, 119, 122]), ev = levelEvents(h4, h1, up, 1);
  it('a 15-minute close through one is a break; wiggling between them, or bouncing back off one, is not', () => {
    expect(ev).toHaveLength(1); expect(ev[0]).toMatchObject({ kind: 'level-break', direction: 'up', close: 122 });
    expect(levelEvents(h4, h1, m([...calm, 119, 119.5]), 1)).toHaveLength(0);
    expect(levelEvents(h4, h1, m([...calm, 122, 123, 124, 121, 120.4, 122.5]), 1)).toHaveLength(0); // already above: a dip to the level and a bounce (EURAUD, 30/12/2026)
  });
  it('never uses a candle that had not closed yet', () => { const later = [...h4, ...bars([140, 150, 100, 150], 14400, end + 36000)]; expect(levelEvents(later, h1, up, 1)).toEqual(ev); });
  it('says it in three plain lines, and draws one line and an arrow', () => {
    const w = eventWords(ev[0], 1); expect(w.split('\n')).toHaveLength(3); expect(w).toContain('15-minute candle closed at 122.0'); expect(w).toContain('4-hour resistance'); expect(w).toMatch(/closes back below 1[12]\d\.\d/); expect(w).not.toMatch(/ATR|swing|zone/);
    expect(eventTitle('EURAUD', ev[0], 1)).toMatch(/^EURAUD broke above 1[12]\d\.\d$/);
    const s = seeOf('EURAUD', ev[0], 1); expect(s.marks.map((x) => x.type)).toEqual(['hline', 'text']); expect(s.marks[1].points[0]).toEqual({ time: up[up.length - 1].time, price: 122 });
  });
  it('only goes out with the 4-hour trend and not against the 1-hour', () => {
    const e = ev[0]; expect(withTrend(e, { '4h': 'up', '1h': 'up' })).toBe(true); expect(withTrend(e, { '4h': 'down', '1h': 'up' })).toBe(false); expect(withTrend(e, { '4h': 'up', '1h': 'down' })).toBe(false); expect(withTrend(e, { '4h': 'flat', '1h': 'up' })).toBe(false);
    expect(withTrend({ kind: 'breakout', direction: 'up' }, { '4h': 'up', '1h': 'up' })).toBe(false); // the small 15-minute levels are not worth a message
  });

  let app: any, watch: any;
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-events-'));
    const { App } = await import('../server/app'); const { Watch } = await import('../server/watch');
    app = new App(); app.feed.stop(); watch = new Watch(app, async () => ({ ok: true, status: 200 }));
    app.setState('settings', { ...app.settings, push: { ...app.settings.push, enabled: true, scanEvents: true, news: false, digest: false } }); watch.ensureTopic();
  });
  it('the drawing is kept with the message, and an event against the trend is dropped', async () => {
    let rows: any[] = []; app.scan = async () => ({ rows }); await watch.tick();
    const T = (h: string) => ({ W: 'up', D: 'up', '4h': h, '1h': 'up', '15m': 'up' });
    rows = [{ symbol: 'AUS200', trends: T('up'), events: ev }, { symbol: 'US500', trends: T('down'), events: ev }]; await watch.tick();
    const n = watch.notices.view().list.filter((x: any) => x.see); expect(n).toHaveLength(1); expect(n[0].title).toMatch(/^AUS200 broke above/); expect(n[0].see[0].marks).toHaveLength(2); expect(n[0].body).not.toContain('US500');
  });
});
