import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { asxPick, asxTicker, cleanSectors, inSectors, sectorWord } from '../shared/watchsectors';

// Keeping the AI Watcher inside the sectors the user chose: the rule itself, and that no tool lets a look out of them. No AI is run.
describe('which markets are inside the chosen sectors', () => {
  const does: Record<string, string> = { 'BHP.AX': 'Mining and materials', 'CBA.AX': 'Banks and finance' }, of = (t: string) => does[t], mines = [asxPick('Mining and materials')];
  it('nothing chosen means everywhere', () => { for (const s of ['EURUSD', '$BHP.AX', 'AAPL.US']) expect(inSectors([], s)).toBe(true); });
  it('goes by the kind of market at the broker', () => {
    expect(['XAUUSD', 'XAGUSD', 'EURUSD', 'AUS200', '$BHP.AX', 'FIRSTSILVER.US'].map((s) => inSectors(['Metals'], s))).toEqual([true, true, false, false, false, false]);
    expect(inSectors(['Metals', 'Forex'], 'EURUSD')).toBe(true); expect(inSectors(['Shares and other'], 'AAPL.US-24')).toBe(true); expect(inSectors(['Shares and other'], '$AAPL')).toBe(false);
  });
  it('goes by industry for ASX shares, the broker’s own included, and leaves out one it cannot place', () => {
    expect(['$BHP.AX', 'BHP.AU', 'BHP.AU-24', '$CBA.AX', 'BHP.US', '$NEW.AX', 'XAUUSD'].map((s) => inSectors(mines, s, '', of))).toEqual([true, true, true, false, false, false, false]);
    expect([asxTicker('$A11.AX'), asxTicker('TWE.AU-24'), asxTicker('AUDUSD')]).toEqual(['A11.AX', 'TWE.AX', null]);
  });
  it('drops anything from a settings file that is not a sector', () => { expect(cleanSectors(['Metals', 'Metals', 'Nope', 'asx:Nope', 4, mines[0]])).toEqual(['Metals', mines[0]]); expect(cleanSectors('Metals')).toEqual([]); expect(sectorWord(mines[0])).toBe('ASX Mining and materials'); });
});

