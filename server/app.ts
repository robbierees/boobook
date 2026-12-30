// The app's brain on the server side: which feed is running, candles (live and "as of" a replay
// moment), saved state, and the scorecard. No network listening here - see index.ts.
import { volView, type Costs, type SwapInfo, type VolView } from '../shared/positioning';
import { KEYS_FILE } from './setup';
import { cleanListName, cleanLists } from '../shared/watchlists';
import { SharePrices } from './shares';
import { MY_SHARES, SHARE_TF_NOTE, isShareList, isShareSymbol, shareTickers, tickerOf } from '../shared/sharelists';
import type { Depth } from '../shared/types';
import { correlation, lastMoveAtr, recentEvents, timeStats, trendOf, type ScanEvent, type TimeStats, type Trend } from '../shared/engine/scan';
import { mergeCandles, withLiveBar } from '../shared/timeframes';
import { backtest, type BacktestResult, type BacktestRule } from '../shared/engine/backtest';
import { News } from './news';
import { outlook, type Outlook } from '../shared/engine/outlook';
import { EventEmitter } from 'node:events';
import { openProfitOf } from '../shared/money';
import fs from 'node:fs';
import path from 'node:path';
import type { PlaybookEntry, Alert, BotTrades, Candle, Drawing, FeedStatus, Settings, Tf, Workspace } from '../shared/types';
import { DEFAULT_SETTINGS, DEFAULT_WORKSPACE, TFS } from '../shared/types';
import { cleanPlan, checkPlan, localClock, losingRun, type TradingPlan, type PlanCheck, type PlanDay } from '../shared/plan';
import { halfSize, NOT_OURS, OWN_LABEL, canManage, isOwn, checkAmend, planOrder, type OrderCheck, type OrderRequest } from '../shared/orders';
import { TF_SECONDS, aggregate, barEnd, closedOnly } from '../shared/timeframes';
import { marketOpenAt } from '../shared/sessions';
import { analyse, type Analysis } from '../shared/engine';
import { baselineFor, scoreCall, winRate, type Outcome } from '../shared/scoring';
import { atr as atrCalc } from '../shared/indicators/math';
import { MockFeed } from './feed/mock';
import { CTraderFeed } from './feed/ctrader';
import { OandaFeed } from './feed/oanda';
import { CryptoFeed, CRYPTO_STARTERS } from './feed/crypto';
import { SCREEN_CANDLES, screenOne, type ScreenResult, type ScreenRow } from '../shared/screener';
import { SECTIONS, sectionOf, exchangeOf, isExchangeList } from '../shared/markets';
import { MAJORS, STRENGTH_WINDOWS, breadth, currencyStrength, majorPair, rotation, seasons, type Major, type MoodData, type SeasonData, type StrengthData } from '../shared/insights';
import type { Feed } from './feed/types';
import { ROOT, appendLine, load, log, readLines, save } from './store';

export interface AiCall {
  id: string; runId: string; time: number; mode: 'live' | 'replay'; symbol: string; tf: Tf;
  drawingId: string; type: string; label: string; level: number; invalidation: number;
  direction: 'up' | 'down' | 'neutral'; score: number; atr: number; priceAtCall: number;
}

function merge<T>(base: T, over: any): T {
  if (over === undefined || over === null) return base;
  if (typeof base !== 'object' || base === null || Array.isArray(base)) return over as T;
  const out: any = { ...base };
  for (const k of Object.keys(over)) out[k] = k in (base as any) ? merge((base as any)[k], over[k]) : over[k];
  return out;
}

const SHARES_DOWN = 'The share-price service did not answer for any ticker in this list. It is a free public service and is sometimes busy: try again in a few minutes. (The try-it site cannot fetch share prices at all; your own copy can.)';
/** Drops the last candle while its day or week is still running. */
const finishedShares = (c: Candle[], tf: 'D' | 'W'): Candle[] => (c.length && c[c.length - 1].time + (tf === 'W' ? 7 : 1) * 86400 > Date.now() / 1000 ? c.slice(0, -1) : c);

export class App extends EventEmitter {
  settings: Settings = merge(DEFAULT_SETTINGS, load<Partial<Settings>>('settings', {}));
  workspace: Workspace = merge(DEFAULT_WORKSPACE, load<Partial<Workspace>>('workspace', {}));
  drawings: Drawing[] = load<Drawing[]>('drawings', []);
  alerts: Alert[] = load<Alert[]>('alerts', []);
  templates: Record<string, unknown> = load<Record<string, unknown>>('templates', {});
  playbook: PlaybookEntry[] = load<PlaybookEntry[]>('playbook', []);
  plan: TradingPlan = cleanPlan(load<unknown>('plan', null));
  aiNotes: string[] = load<string[]>('aiNotes', []); // lasting things the AI was told to remember
  feed!: Feed;
  private histCache = new Map<string, Candle[]>();
  /** The candle forming right now for each market and timeframe being watched live, and when it last changed. */
  private liveBars = new Map<string, { bar: Candle; at: number }>();
  private tickAt = new Map<string, number>();
  private tradesCache: { at: number; data: BotTrades } | null = null;

  constructor() {
    super();
    // One-off: settings saved before the blue/white look (28/12/2026) move to it; later colour choices are kept.
    if (load<Partial<Settings>>('settings', {}).look === undefined) {
      Object.assign(this.settings.colors, { up: DEFAULT_SETTINGS.colors.up, down: DEFAULT_SETTINGS.colors.down, bg: DEFAULT_SETTINGS.colors.bg });
      this.settings.showGrid = false; this.settings.look = DEFAULT_SETTINGS.look;
      save('settings', this.settings);
    }
    // One-off (look 3): workspaces saved before fair value gaps / order blocks existed get that indicator switched on.
    if ((load<Partial<Settings>>('settings', {}).look ?? 0) < 3) {
      if (!this.workspace.indicators.some((i) => i.plugin === 'smc')) { this.workspace.indicators.push({ id: 'smc', plugin: 'smc', params: {}, visible: true }); save('workspace', this.workspace); }
      this.settings.look = 3; save('settings', this.settings);
    }
    // One-off (look 4, 28/12/2026): clean charts. Every overlay is switched off except automatic trend lines. Nothing is
    // deleted: each one keeps its settings and comes back with one tick under Indicators (session lines: Settings).
    if ((load<Partial<Settings>>('settings', {}).look ?? 0) < 4) {
      for (const i of this.workspace.indicators) i.visible = false;
      const t = this.workspace.indicators.find((i) => i.plugin === 'trendlines');
      if (t) t.visible = true; else this.workspace.indicators.unshift({ id: 'trendlines', plugin: 'trendlines', params: {}, visible: true });
      save('workspace', this.workspace);
      this.settings.showSession = false; this.settings.look = 4; save('settings', this.settings);
    }
    if (process.env.MYCHARTS_TOKEN_FILE) this.settings.tokenFile = process.env.MYCHARTS_TOKEN_FILE; // where the bot's key file is on this machine
    // Safety: start on fake prices. Real prices need an explicit click - unless this is the always-on online copy
    // (MYCHARTS_REMEMBER_FEED=1), which goes back to whatever the owner last chose so a restart does not lose real prices.
    // free crypto prices need no login and cannot trade, so they are safe to pick up again after a restart
    const remembered = (process.env.MYCHARTS_REMEMBER_FEED === '1' || this.settings.feedMode === 'crypto') && this.settings.feedMode !== 'mock' ? this.settings.feedMode : null;
    if (!remembered && this.settings.feedMode !== 'mock') { this.settings.feedMode = 'mock'; save('settings', this.settings); }
    this.useFeed(remembered || 'mock');
    setInterval(() => this.emit('status', this.status()), 2000).unref();
  }

