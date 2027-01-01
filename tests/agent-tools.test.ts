import { KIND_IDS } from '../shared/playout';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// These grade whole markets on every timeframe: honest work that can pass 5 seconds on a busy machine.
vi.setConfig({ testTimeout: 30000 });
import { pastLosses } from '../shared/pastlosses';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Drawing } from '../shared/types';

// The AI's chart tools, driven directly (no AI model involved), to prove the rules are enforced by code.
let app: any, agent: any, events: any[] = [];
const fakeRun = (over: any = {}) => ({ id: 'run-1', token: 't', child: null, allowMore: false, mode: 'live', cursor: undefined, symbol: 'AUS200', alias: new Map(), rev: new Map(), analyses: new Map(), n: 0, ...over });

beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-agent-'));
  const { App } = await import('../server/app');
  const { Agent } = await import('../server/agent');
  app = new App(); app.feed.stop();
  Object.assign(app.settings.grade, { trendHigh: true, trendMid: true, structure: true, value: true, reference: true, confluence: true, trigger: true, session: true, reward: true }); // a new copy starts with none ticked
  agent = new Agent(app, 0, (e: any) => events.push(e));
});

describe('AI agent chart tools', () => {
  it('offers chart tools only', () => {
    for (const t of agent.toolDefs()) expect(t.inputSchema?.type, t.name).toBe('object'); // the AI cannot use a tool without this
    expect(agent.toolDefs().map((t: any) => t.name).sort()).toEqual(['add_drawing', 'compare_markets', 'delete_note', 'edit_drawing', 'find_ict_setups', 'find_strategy_signals', 'get_analytics', 'get_bot_journal', 'get_bot_trades', 'get_calendar', 'get_context', 'get_currency_strength', 'get_depth', 'get_history_says', 'get_holdings', 'get_key_levels', 'get_market_mood', 'get_models', 'get_my_journal', 'get_news', 'get_outlook', 'get_past_losses', 'get_rates_and_dates', 'get_scan', 'get_seasons', 'get_share_details', 'get_time_stats', 'get_trading_plan', 'get_what_happened_after', 'grade_setup', 'list_alerts', 'list_knowledge', 'list_library', 'paper_pick', 'pass_on_setup', 'rank_markets', 'rank_setups', 'read_candles', 'read_drawings', 'read_indicator', 'read_knowledge', 'read_measures', 'remove_alert', 'remove_drawing', 'report_setup', 'run_backtest', 'save_note', 'screen_markets', 'see_chart', 'see_strategy_example', 'set_alert', 'set_chart', 'toggle_indicator', 'watch_market']);
  });

  it('refuses every tool call when no run is active, and checks the one-run token', async () => {
    agent.run = null;
    await expect(agent.callTool('get_context', {})).rejects.toThrow();
    expect(agent.checkToken('anything')).toBe(false);
    agent.run = fakeRun();
    expect(agent.checkToken('t')).toBe(true);
    expect(agent.checkToken('wrong')).toBe(false);
  });

  it("looks strategies up in the library, with the owner's own playbook first", async () => {
    agent.run = fakeRun();
    app.setState('playbook', [{ id: '7', title: 'My ASX open plan', body: 'Only after 10:15 Sydney time.' }]);
    const list = await agent.callTool('list_knowledge', {});
    expect(list.users_own_playbook).toEqual([{ id: 'my-7', title: 'My ASX open plan' }]);
    expect(list.built_in.length).toBeGreaterThan(10);
    for (const k of list.built_in) expect((await agent.callTool('read_knowledge', { id: k.id })).text.length).toBeGreaterThan(100);
    expect((await agent.callTool('read_knowledge', { id: 'my-7' })).text).toContain('10:15');
    await expect(agent.callTool('read_knowledge', { id: 'nope' })).rejects.toThrow();
  });

  it('remembers and forgets notes, and shows them in its context', async () => {
    agent.run = fakeRun();
    await agent.callTool('save_note', { text: 'Only trades AUS200 in the cash session' });
    expect((await agent.callTool('get_context', {})).notes_you_saved_about_this_user).toEqual(['1. Only trades AUS200 in the cash session']);
    await expect(agent.callTool('delete_note', { number: 5 })).rejects.toThrow();
    await agent.callTool('delete_note', { number: 1 });
    expect(app.aiNotes).toEqual([]);
    await expect(agent.callTool('save_note', { text: '  ' })).rejects.toThrow();
  });

  it("sees the bot's trades for the chart's symbol (read-only), but not during replay", async () => {
    agent.run = fakeRun();
    const t = await agent.callTool('get_bot_trades', {});
    expect(t.open.length).toBeGreaterThan(0);
    expect(t.open[0]).toMatchObject({ kind: 'open position', side: 'buy' });
    expect(t.fills.every((f: any) => f.what === 'entry' || f.what === 'exit')).toBe(true);
    agent.run = fakeRun({ mode: 'replay', cursor: Math.floor(Date.now() / 1000) - 86400 });
    expect((await agent.callTool('get_bot_trades', {})).open).toBeUndefined();
  });

  it('reads measures and draws from a measured structure, with label, reason, score and invalidation attached', async () => {
    agent.run = fakeRun();
    const ctx = await agent.callTool('get_context', {});
    expect(ctx.symbol).toBe('AUS200');
    expect(ctx.max_drawings_per_timeframe).toBe(6);
    const m = await agent.callTool('read_measures', { timeframe: '1h' });
    expect(m.structures.length).toBeGreaterThan(0);
    const first = m.structures[0];
    const r = await agent.callTool('add_drawing', { timeframe: '1h', measure_id: first.id, label: 'Test structure', reason: 'Highest score on 1h' });
    expect(r.ok).toBe(true);
    const d: Drawing = app.drawings.find((x: Drawing) => x.id === r.drawing_id);
    expect(d.owner).toBe('ai');
    expect(d.label).toBe('Test structure');
    expect(d.reason).toBe('Highest score on 1h');
    expect(d.score).toBe(first.score);
    expect(d.invalidation).toBe(first.invalidation);
    // every point of the drawing is a measured anchor (or the measured top/bottom), never a made-up price
    const real = (await app.measure('AUS200', '1h')).measures.find((x: any) => x.id === d.measureId);
    const okPrices = new Set([...real.anchors.map((a: any) => a.price), real.top, real.bottom, real.level]);
    for (const p of d.points) expect(okPrices.has(p.price)).toBe(true);
    // and the call was written to the scorecard log
    const call = app.calls().at(-1);
    expect(call).toMatchObject({ drawingId: d.id, symbol: 'AUS200', tf: '1h', mode: 'live', invalidation: first.invalidation });
    expect(call.time).toBeGreaterThan(0);
  });

  it('cannot draw from invented prices or unknown ids', async () => {
    agent.run = fakeRun();
    await agent.callTool('read_measures', { timeframe: '1h' });
    await expect(agent.callTool('add_drawing', { timeframe: '1h', measure_id: 'made-up', label: 'x', reason: 'y' })).rejects.toThrow(/not found/);
    await expect(agent.callTool('add_drawing', { timeframe: '1h', price: 8500, label: 'x', reason: 'y' })).rejects.toThrow();
    await expect(agent.callTool('add_drawing', { timeframe: '1h', anchor_ids: ['1h-A1', 'nope'], invalidation_anchor_id: '1h-A1', label: 'x', reason: 'y' })).rejects.toThrow();
    await expect(agent.callTool('add_drawing', { timeframe: '1h', measure_id: '1h-M1' })).rejects.toThrow(/label and reason/);
  });

  it('stops at 6 drawings per chart unless the user allows more', async () => {
    app.setState('drawings', []);
    agent.run = fakeRun();
    const m = await agent.callTool('read_measures', { timeframe: '15m' });
    const all = [...m.structures, ...m.recent_swings].map((x: any) => x.id);
    const ids = [...new Set(all)];   // a swing can be listed under both headings; the limit counts each measured thing once
    expect(ids.length).toBeGreaterThan(7);
    for (let i = 0; i < 6; i++) await agent.callTool('add_drawing', { timeframe: '15m', measure_id: ids[i], label: `d${i}`, reason: 'r' });
    await expect(agent.callTool('add_drawing', { timeframe: '15m', measure_id: ids[6], label: 'seventh', reason: 'r' })).rejects.toThrow(/Limit reached/);
    agent.run.allowMore = true;
    expect((await agent.callTool('add_drawing', { timeframe: '15m', measure_id: ids[6], label: 'seventh', reason: 'r' })).ok).toBe(true);
  });

  it("can never change or delete the user's drawings, including ones the user chose to keep", async () => {
    const mine: Drawing = { id: 'u-1', owner: 'user', symbol: 'AUS200', type: 'hline', points: [{ time: 1, price: 8500 }], createdTf: '15m' };
    const kept: Drawing = { id: 'k-1', owner: 'user', origin: 'ai', symbol: 'AUS200', type: 'hline', points: [{ time: 1, price: 8400 }], createdTf: '15m' };
    app.setState('drawings', [...app.drawings, mine, kept]);
    agent.run = fakeRun();
    await expect(agent.callTool('remove_drawing', { id: 'u-1' })).rejects.toThrow(/only remove your own/);
    await expect(agent.callTool('edit_drawing', { id: 'u-1', label: 'hacked' })).rejects.toThrow(/only edit your own/);
    await expect(agent.callTool('remove_drawing', { id: 'k-1' })).rejects.toThrow();
    expect(app.drawings.find((d: Drawing) => d.id === 'u-1')).toEqual(mine);
    const ai = app.drawings.find((d: Drawing) => d.owner === 'ai');
    expect((await agent.callTool('remove_drawing', { id: ai.id })).ok).toBe(true);
    expect(app.drawings.some((d: Drawing) => d.id === ai.id)).toBe(false);
    const seen = await agent.callTool('read_drawings', {});
    expect(seen.users_read_only.map((d: any) => d.id)).toContain('u-1');
  });

  it('changes symbol, timeframe, layout and indicators only through its chart tools', async () => {
    agent.run = fakeRun();
    const r = await agent.callTool('set_chart', { layout: 2, panel: 2, timeframe: '4h' });
    expect(r.layout).toBe(2);
    expect(app.workspace.panels[1].tf).toBe('4h');
    await agent.callTool('set_chart', { symbol: 'us500' });
    expect(app.workspace.panels.every((p: any) => p.symbol === 'US500')).toBe(true);
    await expect(agent.callTool('set_chart', { symbol: 'NOPE' })).rejects.toThrow(/Unknown symbol/);
    await agent.callTool('toggle_indicator', { plugin: 'rsi', on: true });
    expect(app.workspace.indicators.some((i: any) => i.plugin === 'rsi' && i.visible)).toBe(true);
    await expect(agent.callTool('toggle_indicator', { plugin: '../../etc' })).rejects.toThrow(/Unknown indicator/);
    await expect(agent.callTool('run_shell', { cmd: 'dir' })).rejects.toThrow(/Unknown tool/);
  });

  it('reads the analytics with the number of days behind each figure, and never in replay', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 16, 12, 0) }); // a Wednesday midday: in the first hour of a day, and at weekends, the figures are rightly left out
    try {
    agent.run = fakeRun();
    const a = await agent.callTool('get_analytics', {});
    expect(a.range.similar_past_days).toBeGreaterThan(29); expect(a.range.went_on_to_new_high.n).toBe(a.range.similar_past_days); expect(a.levels.length).toBe(4); expect(a.levels[0].once_touched_closed_beyond.n).toBeGreaterThan(0);
    agent.run = fakeRun({ mode: 'replay', cursor: Math.floor(Date.now() / 1000) - 86400 });
    expect(Object.keys(await agent.callTool('get_analytics', {}))).toEqual(['note']);
    } finally { vi.useRealTimers(); }
  }, 60000);

  it('reads rates and dates with their own dates, and never in replay', async () => {
    const was = agent.extras; agent.extras = { macro: { banks: async () => ({ at: 1, problems: [], rows: [{ id: 'rba', name: 'Reserve Bank of Australia', short: 'RBA', currency: 'AUD', rateName: 'Cash rate', page: '', now: { rate: 4.85, asOf: '2026-12-31', source: 'RBA' }, next: 1801971000, steps: [] }] }) } } as any;
    agent.run = fakeRun(); expect((await agent.callTool('get_rates_and_dates', { part: 'banks' })).banks[0]).toMatchObject({ bank: 'Reserve Bank of Australia', rate: '4.85%', as_of: '2026-12-31' });
    const d = await agent.callTool('get_rates_and_dates', { part: 'special_days' }); expect(Array.isArray(d.days)).toBe(true); expect(await agent.callTool('get_rates_and_dates', { part: 'handover' })).toHaveProperty('symbol');
    agent.run = fakeRun({ mode: 'replay', cursor: Math.floor(Date.now() / 1000) - 86400 }); expect(Object.keys(await agent.callTool('get_rates_and_dates', { part: 'banks' }))).toEqual(['note']); agent.extras = was;
  });
  it('puts past losses in front of the AI when it grades a set-up, and never in replay', async () => {
    agent.run = fakeRun(); agent.losses = async (symbol: string, side: string) => pastLosses({ symbol, section: 'Indices', side: side as any, trendD: 'down', now: 1e9 }, [1, 2, 3].map((i) => ({ symbol, section: 'Indices', side: 'long' as const, at: 1e9 - i * 86400, won: false, trendD: 'down' as const, pct: -i / 10 })));
    const g = await agent.callTool('grade_setup', { direction: 'long' }); expect(g.past_losses.losing_trades_in_a_row_now).toBe(3); expect(g.past_losses.warnings[0]).toMatch(/3 losing trades in a row/);
    const l = await agent.callTool('get_past_losses', { direction: 'long' }); expect(l.losing_trades_like_this.map((x: any) => x.result_pct_of_balance)).toEqual([-0.3, -0.2, -0.1]);
    expect((await agent.callTool('grade_setup', { direction: 'short' })).past_losses.how_similar_trades_went).toEqual([]);
    agent.run = fakeRun({ mode: 'replay', cursor: Math.floor(Date.now() / 1000) - 86400 });
    expect(await agent.callTool('get_past_losses', { direction: 'long' })).toEqual({ note: 'Past trades are hidden during replay.' }); expect((await agent.callTool('grade_setup', { direction: 'long' })).past_losses).toBeUndefined(); agent.losses = null;
  }, 60000);

  it('gives a screen the lines first and the rest later, and the AI always the whole answer', async () => {
    const real = app.analytics.bind(app); let free = () => {}; const gate = new Promise<void>((r) => { free = r; }); app.analytics = (async (s: string) => { await gate; return real(s); }) as never;
    try {
      const first = await app.historySays('US500', '4h', true); expect(first.more).toBe(true); expect(first.facts.length).toBeGreaterThan(0); expect(first.facts.every((f: any) => f.level)).toBe(true);
      const ai = app.historySays('US500', '4h'); free(); const all = await ai; expect(all.more).toBeUndefined(); expect(all.facts.slice(0, first.facts.length).map((f: any) => f.title.split(',')[0])).toEqual(first.facts.map((f: any) => f.title.split(',')[0]));
      expect((await app.historySays('US500', '4h', true)).more).toBeUndefined();
    } finally { app.analytics = real as never; free(); }
  }, 60000);

  it('reads what history says, sends a fact that leans against the trade with the set-up, and hides it in replay', async () => {
    agent.run = fakeRun(); const h = await agent.callTool('get_history_says', { timeframe: '1h' });
    expect(h.facts.length).toBeGreaterThan(0); for (const f of h.facts) { expect(f.cases).toBeGreaterThanOrEqual(0); expect(['up', 'down', 'neither way']).toContain(f.leans); expect(f.finding).not.toMatch(/undefined|NaN/); expect(String(f.against_usual ?? '')).not.toMatch(/undefined|NaN/); }
    await expect(agent.callTool('get_history_says', { timeframe: '7x' })).rejects.toThrow(/Unknown timeframe/);
    agent.run = fakeRun({ mode: 'replay', cursor: Math.floor(Date.now() / 1000) - 86400 }); expect(Object.keys(await agent.callTool('get_history_says', { timeframe: '1h' }))).toEqual(['note']);
  }, 60000);

  it('reads the models with the check behind each figure, and never in replay', async () => {
    agent.run = fakeRun(); const at = (await agent.callTool('get_models', {})).price, up = await agent.callTool('get_models', { level: at * 1.05, days: 5 }), down = await agent.callTool('get_models', { level: at * 0.95, days: 5 });
    expect(up.finish_above_level.chance_pct).toBeLessThan(50); expect(down.finish_above_level.chance_pct).toBeGreaterThan(50); expect(up.finish_above_level.check).toMatch(/unseen days/);
    expect(up.big_candle_next_hour.check).toMatch(/plain average/); expect(up.next_five_days.check).toMatch(/of the last/); expect(up.links).toBeNull();
    agent.run = fakeRun({ mode: 'replay', cursor: Math.floor(Date.now() / 1000) - 86400 });
    expect(Object.keys(await agent.callTool('get_models', { level: at }))).toEqual(['note']);
  }, 60000);

  it('in replay: symbol and dates are hidden, and nothing after the replay moment is visible', async () => {
    const cursor = Date.UTC(2026, 9, 21, 3, 20) / 1000;
    agent.run = fakeRun({ mode: 'replay', cursor });
    const ctx = await agent.callTool('get_context', {});
    expect(ctx.symbol).toContain('HIDDEN');
    const candles = await agent.callTool('read_candles', { timeframe: '15m', count: 50 });
    const m = await agent.callTool('read_measures', { timeframe: '1h' });
    const text = JSON.stringify([ctx, candles, m]);
    expect(text).not.toContain('AUS200');
    expect(text).not.toMatch(/2026|\/10\/|177\d{7}/); // no year, no date, no raw timestamps
    for (const c of candles.candles) { expect(typeof c.t).toBe('number'); expect(c.t).toBeLessThan(0); }
    for (const s of m.structures) { expect(s.known_since).toBeLessThanOrEqual(0); for (const a of s.anchors) expect(a.t).toBeLessThan(0); }
    await expect(agent.callTool('set_chart', { symbol: 'US500' })).rejects.toThrow(/replay/);
    const r = await agent.callTool('add_drawing', { timeframe: '1h', measure_id: m.structures[0].id, label: 'replay call', reason: 'r' });
    const d = app.drawings.find((x: Drawing) => x.id === r.drawing_id);
    expect(d.replay).toBe(true);
    for (const p of d.points) expect(p.time).toBeLessThanOrEqual(cursor + 3600);
    expect(app.calls().at(-1)).toMatchObject({ mode: 'replay', time: cursor });
  });

  it('scorecard keeps live and replay apart and reports sample sizes with a random baseline', async () => {
    const s = await app.scorecard();
    expect(s.live.calls).toBeGreaterThan(0);
    expect(s.replay.calls).toBeGreaterThan(0);
    expect(s.live.calls + s.replay.calls).toBe(s.rows.length);
    expect(typeof s.replay.ai.n).toBe('number');
    expect(s.replay.baseline.n + s.replay.baseline.neither + s.replay.baseline.untested).toBeGreaterThan(0);
    expect(s.rules).toEqual({ horizonBars: 20, targetR: 1, baselineSamples: 20 });
  });
});