describe('a look stays inside them', () => {
  let app: any, agent: any, said = '', asked: any[] = [];
  const g = (met: number) => ({ direction: 'long', met, of: 8, checks: [], missing: [], blockers: [], grade: 'A' });
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-sectors-'));
    const { App } = await import('../server/app'), { Agent } = await import('../server/agent');
    app = new App(); app.feed.stop(); agent = new Agent(app, 0, () => undefined);
    Object.assign(app.settings.grade, { trendHigh: true, trendMid: true, structure: true, value: true, reference: true, confluence: true, trigger: true, session: true, reward: true }); // a new copy starts with none ticked
    app.feed.symbols = async () => ['AUS200', 'US500', 'XAUUSD', 'EURUSD', 'BHP.AU'].map((name) => ({ name, description: '', digits: 2 }));
    app.settings.watchlist = ['AUS200', 'XAUUSD', 'EURUSD']; app.settings.ai.provider = 'other';
    agent.startOther = (_run: any, _prompt: string, text: string) => { said = text; }; // in place of the AI
    agent.allMarkets = { on: true, status: () => ({ graded: 5, markets: 5, trading: 5, problem: '' }), best: async (n: number, only?: any) => { asked.push(only); return ['EURUSD', 'BHP.AU', 'XAUUSD', 'AUS200'].filter((s) => !only || only(s)).slice(0, n).map((symbol, i) => ({ symbol, at: 1, grade: g(8 - i) })); } };
    const row = (symbol: string, sector: string, turnover: number) => ({ symbol, section: '', close: 1, changePct: 1, rsi: 60, score: 90, hits: [], sector, turnover });
    agent.extras = { bigResult: (universe: string, tf: string) => ({ tf, universe, scanned: 3, at: 1, rows: [row('BHP.AX', 'Mining and materials', 9e6), row('TNY.AX', 'Mining and materials', 5e3), row('CBA.AX', 'Banks and finance', 9e6)], problems: [], shares: true }) };
  });
  const look = async (picks: string[], watch: any = {}) => { agent.run = null; said = ''; app.settings.ai.watchSectors = picks; expect(await agent.start({ prompt: '', analyse: false, allowMore: false, watch })).toMatchObject({ ok: true }); return agent.run; };

  it('is told its sectors, starts on a market in them, and only sees the best of them', async () => {
    const run = await look(['Metals']);
    expect(said).toContain('STAY INSIDE THESE SECTORS: Metals'); expect(run.symbol).toBe('XAUUSD');
    const r = await agent.callTool('rank_setups', {}); expect(r.best_first.map((x: any) => x.symbol)).toEqual(['XAUUSD']); expect(r.kept_to).toBe('Metals');
  });
  it('cannot go to, report on or wait for a market outside them', async () => {
    const run = await look(['Metals']);
    await expect(agent.callTool('watch_market', { symbol: 'EURUSD' })).rejects.toThrow(/outside the user's sectors/); // a favourite, but not a metal
    expect((await agent.callTool('watch_market', { symbol: 'XAUUSD' })).looking_at).toBe('XAUUSD');
    run.symbol = 'EURUSD';
    await expect(agent.callTool('set_alert', { price: 1, note: 'x' })).rejects.toThrow(/outside/); await expect(agent.callTool('report_setup', { direction: 'long' })).rejects.toThrow(/outside/);
  });
  it('looks through every ASX share of a chosen industry that trades enough, and the broker’s own', async () => {
    const run = await look([asxPick('Mining and materials')]); expect(run.symbol).toBe('BHP.AU'); expect(said).toContain('My sectors');
    const s = await agent.callTool('screen_markets', { screen: 'My sectors' }); expect(s.matches.map((m: any) => m.symbol)).toEqual(['$BHP.AX']);
    expect((await agent.callTool('watch_market', { symbol: '$BHP.AX' })).looking_at).toBe('$BHP.AX');
    await expect(agent.callTool('watch_market', { symbol: '$CBA.AX' })).rejects.toThrow();
  });
  it('keeps a saved screen the Watcher was handed inside them too', async () => {
    app.settings.screens = [{ id: 'all', name: 'All ASX', universe: 'shares-asx-all', tf: 'D', rules: [], match: 'all' }]; app.settings.ai.watchScreen = 'all';
    await look([asxPick('Banks and finance')]); expect((await agent.callTool('screen_markets', { screen: 'All ASX' })).matches.map((m: any) => m.symbol)).toEqual(['$CBA.AX']);
    app.settings.ai.watchScreen = '';
  });
  it('only calls sectors shut when every market in them is known to be shut', async () => {
    app.settings.ai.watchSectors = ['Metals', 'Forex']; const s = await agent.sectors(), real = app.marketHours; let h: Record<string, any> = {}; app.marketHours = async (m: string) => h[m] ?? null;
    h = { XAUUSD: { open: false }, EURUSD: { open: false } }; expect(await agent.anyOpen(s)).toBe(false);
    h = { XAUUSD: { open: false }, EURUSD: { open: true, quiet: 5 } }; expect(await agent.anyOpen(s)).toBe(false); // open by its hours, but no price: a holiday
    h = { XAUUSD: { open: false }, EURUSD: { open: true } }; expect(await agent.anyOpen(s)).toBe(true);
    h = { XAUUSD: { open: false } }; expect(await agent.anyOpen(s)).toBe(true); // hours not known
    app.marketHours = real;
  });
  it('changes nothing when no sector is chosen, and asking about one market still works for any market', async () => {
    const run = await look([]); expect(said).not.toContain('STAY INSIDE'); expect(run.sectors).toBeUndefined(); expect((await agent.callTool('rank_setups', {})).best_first).toHaveLength(4); expect((await agent.callTool('watch_market', { symbol: 'EURUSD' })).looking_at).toBe('EURUSD');
    const one = await look(['Metals'], { symbol: 'EURUSD', focus: true }); expect(one.sectors).toBeUndefined(); expect(one.only).toBe('EURUSD');
  });
});