  /** Free crypto has no share indexes or currencies: move charts that are on one to Bitcoin and add a few crypto favourites. */
  private pointAtCrypto() {
    const isCrypto = (s: string) => /^[A-Z0-9]{2,15}USDT$/.test(s);
    for (const p of this.workspace.panels) if (!isCrypto(p.symbol)) p.symbol = CRYPTO_STARTERS[0];
    save('workspace', this.workspace);
    const add = CRYPTO_STARTERS.filter((s) => !this.settings.watchlist.includes(s));
    if (add.length) this.settings.watchlist = [...add, ...this.settings.watchlist];
  }

  /** Back on a broker or fake prices: a chart left on a crypto-only market would be blank, so move it to the first ordinary favourite. */
  private pointAwayFromCrypto() {
    const isCrypto = (s: string) => /^[A-Z0-9]{2,15}USDT$/.test(s);
    if (!this.workspace.panels.some((p) => isCrypto(p.symbol))) return;
    const home = this.settings.watchlist.find((s) => !isCrypto(s)) || DEFAULT_SETTINGS.watchlist[0];
    for (const p of this.workspace.panels) if (isCrypto(p.symbol)) p.symbol = home;
    save('workspace', this.workspace);
  }

  useFeed(mode: 'mock' | 'ctrader' | 'oanda' | 'crypto') {
    if (this.feed) { this.feed.removeAllListeners(); this.feed.stop(); }
    this.histCache.clear(); this.tradesCache = null;
    // OANDA details always live in this copy's own keys file, never in a file borrowed from another program
    this.feed = mode === 'ctrader' ? new CTraderFeed(this.settings.tokenFile || KEYS_FILE) : mode === 'oanda' ? new OandaFeed(KEYS_FILE) : mode === 'crypto' ? new CryptoFeed() : new MockFeed();
    if (mode === 'crypto') this.pointAtCrypto(); else this.pointAwayFromCrypto();
    this.feed.trading = !!this.settings.trading?.enabled;
    this.liveBars.clear(); this.tickAt.clear();
    this.feed.on('tick', (symbol: string) => { this.tickAt.set(symbol, Date.now()); });
    this.feed.on('bar', (symbol: string, tf: Tf, bar: Candle) => { this.liveBars.set(`${symbol}|${tf}`, { bar, at: Date.now() }); this.emit('bar', symbol, tf, bar); });
    this.feed.on('status', () => this.emit('status', this.status()));
    this.feed.on('reconnected', () => { this.histCache.clear(); this.tradesCache = null; this.emit('reconnected'); });
    this.feed.on('trades-changed', () => { this.tradesCache = null; this.emit('trades'); });
    this.settings.feedMode = mode;
    save('settings', this.settings);
    log(`feed: switching to ${mode}`);
    this.feed.start().catch((e) => log(`feed start failed: ${(e as Error).message}`));
  }

