// "Check my set-up": tries each part of Boobook once and says in plain words what works and what does not.
// It only reads. It never places an order, never spends an AI run and never sends a phone message.
export type CheckState = 'ok' | 'warn' | 'bad';
export interface CheckItem { id: string; name: string; state: CheckState; detail: string; fix?: string; ms: number }
export interface CheckDeps {
  feed: () => { mode: string; name?: string; state: string; detail?: string; stale: boolean; marketOpen: boolean };
  symbols: () => Promise<number>;
  /** candles for the default market on the 1h timeframe: how many came back */
  candles: () => Promise<number>;
  ai: () => { provider: string; keySaved: boolean; runsToday: number; maxPerDay: number; otherUrl: string };
  news: () => Promise<{ calendar: number; headlines: number; errors: string[] }>;
  phone: () => { enabled: boolean; hasTopic: boolean; lastError?: string; queued?: number; backup?: boolean };
  shares: () => Promise<number>;
  economy: () => Promise<{ ok: string[]; failed: string[] }>;
  exchangeLists: () => Promise<{ which: string; n: number }>;
  macro: () => Promise<{ banks: number; yields: number; problems: string[] }>;
  library: () => Promise<number>;
  disk: () => void;
  trading: () => boolean;
}
const why = (e: unknown) => String((e as Error)?.message || e).slice(0, 160);
async function one(id: string, name: string, run: () => Promise<Omit<CheckItem, 'id' | 'name' | 'ms'>> | Omit<CheckItem, 'id' | 'name' | 'ms'>, fixOnThrow: string): Promise<CheckItem> {
  const t = Date.now();
  try { return { id, name, ...(await Promise.race([Promise.resolve(run()), new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer after 25 seconds')), 25000))])), ms: Date.now() - t }; }
  catch (e) { return { id, name, state: 'bad', detail: why(e), fix: fixOnThrow, ms: Date.now() - t }; }
}
const FEED_NAMES: Record<string, string> = { mock: 'practice prices (made up)', ctrader: 'cTrader', oanda: 'OANDA', crypto: 'free crypto prices' };
export async function runCheckup(d: CheckDeps): Promise<{ at: number; items: CheckItem[]; summary: string }> {
  const items = await Promise.all([
    one('feed', 'Price feed', () => {
      const s = d.feed(), name = FEED_NAMES[s.mode] || s.name || s.mode;
      if (s.state === 'login-expired') return { state: 'bad', detail: `${name}: the login has expired.`, fix: 'Open Connections and enter a fresh access token from your broker. Boobook never renews a token by itself.' };
      if (s.state === 'down' || s.stale) return { state: 'bad', detail: `${name}: no new price is arriving${s.detail ? ` (${s.detail})` : ''}.`, fix: 'Check the server\'s internet connection, then your broker\'s status page. Boobook reconnects by itself when prices return.' };
      if (s.state !== 'live') return { state: 'warn', detail: `${name}: ${s.state}${s.detail ? ` (${s.detail})` : ''}.`, fix: 'Give it a minute. If it stays like this, open Connections and check the details.' };
      if (s.mode === 'mock') return { state: 'warn', detail: 'Running on practice prices. They are made up.', fix: 'Open Connections to connect a broker, or pick free crypto prices.' };
      return { state: 'ok', detail: `${name}: connected and live${s.marketOpen ? '' : ' (the watched markets are closed right now)'}.` };
    }, 'Restart Boobook. If it still fails, ask your AI to read the server log.'),
    one('symbols', 'Market list', async () => { const n = await d.symbols(); return n > 0 ? { state: 'ok', detail: `${n} markets listed.` } : { state: 'bad', detail: 'The price feed lists no markets.', fix: 'Check the account details in Connections.' }; }, 'Check the price feed first: the market list comes from it.'),
    one('candles', 'Chart history', async () => { const n = await d.candles(); return n > 10 ? { state: 'ok', detail: `${n} one-hour candles came back for the default market.` } : { state: 'warn', detail: `Only ${n} candles came back for the default market.`, fix: 'Check the default market in Settings is one your price feed lists.' }; }, 'Check the default market in Settings is one your price feed lists.'),
    one('ai', 'AI', () => {
      const a = d.ai(), runs = `${a.runsToday} of ${a.maxPerDay} runs used today.`;
      if (a.provider === 'other') return a.otherUrl ? { state: 'ok', detail: `Set to another AI service. ${runs} Not tested here, because a test would spend a run.` } : { state: 'bad', detail: 'Set to another AI service, but no address is entered.', fix: 'Open Settings, AI, and enter the service address, model and key.' };
      return a.keySaved ? { state: 'ok', detail: `Claude, with a saved key. ${runs} Not tested here, because a test would spend a run.` } : { state: 'warn', detail: `Claude, with no key saved, so it relies on Claude Code being signed in on this computer. ${runs}`, fix: 'If the AI answers "not signed in", sign in to Claude Code on the server, or save an Anthropic key in Connections.' };
    }, 'Open Settings, AI.'),
    one('news', 'News and calendar', async () => { const n = await d.news(); return n.calendar + n.headlines === 0 ? { state: 'bad', detail: `Nothing came back. ${n.errors.slice(0, 2).join('; ')}`, fix: 'The news services may be down, or the server may not reach the internet.' } : n.errors.length ? { state: 'warn', detail: `${n.calendar} calendar events and ${n.headlines} headlines, but ${n.errors.length} source(s) failed: ${n.errors.slice(0, 2).join('; ')}`.slice(0, 260), fix: 'Usually a source being down for a while. Nothing to do unless it lasts days.' } : { state: 'ok', detail: `${n.calendar} calendar events and ${n.headlines} headlines.` }; }, 'The server may not reach the internet.'),
    one('phone', 'Phone alerts', () => { const p = d.phone(); return !p.enabled ? { state: 'warn', detail: 'Switched off.', fix: 'Optional. Switch on in Settings, Phone notifications, then press "Send a test".' } : p.hasTopic && p.lastError ? { state: 'warn', detail: `Switched on, but the last message was not delivered: ${p.lastError}${p.queued ? ` ${p.queued} waiting to be tried again.` : ''}`, fix: p.backup ? 'Messages are tried again by themselves for up to three hours.' : 'Messages are tried again by themselves for up to three hours. For a second way through, add a backup channel in Settings, Phone notifications.' } : p.hasTopic ? { state: 'ok', detail: `Switched on${p.backup ? ', with a backup channel' : ''}. Press "Send a test" in Settings to see one arrive.` } : { state: 'bad', detail: 'Switched on, but no private channel has been made yet.', fix: 'Switch phone notifications off and on again in Settings.' }; }, 'Open Settings, Phone notifications.'),
    one('shares', 'Share prices (free source)', async () => { const n = await d.shares(); return n > 100 ? { state: 'ok', detail: `${n} daily candles came back for a test share.` } : { state: 'warn', detail: `Only ${n} candles came back.`, fix: 'The free share-price service may be having a bad day. Try again later.' }; }, 'The free share-price service is not answering this server. Share lists, share charts and holdings will be empty until it does. It is an unofficial service, so this can happen; try again later.'),
    one('economy', 'Economy figures', async () => { const e = await d.economy(); return !e.ok.length ? { state: 'bad', detail: `No source answered (${e.failed.join(', ')}).`, fix: 'The server may not reach the internet.' } : e.failed.length ? { state: 'warn', detail: `Working: ${e.ok.join(', ')}. Not answering: ${e.failed.join(', ')}.`, fix: 'The economy screen falls back to yearly figures until the source returns.' } : { state: 'ok', detail: `All sources answered: ${e.ok.join(', ')}.` }; }, 'The server may not reach the internet.'),
    one('macro', 'Interest rates and bond yields', async () => { const m = await d.macro(), detail = `Rates from ${m.banks} of 8 central banks and yields from ${m.yields} of 5 countries.`; return m.problems.length ? { state: m.banks || m.yields ? 'warn' : 'bad', detail: `${detail} ${m.problems.join(' ')}`, fix: 'The last figures read stay on screen with their dates. It tries again every 15 minutes.' } : { state: 'ok', detail }; }, 'The server may not reach the internet.'),
    one('lists', 'Exchange share lists', async () => { const l = await d.exchangeLists(); return { state: 'ok', detail: `The ${l.which} list answered with ${l.n} companies.` }; }, 'Only the whole-market share scan needs this. Try again later.'),
    one('library', 'Add-on library shelf', async () => { const n = await d.library(); return { state: 'ok', detail: `${n} shared pack(s) on the shelf.` }; }, 'Built-in packs still work. Check the "Add-on library source" in Settings is written as owner/name.'),
    one('disk', 'Saving your work', () => { d.disk(); return { state: 'ok', detail: 'The data folder can be written to.' }; }, 'Boobook cannot write to its data folder, so nothing you change will be kept. Check the folder exists and the disk is not full.'),
    one('trading', 'Order placing', () => (d.trading() ? { state: 'warn', detail: 'Switched ON: orders can be placed from the charts.', fix: 'Nothing to fix if you mean it. Switch it off in Settings when you only want to look.' } : { state: 'ok', detail: 'Switched off. Boobook can look but cannot place an order.' }), 'Open Settings, Trading.'),
  ]);
  const bad = items.filter((i) => i.state === 'bad').length, warn = items.filter((i) => i.state === 'warn').length;
  return { at: Math.floor(Date.now() / 1000), items, summary: bad ? `${bad} thing${bad > 1 ? 's are' : ' is'} not working${warn ? `, and ${warn} to look at` : ''}.` : warn ? `Everything needed is working. ${warn} optional thing${warn > 1 ? 's' : ''} to look at.` : 'Everything is working.' };
}
