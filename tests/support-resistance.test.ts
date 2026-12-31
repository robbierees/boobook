import { describe, expect, it } from 'vitest';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import plugin from '../shared/indicators/plugins/support-resistance';
import { defaultParams } from '../shared/indicators/api';
import { bigLevels, levelsFor, realLevels } from '../shared/engine/reallevels';
import type { Candle, Tf } from '../shared/types';

const leg = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n);
const bars = (v: number[], sec: number, t0 = 1_797_004_800): Candle[] => v.map((x, i) => { const o = i ? v[i - 1] : x; return { time: t0 + i * sec, open: o, close: x, high: Math.max(o, x) + 0.3, low: Math.min(o, x) - 0.3, volume: 1 }; });
const v = [110, ...leg(110, 120, 6), ...leg(120, 100, 9), ...leg(100, 120, 9), ...leg(120, 100, 9), ...leg(100, 120, 9), ...leg(120, 100, 9), ...leg(100, 112, 6)];
const h4 = bars(v, 14400), h1 = bars(v.flatMap((x, i) => leg(i ? v[i - 1] : x, x, 4)), 3600);
const dv = [...v, ...leg(112, 120, 4), ...leg(120, 100, 9)], day = bars(dv, 86400, h4[h4.length - 1].time - dv.length * 86400), week = bars(dv, 604800, h4[h4.length - 1].time - dv.length * 604800);
const run = (tf: Tf, candles: Candle[], over: Record<string, any> = {}, a = h4, b = h1, d: Candle[] = [], w: Candle[] = []) => plugin.compute({ symbol: 'X', tf, candles, params: { ...defaultParams(plugin), ...over }, other: (t) => (t === '4h' ? a : t === '1h' ? b : t === 'D' ? d : t === 'W' ? w : []), session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } }).levels ?? [];