  // ---- orders placed by hand from a buy/sell plan (never by the AI: the agent has no tool for this)
  private ordersToday(): number {
    const day = new Date().toLocaleDateString('en-CA', { timeZone: this.settings.timezone });
    return readLines<{ time: number; sent?: boolean }>('orders.jsonl').filter((r) => r.sent && new Date(r.time * 1000).toLocaleDateString('en-CA', { timeZone: this.settings.timezone }) === day).length;
  }
  /** What a price move is worth in the account's currency, and the broker's size step, for the size helpers on screen. */
  async moneyInfo(symbol: string): Promise<{ rate?: number; from?: string; to?: string; step?: number }> {
    const [m, r] = await Promise.all([this.feed.moneyRate(symbol).catch(() => null), this.feed.volumeRules(symbol).catch(() => null)]);
    return { ...(m || {}), ...(r?.step ? { step: r.step } : {}) };
  }
  private openCache: { at: number; of: BotTrades; v: number | null } | null = null;
  /** Profit or loss of every open trade right now, in the account's currency (before swap and fees). Null when any one of them cannot be priced. */
  async openProfit(trades: BotTrades): Promise<number | null> {
    if (trades.openProfit !== undefined) return trades.openProfit;
    if (this.openCache && this.openCache.of === trades && Date.now() - this.openCache.at < 10000) return this.openCache.v;
    const each = await Promise.all(trades.positions.filter((p) => p.kind === 'position').map(async (p) => {
      try { const [q, m] = await Promise.all([this.feed.quote(p.symbol), this.feed.moneyRate(p.symbol)]); return m ? openProfitOf(p, q, m.rate) : null; } catch { return null; }
    }));
    const v = each.some((x) => x === null) ? null : each.reduce<number>((a, x) => a + x!, 0);
    this.openCache = { at: Date.now(), of: trades, v };
    return v;
  }
  /**
   * How today has gone, for the trading plan. The loss is measured on the whole account, open trades included, against what it
   * was worth when Boobook first looked today. If an open trade cannot be priced, only closed trades count and `openCounted` is false.
   */
  async planDay(): Promise<PlanDay & { date: string; balance?: number }> {
    const now = Math.floor(Date.now() / 1000), date = localClock(now, this.plan.tz).date;
    const trades = await this.trades().catch(() => null), balance = trades?.balance;
    const open = trades && balance !== undefined ? await this.openProfit(trades) : null;
    let start = load<{ date: string; balance: number; equity?: number } | null>('planDay', null);
    if (balance !== undefined && (!start || start.date !== date)) { start = { date, balance }; save('planDay', start); } // the first balance seen each day is the day's starting point
    if (start && start.date === date && start.equity === undefined && open !== null) { start = { ...start, equity: start.balance + open }; save('planDay', start); }
    const openCounted = open !== null && start?.date === date && start.equity !== undefined;
    const from = openCounted ? start!.equity! : start?.balance, worth = balance === undefined ? undefined : openCounted ? balance + open! : balance;
    const lossPct = worth !== undefined && from !== undefined && start?.date === date && from > 0 ? Math.max(0, ((from - worth) / from) * 100) : 0;
    const tradesToday = readLines<{ time: number; sent?: boolean }>('orders.jsonl').filter((r) => r.sent && localClock(r.time, this.plan.tz).date === date).length;
    return { date, balance, tradesToday, lossPct, openCounted, lossesInRow: losingRun((trades?.deals || []).filter((d) => d.closing), date, this.plan.tz) };
  }
  /** Checks an order against the live price and the limits in Settings. With send = false nothing reaches the broker. */
  async order(req: OrderRequest, send: boolean): Promise<OrderCheck & { accountKind?: string; currency?: string; sent?: { status: string }; planCheck?: PlanCheck }> {
    const cfg = this.settings.trading;
    this.feed.trading = !!cfg.enabled;
    if (!cfg.enabled) return { ok: false, error: 'Trading from the chart is switched off. Turn it on in Settings first.' };
    if (this.feed.viewOnly) return { ok: false, error: 'This broker connection is view-only for now, so orders cannot be sent from Boobook.' };
    if (this.workspace.replay?.active) return { ok: false, error: 'Orders cannot be placed during replay.' };
    if (this.ordersToday() >= 20) return { ok: false, error: 'Twenty orders have already been sent from Boobook today. That is the daily limit.' };
    const clean: OrderRequest = { symbol: String(req.symbol), side: req.side, volume: Number(req.volume), entry: Number(req.entry), stopLoss: Number(req.stopLoss), takeProfit: Number(req.takeProfit), ...(req.market === true ? { market: true } : {}) };
    this.tradesCache = null;
    const [quote, rules, trades] = [await this.feed.quote(clean.symbol), await this.feed.volumeRules(clean.symbol), await this.trades()];
    const plan = planOrder(clean, quote, { cfg, rules, balance: trades.balance, rate: (await this.feed.moneyRate(clean.symbol).catch(() => null))?.rate, openCount: trades.positions.filter((p) => isOwn(p.label)).length });
    if (!plan.ok) return { ...plan, accountKind: trades.accountKind };
    const currency = trades.currency;
    // the owner's own trading plan: warn, or refuse when they have asked for it to be enforced
    const planCheck = checkPlan(this.plan, Math.floor(Date.now() / 1000), await this.planDay(), { symbol: plan.symbol, riskPct: plan.riskPctOfBalance, rr: plan.risk > 0 ? plan.reward / plan.risk : undefined });
    if (!send) return { ...plan, accountKind: trades.accountKind, currency, planCheck };
    if (planCheck.enforce && planCheck.breaches.length) return { ok: false, error: `Your trading plan does not allow this trade: ${planCheck.breaches.join('. ')}.` };
    try {
      const sent = await this.feed.placeOrder(plan);
      appendLine('orders.jsonl', { time: Math.floor(Date.now() / 1000), sent: true, ...plan, result: sent, account: trades.accountKind });
      log(`order: ${plan.side} ${plan.volume} ${plan.symbol} ${plan.type} -> ${sent.status}`);
      this.tradesCache = null; this.emit('trades');
      return { ...plan, accountKind: trades.accountKind, sent };
    } catch (e) {
      appendLine('orders.jsonl', { time: Math.floor(Date.now() / 1000), sent: false, ...plan, error: (e as Error).message });
      return { ok: false, error: (e as Error).message };
    }
  }
  /** Moves the stop and target of a trade Boobook placed. Checked against the live price and the risk limit first. */
  async amendOwn(id: string, stopLoss: number, takeProfit: number | undefined, trailing?: boolean): Promise<{ ok: boolean; error?: string; status?: string }> {
    const cfg = this.settings.trading; this.feed.trading = !!cfg.enabled; this.feed.manageOthers = !!cfg.enabled && !!cfg.others;
    if (!cfg.enabled) return { ok: false, error: 'Trading from the chart is switched off. Turn it on in Settings first.' };
    try {
      this.tradesCache = null;
      const trades = await this.trades(), x = trades.positions.find((p) => p.id === String(id));
      if (!x) return { ok: false, error: 'That trade is no longer open.' };
      if (!canManage(x.label, cfg)) return { ok: false, error: NOT_OURS };
      if (trailing && x.kind !== 'position') return { ok: false, error: 'A trailing stop can only be set on an open trade.' };
      const [quote, rules] = [await this.feed.quote(x.symbol), await this.feed.volumeRules(x.symbol)];
      const c = checkAmend(x, Number(stopLoss), takeProfit, quote, { cfg, digits: rules.digits, balance: trades.balance, rate: (await this.feed.moneyRate(x.symbol).catch(() => null))?.rate });
      if (!c.ok) return c;
      const r = await this.feed.amendOwn(x.id, c.stopLoss, c.takeProfit, trailing);
      appendLine('orders.jsonl', { time: Math.floor(Date.now() / 1000), amend: x.id, symbol: x.symbol, stopLoss: c.stopLoss, takeProfit: c.takeProfit, ...(trailing === undefined ? {} : { trailing }) });
      log(`order: amend ${x.id} -> ${r.status}`);
      this.tradesCache = null; this.emit('trades');
      return { ok: true, ...r };
    } catch (e) { return { ok: false, error: (e as Error).message }; }
  }
  /** Closes or cancels. With `half`, only half of an open trade is closed, in the broker's own size steps. */
  async closeOwn(id: string, half = false): Promise<{ ok: boolean; error?: string; status?: string; closed?: number }> {
    this.feed.trading = !!this.settings.trading.enabled; this.feed.manageOthers = !!this.settings.trading.enabled && !!this.settings.trading.others;
    if (!this.settings.trading.enabled) return { ok: false, error: 'Trading from the chart is switched off. Turn it on in Settings first.' };
    try {
      this.tradesCache = null; let part: number | undefined;
      if (half) {
        const x = (await this.trades()).positions.find((p) => p.id === String(id));
        if (!x || x.kind !== 'position') return { ok: false, error: 'That trade is no longer open.' };
        if (!canManage(x.label, this.settings.trading)) return { ok: false, error: NOT_OURS };
        part = halfSize(x.volume, await this.feed.volumeRules(x.symbol));
        if (part === undefined) return { ok: false, error: `This trade is too small to split: ${x.volume} is the size, and the broker has a smallest size for ${x.symbol}.` };
      }
      const r = await this.feed.closeOwn(String(id), part); appendLine('orders.jsonl', { time: Math.floor(Date.now() / 1000), close: String(id), ...(part !== undefined ? { part } : {}), status: r.status }); log(`order: close ${id} -> ${r.status}`); this.tradesCache = null; this.emit('trades'); return { ok: true, ...r, ...(part !== undefined ? { closed: part } : {}) };
    }
    catch (e) { return { ok: false, error: (e as Error).message }; }
  }