describe('AI watcher tools', () => {
  const fakeRun = (watch: boolean) => { (agent as any).run = { id: 'w1', token: 't', child: null, allowMore: false, mode: 'live', watch, symbol: app.settings.watchlist[0], alias: new Map(), rev: new Map(), analyses: new Map(), n: 0 }; };
  it('sets, lists and removes only its own alerts, and never the user\'s', async () => {
    fakeRun(true);
    app.setState('alerts', [{ id: 'u1', symbol: 'AUS200', kind: 'price', price: 8000, active: true }]);
    const c = await app.closedCandles(app.settings.watchlist[0], '5m', 3), px = c[c.length - 1].close;
    const made = (await agent.callTool('set_alert', { price: Math.round(px * 1.01), note: 'check for a retest' })) as any;
    expect(made.ok).toBe(true);
    const list = (await agent.callTool('list_alerts', {})) as any;
    expect(list.yours).toHaveLength(1); expect(list.users_read_only).toHaveLength(1);
    expect(app.alerts.find((a: any) => a.id === made.id)?.owner).toBe('ai');
    await expect(agent.callTool('remove_alert', { id: 'u1' })).rejects.toThrow(/only remove your own/);
    await expect(agent.callTool('set_alert', { price: px * 2, note: 'x' })).rejects.toThrow(/20%/);
    await expect(agent.callTool('set_alert', { price: px, note: '' })).rejects.toThrow(/note is required/);
    await agent.callTool('remove_alert', { id: made.id });
    expect(app.alerts.map((a: any) => a.id)).toEqual(['u1']);
    app.setState('alerts', []);
  });
  it('in a watch run it can look at favourites only and cannot change the user\'s screen', async () => {
    fakeRun(true);
    const before = JSON.stringify(app.workspace.panels);
    const other = app.settings.watchlist[1];
    expect(((await agent.callTool('watch_market', { symbol: other })) as any).looking_at).toBe(other);
    await expect(agent.callTool('watch_market', { symbol: 'NOT-A-MARKET' })).rejects.toThrow(/favourites/);
    await expect(agent.callTool('set_chart', { layout: 1 })).rejects.toThrow(/watch run/);
    await expect(agent.callTool('toggle_indicator', { plugin: 'rsi', on: true })).rejects.toThrow(/watch run/);
    expect(JSON.stringify(app.workspace.panels)).toBe(before);
    fakeRun(false);
    await expect(agent.callTool('watch_market', { symbol: other })).rejects.toThrow(/only works in a watch run/);
  });
  it('grades a set-up by code, refuses a grade C, and sends only the best one of a run to the phone', async () => {
    fakeRun(true); agent.clearSetups();
    const sent: string[] = []; agent.notify = (t: string, b: string) => { sent.push(`${t} | ${b}`); };
    const sym = app.settings.watchlist[0], px = (await app.closedCandles(sym, '15m', 5)).pop().close;
    const g: any = await agent.callTool('grade_setup', { direction: 'long' });
    expect(g.checklist).toHaveLength(9); expect(g.conditions_met).toMatch(/^\d of 9$/); expect(['A', 'B', 'C']).toContain(g.grade);
    expect(g.checklist.every((c: any) => typeof c.met === 'boolean' && c.found && c.rule)).toBe(true);
    expect([g.grade_a_needs, g.grade_b_needs, g.phone_message_needs_grade]).toEqual([8, 6, 'A']);
    await expect(agent.callTool('grade_setup', { direction: 'long', entry: px, invalidation: px + 20 })).rejects.toThrow(/below the entry/);
    const ranked: any = await agent.callTool('rank_setups', {});
    expect(ranked.best_first.length).toBeGreaterThan(1); expect(ranked.best_first[0].conditions_met).toMatch(/of 8$/);
    const counts = ranked.best_first.map((x: any) => Number(x.conditions_met.split(' ')[0])); expect([...counts].sort((a: number, b: number) => b - a)).toEqual(counts);
    await expect(agent.callTool('report_setup', { direction: 'long', timeframe: '1h', title: 'T', summary: 'S' })).rejects.toThrow(/invalidation is required/);

    // nothing counts but reward: a 1-to-1 idea is a C and is refused; the AI cannot pass its own score
    const keep = structuredClone(app.settings.grade);
    Object.assign(app.settings.grade, { trendHigh: false, trendMid: false, structure: false, value: false, reference: false, confluence: false, trigger: false, session: false, reward: true });
    await expect(agent.callTool('report_setup', { direction: 'long', timeframe: '1h', quality: 100, title: 'Weak', summary: 'S', entry: px, invalidation: px - 20, target: px + 20 })).rejects.toThrow(/grades it C \(0 of 1\)/);
    expect(agent.listSetups()).toHaveLength(0);
    // the documented example of a strategy comes back as a picture with its source, and without the picture when this copy has none
    const was = agent.referencePicture; agent.referencePicture = () => Buffer.from('png');
    const eg: any = await agent.callTool('see_strategy_example', { id: 'fvg' }); expect(Buffer.from(eg.__image, 'base64').toString()).toBe('png'); expect(eg.reference.url).toMatch(/^https:/);
    agent.referencePicture = () => null; const bare: any = await agent.callTool('see_strategy_example', { id: 'fvg' }); expect(bare.__image).toBeUndefined(); expect(bare.picture).toMatch(/no picture/); agent.referencePicture = was;
    const ict: any = await agent.callTool('find_ict_setups', { symbol: 'EURUSD' }).catch((e: Error) => e.message); expect(typeof ict === 'string' ? ict : Array.isArray(ict.setups)).toEqual(typeof ict === 'string' ? 'The broker does not list that market.' : true); await expect(agent.callTool('find_ict_setups', { symbol: 'NOPE' })).rejects.toThrow(/does not list/);
    const fx: any = await agent.callTool('see_strategy_example', { id: 'ict-forex' }); expect(fx.reference.url).toContain('WGGDbeRpo4w'); expect((await agent.callTool('read_knowledge', { id: 'ict-forex' })).text).toContain('Judas');
    await expect(agent.callTool('see_strategy_example', { id: 'nope' })).rejects.toThrow(/No strategy/);
    // what the spread costs with this stop
    const book = agent.marketBook; agent.marketBook = { usualSpread: () => 0.1 } as any; const dear: any = await agent.callTool('grade_setup', { direction: 'long', entry: px, invalidation: px * 0.998, target: px * 1.01 }); expect(dear.cost).toMatch(/is 50% of the amount at risk.*too dear/); agent.marketBook = book;
    // the AI has to LOOK at the 15-minute chart before it may report: a real picture comes back
    await expect(agent.callTool('report_setup', { direction: 'long', title: 'Blind', summary: 'S', entry: px, invalidation: px - 20, target: px + 50 })).rejects.toThrow(/Look first: call see_chart on the 15m/);
    const pic: any = await agent.callTool('see_chart', { timeframe: '15m', entry: px, invalidation: px - 20, target: px + 50 });
    const png = Buffer.from(pic.__image, 'base64');
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])); expect(png.readUInt32BE(16)).toBe(1200); expect(png.length).toBeGreaterThan(5000);
    expect(pic.shows.join(' ')).toMatch(/entry .*stop .*target|target .*entry .*stop/); expect(pic.shows.length).toBeGreaterThan(3);
    const real = app.historySays; app.historySays = (async () => ({ symbol: 'x', tf: '15m', at: 0, facts: [{ id: 'support', title: 'Daily support 1', text: '', compare: '30% turned back. Any ordinary price: 50%.', verdict: 'less', trust: 'ok', n: 120, favours: 'down' }] })) as never;
    const ok: any = await agent.callTool('report_setup', { direction: 'long', timeframe: '1h', quality: 1, title: 'Retest of the range high', summary: 'W, D and 4h agree.', entry: px, invalidation: px - 20, target: px + 50 });
    app.historySays = real; expect(ok.past_losses_sent_with_it.join(' ')).toMatch(/History leans against this long\. Daily support 1: 30% turned back/);
    expect([ok.grade, ok.conditions_met]).toEqual(['A', '1 of 1']);
    await expect(agent.callTool('report_setup', { direction: 'long', timeframe: '1h', title: 'Again', summary: 'S', entry: px, invalidation: px - 20, target: px + 60 })).rejects.toThrow(/last 4 hours/);
    expect(agent.listSetups()).toHaveLength(0); expect(sent).toHaveLength(0); // held until the run ends
    const other = app.settings.watchlist[1]; await agent.callTool('watch_market', { symbol: other });
    const px2 = (await app.closedCandles(other, '15m', 5)).pop().close;
    await agent.callTool('see_chart', { timeframe: '15m' });
    await agent.callTool('report_setup', { direction: 'short', timeframe: '15m', title: 'Second best', summary: 'S', entry: px2, invalidation: px2 + 10, target: px2 - 21 });
    Object.assign(app.settings.grade, keep);
    (agent as any).flushSetups((agent as any).run);
    expect(agent.listSetups().map((s: any) => [s.symbol, s.grade, s.quality, !!s.sent])).toEqual([[sym, 'A', 100, true], [other, 'A', 100, false]]);
    expect(agent.listSetups().every((s: any) => s.pic === true)).toBe(true); // the picture the AI saw is kept with each one
    expect(agent.listSetups().map((s: any) => s.tf)).toEqual(['15m', '15m']); // whatever the AI typed (one said 1h), the entry chart is the 15-minute one
    for (const s of agent.listSetups() as any[]) { expect(Array.isArray(s.models)).toBe(true); expect(s.models.join(' ')).toMatch(/usual/); if (s.play) expect(KIND_IDS).toContain(s.play.kind); } // the type and the models' line are kept with it
    expect(sent[0]).toMatch(/Models: /); expect(g.trade_type.type).toBeTruthy();
    expect(sent).toHaveLength(1); expect(sent[0]).toContain(`${sym} LONG · 15m chart · grade A (1 of 1)`); expect(sent[0]).toContain('Every condition met');
    (agent as any).flushSetups((agent as any).run); expect(sent).toHaveLength(1); // nothing is sent twice

    // a grade B is listed but stays off the phone unless the user asked for B and up
    const b = (id: string) => ({ id, time: Math.floor(Date.now() / 1000), symbol: sym, direction: 'short', tf: '1h', quality: 63, title: 'B idea', summary: 'S', entry: 1, invalidation: 2, target: 0.5, grade: 'B', met: 5, of: 8, rr: 2, checks: [{ name: 'Inside a kill zone', met: false, detail: 'x' }] });
    (agent as any).run.pending = [b('b1')]; (agent as any).flushSetups((agent as any).run); expect(sent).toHaveLength(1);
    app.settings.grade.sendFrom = 'B';
    (agent as any).run.pending = [b('b2')]; (agent as any).flushSetups((agent as any).run); expect(sent).toHaveLength(2); expect(sent[1]).toContain('grade B (5 of 8)'); expect(sent[1]).toContain('Not met: Inside a kill zone');
    // with a type, the phone message names it, says what should happen next and what means it failed
    agent.kindRecord = () => 'On paper, 5 of 12.';
    (agent as any).run.pending = [{ ...b('b3'), entry: 1.1, invalidation: 1.2, target: 0.9, play: { kind: 'retest', flow: 'with', level: 1.15, found: 'x' }, record: agent.kindRecord('retest'), models: ['One.', 'Two.', 'Three.'] }]; (agent as any).flushSetups((agent as any).run);
    expect(sent[2]).toContain('Breakdown and retest, with the 4-hour trend. B idea. Entry 1.1, wrong at 1.2, objective 0.9. Next: Price moves down past the low'); expect(sent[2]).toContain('Failed if a 15-minute candle closes back above 1.15. The break was false. The stop at 1.2 gets you out.'); expect(sent[2]).toContain('Models: One. Two. On paper, 5 of 12.'); expect(sent[2]).not.toMatch(/Three|undefined/);
    app.settings.grade.sendFrom = 'A';
    agent.clearSetups(); (agent as any).run = null;
  });
});
