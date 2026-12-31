// Entries on any chart: the grade moves up and down the ladder, trades are followed on the chart they were entered on, and each strategy is only looked for on its own documented chart.
import { readdirSync } from 'node:fs'; import { describe, expect, it, vi } from 'vitest';
import { CONDITIONS, ENTRY_TFS, LADDER, gradeSetup, isEntryTf } from '../shared/engine/grade'; import { needFor, NEED } from '../server/grade'; import { ownPlan, settleOwn } from '../shared/aijournal'; import { HOLD, openPaper, settlePaper } from '../shared/paper';
import { SETUPS, registerStrategy, signals, DEFAULT_RULE } from '../shared/engine/backtest'; import { atr } from '../shared/indicators/math'; import { playSteps, playTitle } from '../shared/playout'; import { STRATEGY_REFS } from '../shared/references'; import { TF_SECONDS } from '../shared/timeframes'; import { TFS, type Candle, type Tf } from '../shared/types'; import { strategyScan } from '../server/strategyscan'; import { turnedYet } from '../web/src/grademarks';
for (const f of readdirSync('shared/strategies/plugins')) if (f.endsWith('.ts')) registerStrategy((await import(`../shared/strategies/plugins/${f}`)).default);
vi.setConfig({ testTimeout: 30000 });
const END = 1767000000;
/** A seeded walk on one chart, ending at END. */
const walk = (tf: Tf, n = 700, seed = 5): Candle[] => { let s = seed + TF_SECONDS[tf] % 97, p = 5000; const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296), step = TF_SECONDS[tf], from = Math.floor(END / step) * step - n * step; return Array.from({ length: n }, (_, i) => { const o = p, c = o + (rnd() - 0.48) * 20 + 6 * Math.sin(i / 30); p = c; return { time: from + i * step, open: o, high: Math.max(o, c) + rnd() * 6, low: Math.min(o, c) - rnd() * 6, close: c, volume: 50 }; }); };
const setFor = (tf: (typeof ENTRY_TFS)[number]) => Object.fromEntries(needFor(tf).map(([t, n]) => [t, walk(t, n)])) as Partial<Record<Tf, Candle[]>>;

describe('a grade for an entry on any chart', () => {
  it('leaving the chart out is the 15-minute grade it always was', () => { const candles = setFor('15m'); expect(needFor()).toBe(NEED); expect(gradeSetup({ direction: 'long', candles, now: END })).toEqual(gradeSetup({ direction: 'long', candles, now: END, entryTf: '15m' })); });
  it.each(ENTRY_TFS)('%s: reads its own charts, enters at its own close and names them', (tf) => {
    const candles = setFor(tf), l = LADDER[tf];
    for (const direction of ['long', 'short'] as const) {
      const g = gradeSetup({ direction, candles, now: END, entryTf: tf });
      expect(g.entryTf).toBe(tf); expect(g.entry).toBe(candles[tf]!.at(-1)!.close);
      expect(g.of).toBe(tf === '4h' || tf === 'D' ? CONDITIONS.length - 1 : CONDITIONS.length); // the hour of the day means nothing for those two
      expect(g.marks.filter((m) => m.kind === 'break' || m.kind === 'wrong').every((m) => m.tf === tf)).toBe(true);
      expect(g.refs.every((r) => [...l.refs, l.step, tf].includes(r.tf))).toBe(true); // nothing smaller than the entry chart
      const need = new Set(needFor(tf).map((x) => x[0])), spare = Object.fromEntries(TFS.filter((t) => !need.has(t)).map((t) => [t, walk(t, 300, 31)]));
      expect(gradeSetup({ direction, candles: { ...candles, ...spare }, now: END, entryTf: tf })).toEqual(g); // no other chart can change it
    }
  });
  it('the bigger trend moves with the entry chart', () => {
    const up = (tf: Tf) => walk(tf, 200).map((c, i) => ({ ...c, open: 1000 + i, close: 1001 + i, high: 1002 + i, low: 999 + i })), down = (tf: Tf) => up(tf).map((c) => ({ ...c, open: 4000 - c.open, close: 4000 - c.close, high: 4000 - c.low, low: 4000 - c.high }));
    const g = gradeSetup({ direction: 'long', entryTf: 'D', now: END, candles: { D: up('D'), W: up('W'), M: up('M'), '4h': down('4h'), '1h': down('1h'), '15m': down('15m') } });
    expect(g.checks.filter((c) => c.id.startsWith('trend')).map((c) => [c.name, c.met])).toEqual([['Weekly and monthly trend agree', true], ['Daily and weekly trend agree', true]]);
    expect(() => gradeSetup({ direction: 'long', entryTf: '5m', now: END, candles: { '15m': up('15m') } })).toThrow(/5-minute history/);
  });
  it('the words name the chart', () => { const p = { kind: 'retest' as const, flow: 'with' as const, level: 100, found: 'x', chart: 'Daily', big: 'daily' }; const s = JSON.stringify(playSteps(p, 'long', {}, String)); expect(s).toContain('Daily candle'); expect(s).not.toMatch(/15-minute|4-hour/); expect(playTitle(p, 'long')).toContain('with the daily trend'); expect(turnedYet({ checks: [{ id: 'structure', met: true, detail: '' }] }, 'long', 'Daily').text).toContain('Daily chart'); expect(isEntryTf('W')).toBe(false); });
});

