import { describe, expect, it } from 'vitest';
import { example, KIND_IDS, KINDS, kindName, kindWhat, modelLines, playOf, playSteps, playTitle, type PlayInput } from '../shared/playout';
import { kindRecord, openPaper, paperGroups, type PaperTrade } from '../shared/paper';
import type { MarketModels } from '../shared/models';

const line = (v: any, label: string) => v.marks.find((m: any) => m.type === 'line' && m.label === label).price as number;

describe('the example pictures', () => {
  for (const k of KIND_IDS) for (const d of ['long', 'short'] as const) it(`${k} ${d}: the working one reaches the target first, the failing one the stop first`, () => {
    for (const end of ['win', 'fail'] as const) {
      const v = example(k, d, end), n = KINDS[k].start.length, entry = line(v, 'entry'), stop = line(v, 'stop'), target = line(v, 'target'), sign = d === 'long' ? 1 : -1;
      for (const [o, h, l, c] of v.bars) { expect(h).toBeGreaterThanOrEqual(Math.max(o, c)); expect(l).toBeLessThanOrEqual(Math.min(o, c)); }
      v.bars.slice(1).forEach((b, i) => expect(b[0]).toBeCloseTo(v.bars[i][3], 5)); // each candle opens where the last one closed
      expect(v.bars[n - 1][3]).toBeCloseTo(entry, 5);
      expect((entry - stop) * sign).toBeGreaterThan(0); expect(((target - entry) * sign) / ((entry - stop) * sign)).toBeCloseTo(2, 1);
      const after = v.bars.slice(n), hit = (p: number, good: boolean) => after.findIndex(([, h, l]) => ((d === 'long') === good ? h >= p : l <= p));
      if (end === 'win') { expect(hit(target, true)).toBeGreaterThanOrEqual(0); expect(hit(stop, false)).toBe(-1); } else { expect(hit(stop, false)).toBeGreaterThanOrEqual(0); expect(hit(target, true)).toBe(-1); }
    }
  });
  it('a level that is broken is really closed through, and stays broken until entry', () => {
    for (const k of ['retest', 'breakout', 'double', 'shoulders'] as const) { const lv = (KINDS[k].marks[0] as any).price, s = KINDS[k].start; expect(s[s.length - 1][3]).toBeGreaterThan(lv); expect(s.slice(0, 3).every((b) => b[3] < lv)).toBe(true); }
    const sw = KINDS.sweep.start, last = sw[sw.length - 1]; expect(last[2]).toBeLessThan(100); expect(last[3]).toBeGreaterThan(100); expect(sw.slice(0, -1).every((b) => b[2] >= 100)).toBe(true);
  });
});

