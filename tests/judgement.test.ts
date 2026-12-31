// The cards that say when each strategy is taken and when it is left, the numbers measured beside them, and the look at one market only.
import { readFileSync, readdirSync } from 'node:fs'; import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.MYCHARTS_DATA = `${process.env.TEMP || process.env.TMPDIR || '/tmp'}/mycharts-judgement-${process.pid}`; }); // never the real data folder

import { CARDS } from '../shared/judgement'; import { cardForAi, strategyCard } from '../shared/catalogue'; import { SETUPS, registerStrategy } from '../shared/engine/backtest'; import { STRATEGY_REFS } from '../shared/references';
import { factBase, factWords, signalFacts } from '../shared/signalfacts'; import { atr, ema, sma } from '../shared/indicators/math'; import { BACK_ONE, strategyScan } from '../server/strategyscan'; import type { Candle, Tf } from '../shared/types'; import { TF_SECONDS } from '../shared/timeframes';
for (const f of readdirSync('shared/strategies/plugins')) if (f.endsWith('.ts')) registerStrategy((await import(`../shared/strategies/plugins/${f}`)).default);

describe('the cards', () => {
  it('every strategy has one, and there is none for anything else', () => { expect(Object.keys(CARDS).sort()).toEqual(SETUPS.map((s) => s.id).sort()); expect(Object.keys(CARDS)).toHaveLength(27); });
  it('every line names a page that is on the card', () => {
    for (const [id, c] of Object.entries(CARDS)) {
      expect(c.sources.length, id).toBeGreaterThan(0); for (const s of c.sources) expect(s.url, id).toMatch(/^https:\/\/\S+$/);
      expect(c.take.length, id).toBeGreaterThan(0); expect(c.leave.length, id).toBeGreaterThan(1);
      for (const [t, n] of [...c.take, ...c.leave, ...(c.tested ? [c.tested] : [])]) { expect(t.length, `${id}: ${t}`).toBeGreaterThan(8); expect(c.sources[n], `${id}: ${t}`).toBeDefined(); }
    }
  });
  it('the AI gets the card with the strategy, and is told what to do with it', () => {
    for (const s of SETUPS) expect(strategyCard(s).judgement, s.id).toEqual(cardForAi(s.id));
    expect(cardForAi('nr7')!.leave_it_when.length).toBeGreaterThan(0); expect(cardForAi('constructor')).toBeUndefined();
    const a = readFileSync('server/agent.ts', 'utf8'); for (const w of ['THE CARDS:', 'One true leave_it_when line is enough to leave it', 'This look is about ${run.only} only']) expect(a).toContain(w);
  });
});

describe('the answer of a look is kept whole', () => {
  it('long answers, line breaks and all', async () => {
    const { lookWords } = await import('../server/agent'); const line = '- **Dual thrust** buy: leave. Volatile without a trend.', text = `Leave it.\n\n\n\n${Array.from({ length: 27 }, () => line).join('\n')}\nWaiting for 0.65087`;
    const t = lookWords(text); expect(t.length).toBeGreaterThan(1200); expect(t.endsWith('Waiting for 0.65087')).toBe(true); expect(t.split('\n')).toHaveLength(30); expect(t).not.toContain('*');
    expect(lookWords('x'.repeat(9000)).endsWith('(shortened)')).toBe(true);
  });
  it('and the tools it used are kept with it', async () => {
    const { Agent } = await import('../server/agent'), a = Object.create(Agent.prototype) as any; a.looks = []; a.journalRest = () => {}; a.app = { settings: { ai: {}, watchlist: ['A', 'B'] }, feed: { symbols: async () => [{ name: 'A' }, { name: 'B' }] } };
    a.run = { id: 'r1', watch: true, mode: 'live', symbol: 'A', only: 'A', analyses: new Map() }; await a.callTool('watch_market', { symbol: 'B' }).then(() => { throw new Error('went to another market'); }, (e: Error) => expect(e.message).toContain('about A only'));
    await a.callTool('find_strategy_signals', { symbol: 'B' }).then(() => { throw new Error('went to another market'); }, (e: Error) => expect(e.message).toContain('about A only'));
    a.ended(a.run, 'Leave it.'); expect(a.looks[0]).toMatchObject({ said: 'Leave it.', steps: ['watch_market', 'find_strategy_signals'] });
  });
});