describe('a trade is followed on the chart it was entered on', () => {
  const make = (tf: Tf | undefined) => openPaper({ symbol: 'X', section: 'Forex', direction: 'long', grade: 'A', met: 8, of: 8, missing: [], m15: walk(tf ?? '15m', 60), h1: walk(tf === 'D' ? 'W' : '1h', 60), at: END, tf })!;
  it('a daily one starts at the next daily candle and is given 60 of them', () => {
    const t = make('D'); expect(t.tf).toBe('D'); expect(t.from).toBe(walk('D', 60).at(-1)!.time + 86400);
    const flat = Array.from({ length: 70 }, (_, i) => ({ time: t.from + i * 86400, open: t.entry, high: t.entry, low: t.entry, close: t.entry, volume: 1 }));
    expect(settlePaper(t, flat.slice(0, 59), END).status).toBe('open'); const done = settlePaper(t, flat, END); expect([done.status, done.bars, done.closedAt]).toEqual(['expired', 60, t.from + 60 * 86400]);
  });
  it('a 15-minute one is written exactly as before', () => { const t = make(undefined); expect('tf' in t).toBe(false); expect(t.from).toBe(walk('15m', 60).at(-1)!.time + 900); expect(HOLD['15m']).toBeUndefined(); expect(make('15m')).toEqual(t); });
  it('the AI’s own prices too', () => { const p = ownPlan('long', 100, 98, 97, 102)!; const c = (i: number, low: number) => ({ time: 1000 + i * 14400, open: 100, high: 100.5, low, close: 100, volume: 1 }); expect(settleOwn(p, 'long', 1000, 100, 0, Array.from({ length: 18 }, (_, i) => c(i, 99)), '4h')).toMatchObject({ status: 'missed', closedAt: 1000 + 18 * 14400 }); });
});

describe('what each strategy has just fired', () => {
  it('every strategy says which charts, and each is one the grade can use', () => { for (const s of SETUPS) { const c = STRATEGY_REFS[s.id].charts!; expect(c?.length, s.id).toBeGreaterThan(0); expect(c.every(isEntryTf), s.id).toBe(true); } });
  it('looks only on its own charts, only at the newest candles, and agrees with the back-tester', async () => {
    const asked: string[] = [], bars = new Map<string, Candle[]>(), get = (m: string, tf: Tf) => { const k = m + tf; if (!bars.has(k)) bars.set(k, walk(tf, 700, m.length * 7)); return bars.get(k)!; };
    const app = { settings: { watchlist: ['AB', 'ABCD', 'ABCDEF', '$BHP.AX'] }, closedCandles: async (m: string, tf: Tf) => { asked.push(`${m}|${tf}`); return get(m, tf); } } as any;
    const d = await strategyScan(app); expect(d.problems).toEqual([]); expect(d.looked).toEqual(['AB', 'ABCD', 'ABCDEF']); expect(new Set(asked).size).toBe(asked.length); expect(d.hits.length).toBeGreaterThan(0);
    for (const h of d.hits) { expect(STRATEGY_REFS[h.id].charts).toContain(h.tf); const c = get(h.symbol, h.tf), i = c.length - 1 - h.ago; expect(h.ago).toBeLessThanOrEqual(h.tf === 'D' ? 0 : h.tf === '4h' ? 1 : 2); expect(h.time).toBe(c[i].time); expect(signals(c, h.tf, { ...DEFAULT_RULE, setup: h.id } as any, atr(c, 14)).some((s) => s.index === i && s.long === h.long && s.entry === h.entry)).toBe(true); }
    const n = asked.length; await strategyScan(app); expect(asked.length).toBe(n); // kept for a minute
  });
  it('says which market could not be read, and carries on', async () => { const app = { settings: { watchlist: ['GOOD', 'BAD'] }, closedCandles: async (m: string, tf: Tf) => { if (m === 'BAD') throw new Error('no prices'); return walk(tf); } } as any; const d = await strategyScan(app); expect(d.problems.length).toBeGreaterThan(0); expect(d.problems.every((p) => p.startsWith('BAD'))).toBe(true); });
});