const base: PlayInput = { direction: 'long', entry: 100, refs: [], trigger: null, trend4h: 'up' };
const zone = { kind: 'zone', side: 'support', top: 100.2, bottom: 99.5, label: 'Daily support zone' }, range = { kind: 'range', side: 'support', top: 99.8, bottom: 99.8, label: '1-hour range floor' };
const trig = (type: string, level: number, away = 0.5) => ({ type, level, label: type, away });
describe('naming the trade', () => {
  it('goes by the trigger first', () => {
    for (const [t, k] of [['retest', 'retest'], ['breakout', 'breakout'], ['sweep', 'sweep'], ['double-bottom', 'double'], ['inverse-head-shoulders', 'shoulders'], ['triangle', 'triangle'], ['wedge', 'wedge'], ['flag', 'flag']]) expect(playOf({ ...base, refs: [zone], trigger: trig(t, 99) })).toMatchObject({ kind: k, level: 99, flow: 'with' });
  });
  it('drops a trigger that price has gone back through, or left far behind', () => {
    expect(playOf({ ...base, refs: [zone], trigger: trig('breakout', 101) })!.kind).toBe('pullback');
    expect(playOf({ ...base, refs: [zone], trigger: trig('retest', 95, 2.5) })!.kind).toBe('pullback');
    expect(playOf({ ...base, trigger: trig('retest', 95, 2.5) })).toBeNull();
    expect(playOf({ ...base, direction: 'short', trend4h: 'down', trigger: trig('breakout', 101) })).toMatchObject({ kind: 'breakout', flow: 'with' });
  });
  it('says a pattern is still forming until price is past its line', () => {
    expect(playOf({ ...base, trigger: trig('double-bottom', 101) })).toMatchObject({ kind: 'double', forming: true });
    expect(playOf({ ...base, refs: [zone], trigger: trig('double-bottom', 101) })!.kind).toBe('pullback');
    const p = playOf({ ...base, trigger: trig('triangle', 101) })!, s = playSteps(p, 'long', { stop: 98, target: 104 }, String);
    expect(playTitle(p, 'long')).toBe('Triangle breakout (still forming), with the 4-hour trend'); expect(s.steps[1].text).toBe('Not ready yet. It needs a 15-minute candle to close above 101 first.');
  });
  it('falls back to the level price is at, and knows a pullback needs the trend behind it', () => {
    expect(playOf({ ...base, refs: [zone] })).toMatchObject({ kind: 'pullback', level: 99.5 });
    expect(playOf({ ...base, refs: [zone], trend4h: 'down' })).toMatchObject({ kind: 'bounce', flow: 'against' });
    expect(playOf({ ...base, refs: [zone], trend4h: 'none' })).toMatchObject({ kind: 'bounce', flow: 'flat' });
    expect(playOf({ ...base, refs: [zone, range] })!.kind).toBe('range');
    expect(playOf({ ...base, refs: [{ ...zone, bottom: 80 }, zone] })!.level).toBe(99.5); // the tighter of two
    expect(playOf(base)).toBeNull();
    // Bitcoin on 31/12/2026: a sell off a line at 50,520 with price already at 50,803. The level must still be holding.
    const line = { kind: 'trend line', side: 'resistance', top: 50520, bottom: 50520, label: '4-hour falling trend line' }, wide = { kind: 'zone', side: 'resistance', top: 51000, bottom: 50300, label: '4-hour resistance zone' };
    expect(playOf({ ...base, direction: 'short', entry: 50803, refs: [line], trend4h: 'down' })).toBeNull();
    expect(playOf({ ...base, direction: 'short', entry: 50803, refs: [line, wide], trend4h: 'down' })!.level).toBe(51000);
  });
});

describe('the words', () => {
  it('are filled in for every type, both ways, with the real prices and nothing left over', () => {
    for (const k of KIND_IDS) for (const d of ['long', 'short'] as const) for (const forming of [undefined, true]) {
      const s = playSteps({ kind: k, flow: 'with', level: 101.5, found: '', forming }, d, { stop: d === 'long' ? 99 : 104, target: d === 'long' ? 107 : 95 }, (n) => n.toFixed(1)), all = [...s.steps.map((x) => x.text), s.fail, kindWhat(k, d), kindName(k, d)].join(' ');
      expect(s.steps).toHaveLength(4); expect(all).not.toMatch(/[{}]|LEVEL|undefined|NaN|\.\.|\. \./); expect(s.steps[3].text).toContain(d === 'long' ? '107.0' : '95.0'); expect(s.fail).toContain(d === 'long' ? '99.0' : '104.0');
    }
  });
  it('turn round for a sell', () => {
    const p = { kind: 'retest', flow: 'against', level: 50, found: '' } as const;
    expect(playSteps(p, 'long', {}, String).fail).toBe('a 15-minute candle closes back below 50. The break was false.'); expect(playSteps(p, 'short', {}, String).fail).toBe('a 15-minute candle closes back above 50. The break was false.');
    expect(playTitle(p, 'short')).toBe('Breakdown and retest, against the 4-hour trend');
  });
});

