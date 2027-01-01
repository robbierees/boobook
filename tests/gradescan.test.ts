import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The whole-account scan, driven directly on the fake-price feed: every market graded, the same answer as grading
// one market by itself, few requests to the broker once it is warm, and the watcher able to use any market from it.
let app: any, agent: any, scan: any, GradeScan: any, gradeMarket: any, calls: string[] = [], clock = 0;

afterAll(() => { vi.useRealTimers(); });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: (Math.floor(Date.now() / 900000) * 900 + 400) * 1000 }); // the clock stands still: a run across the hour once compared two different candles
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-gscan-'));
  const { App } = await import('../server/app');
  const { Agent } = await import('../server/agent');
  ({ GradeScan } = await import('../server/gradescan'));
  ({ gradeMarket } = await import('../server/grade'));
  app = new App(); app.feed.stop();
  Object.assign(app.settings.grade, { trendHigh: true, trendMid: true, structure: true, value: true, reference: true, confluence: true, trigger: true, session: true, reward: true }); // a new copy starts with none ticked
  agent = new Agent(app, 0, () => {});
  const real = app.closedCandles.bind(app);
  app.closedCandles = (s: string, tf: string, n: number, asOf?: number) => { calls.push(`${s}|${tf}`); return real(s, tf, n, asOf); };
  clock = Math.floor(Date.now() / 900000) * 900 + 400; // well inside a candle: in the first three minutes the scan rightly asks again for a late one
  scan = new GradeScan(app, 0, async () => {}, () => clock, 2);
});