describe('support and resistance on every chart', () => {
  it('4-hour chart and below: the prices the breakout messages use', () => {
    const want = realLevels(h4.slice(0, -1), h1.slice(0, -1)).map((l) => l.price).sort((x, y) => y - x); expect(want).toHaveLength(2);
    for (const tf of ['1m', '15m', '1h', '4h'] as Tf[]) { const c = bars([111, 112], 900, h4[h4.length - 1].time); expect(run(tf, c).map((l) => l.price)).toEqual(want); expect(run(tf, c)[0].from).toBe(c[0].time); }
  });
  const c = { W: week, D: day, h4, h1 }, up = (x: Candle[], n: number) => x.map((k) => ({ ...k, open: k.open + n, high: k.high + n, low: k.low + n, close: k.close + n }));
  it('weekly and slower: weekly only. Daily: weekly and daily. Each with its own colour, thickness and name', () => {
    const now = bars([111, 112], 86400, h4[h4.length - 1].time), look = (tf: Tf) => run(tf, now, {}, h4, h1, up(day, 40), week).map((x) => [Math.round(x.price), x.label, x.width, x.color]);
    const W = [[120, 'Weekly resistance', 1.67, '#ff7a1a'], [100, 'Weekly support', 1.67, '#ff7a1a']], D = [[140, 'Daily resistance', 1.33, '#ffd166']]; // 160 is there too, but only the nearest is shown
    expect(look('W')).toEqual(W); expect(look('M')).toEqual(W); expect(look('D')).toEqual([...D, ...W]);
    expect(plugin.needs!({}, 'W')).toEqual(['W']); expect(plugin.needs!({}, 'D')).toEqual(['W', 'D']); expect(run('W', now)).toEqual([]);
  });
  it('4-hour and 1-hour lines have their own look, and a colour can be changed', () => {
    const now = bars([111, 112], 900, h4[h4.length - 1].time);
    expect(run('4h', now).map((l) => [l.width, l.color, l.label])).toEqual([[1.15, '#22d3ee', '4h resistance'], [1.15, '#22d3ee', '4h support']]); expect(run('4h', now, { thick: 2 })[0].width).toBeCloseTo(2.3); expect(run('4h', now, { thick: 99 })[0].width).toBeCloseTo(3.45); expect(run('4h', now, { color4h: '#ffffff' })[0].color).toBe('#ffffff');
  });
  it('levels in the same place are one line: the bigger one, at the same price on every chart', () => {
    const w = levelsFor(604800, 110, c), d = levelsFor(86400, 110, c); expect(w.map((l) => l.tf)).toEqual(['W', 'W']); expect(d).toEqual(w); expect(levelsFor(14400, 110, c)).toEqual(w); expect(levelsFor(900, 110, { ...c, W: up(week, 1) }).every((l) => l.tf !== 'W' || w.some((x) => Math.abs(x.price + 1 - l.price) < 1e-9))).toBe(true);
    expect(levelsFor(14400, 110, { ...c, W: [] }).map((l) => [l.tf, l.price])).toEqual(bigLevels(day, 'D').map((l) => ['D', l.price]).sort((x, y) => Number(y[1]) - Number(x[1])));
  });
  it('under an hour: the nearest ones only, with a daily or weekly level when it is close by', () => {
    const at = (sec: number, p: number) => levelsFor(sec, p, { ...c, W: up(week, 80), D: up(day, 40) }).map((l) => [Math.round(l.price), l.tf]);
    expect(at(14400, 110)).toEqual([[140, 'D'], [120, '4h'], [100, '4h']]); expect(at(3600, 110)).toEqual(at(14400, 110)); expect(at(14400, 170)).toEqual([[180, 'W'], [160, 'D'], [120, '4h']]);
    expect(at(900, 110)).toEqual([[120, '4h'], [100, '4h']]); expect(at(900, 139)).toEqual([[140, 'D'], [120, '4h']]); expect(at(900, 179)).toEqual([[180, 'W'], [120, '4h']]);
    for (const p of [90, 110, 130, 150, 170, 190, 210]) for (const sec of [900, 3600, 14400, 86400, 604800]) expect(at(sec, p).length).toBeLessThanOrEqual(4);
  });
  it('a wild last candle does not move the daily or weekly lines', () => {
    const wild = [...day, { ...day[day.length - 1], time: day[day.length - 1].time + 86400, high: 111, low: 89, open: 101, close: 100 }]; expect(bigLevels(wild, 'D')).toEqual(bigLevels(day, 'D'));
  });
  it('a daily or weekly level needs three separate turns, and enough candles', () => {
    for (const [x, tf] of [[day, 'D'], [week, 'W']] as [Candle[], 'D' | 'W'][]) { expect(bigLevels(x, tf)).toHaveLength(2); expect(bigLevels(x, tf).every((l) => l.turns >= 3)).toBe(true); expect(bigLevels(x.slice(0, 40), tf)).toEqual([]); }
    expect(bigLevels(bars(leg(100, 200, 100), 86400), 'D')).toEqual([]);
  });
  it('names a level by the side price is on', () => {
    const at = (p: number) => run('15m', bars([p], 900)).map((l) => [Math.round(l.price), l.label]).sort();
    expect(at(110)).toEqual([[100, '4h support'], [120, '4h resistance']]); expect(at(125)).toEqual([[120, '4h support']]);
  });
  it('the candle still forming never moves a line', () => {
    const wild = { ...h4[h4.length - 1], high: 500, low: 1 }; expect(run('15m', h1, {}, [...h4.slice(0, -1), wild])).toEqual(run('15m', h1));
  });
  it('more lines or no labels when asked, and nothing when there is no 4-hour chart', () => {
    expect(run('15m', bars([125], 900))).toHaveLength(1); expect(run('15m', bars([125], 900), { each: 2 })).toHaveLength(2); expect(run('15m', h1, { labels: false })[0].label).toBe(''); expect(run('15m', h1, {}, [], [])).toEqual([]); expect(run('15m', [])).toEqual([]);
  });
  it('is switched on once for a workspace saved before it existed, and stays off if turned off later', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-sr-')); process.env.MYCHARTS_DATA = dir;
    const { DEFAULT_SETTINGS, DEFAULT_WORKSPACE } = await import('../shared/types');
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, look: 4 }));
    fs.writeFileSync(path.join(dir, 'workspace.json'), JSON.stringify({ ...DEFAULT_WORKSPACE, indicators: [{ id: 'vwap', plugin: 'vwap', params: {}, visible: false }] }));
    const { App } = await import('../server/app'); const a: any = new App(); a.feed.stop();
    expect(a.workspace.indicators).toEqual([{ id: 'vwap', plugin: 'vwap', params: {}, visible: false }, { id: 'support-resistance', plugin: 'support-resistance', params: {}, visible: true }]);
    a.setState('workspace', { ...a.workspace, indicators: a.workspace.indicators.map((i: any) => ({ ...i, visible: false })) });
    const b: any = new App(); b.feed.stop(); expect(b.workspace.indicators.every((i: any) => !i.visible)).toBe(true); expect(b.workspace.indicators).toHaveLength(2);
    b.setState('workspace', { ...b.workspace, indicators: [...b.workspace.indicators, { id: 'mine', plugin: 'support-resistance', params: { max: 4 }, visible: true }] });
    expect(b.workspace.indicators.map((i: any) => i.id)).toEqual(['vwap', 'mine']); // tidied as it is saved, not only at the next start
    const c: any = new App(); c.feed.stop(); expect(c.workspace.indicators.map((i: any) => i.id)).toEqual(['vwap', 'mine']);
  });
});