describe('the models line', () => {
  const m = (o: Partial<MarketModels> = {}): MarketModels => ({ symbol: 'X', at: 0, forecast: { mid: 0, band: 2, sure: false, inside: 48, tests: 60, path: [] }, calm: { now: 1, normal: 1, in5: 1, in20: 1, half: 5, line: [], a: 0, b: 0, n: 500 }, ...o });
  it('says whether the target is inside the usual five-day range, each way', () => {
    expect(modelLines(m(), 'long', 100, 101)[0]).toBe('Target is inside the usual five-day range (it needs 1.0%, the range reaches 2.0%).');
    expect(modelLines(m(), 'long', 100, 104)[0]).toMatch(/outside the usual five-day range \(it needs 3\.9%, the range reaches 2\.0%\)/);
    expect(modelLines(m(), 'short', 100, 99)[0]).toMatch(/inside/); expect(modelLines(m(), 'short', 100, 96)[0]).toMatch(/outside/);
  });
  it('warns when it is wild, a burst is likely, or the lean is the other way', () => {
    const l = modelLines(m({ calm: { ...m().calm!, now: 1.5 }, burst: { now: 60, usual: 30, brings: 0, line: [], better: true, n: 900 }, forecast: { ...m().forecast!, mid: -1.5, sure: true } }), 'long', 100, 100.3).join(' ');
    expect(l).toMatch(/wild.*Use a smaller size/); expect(l).toMatch(/60% against 30%/); expect(l).toMatch(/lean is down, against this trade/);
  });
  it('leaves out any model that failed its own check, and says nothing with no history', () => {
    expect(modelLines(m({ forecast: { ...m().forecast!, inside: 30 } }), 'long', 100, 101).join()).not.toMatch(/five-day/);
    expect(modelLines(m({ burst: { now: 90, usual: 30, brings: 0, line: [], better: false, n: 900 } }), 'long', 100, 101).join()).not.toMatch(/big candle/);
    expect(modelLines(m({ finish: { size: { 1: 1, 5: 2, 20: 4 }, said: 60, happened: 40, n: 300 } }), 'long', 100, 101)).toHaveLength(1);
    expect(modelLines({ symbol: 'X', at: 0, note: 'not enough' }, 'long', 100)).toEqual([]); expect(modelLines(null, 'long', 100)).toEqual([]);
  });
});

describe('the paper record of a type', () => {
  const t = (status: PaperTrade['status'], kind: any = 'retest', bars = 16) => ({ status, kind, bars, direction: 'long', grade: 'B', section: 'Forex', missing: [], r: status === 'win' ? 2 : -1 }) as unknown as PaperTrade;
  it('counts only that type, marks a small sample and says how long winners took', () => {
    expect(kindRecord([t('open'), t('win', 'sweep')], 'retest')).toMatch(/^No finished paper trades of this type yet \(1 still open\)/);
    const s = kindRecord([...Array(5).fill(t('win')), ...Array(7).fill(t('loss')), t('expired'), t('win', null)], 'retest');
    expect(s).toBe('On paper, 5 of 12 of this type reached the target (1 more ran out of time). It needs about 1 in 3 to break even. The winners usually took about 4 hours. Too few to rely on yet.');
  });
  it('shows up as its own group, and older trades without a type are left alone', () => {
    const g = paperGroups([t('win'), t('loss', null)]); expect(g.find((x) => x.key === 'kind:retest')).toMatchObject({ n: 1, win: 1, label: 'Type: Breakout and retest / breakdown and retest' }); expect(g.filter((x) => x.key.startsWith('kind:'))).toHaveLength(1);
    const c = Array.from({ length: 40 }, (_, i) => ({ time: i * 3600, open: 100, high: 101, low: 99, close: 100, volume: 1 }));
    const o = { symbol: 'X', section: 'Forex', direction: 'long' as const, grade: 'B' as const, met: 6, of: 8, missing: [], m15: c, h1: c, at: 1 }; expect(openPaper({ ...o, kind: 'flag' })!.kind).toBe('flag'); expect('kind' in openPaper(o)!).toBe(false);
  });
});
