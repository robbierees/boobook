import { describe, expect, it } from 'vitest';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import plugin from '../shared/indicators/plugins/support-resistance';
import { defaultParams } from '../shared/indicators/api';
import { realLevels } from '../shared/engine/reallevels';
import type { Candle, Tf } from '../shared/types';

const leg = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 1)) / n);
const bars = (v: number[], sec: number, t0 = 1_797_004_800): Candle[] => v.map((x, i) => { const o = i ? v[i - 1] : x; return { time: t0 + i * sec, open: o, close: x, high: Math.max(o, x) + 0.3, low: Math.min(o, x) - 0.3, volume: 1 }; });
const v = [110, ...leg(110, 120, 6), ...leg(120, 100, 9), ...leg(100, 120, 9), ...leg(120, 100, 9), ...leg(100, 120, 9), ...leg(120, 100, 9), ...leg(100, 112, 6)];
const h4 = bars(v, 14400), h1 = bars(v.flatMap((x, i) => leg(i ? v[i - 1] : x, x, 4)), 3600);
const run = (tf: Tf, candles: Candle[], over: Record<string, any> = {}, a = h4, b = h1) => plugin.compute({ symbol: 'X', tf, candles, params: { ...defaultParams(plugin), ...over }, other: (t) => (t === '4h' ? a : t === '1h' ? b : []), session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } }).levels ?? [];

describe('support and resistance on every chart', () => {
  it('draws the same prices on every timeframe, and they are the ones the breakout messages use', () => {
    const want = realLevels(h4.slice(0, -1), h1.slice(0, -1)).map((l) => l.price); expect(want).toHaveLength(2);
    for (const tf of ['1m', '15m', '1h', '4h', 'D', 'W'] as Tf[]) { const c = bars([111, 112], 900, h4[h4.length - 1].time); expect(run(tf, c).map((l) => l.price)).toEqual(want); expect(run(tf, c)[0].from).toBe(c[0].time); }
  });
  it('names a level by the side price is on', () => {
    const at = (p: number) => run('15m', bars([p], 900)).map((l) => [Math.round(l.price), l.label]).sort();
    expect(at(110)).toEqual([[100, 'Support'], [120, 'Resistance']]); expect(at(125)).toEqual([[100, 'Support'], [120, 'Support']]);
  });
  it('the candle still forming never moves a line', () => {
    const wild = { ...h4[h4.length - 1], high: 500, low: 1 }; expect(run('15m', h1, {}, [...h4.slice(0, -1), wild])).toEqual(run('15m', h1));
  });
  it('fewer lines and no labels when asked, and nothing when there is no 4-hour chart', () => {
    expect(run('15m', h1, { max: 1 })).toHaveLength(1); expect(run('15m', h1, { labels: false })[0].label).toBe(''); for (const t of ['D', 'W', 'M'] as Tf[]) expect(run(t, h1)[0].label).toBe(''); expect(run('15m', h1, {}, [], [])).toEqual([]); expect(run('15m', [])).toEqual([]);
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
