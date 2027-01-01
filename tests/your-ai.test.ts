import { beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONDITIONS, gradeSetup } from '../shared/engine/grade';
import { DEFAULT_SETTINGS } from '../shared/types';
import { NO_CHECKLIST, checklistOn, checklistSet, scanSet } from '../shared/yourai';

// The AI and its rules belong to the person using Boobook: a new copy has no checklist, and grades, lists and sends nothing until they choose.
let app: any, agent: any, scan: any, App: any;
beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-yourai-'));
  ({ App } = await import('../server/app'));
  const { Agent } = await import('../server/agent'), { GradeScan } = await import('../server/gradescan');
  app = new App(); app.feed.stop(); agent = new Agent(app, 0, () => {}); scan = new GradeScan(app, 0, async () => {}, undefined, 2);
});
const tick = (...ids: string[]) => { for (const c of CONDITIONS) app.settings.grade[c.id] = ids.includes(c.id); };

describe('your AI, your rules', () => {
  it('starts with no condition ticked and every automatic AI run off', () => {
    expect(checklistOn(DEFAULT_SETTINGS.grade)).toEqual([]); expect(checklistSet(DEFAULT_SETTINGS.grade)).toBe(false);
    for (const c of CONDITIONS) expect((DEFAULT_SETTINGS.grade as any)[c.id]).toBe(false);
    for (const k of ['watch', 'dailyPick', 'asiaPick', 'brief', 'dailyRun']) expect((DEFAULT_SETTINGS.ai as any)[k]).toBe(false);
  });
  it('never calls an empty checklist a grade A', async () => {
    const candles = { '15m': await app.closedCandles(app.settings.watchlist[0], '15m', 300), '1h': await app.closedCandles(app.settings.watchlist[0], '1h', 300) };
    for (const direction of ['long', 'short'] as const) { const g = gradeSetup({ direction, candles, now: Math.floor(Date.now() / 1000), off: CONDITIONS.map((c) => c.id) } as any); expect([g.grade, g.met, g.of]).toEqual(['C', 0, 0]); }
  });
  it('grades and lists nothing in the background, and asks the broker for nothing', async () => {
    const asked = vi.spyOn(app, 'closedCandles'); await scan.pass();
    expect(scan.on).toBe(false); expect(scan.status()).toMatchObject({ unset: true, graded: 0 }); expect(await scan.best()).toEqual([]); expect(asked).not.toHaveBeenCalled(); asked.mockRestore();
  });
  it('uses no AI look, and says whose choice it is', async () => {
    for (const watch of [{}, { symbol: app.settings.watchlist[0], focus: true }, { daily: true }]) { const r = await agent.start({ prompt: '', analyse: false, allowMore: false, watch }); expect(r.ok).toBe(false); expect(r.error).toContain(NO_CHECKLIST); }
    expect(app.runsToday()).toBe(0);
  });
  it('the AI cannot grade, rank or report, and is told not to choose for the person', async () => {
    (agent as any).run = { id: 'x', token: 't', child: null, allowMore: false, mode: 'live', watch: true, symbol: app.settings.watchlist[0], alias: new Map(), rev: new Map(), analyses: new Map(), n: 0 };
    for (const [t, a] of [['grade_setup', { direction: 'long' }], ['rank_setups', {}]] as const) { const r: any = await agent.callTool(t, a); expect(r.note).toMatch(/Do not choose conditions for them/); expect(r.grade ?? r.best_first).toBeUndefined(); }
    await expect(agent.callTool('report_setup', { direction: 'long', title: 'T', summary: 'S', invalidation: 1 })).rejects.toThrow(/has not chosen any checklist/); (agent as any).run = null;
  });
  it('counts only what the person ticked, and clears the list when they untick it', async () => {
    tick('trendHigh', 'reference'); await scan.pass(); expect(scan.on).toBe(true); const best = await scan.best(50); expect(best.length).toBeGreaterThan(0);
    for (const b of best) { expect(b.grade.of).toBe(2); expect(b.grade.checks.map((c: any) => c.id).sort()).toEqual(['reference', 'trendHigh']); }
    tick(); expect(await scan.best()).toEqual([]);
  });
  it('reward against risk alone cannot mark a market, because there is no stop or target yet', () => { tick('reward'); expect(checklistSet(app.settings.grade)).toBe(true); expect(scanSet(app.settings.grade)).toBe(false); expect(scan.on).toBe(false); tick(); });
  it('leaves a checklist somebody already saved exactly as it was', async () => {
    const dir = process.env.MYCHARTS_DATA!, mine = { sendFrom: 'B', allMarkets: true, trendHigh: true, trendMid: true, structure: false, value: true, reference: true, confluence: true, trigger: true, session: true, reward: true };
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ grade: mine })); vi.resetModules(); const again: any = new (await import('../server/app')).App(); // a true restart: read from the file again.feed.stop(); expect(again.settings.grade).toEqual(mine);
  });
});