  /** The bot's positions, orders and recent fills (read-only). Asked for at most once every 10 seconds. */
  async trades(): Promise<BotTrades> {
    if (this.tradesCache && Date.now() - this.tradesCache.at < 10000) return this.tradesCache.data;
    const data = await this.feed.trades();
    this.tradesCache = { at: Date.now(), data };
    return data;
  }

  status(): FeedStatus {
    const s = this.feed.status();
    const open = marketOpenAt(Date.now() / 1000) && s.marketOpen; // the feed knows each watched market's own hours, daily breaks included
    s.marketOpen = open;
    s.stale = open && (s.state === 'live' || s.state === 'reconnecting' || s.state === 'down') && Date.now() - Math.max(s.lastTickAt, s.openSince ?? 0) > this.settings.staleSeconds * 1000;
    return s;
  }

  /** Indicator add-on ids = file names in shared/indicators/plugins. */
  pluginIds(): string[] {
    try { return fs.readdirSync(path.join(ROOT, 'shared/indicators/plugins')).filter((f) => f.endsWith('.ts')).map((f) => f.replace(/\.ts$/, '')); } catch { return []; }
  }

  /** A live candle we can trust right now for this market and timeframe, if we hold one. */
  private freshLiveBar(symbol: string, tf: Tf): Candle | undefined {
    const lb = this.liveBars.get(`${symbol}|${tf}`), now = Date.now();
    return lb && now - lb.at < 120000 && lb.bar.time + TF_SECONDS[tf] * 1.5 > now / 1000 ? lb.bar : undefined;
  }
  /** Wait a moment for the live candle of a chart that has only just been opened. Gives up quietly: a shut market sends nothing. */
  private awaitLiveBar(symbol: string, tf: Tf, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); this.off('bar', onBar); resolve(); };
      const onBar = (s: string, t: Tf) => { if (s === symbol && t === tf) done(); };
      const timer = setTimeout(done, ms);
      this.on('bar', onBar);
    });
  }

  /** `waitLive`: for the chart on screen. If today's candle has not arrived yet, give it up to a second so it is there from the start. */
  /** A share chart ("$BHP.AX"): daily or weekly candles from the free share-price source, never the broker. */
  private async shareCandles(symbol: string, tf: Tf, to: number, count: number): Promise<Candle[]> {
    if (tf === 'M') return aggregate(await this.shares.candles(tickerOf(symbol), 'D'), 'M').filter((c) => c.time < to).slice(-count);
    if (tf !== 'D' && tf !== 'W') throw new Error(SHARE_TF_NOTE);
    return (await this.shares.candles(tickerOf(symbol), tf)).filter((c) => c.time < to).slice(-count);
  }
  async candles(symbol: string, tf: Tf, to: number, count: number, waitLive = false, urgent = false): Promise<Candle[]> {
    if (isShareSymbol(symbol)) return this.shareCandles(symbol, tf, to, count);
    if (count > 1000) { // the broker gives at most 1000 candles a request: fetch the newest 1000, then the ones before them
      const recent = await this.candles(symbol, tf, to, 1000, waitLive, urgent);
      if (recent.length < 500) return recent;
      const older = await this.candles(symbol, tf, recent[0].time, count - 1000, false, urgent);
      return [...older.filter((c) => c.time < recent[0].time), ...recent];
    }
    const now = Date.now() / 1000;
    const immutable = to + TF_SECONDS[tf] < now; // entirely in the past: safe to cache
    const key = `${symbol}|${tf}|${to}|${count}`;
    if (immutable) { const hit = this.histCache.get(key); if (hit) return hit; }
    const bars = await this.feed.history(symbol, tf, to, count, urgent);
    if (immutable) { if (this.histCache.size > 400) this.histCache.clear(); this.histCache.set(key, bars); return bars; }
    // A request that reaches up to now: make sure the candle forming at this moment is on the end (only if it is fresh).
    // Only wait when this market is sending prices at this moment, so a shut market never slows a chart down.
    if (waitLive && !this.freshLiveBar(symbol, tf) && Date.now() - (this.tickAt.get(symbol) || 0) < 15000) await this.awaitLiveBar(symbol, tf, 1000);
    return withLiveBar(bars, this.freshLiveBar(symbol, tf), to, count);
  }

  /**
   * Candles exactly as they looked at `cursor` (Unix seconds): only candles that had closed, plus
   * the candle that was forming then, rebuilt ONLY from 5-minute candles that had closed by `cursor`.
   * Nothing after the cursor can leak in.
   */
  async candlesAsOf(symbol: string, tf: Tf, cursor: number, count: number, urgent = false): Promise<Candle[]> {
    const dur = TF_SECONDS[tf], ended = (c: Candle) => barEnd(c.time, tf) <= cursor;
    if (isShareSymbol(symbol)) return (await this.shareCandles(symbol, tf, cursor, count + 1)).filter(ended).slice(-count); // finished candles only: there is nothing smaller to rebuild the forming one from
    const raw = await this.candles(symbol, tf, cursor, count + 1, false, urgent);
    const closed = raw.filter(ended);
    const forming = raw.find((c) => c.time < cursor && !ended(c));
    if (forming && tf === 'M') { // a month of 5-minute candles is far too many: use its days, the last one itself rebuilt the same way
      const days = (await this.candlesAsOf(symbol, 'D', cursor, 26, urgent)).filter((c) => c.time >= forming.time);
      if (days.length) closed.push({ ...aggregate(days, 'M').slice(-1)[0], time: forming.time, open: days[0].open, high: Math.max(...days.map((c) => c.high)), low: Math.min(...days.map((c) => c.low)), volume: days.reduce((a, c) => a + c.volume, 0) });
      return closed.slice(-count);
    }
    if (forming && tf !== '5m') {
      const five = (await this.candles(symbol, '5m', cursor, Math.ceil(dur / 300) + 2, false, urgent)).filter((c) => c.time >= forming.time && c.time + 300 <= cursor);
      if (five.length) {
        closed.push({
          time: forming.time, open: five[0].open, high: Math.max(...five.map((c) => c.high)), low: Math.min(...five.map((c) => c.low)),
          close: five[five.length - 1].close, volume: five.reduce((a, c) => a + c.volume, 0),
        });
      }
    }
    return closed.slice(-count);
  }

  /** Closed candles for the measuring engine, respecting replay. */
  async closedCandles(symbol: string, tf: Tf, count: number, asOf?: number): Promise<Candle[]> {
    const now = asOf ?? Date.now() / 1000;
    const bars = asOf ? await this.candlesAsOf(symbol, tf, asOf, count + 1) : await this.candles(symbol, tf, Math.ceil(now) + TF_SECONDS[tf], count + 1);
    return closedOnly(bars, tf, now).slice(-count);
  }

  readonly news = new News();

  private scanCache: { at: number; key: string; data: ScanData } | null = null;
  // ---- read-outs from the broker's own candles (shared/insights.ts)
  private insightCache = new Map<string, { at: number; data: unknown }>();
  private insightBusy = new Map<string, Promise<unknown>>();
  /** Runs `build` once at a time per key and keeps the answer for `keepSecs`. */
  /** Share and fund prices that are not on the trading account (screener and mood lists only). Tests swap this for a stand-in. */
  shares = new SharePrices();
  private kept<T>(key: string, keepSecs: number, build: () => Promise<T>): Promise<T> {
    const k = `${this.settings.feedMode}|${key}`, hit = this.insightCache.get(k);
    if (hit && Date.now() / 1000 - hit.at < keepSecs) return Promise.resolve(hit.data as T);
    let busy = this.insightBusy.get(k) as Promise<T> | undefined;
    if (!busy) {
      busy = build().then((data) => { if (this.insightCache.size > 60) this.insightCache.clear(); this.insightCache.set(k, { at: Date.now() / 1000, data }); return data; }).finally(() => this.insightBusy.delete(k));
      this.insightBusy.set(k, busy);
    }
    return busy;
  }
  /** Runs `job` over a list a few at a time; the feed's own limiter sets the real pace. */
  private async each<T>(list: T[], job: (item: T) => Promise<void>, workers = 4) {
    let next = 0;
    await Promise.all(Array.from({ length: workers }, async () => { while (next < list.length) await job(list[next++]); }));
  }

  /** Currency strength: how each major currency has moved against the others, from every major pair the broker lists. Kept 5 minutes. */
  strength(tf: Tf = 'D'): Promise<StrengthData> {
    if (!['1h', '4h', 'D', 'W'].includes(tf)) return Promise.reject(new Error('Currency strength works on 1h, 4h, D and W'));
    return this.kept(`strength|${tf}`, 300, async () => {
      const seen = new Map<string, { name: string; base: Major; quote: Major }>();
      for (const s of await this.feed.symbols()) { const p = majorPair(s.name); if (!p) continue; const key = p.join(''); const had = seen.get(key); if (!had || s.name.length < had.name.length) seen.set(key, { name: s.name, base: p[0], quote: p[1] }); } // the plain name wins over a suffixed copy
      const list = [...seen.values()], pairs: { base: Major; quote: Major; candles: Candle[]; name: string }[] = [], problems: string[] = [];
      await this.each(list, async (p) => { try { const c = await this.closedCandles(p.name, tf, 30); if (c.length > 21) pairs.push({ ...p, candles: c }); else problems.push(`${p.name} (not enough candles)`); } catch (e) { problems.push(`${p.name} (${(e as Error).message.slice(0, 50)})`); } });
      const rows = currencyStrength(pairs);
      const data: StrengthData = { at: Math.floor(Date.now() / 1000), tf, windows: [...STRENGTH_WINDOWS], rows, pairsUsed: pairs.length, problems: problems.slice(0, 8) };
      if (!pairs.length) data.note = `This price source lists no pairs made of two major currencies (${MAJORS.join(', ')}), so there is nothing to measure.`;
      else if (rows.length >= 2) {
        const by = [...rows].sort((a, b) => b.scores[1] - a.scores[1]), top = by[0], low = by[by.length - 1];
        const p = pairs.find((x) => (x.base === top.currency && x.quote === low.currency) || (x.base === low.currency && x.quote === top.currency));
        if (p) data.best = { pair: p.name, text: `${top.currency} is the strongest and ${low.currency} the weakest over 5 candles, so ${p.name} is the pair where that gap shows most (${p.base === top.currency ? 'it has been rising' : 'it has been falling'}).` };
      }
      return data;
    });
  }

  /** Seasons: how a market has done in each calendar month, from as many daily candles as the broker has (up to about 12 years). Kept 6 hours. */
  seasonsFor(symbol: string): Promise<SeasonData> {
    return this.kept(`seasons|${symbol}`, 6 * 3600, async () => seasons(symbol, await this.deepCandles(symbol, 'D', 3200), Date.now() / 1000));
  }

  private screenCache = new Map<string, ScreenResult>();
  private screenBusy = new Map<string, Promise<ScreenResult>>();
  /** The screener: checks every rule on each market of a list (the favourites, one section, or everything), on one timeframe.
   *  At most `limit` markets a scan, because a broker only hands out a couple of candle requests a second. Kept for 2 minutes. */
  screen(universe: string, tf: Tf, limit = 60, fresh = false): Promise<ScreenResult> {
    if (!TFS.includes(tf)) return Promise.reject(new Error('Unknown timeframe'));
    const uni = universe === 'all' || (SECTIONS as readonly string[]).includes(universe) || isShareList(universe) || isExchangeList(universe) ? universe : 'favourites';
    if (isShareList(uni) && tf !== 'D' && tf !== 'W') return Promise.reject(new Error('Share lists only have daily and weekly candles. Pick D or W.'));
    const max = Math.max(5, Math.min(150, Math.round(limit) || 60));
    const key = `${this.settings.feedMode}|${uni}|${tf}|${max}|${uni === 'favourites' ? this.settings.watchlist.join(',') : uni === MY_SHARES ? this.settings.shareTickers : ''}`;
    const hit = this.screenCache.get(key);
    if (!fresh && hit && Date.now() / 1000 - hit.at < 120) return Promise.resolve(hit);
    let busy = this.screenBusy.get(key);
    if (!busy) {
      busy = this.buildScreen(uni, tf, max).then((r) => { if (this.screenCache.size > 30) this.screenCache.clear(); this.screenCache.set(key, r); return r; }).finally(() => this.screenBusy.delete(key));
      this.screenBusy.set(key, busy);
    }
    return busy;
  }
  /** The markets in a list: 'favourites', 'all', or one of the broker's sections. Favourites come first. */
  private async marketList(universe: string): Promise<{ name: string; section: string }[]> {
    if (isShareList(universe)) return shareTickers(universe, this.settings.shareTickers).map(([t, n]) => ({ name: t, section: n || 'Shares' }));
    const all = await this.feed.symbols(), fav = new Set(this.settings.watchlist);
    const withSection = all.map((s) => ({ name: s.name, section: sectionOf(s.name, s.description) as string }));
    if (isExchangeList(universe)) { const ex = universe.slice(3); return withSection.filter((s) => exchangeOf(s.name) === ex).sort((a, b) => Number(fav.has(b.name)) - Number(fav.has(a.name))); }   // one exchange's shares, e.g. ex:AU
    return universe === 'favourites' ? this.settings.watchlist.map((n) => withSection.find((s) => s.name === n)).filter((s): s is { name: string; section: string } => !!s)
      : withSection.filter((s) => universe === 'all' || s.section === universe).sort((a, b) => Number(fav.has(b.name)) - Number(fav.has(a.name))); // favourites first, then the broker's own order
  }

  /** Market mood and rotation for a list of markets, from their finished daily candles. Kept 30 minutes. */
  mood(universe = 'favourites', limit = 60): Promise<MoodData> {
    if (universe !== 'favourites' && universe !== 'all' && !(SECTIONS as readonly string[]).includes(universe) && !isShareList(universe) && !isExchangeList(universe)) return Promise.reject(new Error(`Unknown list "${universe}"`));
    const max = Math.max(5, Math.min(150, Math.floor(limit) || 60)), shares = isShareList(universe);
    return this.kept(`mood|${universe}|${max}|${universe === MY_SHARES ? this.settings.shareTickers : ''}`, 1800, async () => {
      const pool = await this.marketList(universe), list = pool.slice(0, max), sets: { symbol: string; candles: Candle[] }[] = [], problems: string[] = [];
      await this.each(list, async (s) => { try { const c = shares ? finishedShares(await this.shares.candles(s.name, 'D'), 'D').slice(-270) : await this.closedCandles(s.name, 'D', 270); if (c.length >= 60) sets.push({ symbol: s.name, candles: c }); else problems.push(`${s.name} (not enough candles)`); } catch (e) { problems.push(`${s.name} (${(e as Error).message.slice(0, 50)})`); } });
      const order = new Map(list.map((s, i) => [s.name, i]));
      sets.sort((a, b) => order.get(a.symbol)! - order.get(b.symbol)!);
      const now = breadth(sets.map((s) => s.candles));
      const data: MoodData = { at: Math.floor(Date.now() / 1000), universe, scanned: list.length, available: pool.length, now, weekAgo: breadth(sets.map((s) => s.candles), 5), rotation: rotation(sets), problems: problems.slice(0, 8) };
      if (shares) { data.shares = true; data.names = Object.fromEntries(list.map((s) => [s.name, s.section])); if (!pool.length) data.note = 'Your share list is empty. Add tickers in Settings, for example BHP.AX, CBA.AX, AAPL.'; else if (!sets.length) throw new Error(SHARES_DOWN); }
      if (data.note) return data;
      if (!now) data.note = 'A mood reading needs at least 5 markets with 60 days of history. Pick a bigger list.';
      else if (now.markets < 20) data.note = `Only ${now.markets} markets are in this reading, so one or two of them can swing it. A bigger list gives a steadier picture.`;
      return data;
    });
  }

  private async buildScreen(universe: string, tf: Tf, max: number): Promise<ScreenResult> {
    const pool = await this.marketList(universe);
    const list = pool.slice(0, max), rows: ScreenRow[] = [], problems: string[] = [], now = Date.now() / 1000, shares = isShareList(universe);
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const s = list[next++];
        try { const row = screenOne(s.name, s.section, shares ? (await this.shares.candles(s.name, tf as 'D' | 'W')).slice(-SCREEN_CANDLES) : await this.candles(s.name, tf, Math.floor(now) + 1, SCREEN_CANDLES), tf, now); if (row) rows.push(row); else problems.push(`${s.name} (not enough candles)`); }
        catch (e) { problems.push(`${s.name} (${(e as Error).message.slice(0, 60)})`); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]); // the feed's own limiter sets the real pace
    const order = new Map(list.map((s, i) => [s.name, i]));
    rows.sort((a, b) => order.get(a.symbol)! - order.get(b.symbol)!);
    if (shares && list.length && !rows.length) throw new Error(SHARES_DOWN);
    return { at: Math.floor(Date.now() / 1000), tf, universe, scanned: list.length, available: pool.length, rows, problems: problems.slice(0, 12), note: shares && !pool.length ? 'Your share list is empty. Add tickers in Settings, for example BHP.AX, CBA.AX, AAPL.' : pool.length > list.length ? `Checked the first ${list.length} of ${pool.length} markets in this list.` : undefined, ...(shares ? { shares: true, names: Object.fromEntries(list.map((s) => [s.name, s.section])) } : {}) };
  }

  private scanBusy: Promise<ScanData> | null = null;
  /** Every favourite at a glance: trend on five timeframes, what just happened, and how the markets move together. Kept for 5 minutes. */
  scan(): Promise<ScanData> {
    const key = `${this.settings.feedMode}|${this.settings.watchlist.join(',')}`;
    if (this.scanCache && this.scanCache.key === key && Date.now() / 1000 - this.scanCache.at < 300) return Promise.resolve(this.scanCache.data);
    if (!this.scanBusy) this.scanBusy = this.buildScan(key).finally(() => { this.scanBusy = null; });
    return this.scanBusy;
  }
  private async buildScan(key: string): Promise<ScanData> {
    const symbols = this.settings.watchlist.filter((s) => !isShareSymbol(s)).slice(0, 12), TFS5: Tf[] = ['W', 'D', '4h', '1h', '15m']; // shares have no intraday candles
    const rows: ScanRow[] = [], daily = new Map<string, Candle[]>(), problems: string[] = [];
    for (const symbol of symbols) {
      try {
        const trends = {} as Record<Tf, Trend>; let events: ScanEvent[] = [];
        for (const tf of TFS5) {
          const c = await this.closedCandles(symbol, tf, tf === '15m' || tf === '1h' ? 300 : 120);
          trends[tf] = trendOf(c);
          if (tf === 'D') daily.set(symbol, c);
          if (tf === '15m' || tf === '1h') events = events.concat(recentEvents(c, tf));
        }
        const up = TFS5.filter((t) => trends[t] === 'up').length, down = TFS5.filter((t) => trends[t] === 'down').length;
        rows.push({ symbol, trends, agree: up >= down ? up : down, agreeDirection: up === down ? 'flat' : up > down ? 'up' : 'down', events: events.sort((a, b) => b.time - a.time).slice(0, 8), todayMoveAtr: lastMoveAtr(daily.get(symbol) || []) });
      } catch (e) { problems.push(`${symbol}: ${(e as Error).message}`); }
    }
    const names = rows.map((r) => r.symbol);
    const corr = names.map((a) => names.map((b) => (a === b ? 1 : correlation(daily.get(a) || [], daily.get(b) || []))));
    const data: ScanData = { at: Math.floor(Date.now() / 1000), rows, corr: { symbols: names, matrix: corr }, problems };
    if (rows.length) this.scanCache = { at: data.at, key, data };
    return data;
  }
  /** Depth of market for one market (view only). */
  depth(symbol: string): Promise<Depth> { return this.feed.depth(symbol); }
  /** The levels traders watch: today, yesterday, this week, last week, and how much of an average day has been used. */
  /**
   * The broker's daily history can stop at yesterday for a market nobody is streaming, which would make "today" a day old.
   * When the newest daily candle is not the current day's, today's is built here from the 1-hour candles since the day began
   * (the day begins at the same clock time as the broker's own daily candles), and this week's candle takes it in.
   */
  addToday(d: Candle[], w: Candle[], h1: Candle[], now: number): void {
    const last = d[d.length - 1], off = ((last.time % 86400) + 86400) % 86400, start = Math.floor((now - off) / 86400) * 86400 + off;
    if (last.time >= start) return;
    const part = h1.filter((c) => c.time >= start && c.time < start + 86400);
    if (!part.length) return; // nothing has traded today: yesterday really is the latest
    const t: Candle = { time: start, open: part[0].open, high: Math.max(...part.map((c) => c.high)), low: Math.min(...part.map((c) => c.low)), close: part[part.length - 1].close, volume: part.reduce((n, c) => n + (c.volume || 0), 0) };
    d.push(t);
    const wk = w[w.length - 1];
    if (wk && t.time >= wk.time && t.time < wk.time + 7 * 86400) { wk.high = Math.max(wk.high, t.high); wk.low = Math.min(wk.low, t.low); wk.close = t.close; }
    else if (wk && t.time >= wk.time + 7 * 86400) w.push({ ...t });
  }
  /** What a trade costs right now: the spread, and the broker's overnight charge where it publishes one. */
  async costs(symbol: string): Promise<Costs> {
    const q = await this.feed.quote(symbol), spread = q.ask - q.bid, mid = (q.ask + q.bid) / 2;
    let swap: SwapInfo | null = null, note: string | undefined;
    if (this.feed.swap) { try { swap = await this.feed.swap(symbol); } catch (e) { note = `The overnight charge could not be read: ${(e as Error).message}`; } }
    else note = 'This connection does not publish its overnight charge.';
    return { symbol, bid: q.bid, ask: q.ask, spread, spreadPct: mid > 0 ? +((100 * spread) / mid).toFixed(4) : 0, swap, note: note ?? (swap ? undefined : 'The broker sent no overnight charge for this market.') };
  }
  /** How jumpy a market is now against its own last 300 days. */
  async volatility(symbol: string): Promise<VolView | null> {
    const d = (await this.candles(symbol, 'D', Math.ceil(Date.now() / 1000) + 86400, 330)).slice(0, -1), a = atrCalc(d, 14);
    return volView(d.map((c, i) => (Number.isFinite(a[i]) && c.close > 0 ? (100 * a[i]) / c.close : NaN)).slice(-300));
  }
  async levels(symbol: string): Promise<KeyLevels> {
    const now = Date.now() / 1000;
    const d = await this.candles(symbol, 'D', Math.ceil(now) + 86400, 40), w = await this.candles(symbol, 'W', Math.ceil(now) + 7 * 86400, 4);
    if (d.length < 16) throw new Error('Not enough history');
    this.addToday(d, w, await this.candles(symbol, '1h', Math.ceil(now) + 3600, 30), now);
    const a = atrCalc(d.slice(0, -1), 14), A = a[a.length - 1], today = d[d.length - 1], prev = d[d.length - 2], price = today.close;
    const rows: KeyLevels['levels'] = [
      { name: "Today's high", price: today.high }, { name: "Today's open", price: today.open }, { name: "Today's low", price: today.low },
      { name: "Yesterday's high", price: prev.high }, { name: "Yesterday's close", price: prev.close }, { name: "Yesterday's low", price: prev.low },
    ];
    if (w.length >= 2) rows.push({ name: "This week's high", price: w[w.length - 1].high }, { name: "This week's low", price: w[w.length - 1].low }, { name: "Last week's high", price: w[w.length - 2].high }, { name: "Last week's low", price: w[w.length - 2].low });
    return { symbol, price, atrDaily: A, rangeToday: today.high - today.low, usedPct: A > 0 ? Math.round(((today.high - today.low) / A) * 100) : 0, levels: rows.map((r) => ({ ...r, away: r.price - price, awayAtr: A > 0 ? (r.price - price) / A : 0 })).sort((x, y) => y.price - x.price) };
  }

  /** When this market moves: by hour, by weekday, and what the first hour of the cash session tends to lead to. */
  async timeStats(symbol: string): Promise<TimeStats | null> {
    const s = this.settings;
    return timeStats(await this.deepCandles(symbol, '1h', 3000), await this.closedCandles(symbol, 'D', 400), s.timezone, { tz: s.sessionTimezone, open: s.sessionOpen, close: s.sessionClose });
  }

  /** A long run of closed candles, fetched in pages (the broker gives at most 1000 at a time). */
  async deepCandles(symbol: string, tf: Tf, want: number, asOf?: number): Promise<Candle[]> {
    let all = await this.closedCandles(symbol, tf, 1000, asOf);
    for (let page = 0; page < 8 && all.length && all.length < want; page++) {
      const older = await this.candles(symbol, tf, all[0].time, 1000);
      if (!older.length || older[0].time >= all[0].time) break;
      all = mergeCandles(older, all);
    }
    return all.slice(-want);
  }
  /** Test a rule on past candles (see shared/engine/backtest). */
  async backtest(symbol: string, tf: Tf, rule: Partial<BacktestRule>, asOf?: number): Promise<BacktestResult | null> {
    return backtest(await this.deepCandles(symbol, tf, tf === 'W' ? 1000 : tf === 'D' ? 2000 : 5000, asOf), tf, rule);
  }

  /** What price did after similar past moments (see shared/engine/outlook). Closed candles only, as of `asOf` in replay. */
  async outlook(symbol: string, tf: Tf, asOf?: number): Promise<Outlook | null> {
    return outlook(await this.closedCandles(symbol, tf, tf === 'D' || tf === 'W' ? 400 : 1500, asOf), tf);
  }

  async measure(symbol: string, tf: Tf, asOf?: number): Promise<Analysis> {
    return analyse(await this.closedCandles(symbol, tf, 300, asOf), tf, this.settings.engine);
  }

  setState(key: string, value: unknown, from?: unknown) {
    // refuse anything of the wrong shape, so a bad save can never wipe what is in memory
    const isObj = !!value && typeof value === 'object' && !Array.isArray(value);
    if ((key === 'drawings' || key === 'alerts' || key === 'playbook' || key === 'aiNotes') ? !Array.isArray(value) : !isObj) throw new Error(`bad value for ${key}`);
    if (key === 'settings') {
      const next = merge(DEFAULT_SETTINGS, value) as Settings;
      next.listName = cleanListName(next.listName) || 'Favourites'; next.otherLists = cleanLists(next.otherLists);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(next.push.digestTime)) next.push.digestTime = '08:00';
      next.push.backupUrl = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/|^https:\/\/hooks\.slack\.com\/services\//.test(String(next.push.backupUrl || '').trim()) ? String(next.push.backupUrl).trim().slice(0, 300) : '';
      next.feedMode = this.settings.feedMode; // feed mode only changes through useFeed()
      this.settings = next;
      save('settings', next);
    } else if (key === 'workspace') { this.workspace = merge(DEFAULT_WORKSPACE, value) as Workspace; save('workspace', this.workspace); }
    else if (key === 'drawings') { this.drawings = value as Drawing[]; save('drawings', this.drawings); }
    else if (key === 'alerts') { this.alerts = value as Alert[]; save('alerts', this.alerts); }
    else if (key === 'templates') { this.templates = value as Record<string, unknown>; save('templates', this.templates); }
    else if (key === 'plan') { this.plan = cleanPlan(value); save('plan', this.plan); }
    else if (key === 'playbook') {
      this.playbook = (value as any[]).slice(0, 100).filter((x) => x && typeof x.title === 'string' && typeof x.body === 'string')
        .map((x) => ({ id: String(x.id || Date.now()), title: x.title.slice(0, 120), body: x.body.slice(0, 8000), updatedAt: Number(x.updatedAt) || Math.floor(Date.now() / 1000) }));
      save('playbook', this.playbook);
    } else if (key === 'aiNotes') { this.aiNotes = (value as unknown[]).filter((x) => typeof x === 'string').map((x) => (x as string).slice(0, 300)).slice(-40); save('aiNotes', this.aiNotes); }
    else throw new Error('unknown state key');
    this.emit('state', key, (this as any)[key], from);
  }

  // ---- AI call log and scorecard
  logCall(c: AiCall) { appendLine('ai-calls.jsonl', c); }
  calls(): AiCall[] { return readLines<AiCall>('ai-calls.jsonl'); }

  runsToday(): number {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: this.settings.timezone });
    return readLines<{ time: number }>('ai-runs.jsonl').filter((r) => new Date(r.time * 1000).toLocaleDateString('en-CA', { timeZone: this.settings.timezone }) === today).length;
  }

  async scorecard() {
    const { horizonBars, targetR, baselineSamples } = this.settings.scoring;
    const now = Date.now() / 1000;
    const blank = (): Record<Outcome, number> => ({ win: 0, loss: 0, neither: 0, untested: 0, pending: 0, unscored: 0 });
    const groups = { live: { ai: blank(), base: blank(), calls: 0 }, replay: { ai: blank(), base: blank(), calls: 0 } };
    const rows: (AiCall & { outcome: Outcome | 'no-data' })[] = [];
    for (const c of this.calls().slice(-500)) {
      const dur = TF_SECONDS[c.tf];
      let outcome: Outcome | 'no-data' = 'no-data';
      try {
        const to = Math.min(now + dur, c.time + horizonBars * dur * 4 + 4 * 86400);
        const after = closedOnly(await this.candles(c.symbol, c.tf, Math.ceil(to), horizonBars * 6), c.tf, now).filter((b) => b.time >= c.time);
        outcome = scoreCall(c.level, c.invalidation, c.direction, after, horizonBars, targetR);
        const g = groups[c.mode];
        g.calls++; g.ai[outcome]++;
        if (outcome !== 'unscored' && outcome !== 'pending') {
          const b = baselineFor(c.id, c.priceAtCall, c.atr, Math.abs(c.level - c.invalidation), after, horizonBars, targetR, baselineSamples);
          for (const k of Object.keys(b) as Outcome[]) g.base[k] += b[k];
        }
      } catch { /* feed not available for this symbol right now */ }
      rows.push({ ...c, outcome });
    }
    const sum = (g: typeof groups.live) => ({ calls: g.calls, ai: { ...g.ai, ...winRate(g.ai) }, baseline: { ...g.base, ...winRate(g.base) } });
    return { rules: { horizonBars, targetR, baselineSamples }, live: sum(groups.live), replay: sum(groups.replay), rows: rows.reverse() };
  }
}

export function atrOf(candles: Candle[], period: number): number {
  const a = atrCalc(candles, period);
  return a[a.length - 1];
}

export const isTf = (x: unknown): x is Tf => typeof x === 'string' && (TFS as string[]).includes(x);

export interface ScanRow { symbol: string; trends: Record<Tf, Trend>; agree: number; agreeDirection: Trend; events: ScanEvent[]; todayMoveAtr: number | null }
export interface ScanData { at: number; rows: ScanRow[]; corr: { symbols: string[]; matrix: (number | null)[][] }; problems: string[] }
export interface KeyLevels { symbol: string; price: number; atrDaily: number; rangeToday: number; usedPct: number; levels: { name: string; price: number; away?: number; awayAtr?: number }[] }