describe('the whole-account checklist scan', () => {
  it('grades every market the feed lists, favourites first, exactly as grading one market by itself does', async () => {
    const all: string[] = (await app.feed.symbols()).map((s: any) => s.name);
    expect(all.length).toBeGreaterThan(app.settings.watchlist.length); // there are markets beyond the favourites
    await scan.pass();
    const st = scan.status();
    expect([st.markets, st.passes, st.problem]).toEqual([all.length, 1, '']);
    expect(st.graded + st.ruledOut).toBe(all.length); expect(st.graded).toBeGreaterThan(0);
    expect(calls.filter((c) => c.startsWith(app.settings.watchlist[0] + '|')).length).toBeGreaterThanOrEqual(4);
    expect(calls.indexOf(`${app.settings.watchlist[0]}|W`)).toBeLessThan(2); // favourites go first
    expect(calls).toHaveLength(all.length * 4 + st.graded); // W, D, 4h and 1h once each; 15m only where a grade A is still possible
    for (const symbol of all) for (const direction of ['long', 'short']) {
      const alone = await gradeMarket(app, symbol, { direction, noReward: true, blockers: [] });
      const row = (scan as any).rows.get(symbol)?.[direction];
      if (!row) { expect((scan as any).kept.get(symbol).out, symbol).toBe(true); expect(alone.met, `${symbol} ${direction} was ruled out but would have been an A`).toBeLessThan(7); continue; }
      expect(row.checks, `${symbol} ${direction}`).toEqual(alone.checks);
      expect([row.grade, row.met, row.of]).toEqual([alone.grade, alone.met, 8]);
    }
    // sending from grade B lowers the bar, so fewer markets are ruled out
    app.settings.grade.sendFrom = 'B'; const strict = st.ruledOut; (scan as any).kept.clear(); await scan.pass();
    expect(scan.status().ruledOut).toBeLessThanOrEqual(strict); app.settings.grade.sendFrom = 'A';
    (scan as any).kept.clear(); (scan as any).rows.clear(); calls = []; await scan.pass();
  }, 120000);

  it('once warm it asks the broker only for the 15-minute candles, until a longer candle has closed', async () => {
    const live = () => scan.status().graded; calls = [];
    await scan.pass();
    expect(calls).toHaveLength(0); // no new candle has closed: nothing is asked for at all
    const before = Math.floor(clock / 3600); calls = []; clock += 900; await scan.pass(); // one 15-minute candle later
    if (Math.floor(clock / 3600) === before) { expect(calls.every((c) => c.endsWith('|15m'))).toBe(true); expect(new Set(calls).size, 'no market is asked for twice').toBe(calls.length); expect(calls).toHaveLength(live()); }
    expect(calls.length).toBeLessThanOrEqual(scan.status().markets * 5);
    clock = Date.now() / 1000;
  });

  it('grades the closest markets first when a 15-minute candle closes, and asks again when the broker is late with it', async () => {
    (scan as any).kept.clear(); (scan as any).rows.clear(); clock = Math.floor(Date.now() / 900000) * 900 + 20; await scan.pass();
    const hot: string[] = scan.hotList(), fav = app.settings.watchlist.filter((s: string) => hot.includes(s)); expect(hot.slice(0, fav.length)).toEqual(fav);
    const met = hot.slice(fav.length).map((s) => { const r = (scan as any).rows.get(s); return Math.max(r.long.met, r.short.met); });
    expect([...met].sort((a, b) => b - a)).toEqual(met); expect(met.every((m) => m >= 6)).toBe(true);
    calls = []; clock += 900; await scan.pass(); const order = [...new Set(calls.map((c) => c.split('|')[0]))];
    if (hot.length > 2) expect(hot).toContain(order[order.length > 1 ? 1 : 0]);
    // the newest candle is missing: the market is not marked as done, so the next trip asks again
    const s = hot[0], k = (scan as any).kept.get(s), was = app.closedCandles; k.bucket['15m'] = 0; k.next = 0;
    app.closedCandles = async (...a: any[]) => { const c = await was(...a), end = Math.floor(clock / 900) * 900 - 1800; return a[1] === '15m' ? c.filter((x: any) => x.time <= end) : c; };
    try { await (scan as any).one(s); } finally { app.closedCandles = was; }
    if (!k.out) expect(k.bucket['15m']).toBeUndefined(); clock = Date.now() / 1000;
  }, 120000);

  it('remembers the weekly, daily and 4-hour results across a restart', async () => {
    (scan as any).kept.clear(); await scan.pass(); // a clean trip at the real time (earlier tests wound the clock forward and back)
    const n = scan.status().markets, again = new GradeScan(app, 0, async () => {}, () => clock, 2);
    calls = []; await again.pass();
    expect(calls.filter((c) => /\|(W|D|4h)$/.test(c))).toHaveLength(0);
    expect(calls.filter((c) => c.endsWith('|1h'))).toHaveLength(n);
    expect(again.status().graded).toBe(scan.status().graded);
  }, 120000);

  it('lists the best first, and the watcher can then look at any of them, not only favourites', async () => {
    (scan as any).kept.clear(); await scan.pass();
    const best = await scan.best(12), score = best.map((x: any) => x.grade.met / x.grade.of);
    expect(best.length).toBeGreaterThan(4); expect([...score].sort((a, b) => b - a)).toEqual(score);
    expect(best.every((x: any) => Array.isArray(x.grade.blockers))).toBe(true);
    const outside = (await app.feed.symbols()).map((s: any) => s.name).find((s: string) => !app.settings.watchlist.includes(s));
    const run = () => { (agent as any).run = { id: 'w', token: 't', child: null, allowMore: false, mode: 'live', watch: true, symbol: app.settings.watchlist[0], alias: new Map(), rev: new Map(), analyses: new Map(), n: 0 }; };
    run(); await expect(agent.callTool('watch_market', { symbol: outside })).rejects.toThrow(/favourites/);
    expect(((await agent.callTool('rank_setups', {})) as any).covers).toBe('the favourites only');
    agent.allMarkets = scan; run();
    expect(((await agent.callTool('watch_market', { symbol: outside })) as any).looking_at).toBe(outside);
    await expect(agent.callTool('watch_market', { symbol: 'NOT-A-MARKET' })).rejects.toThrow(/broker account/);
    const ranked: any = await agent.callTool('rank_setups', {});
    expect(ranked.covers).toMatch(/^every market on the broker account: \d+ of \d+ graded/);
    expect(ranked.best_first.map((x: any) => `${x.symbol} ${x.direction}`)).toEqual(best.map((x: any) => `${x.symbol} ${x.grade.direction}`));
    expect(((await agent.callTool('grade_setup', { direction: 'long' })) as any).checklist).toHaveLength(9); // graded on the market it moved to
    (agent as any).run = null;
  }, 120000);

  it('can list one kind of market only, for a workspace about that kind', async () => {
    const { sectionOf } = await import('../shared/markets');
    await scan.pass();
    const every = await scan.best(500), kinds = [...new Set(every.map((x: any) => sectionOf(x.symbol)))];
    expect(kinds.length).toBeGreaterThan(1);   // otherwise this proves nothing
    for (const kind of kinds) {
      const only = (n: string) => sectionOf(n) === kind, mine = await scan.best(500, only);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((x: any) => sectionOf(x.symbol) === kind), String(kind)).toBe(true);
      expect(mine.map((x: any) => x.symbol + x.grade.direction)).toEqual(every.filter((x: any) => only(x.symbol)).map((x: any) => x.symbol + x.grade.direction)); // same order, nothing dropped
      const c = scan.countOf(only);
      expect(c.trading * 2).toBe(mine.length); expect(c.graded).toBeGreaterThanOrEqual(c.trading);
    }
    expect(await scan.best(500, () => false)).toHaveLength(0);
  });
  it('leaves out markets that are shut, and does nothing when switched off', async () => {
    clock = Math.floor((Date.now() / 1000 + 5 * 3600) / 3600) * 3600 + 60; (scan as any).kept.clear(); // the last candle is now more than three hours old
    await scan.pass();
    expect(scan.status().trading).toBe(0); expect(await scan.best()).toHaveLength(0);
    calls = []; clock += 600; await scan.pass(); expect(calls).toHaveLength(0); // a shut market is looked at again only after an hour
    clock = Date.now() / 1000; (scan as any).kept.clear(); await scan.pass(); expect(scan.status().trading).toBeGreaterThan(0);
    app.settings.grade.allMarkets = false; calls = [];
    await scan.pass(); expect(calls).toHaveLength(0); expect(scan.on).toBe(false);
    agent.allMarkets = scan; (agent as any).run = { id: 'w', token: 't', child: null, allowMore: false, mode: 'live', watch: true, symbol: app.settings.watchlist[0], alias: new Map(), rev: new Map(), analyses: new Map(), n: 0 };
    expect(((await agent.callTool('rank_setups', {})) as any).covers).toBe('the favourites only');
    app.settings.grade.allMarkets = true; (agent as any).run = null;
  }, 120000);
  it('hands a market to the AI the moment it reaches the grade that is sent, best first, once, and not when it has slipped back', async () => {
    const sc = new GradeScan(app, 0, async () => {}, () => clock, 1), g = (grade: string, met: number) => ({ grade, met, of: 8 });
    const row = (symbol: string, long: any, short: any, quiet = false) => ({ symbol, at: clock, quiet, long, short });
    const put = (r: any) => { const before = sc.rows.get(r.symbol); sc.rows.set(r.symbol, r); sc.note(r.symbol, before, r, clock); };
    expect(sc.takeReady()).toBe(null);
    put(row('AAA', g('B', 5), g('C', 2)));                      // not high enough: nothing
    expect(sc.waiting()).toBe(0);
    put({ ...row('ZZZ', g('A', 8), g('C', 1)), room: { long: 0.2 } }); // grade A with a level right in the way: not worth a paid look, only counted
    expect(sc.waiting()).toBe(0); expect(sc.status().blockedAhead).toBe(1);
    put(row('AAA', g('A', 7), g('C', 2)));                      // just reached A
    put(row('BBB', g('C', 1), g('A', 8)));                      // a better one, the other way
    put(row('CCC', g('A', 8), g('C', 1), true));                // grade A but the market is shut: not raised
    expect(sc.waiting()).toBe(2); expect(sc.status().waitingForAi).toBe(2);
    expect(sc.takeReady(undefined, (s: string) => s === 'ZZZ')).toBe(null); // nothing in the chosen sectors: it stays waiting
    expect(sc.takeReady()).toEqual({ symbol: 'BBB', direction: 'short', met: 8, of: 8 }); // best first
    const restarted = new GradeScan(app, 0, async () => {}, () => clock, 1); restarted.rows.set('BBB', row('BBB', g('C', 1), g('A', 8))); restarted.note('BBB', undefined, restarted.rows.get('BBB'), clock);
    expect(restarted.waiting()).toBe(0); // after a restart it remembers BBB was already handed over
    put(row('AAA', g('B', 6), g('C', 2)));                      // AAA slipped back before the AI got to it
    expect(sc.takeReady()).toBe(null);
    put(row('BBB', g('C', 1), g('A', 8)));                      // still A on the next candle: not raised a second time
    expect(sc.waiting()).toBe(0);
    put(row('BBB', g('C', 1), g('B', 6))); put(row('BBB', g('C', 1), g('A', 7))); // fell away and came back inside four hours: still quiet
    expect(sc.waiting()).toBe(0);
    clock += 4 * 3600 + 1; put(row('BBB', g('C', 1), g('B', 6))); put(row('BBB', g('C', 1), g('A', 7))); // after four hours it may be raised again
    expect(sc.takeReady()).toEqual({ symbol: 'BBB', direction: 'short', met: 7, of: 8 });
    put(row('DDD', g('A', 7), g('C', 1))); clock += 46 * 60;    // nobody looked for 46 minutes: too old to act on
    expect(sc.takeReady()).toBe(null);
    app.settings.grade.sendFrom = 'B'; put(row('EEE', g('B', 6), g('C', 1))); // sending from B: a B counts
    expect(sc.takeReady()).toEqual({ symbol: 'EEE', direction: 'long', met: 6, of: 8 }); app.settings.grade.sendFrom = 'A';
  });
  it('a straight-away look is told which market and direction, and is counted apart from the timed looks', async () => {
    (agent as any).run = null; const before = [agent.watchRunsSince(0), agent.instantRunsSince(0)];
    let said = ''; const keep = (agent as any).emit; (agent as any).emit = (e: any) => { if (e.kind === 'start') said = e.user; };
    const r = await agent.start({ prompt: '', analyse: false, allowMore: false, scheduled: true, watch: { symbol: app.settings.watchlist[1], instant: { direction: 'short', met: 8, of: 8 } } }).catch((e: Error) => ({ ok: false, error: e.message }));
    (agent as any).emit = keep; void r;
    try { (agent as any).run?.child?.kill(); (agent as any).run?.abort?.abort(); } catch { /* nothing was started */ }
    (agent as any).run = null;
    expect([agent.watchRunsSince(0), agent.instantRunsSince(0)]).toEqual([before[0], before[1] + 1]);
    expect(said).toContain(`${app.settings.watchlist[1]} SHORT at 8 of 8`); expect(said).toContain('THIS market only');
    // and every look leaves a line the user can read, whether or not it reported anything
    const run = { id: 'look-1', watch: true, label: 'Straight away: XYZ short reached 8 of 8', pending: [] };
    (agent as any).ended(run, 'Not reported. **Price** is cutting through the trend line.');
    expect(agent.looks[0]).toMatchObject({ id: 'look-1', what: 'Straight away: XYZ short reached 8 of 8', reported: [], said: 'Not reported. Price is cutting through the trend line.' });
    (agent as any).ended({ id: 'look-2', watch: true, pending: [{ symbol: 'XYZ', direction: 'short', grade: 'A' }] }, '');
    expect(agent.looks[0]).toMatchObject({ what: 'Timed look', reported: ['XYZ short grade A'], said: 'The AI stopped without saying anything.' });
  });
});