describe("ICT's check comes with a one-market look", () => {
  const start = async (only: string | undefined, candles: (m: string, tf: string) => unknown) => {
    const { Agent } = await import('../server/agent'), a = Object.create(Agent.prototype) as any;
    a.app = { settings: { ai: {}, timezone: 'Australia/Brisbane', watchlist: [] }, feed: { symbols: async () => [{ name: 'AUDUSD' }, { name: 'AUS200' }], quote: async () => ({ bid: 1, ask: 1 }) }, closedCandles: async (m: string, tf: string) => candles(m, tf) };
    a.run = { id: 'r2', watch: true, mode: 'live', symbol: only || 'AUDUSD', only, analyses: new Map() }; return a;
  };
  const flat = (_m: string, tf: string) => { const w = ({ '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, D: 86400, W: 604800 } as Record<string, number>)[tf]; return Array.from({ length: 300 }, (_, i) => ({ time: 1767000000 - (300 - i) * w, open: 1, high: 1.001, low: 0.999, close: 1, volume: 1 })); };
  it('on one of his markets the list always holds it', async () => {
    const a = await start('AUDUSD', flat), r = await a.callTool('find_strategy_signals', {});
    expect(r.ict_set_up_check).toMatchObject({ looked_at: ['AUDUSD'], problems: [] }); expect(Array.isArray(r.ict_set_up_check.setups)).toBe(true); expect(Object.keys(r).indexOf('ict_set_up_check')).toBeLessThan(Object.keys(r).indexOf('just_fired'));
    await expect(a.callTool('find_ict_setups', { symbol: 'AUS200' })).rejects.toThrow(/about AUDUSD only/);
  });
  it('on any other market too, and a shut market is called shut; a wide look is unchanged', async () => {
    const a = await start('AUS200', flat); const k = (await a.callTool('find_strategy_signals', {})).ict_set_up_check; expect(k.looked_at).toEqual(['AUS200']); expect(k.hours.AUS200).toMatch(/no hours of his.*THIS MARKET IS SHUT/);
    const w = await start(undefined, flat); expect((await w.callTool('find_strategy_signals', { symbol: 'AUDUSD' })).ict_set_up_check).toBeUndefined();
  });
  it('and if its prices cannot be read, it says so and the rest still comes', async () => {
    const a = await start('AUDUSD', (m, tf) => { if (tf === '1m') throw new Error('no 1m'); return flat(m, tf); }), r = await a.callTool('find_strategy_signals', {});
    expect(r.ict_set_up_check.problems.join(' ')).toContain('no 1m'); expect(Array.isArray(r.just_fired)).toBe(true);
  });
});

const END = 1767000000;
const walk = (tf: Tf, n: number, seed = 5): Candle[] => { let s = seed + TF_SECONDS[tf] % 97, p = 5000; const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296), step = TF_SECONDS[tf], from = Math.floor(END / step) * step - n * step; return Array.from({ length: n }, (_, i) => { const o = p, c = o + (rnd() - 0.5) * 30, h = Math.max(o, c) + rnd() * 10, l = Math.min(o, c) - rnd() * 10; p = c; return { time: from + i * step, open: o, high: h, low: l, close: c, volume: 100 }; }); };

describe('the numbers measured at a signal', () => {
  const c = walk('1h', 400), days = walk('D', 60), at = { index: 380, long: true, entry: c[380].close, stop: c[380].close - 25 };
  it('are what the plain formulas give', () => {
    const f = signalFacts(c, factBase(c), at, days), v = c.map((k) => k.close), done = days.filter((d) => d.time < c[380].time);
    expect(f.with50).toBe(v[380] > ema(v, 50)[380]); expect(f.with200).toBe(v[380] > sma(v, 200)[380]);
    expect(f.candle).toBe(Number(((c[380].high - c[380].low) / atr(c, 14)[380]).toFixed(1))); expect(f.stopOfDay).toBe(Number((25 / atr(done, 14).at(-1)!).toFixed(2)));
    expect(signalFacts(c, factBase(c), { ...at, long: false }, days).with50).toBe(!f.with50); expect(factWords(f)).toHaveLength(5);
  });
  it('never look past the signal', () => { const cut = c.slice(0, 381); expect(signalFacts(cut, factBase(cut), at, days)).toEqual(signalFacts(c, factBase(c), at, days)); });
  it('say nothing when there is too little history', () => { const s = c.slice(0, 20); const f = signalFacts(s, factBase(s), { ...at, index: 19 }, []); expect([f.with200, f.lean200, f.stopOfDay]).toEqual([null, null, null]); });
});

describe('one market only', () => {
  const price = { now: NaN }, asked: string[] = [], app = { settings: { watchlist: ['A', 'B'] }, feed: { quote: async () => ({ bid: price.now - 1, ask: price.now + 1 }) }, closedCandles: async (m: string, tf: Tf, n: number) => { asked.push(m); return walk(tf, n, m.charCodeAt(0)); } } as any;
  it('reads no other market, goes further back, and leaves out what is finished', async () => {
    const d = await strategyScan(app, 'A'); expect(new Set(asked)).toEqual(new Set(['A'])); expect(d.looked).toEqual(['A']); expect(d.problems).toEqual([]); expect(d.hits.length).toBeGreaterThan(0);
    expect(d.hits.map((h) => h.time)).toEqual([...d.hits.map((h) => h.time)].sort((a, b) => b - a)); expect(new Set(d.hits.map((h) => h.id + h.tf)).size).toBe(d.hits.length); // newest first, once each
    for (const h of d.hits) {
      expect(h.symbol).toBe('A'); expect(h.ago).toBeLessThanOrEqual(BACK_ONE); expect(STRATEGY_REFS[h.id].charts).toContain(h.tf); expect(h.facts).toBeDefined();
      const c = walk(h.tf, 700, 65), after = c.filter((k) => k.time > h.time), goal = h.entry + (h.entry - h.stop) * 2;
      expect(after.some((k) => (h.long ? k.low <= h.stop || k.high >= goal : k.high >= h.stop || k.low <= goal)), h.name).toBe(false);
    }
  });
  it('uses the live price: how far it has moved, and gone once it is through the stop', async () => {
    const h = (await strategyScan({ ...app }, 'A')).hits[0]; price.now = h.entry * (h.long ? 1.0001 : 0.9999);
    const again = (await strategyScan({ ...app }, 'A')).hits.find((x) => x.id === h.id && x.tf === h.tf && x.time === h.time)!; expect(again.now).toBeCloseTo(0.01, 5);
    price.now = h.stop + (h.long ? -1 : 1); expect((await strategyScan({ ...app }, 'A')).hits.some((x) => x.id === h.id && x.tf === h.tf && x.time === h.time)).toBe(false); price.now = NaN;
  });
  it('is not mixed up with the favourites when there is only one of those', async () => { const solo = { ...app, settings: { watchlist: ['A'] } }; const one = await strategyScan(solo, 'A'), fav = await strategyScan(solo); expect(fav).not.toBe(one); expect(fav.hits.every((h) => h.ago <= 2)).toBe(true); });
});
