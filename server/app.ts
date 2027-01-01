// The app's brain on the server side: which feed is running, candles (live and "as of" a replay
// moment), saved state, and the scorecard. No network listening here - see index.ts.
import { volView, type Costs, type SwapInfo, type VolView } from '../shared/positioning';
import { KEYS_FILE } from './setup';
import { cleanGroups, cleanListName, cleanLists } from '../shared/watchlists';
import { SharePrices } from './shares';
import { MY_SHARES, SHARE_TF_NOTE, isShareList, isShareSymbol, shareTickers, tickerOf } from '../shared/sharelists';
import type { Depth } from '../shared/types';
import { correlation, lastMoveAtr, recentEvents, timeStats, trendOf, type ScanEvent, type TimeStats, type Trend } from '../shared/engine/scan';
import { levelEvents, levelsFor } from '../shared/engine/reallevels';
import { goodSince, type Audit } from '../shared/historyaudit';
import { askWords, bookOf, countAfter, justNow, kindsFor, tapeOf, LEADS, type Ask, type Book, type HappenedPage } from '../shared/happened';
import { RELEASES, releaseTimes } from '../shared/releases';
import { HANDOVER, LEAD, handoverNow, pastOf, type Handover } from '../shared/handover';
import { exchangeFor, lastSessions, tradesOn } from '../shared/specialdays';
import { BACKDROP, LEADS as SECTORS, byMove, daysOf, leadRow, openWords, overnight, planRows, planShare, PLAN_TIME, strongest, sydneyAt, sydneyDay, sydneyDays, usToCome, type BeforeOpen, type OpenPlan } from '../shared/beforeopen';
import { YAHOO_OFF } from '../shared/yahoo';
import { cashHours } from '../shared/opens';
import type { HistoryStatus } from './deephistory';
import { dayTrends, levelFact, momentsFact, monthFact, rangeFact, spotOdds, study, type Frame, type HistorySays, type Study } from '../shared/historysays';
import { mergeCandles, withLiveBar } from '../shared/timeframes';
import type { Urgency } from './feed/allowlist';
import { dotsOf, edge, elapsedOf, excursion, handling, levelOdds, marketTz, openRisk, rangeLeft, sameClock, splitDays, unusual, type AccountAnalytics, type MarketAnalytics, type OpenRisk, type TradeDot, type TradeSet } from '../shared/analytics';
import { badDay, tripOdds, whatIf, type BadDay, type BeforeTrade, type TripOdds, type WhatIf } from '../shared/before';
import { profile, type Profile } from '../shared/profile';
import { groupMarkets, type HourBar, type HourGroups } from '../shared/hours';
import type { JournalEntry } from '../shared/myjournal';
import type { PaperTrade } from '../shared/paper';
import { withToday } from '../shared/today';
import { backtest, type BacktestResult, type BacktestRule } from '../shared/engine/backtest';
import { News } from './news';
import { outlook, type Outlook } from '../shared/engine/outlook';
import { EventEmitter } from 'node:events';
import { openProfitOf } from '../shared/money';
import fs from 'node:fs';
import path from 'node:path';
import type { PlaybookEntry, Alert, BotTrades, Candle, Drawing, FeedMode, FeedStatus, Settings, Tf, Workspace } from '../shared/types';
import { DEFAULT_SETTINGS, DEFAULT_WORKSPACE, TFS } from '../shared/types';
import { cleanPlan, checkPlan, localClock, losingRun, type TradingPlan, type PlanCheck, type PlanDay } from '../shared/plan';
import { halfSize, isUnknown, NOT_OURS, type AmendChange, type OrderPlan, OWN_LABEL, canManage, isOwn, checkAmend, planOrder, type OrderCheck, type OrderRequest } from '../shared/orders';
import { TF_SECONDS, aggregate, barEnd, baseOf, bucketStart, closedOnly, isAnyTf, isMade } from '../shared/timeframes';
import { ictKind } from './ict';
import { formatTime, localDate, zonedToUnix, isChangeover, marketOpenAt, marketState, openSpells, type MarketHoliday, type MarketState } from '../shared/sessions';
import { analyse, type Analysis } from '../shared/engine';
import { baselineFor, scoreCall, winRate, type Outcome } from '../shared/scoring';
import { atr as atrCalc } from '../shared/indicators/math';
import { MockFeed } from './feed/mock';
import { CTraderFeed } from './feed/ctrader';
import { OandaFeed } from './feed/oanda';
import { ownFeed, ownStarters } from './brokers';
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

export type OrderReply = OrderCheck & { accountKind?: string; currency?: string; sent?: { status: string; positionId?: string }; planCheck?: PlanCheck; /** no clear answer: it may have gone through */ unknown?: boolean; /** the server never got it */ unseen?: boolean };

/** Two copies of support and resistance draw the same lines twice: keep the newest, showing if either was. A phone or tab left open on an old copy can send the second one back, so every save is tidied too. */
function oneLevels(w: Workspace): boolean {
  const twice = w.indicators.filter((i) => i.plugin === 'support-resistance'), keep = twice[twice.length - 1];
  if (twice.length < 2) return false;
  keep.visible = twice.some((i) => i.visible); w.indicators = w.indicators.filter((i) => i.plugin !== 'support-resistance' || i === keep); return true;
}

/** This long without a price inside a market's own hours and it is treated as not trading. */
const QUIET = 1800;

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
  /** The newest candles of the charts people have open, so the same ones are not asked of the broker again and again. `asked` is how many were wanted. */
  private recent = new Map<string, { at: number; asked: number; bars: Candle[] }>();
  private recentBusy = new Map<string, { asked: number; p: Promise<Candle[]> }>();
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
    // One-off (look 5, 30/12/2026): support and resistance on every chart, for workspaces saved before it existed.
    if ((load<Partial<Settings>>('settings', {}).look ?? 0) < 5) {
      if (!this.workspace.indicators.some((i) => i.plugin === 'support-resistance')) { this.workspace.indicators.push({ id: 'support-resistance', plugin: 'support-resistance', params: {}, visible: true }); save('workspace', this.workspace); }
      this.settings.look = 5; save('settings', this.settings);
    }
    if (oneLevels(this.workspace)) save('workspace', this.workspace);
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

  /** A brand new copy opens on real prices: free public crypto, which needs no login and has no account behind it, so it cannot trade. */
  startOnRealPrices() { this.settings.watchlist = [...CRYPTO_STARTERS]; this.settings.defaultSymbol = CRYPTO_STARTERS[0]; this.useFeed('crypto'); }

  /** Back on a broker or fake prices: a chart left on a crypto-only market would be blank, so move it to the first ordinary favourite. */
  private pointAwayFromCrypto() {
    const isCrypto = (s: string) => /^[A-Z0-9]{2,15}USDT$/.test(s);
    if (this.settings.watchlist.length && this.settings.watchlist.every(isCrypto)) this.settings.watchlist = [...DEFAULT_SETTINGS.watchlist, ...this.settings.watchlist]; // a copy that began on crypto gets the usual markets with its first broker
    if (isCrypto(this.settings.defaultSymbol)) this.settings.defaultSymbol = DEFAULT_SETTINGS.defaultSymbol;
    if (!this.workspace.panels.some((p) => isCrypto(p.symbol))) return;
    const home = this.settings.watchlist.find((s) => !isCrypto(s)) || DEFAULT_SETTINGS.watchlist[0];
    for (const p of this.workspace.panels) if (isCrypto(p.symbol)) p.symbol = home;
    save('workspace', this.workspace);
  }

  /** A drop-in broker has its own names for markets. Charts on one it does not have move to one it does, and go back when you leave it. */
  private async pointAtOwn(feed: Feed) {
    const list = (await feed.symbols()).map((s) => s.name), has = new Set(list); if (this.feed !== feed || !list.length) return;
    const first = ownStarters(feed).filter((s) => has.has(s)), before = this.workspace.panels.map((p) => p.symbol); if (!first.length) first.push(list[0]);
    if (before.every((s) => has.has(s))) return;
    const add = first.slice(0, 5).filter((s) => !this.settings.watchlist.includes(s));
    save('before-broker', { panels: before, add }); for (const p of this.workspace.panels) if (!has.has(p.symbol)) p.symbol = first[0];
    if (add.length) this.settings.watchlist = [...add, ...this.settings.watchlist]; save('workspace', this.workspace); save('settings', this.settings); this.emit('state', 'settings', this.settings); this.emit('state', 'workspace', this.workspace);
  }
  private backFromOwn() {
    const was = load<{ panels: string[]; add: string[] } | null>('before-broker', null); if (!was) return;
    this.workspace.panels.forEach((p, i) => { p.symbol = was.panels[i] || was.panels[0] || p.symbol; }); this.settings.watchlist = this.settings.watchlist.filter((s) => !was.add.includes(s));
    save('before-broker', null); save('workspace', this.workspace);
  }

  useFeed(mode: FeedMode) {
    if (!mode.startsWith('own-') || (this.feed && this.settings.feedMode !== mode)) this.backFromOwn(); // also after a restart that came back on practice prices
    if (this.feed) { this.feed.removeAllListeners(); this.feed.stop(); }
    this.histCache.clear(); this.recent.clear(); this.recentBusy.clear(); this.tradesCache = null;
    // OANDA details always live in this copy's own keys file, never in a file borrowed from another program
    this.feed = mode === 'ctrader' ? new CTraderFeed(this.settings.tokenFile || KEYS_FILE) : mode === 'oanda' ? new OandaFeed(KEYS_FILE) : mode === 'crypto' ? new CryptoFeed() : mode.startsWith('own-') ? ownFeed(mode.slice(4)) : new MockFeed();
    if (mode === 'crypto') this.pointAtCrypto(); else this.pointAwayFromCrypto();
    if (mode.startsWith('own-')) { const feed = this.feed; let done = false; feed.on('status', () => { if (done || feed.status().state !== 'live') return; done = true; this.pointAtOwn(feed).catch((e) => log(`moving charts failed: ${(e as Error).message}`)); }); }
    this.feed.trading = !!this.settings.trading?.enabled;
    this.liveBars.clear(); this.tickAt.clear(); this.made.clear();
    this.feed.on('tick', (symbol: string) => { this.tickAt.set(symbol, Date.now()); });
    this.feed.on('bar', (symbol: string, tf: Tf, bar: Candle) => { this.liveBars.set(`${symbol}|${tf}`, { bar, at: Date.now() }); this.emit('bar', symbol, tf, bar); this.carryMade(symbol, tf, bar); });
    this.feed.on('status', () => this.emit('status', this.status()));
    this.feed.on('reconnected', () => { this.histCache.clear(); this.made.clear(); this.recent.clear(); this.recentBusy.clear(); this.tradesCache = null; this.emit('reconnected'); });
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
  async moneyInfo(symbol: string): Promise<{ rate?: number; from?: string; to?: string; step?: number; lot?: number }> {
    const [m, r] = await Promise.all([this.feed.moneyRate(symbol).catch(() => null), this.feed.volumeRules(symbol).catch(() => null)]);
    return { ...(m || {}), ...(r?.step ? { step: r.step } : {}), ...(r?.lot ? { lot: r.lot } : {}) };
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
  private sends = new Map<string, { at: number; p: Promise<OrderReply> }>(); private sending = false;
  /**
   * Checks an order, and with send = true places it. `ref` is the ticket's own number: the same ticket can never place two orders,
   * however often the message arrives. One order at a time.
   */
  async order(req: OrderRequest, send: boolean, ref?: string): Promise<OrderReply> {
    if (!send) return this.checkOrPlace(req, false);
    const had = ref ? this.sends.get(ref) : undefined; if (had) return had.p;
    if (ref && this.intent(ref)) return this.orderResult(ref); // sent just before a restart
    if (this.sending) return { ok: false, error: 'Another order is still being sent. Wait for it to finish.' };
    this.sending = true;
    const p = this.checkOrPlace(req, true, ref).catch((e): OrderReply => ({ ok: false, error: (e as Error).message })).finally(() => { this.sending = false; });
    if (ref) { this.sends.set(ref, { at: Date.now(), p }); for (const k of [...this.sends.keys()].slice(0, -50)) this.sends.delete(k); }
    return p;
  }
  private intent(ref: string) { return readLines<{ time: number; ref: string; plan: OrderPlan; before: string[] }>('orders-sending.jsonl').filter((x) => x.ref === ref).pop(); }
  /** What became of a ticket whose answer was lost. Looks on the account itself before saying anything. */
  async orderResult(ref: string): Promise<OrderReply> {
    const had = await this.sends.get(ref)?.p; if (had && !(!had.ok && had.unknown)) return had;
    const sent = this.intent(ref); if (!sent) return { ok: false, unseen: true, error: 'The order never reached the server, so nothing was sent to your broker.' };
    let t: BotTrades;
    try { this.tradesCache = null; t = await this.trades(); } catch { return { ok: false, unknown: true, error: 'Your account cannot be read right now. Still checking what happened to this order.' }; }
    const { plan } = sent, now = Date.now() / 1000;
    const same = (x: { symbol: string; side: string; volume: number }) => x.symbol === plan.symbol && x.side === plan.side && x.volume <= plan.volume + 1e-9;
    const on = t.positions.find((x) => same(x) && isOwn(x.label) && !sent.before.includes(x.id)), was = on ? undefined : t.deals.find((d) => same(d) && !d.closing && d.time >= sent.time - 5 && !sent.before.includes(d.positionId));
    this.emit('trades');
    let r: OrderReply;
    if (on || was) r = { ...plan, accountKind: t.accountKind, sent: { status: on?.kind === 'order' ? 'accepted' : 'filled' } };
    else if (now - sent.time < 25) return { ok: false, unknown: true, error: 'Your broker has not confirmed this order yet. Checking your account…' };
    else r = { ok: false, error: 'Your account was read just now and this order is not on it, so it did not go through. You can send it again.' };
    this.sends.set(ref, { at: Date.now(), p: Promise.resolve(r) });
    return r;
  }
  /** Checks an order against the live price and the limits in Settings. With send = false nothing reaches the broker. */
  private async checkOrPlace(req: OrderRequest, send: boolean, ref?: string): Promise<OrderReply> {
    const cfg = this.settings.trading;
    this.feed.trading = !!cfg.enabled;
    if (!cfg.enabled) return { ok: false, error: 'Trading from the chart is switched off. Turn it on in Settings first.' };
    if (this.feed.viewOnly) return { ok: false, error: 'This broker connection is view-only for now, so orders cannot be sent from Boobook.' + (this.settings.feedMode.startsWith('own-') ? ' If it can place orders, run its order test on a demo account first, in Settings, Connections.' : '') };
    if (this.workspace.replay?.active) return { ok: false, error: 'Orders cannot be placed during replay.' };
    if (this.ordersToday() >= 20) return { ok: false, error: 'Twenty orders have already been sent from Boobook today. That is the daily limit.' };
    const clean: OrderRequest = { symbol: String(req.symbol), side: req.side, volume: Number(req.volume), entry: Number(req.entry), stopLoss: Number(req.stopLoss), takeProfit: Number(req.takeProfit), ...(req.market === true ? { market: true } : {}), ...(req.type === 'market' || req.type === 'limit' || req.type === 'stop' ? { type: req.type } : {}) };
    if (send) this.tradesCache = null; // a dry run may use a list a few seconds old
    if (send && this.status().stale) return { ok: false, error: 'Live prices have stopped arriving, so nothing was sent. Wait for them to come back.' };
    const [quote, rules, trades] = [await this.feed.quote(clean.symbol), await this.feed.volumeRules(clean.symbol), await this.trades()];
    const plan = planOrder(clean, quote, { cfg, rules, balance: trades.balance, rate: (await this.feed.moneyRate(clean.symbol).catch(() => null))?.rate, openCount: trades.positions.filter((p) => isOwn(p.label)).length });
    if (!plan.ok) return { ...plan, accountKind: trades.accountKind };
    if (trades.netting && trades.positions.some((p) => p.kind === 'position' && p.symbol === plan.symbol)) return { ok: false, accountKind: trades.accountKind, error: `Your account keeps only one trade per market, so this would change the ${plan.symbol} trade you already have. Close or change that one instead.` };
    const currency = trades.currency;
    // the owner's own trading plan: warn, or refuse when they have asked for it to be enforced
    const planCheck = checkPlan(this.plan, Math.floor(Date.now() / 1000), await this.planDay(), { symbol: plan.symbol, riskPct: plan.riskPctOfBalance, rr: plan.risk > 0 ? plan.reward / plan.risk : undefined });
    if (!send) return { ...plan, accountKind: trades.accountKind, currency, planCheck };
    if (planCheck.enforce && planCheck.breaches.length) return { ok: false, error: `Your trading plan does not allow this trade: ${planCheck.breaches.join('. ')}.` };
    const what = ref ? { ref } : {};
    try {
      if (ref) appendLine('orders-sending.jsonl', { time: Math.floor(Date.now() / 1000), ref, plan, before: trades.positions.map((p) => p.id) });
      const sent = await this.feed.placeOrder(plan);
      appendLine('orders.jsonl', { time: Math.floor(Date.now() / 1000), sent: true, ...what, ...plan, ...(planCheck.breaches.length ? { brokePlan: planCheck.breaches } : {}), result: sent, account: trades.accountKind });
      log(`order: ${plan.side} ${plan.volume} ${plan.symbol} ${plan.type} -> ${sent.status}`);
      this.tradesCache = null; this.emit('trades');
      return { ...plan, accountKind: trades.accountKind, sent };
    } catch (e) {
      const unknown = isUnknown(e); // may be live: it counts as sent, and the ticket is not allowed to send again until the account has been read
      appendLine('orders.jsonl', { time: Math.floor(Date.now() / 1000), sent: unknown, ...(unknown ? { unknown } : {}), ...what, ...plan, error: (e as Error).message });
      this.tradesCache = null; this.emit('trades');
      return { ok: false, ...(unknown ? { unknown } : {}), error: (e as Error).message };
    }
  }
  private acting = new Set<string>();
  /** One thing at a time on each trade, so two presses (or two devices) can never act on the same trade at once. */
  private async alone<T extends { ok: boolean; error?: string; unknown?: boolean }>(id: string, fn: () => Promise<T>): Promise<T | { ok: false; error: string; unknown?: boolean }> {
    if (this.acting.has(id)) return { ok: false, error: 'Boobook is still working on this trade. Wait a moment and look again.' };
    this.acting.add(id);
    try { return await fn(); }
    catch (e) { if (isUnknown(e)) { this.tradesCache = null; this.emit('trades'); return { ok: false, unknown: true, error: (e as Error).message }; } return { ok: false, error: (e as Error).message }; }
    finally { this.acting.delete(id); }
  }
  /**
   * Changes a trade. Only what is in `change` is touched; the rest stays as the broker has it now. `seenStop` is the stop that was on the
   * owner's screen: if the broker has moved it since, a new stop that would put it further back is refused.
   */
  amendOwn(id: string, change: AmendChange, seenStop?: number): Promise<{ ok: boolean; error?: string; status?: string; unknown?: boolean }> { return this.alone(String(id), () => this.amendNow(String(id), change, seenStop)); }
  private async amendNow(id: string, change: AmendChange, seenStop?: number): Promise<{ ok: boolean; error?: string; status?: string }> {
    const { trailing } = change;
    const cfg = this.settings.trading; this.feed.trading = !!cfg.enabled; this.feed.manageOthers = !!cfg.enabled && !!cfg.others;
    if (!cfg.enabled) return { ok: false, error: 'Trading from the chart is switched off. Turn it on in Settings first.' };
    if (change.stopLoss === undefined && change.takeProfit === undefined && trailing === undefined) return { ok: false, error: 'Nothing to change.' };
      this.tradesCache = null;
      const trades = await this.trades(), x = trades.positions.find((p) => p.id === String(id));
      if (!x) return { ok: false, error: 'That trade is no longer open.' };
      if (!canManage(x.label, cfg)) return { ok: false, error: NOT_OURS };
      if (trailing && x.kind !== 'position') return { ok: false, error: 'A trailing stop can only be set on an open trade.' };
      const [quote, rules] = [await this.feed.quote(x.symbol), await this.feed.volumeRules(x.symbol)];
      if (change.stopLoss !== undefined && seenStop !== undefined && x.stopLoss !== undefined && Math.abs(seenStop - x.stopLoss) > 0.5 * 10 ** -rules.digits && (x.stopLoss - change.stopLoss) * (x.side === 'buy' ? 1 : -1) > 0) return { ok: false, error: `The stop has moved to ${Number(x.stopLoss.toFixed(rules.digits))} since your screen last updated, and this would put it further back. Nothing was changed.` };
      const c = checkAmend(x, change.stopLoss ?? x.stopLoss ?? NaN, change.takeProfit ?? x.takeProfit, quote, { cfg, digits: rules.digits, balance: trades.balance, rate: (await this.feed.moneyRate(x.symbol).catch(() => null))?.rate });
      if (!c.ok) return c;
      const r = await this.feed.amendOwn(x.id, { ...(change.stopLoss !== undefined ? { stopLoss: c.stopLoss } : {}), ...(change.takeProfit !== undefined ? { takeProfit: c.takeProfit } : {}), ...(trailing !== undefined ? { trailing } : {}) });
      appendLine('orders.jsonl', { time: Math.floor(Date.now() / 1000), amend: x.id, symbol: x.symbol, stopLoss: c.stopLoss, takeProfit: c.takeProfit, ...(trailing === undefined ? {} : { trailing }) });
      log(`order: amend ${x.id} -> ${r.status}`);
      this.tradesCache = null; this.emit('trades');
      return { ok: true, ...r };
  }
  /** Closes or cancels. With `half`, only half of an open trade is closed, in the broker's own size steps. `seen` is the size on the owner's screen: if it has changed since, nothing is closed. */
  closeOwn(id: string, half = false, seen?: number): Promise<{ ok: boolean; error?: string; status?: string; closed?: number; unknown?: boolean }> { return this.alone(String(id), () => this.closeNow(String(id), half, seen)); }
  /** What closing half would do, for the confirm box. Sends nothing. */
  async halfOf(id: string): Promise<{ ok: boolean; error?: string; closed?: number; size?: number }> {
    try { const x = (await this.trades()).positions.find((p) => p.id === String(id)); if (!x || x.kind !== 'position') return { ok: false, error: 'That trade is no longer open.' };
      const part = halfSize(x.volume, await this.feed.volumeRules(x.symbol)); return part === undefined ? { ok: false, error: this.tooSmall(x) } : { ok: true, closed: part, size: x.volume }; }
    catch (e) { return { ok: false, error: (e as Error).message }; }
  }
  private tooSmall(x: { volume: number; symbol: string }) { return `This trade is too small to split: its size is ${x.volume}, and half of that is less than the smallest size your broker allows for ${x.symbol}.`; }
  private async closeNow(id: string, half: boolean, seen?: number): Promise<{ ok: boolean; error?: string; status?: string; closed?: number }> {
    this.feed.trading = !!this.settings.trading.enabled; this.feed.manageOthers = !!this.settings.trading.enabled && !!this.settings.trading.others;
    if (!this.settings.trading.enabled) return { ok: false, error: 'Trading from the chart is switched off. Turn it on in Settings first.' };
      this.tradesCache = null; let part: number | undefined;
      if (half) {
        const x = (await this.trades()).positions.find((p) => p.id === String(id));
        if (!x || x.kind !== 'position') return { ok: false, error: 'That trade is no longer open.' };
        if (!canManage(x.label, this.settings.trading)) return { ok: false, error: NOT_OURS };
        if (seen !== undefined && Math.abs(seen - x.volume) > 1e-9) return { ok: false, error: `This trade is now ${x.volume} in size, not the ${seen} your screen showed. Nothing was closed.` };
        part = halfSize(x.volume, await this.feed.volumeRules(x.symbol));
        if (part === undefined) return { ok: false, error: this.tooSmall(x) };
      }
      const r = await this.feed.closeOwn(String(id), part); appendLine('orders.jsonl', { time: Math.floor(Date.now() / 1000), close: String(id), ...(part !== undefined ? { part } : {}), status: r.status }); log(`order: close ${id} -> ${r.status}`); this.tradesCache = null; this.emit('trades'); return { ok: true, ...r, ...(part !== undefined ? { closed: part } : {}) };
  }

  private firstStops = load<Record<string, number>>('firstStops', {});
  private rates = new Map<string, { at: number; rate?: number }>();
  /** Adds what the broker does not say: the first stop each trade was seen with, and what its price moves are worth in money. */
  private noteTrades(t: BotTrades) {
    const key = (p: { id: string }) => `${this.feed.mode}-${t.accountKind || ''}-${p.id}`, open = t.positions.filter((p) => p.kind === 'position'), before = JSON.stringify(this.firstStops), head = `${this.feed.mode}-`;
    const keep = Object.fromEntries(Object.entries(this.firstStops).filter(([k]) => !k.startsWith(head) || open.some((p) => key(p) === k)));
    for (const p of open) { if (keep[key(p)] === undefined && p.stopLoss !== undefined) keep[key(p)] = p.stopLoss; if (keep[key(p)] !== undefined) p.firstStop = keep[key(p)]; }
    if (JSON.stringify(keep) !== before) { this.firstStops = keep; save('firstStops', keep); }
    for (const s of new Set(open.map((p) => p.symbol))) { // looked up in the background, so the list itself never waits for it
      const hit = this.rates.get(s);
      if (!hit || Date.now() - hit.at > 60000) { this.rates.set(s, { at: Date.now(), rate: hit?.rate }); void this.feed.moneyRate(s).then((r) => { this.rates.set(s, { at: Date.now(), rate: r?.rate }); if (r?.rate) for (const p of this.tradesCache?.data.positions || []) if (p.symbol === s && p.kind === 'position') p.rate = r.rate; if (!hit) this.emit('trades'); }).catch(() => undefined); }
      if (hit?.rate) for (const p of open) if (p.symbol === s) p.rate = hit.rate;
    }
  }

  /** The bot's positions, orders and recent fills (read-only). Asked for at most once every 10 seconds. */
  async trades(): Promise<BotTrades> {
    if (this.tradesCache && Date.now() - this.tradesCache.at < 10000) return this.tradesCache.data;
    const data = await this.feed.trades();
    data.account = this.feed.mode === 'ctrader' ? data.accountKind || 'demo' : `${this.feed.mode}-${data.accountKind || 'demo'}`;
    this.noteTrades(data);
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
    if (tf === 'M') return aggregate(await this.shares.traded(tickerOf(symbol), 'D'), 'M').filter((c) => c.time < to).slice(-count);
    if (tf !== 'D' && tf !== 'W') throw new Error(SHARE_TF_NOTE);
    return (await this.shares.traded(tickerOf(symbol), tf)).filter((c) => c.time < to).slice(-count);
  }
  /**
   * Candles we already hold, when asking again would bring nothing new: no candle has finished since they were read. Most brokers send
   * finished candles only (the live one is added on the end afterwards). Where the last one was still forming, it is only trusted when
   * the live one is on hand or it was read seconds ago; `closed` callers throw it away, so it does not matter to them.
   */
  private held(symbol: string, tf: Tf, count: number, closed = false): Candle[] | null {
    const hit = this.recent.get(`${symbol}|${tf}`), last = hit?.bars[hit.bars.length - 1]; if (!hit || !last || hit.asked < count || this.feed.status().state !== 'live') return null; // with the broker gone, say so: never pass old candles off as current
    const now = Date.now(), age = now - hit.at, dur = TF_SECONDS[tf], candleOf = (ms: number) => Math.floor((ms / 1000 - last.time) / dur), then = candleOf(hit.at), live = this.freshLiveBar(symbol, tf);
    if (candleOf(now) !== then || (live && live.time * 1000 > hit.at) || age > 6 * 3600000) return null; // a candle has finished since
    if (then >= 2 && age > 60000) return null; // candles were missing on the end when it was read: a shut market, or the broker had not finished the last one yet
    if (then < 1 && !closed && !live && age > 15000) return null;
    return hit.bars.slice(-count).map((c) => ({ ...c })); // copies: some callers add today's candle to what they are given
  }
  /** Reads the newest candles from the broker. For a chart it asks for the full 1000 in the one request, so the indicators on it need no request of their own. */
  private async readRecent(symbol: string, tf: Tf, to: number, count: number, urgent: Urgency, keep: boolean): Promise<Candle[]> {
    if (!keep || count < 200) return this.feed.history(symbol, tf, to, count, urgent);
    const key = `${symbol}|${tf}`, busy = this.recentBusy.get(key); if (busy && busy.asked >= count) return (await busy.p).slice(-count).map((c) => ({ ...c }));
    const asked = tf !== '2h' && (this.settings.feedMode === 'ctrader' || this.settings.feedMode === 'mock') ? 1000 : count, feed = this.feed; // 2h is built from three requests, so it is not made longer
    const p = feed.history(symbol, tf, to, asked, urgent), mine = { asked, p }, at = Date.now(), person = urgent === true; if (person) this.recentBusy.set(key, mine); // a person never waits behind a background read
    try {
      const bars = await p;
      if (this.feed === feed && (!person || this.recentBusy.get(key) === mine)) { this.recent.delete(key); this.recent.set(key, { at, asked, bars }); while (this.recent.size > 160) this.recent.delete(this.recent.keys().next().value!); }
      return bars.slice(-count).map((c) => ({ ...c }));
    } finally { if (this.recentBusy.get(key) === mine) this.recentBusy.delete(key); }
  }
  async candles(symbol: string, tf: Tf, to: number, count: number, waitLive = false, urgent: Urgency = false, /** a chart: keep what comes back for the next time */ keep = !!urgent): Promise<Candle[]> {
    if (isShareSymbol(symbol)) return this.shareCandles(symbol, tf, to, count);
    if (isMade(tf)) return this.madeCandles(symbol, tf, to, count, waitLive, urgent, keep);
    if (count > 1000) { // the broker gives at most 1000 candles a request: fetch the newest 1000, then the ones before them
      const recent = await this.candles(symbol, tf, to, 1000, waitLive, urgent, keep);
      if (recent.length < 500) return recent;
      const older = await this.candles(symbol, tf, recent[0].time, count - 1000, false, urgent);
      return [...older.filter((c) => c.time < recent[0].time), ...recent];
    }
    const now = Date.now() / 1000;
    const immutable = to + TF_SECONDS[tf] < now; // entirely in the past: safe to cache
    const key = `${symbol}|${tf}|${to}|${count}`;
    if (immutable) { const hit = this.histCache.get(key); if (hit) return hit; }
    if (!immutable && to >= now) {
      let hit = this.held(symbol, tf, count);
      if (!hit && waitLive && this.held(symbol, tf, count, true)) { await this.awaitLiveBar(symbol, tf, 600); hit = this.held(symbol, tf, count); } // the chart has only just been opened: its live candle is on the way
      if (hit) return withLiveBar(hit, this.freshLiveBar(symbol, tf), to, count);
    }
    const bars = immutable || to < now ? await this.feed.history(symbol, tf, to, count, urgent) : await this.readRecent(symbol, tf, to, count, urgent, keep);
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
      const days = (await this.candlesAsOf(symbol, 'D', cursor, 33, urgent)).filter((c) => c.time >= forming.time);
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

  /**
   * Your own timeframes (3m, 45m, 3h and so on): built from the broker's smaller candles, the live one included. The newest smaller ones are
   * kept so a live price can carry on the candle that is forming.
   */
  private made = new Map<string, Candle[]>();
  private async madeCandles(symbol: string, tf: Tf, to: number, count: number, waitLive: boolean, urgent: Urgency, keep: boolean): Promise<Candle[]> {
    const base = baseOf(tf), each = TF_SECONDS[tf] / TF_SECONDS[base], end = Math.max(to, barEnd(bucketStart(to - 1, tf), tf)), need = Math.min(4000, (count + 1) * each);
    const small = await this.candles(symbol, base, end, need, waitLive, urgent, keep), out = aggregate(small, tf);
    if (end > Date.now() / 1000 && small.length) { const k = `${symbol}|${tf}`; this.made.delete(k); this.made.set(k, small.slice(-each - 1)); while (this.made.size > 60) this.made.delete(this.made.keys().next().value!); }
    if (out.length > 1 && small.length >= Math.min(need, 1000) * 0.9) out.shift(); // its first smaller candles may be missing
    return out.slice(-count);
  }
  /** A live smaller candle also moves every one of your own timeframes built from it. */
  private carryMade(symbol: string, base: Tf, bar: Candle) {
    for (const [k, had] of this.made) {
      const cut = k.lastIndexOf('|'), tf = k.slice(cut + 1) as Tf; if (k.slice(0, cut) !== symbol || baseOf(tf) !== base) continue;
      const next = mergeCandles(had, [bar]).slice(-(TF_SECONDS[tf] / TF_SECONDS[base]) - 1); this.made.set(k, next);
      const big = aggregate(next, tf).pop()!; this.liveBars.set(k, { bar: big, at: Date.now() }); this.emit('bar', symbol, tf, big);
    }
  }
  /** A screen starts or stops watching a chart. The broker is only ever asked for its own timeframes. */
  watchBars(symbol: string, tf: Tf) { this.feed.subscribe(symbol, baseOf(tf)); }
  unwatchBars(symbol: string, tf: Tf) { this.feed.unsubscribe(symbol, baseOf(tf)); }

  /** Closed candles for the measuring engine, respecting replay. */
  async closedCandles(symbol: string, tf: Tf, count: number, asOf?: number, /** someone is waiting: ahead of the background scan */ urgent = false): Promise<Candle[]> {
    const now = asOf ?? Date.now() / 1000;
    if (!asOf && !isShareSymbol(symbol) && count < 1000) { const hit = this.held(symbol, tf, count + 1, true); if (hit) return closedOnly(hit, tf, now).slice(-count); }
    const bars = asOf ? await this.candlesAsOf(symbol, tf, asOf, count + 1, urgent) : await this.candles(symbol, tf, Math.ceil(now) + TF_SECONDS[tf], count + 1, false, urgent);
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
  kept<T>(key: string, keepSecs: number, build: () => Promise<T>): Promise<T> {
    const k = `${this.settings.feedMode}|${key}`, hit = this.insightCache.get(k);
    if (hit && Date.now() / 1000 - hit.at < keepSecs) return Promise.resolve(hit.data as T);
    let busy = this.insightBusy.get(k) as Promise<T> | undefined;
    if (!busy) {
      busy = build().then((data) => { this.insightCache.delete(k); while (this.insightCache.size >= 90) this.insightCache.delete(this.insightCache.keys().next().value!); /* the oldest goes, never everything at once */ this.insightCache.set(k, { at: Date.now() / 1000, data }); return data; }).finally(() => this.insightBusy.delete(k));
      this.insightBusy.set(k, busy);
    }
    return busy;
  }
  /** Runs `job` over a list a few at a time; the feed's own limiter sets the real pace. */
  async each<T>(list: T[], job: (item: T) => Promise<void>, workers = 4) {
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
  /** The last answer for a list, kept through a restart, while a new one is worked out behind it. Nothing kept: the same as screen(). */
  async screenSoon(universe: string, limit = 60): Promise<ScreenResult & { older?: boolean }> {
    const key = `${this.settings.feedMode}|${universe}|${limit}|${universe === 'favourites' ? this.settings.watchlist.join(',') : ''}`, all = load<Record<string, ScreenResult>>('movers-kept', {}), had = all[key], now = Date.now() / 1000;
    const next = this.screen(universe, 'D', limit).then((r) => { if (r.rows.length && r !== this.moversSaved.get(key)) { this.moversSaved.set(key, r); const k = Object.entries({ ...load<Record<string, ScreenResult>>('movers-kept', {}), [key]: r }).sort((a, b) => b[1].at - a[1].at).slice(0, 8); save('movers-kept', Object.fromEntries(k)); } return r; });
    if (!had || now - had.at > 5 * 86400) return next;
    const quick = await Promise.race([next.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 400))]);
    return quick ?? { ...had, older: true };
  }
  private moversSaved = new Map<string, ScreenResult>();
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
        const trends = {} as Record<Tf, Trend>, had = {} as Record<Tf, Candle[]>, currency = ictKind(symbol) === 'forex'; let events: ScanEvent[] = [];
        for (const tf of TFS5) {
          const c = await this.closedCandles(symbol, tf, tf === '15m' || tf === '1h' ? 300 : tf === '4h' ? 200 : 120);
          trends[tf] = trendOf(c); had[tf] = c;
          if (tf === 'D') daily.set(symbol, c);
          if (tf === '15m' && currency) had[tf] = c.filter((x) => !isChangeover(x.time)); // a jump at the daily changeover is not a break
          if (tf === '15m' || tf === '1h') events = events.concat(recentEvents(had[tf], tf));
        }
        events = events.concat(levelEvents(had['4h'], had['1h'], had['15m']));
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
  /** Sell and buy prices for a list of markets, from what is already streaming. A market with none is left out. */
  latestQuotes(names: string[]): Record<string, { bid: number; ask: number }> {
    const out: Record<string, { bid: number; ask: number }> = {};
    for (const n of names.slice(0, 48)) { try { const q = this.feed.latest?.(n); if (q) out[n] = q; } catch { /* not on this feed */ } }
    return out;
  }
  /** Is this market open now, when does that change, and its next seven days. From the broker's own hours and holidays; null where the connection gives none. */
  async marketHours(symbol: string, now = Date.now() / 1000): Promise<(MarketState & { symbol: string; week: { open: number; shut: number }[]; holidays: MarketHoliday[]; tz: string; /** inside its hours, but no price since this moment: a half day the broker did not list, or a halt */ quiet?: number }) | null> {
    const h = await this.feed.tradingHours?.(symbol); if (!h) return null;
    const s = marketState(h, now); let quiet: number | undefined;
    if (s.open && now - (s.since ?? 0) > QUIET) { const k = await this.closedCandles(symbol, '5m', 2, undefined, true).then((c) => c[c.length - 1], () => undefined); if (k && now - (k.time + 300) > QUIET) quiet = k.time + 300; }
    return { symbol, ...s, tz: h.tz, ...(quiet ? { quiet } : {}), week: openSpells(h, now), holidays: (h.holidays ?? []).filter((x) => x.day * 86400 > now - 10 * 86400 && x.day * 86400 < now + 30 * 86400).sort((a, b) => a.day - b.day) };
  }
  /** The same in one plain sentence, or nothing when it is not known. */
  async hoursInWords(symbol: string): Promise<string> {
    try {
      const m = await this.marketHours(symbol); if (!m) return ''; const t = (x: number) => formatTime(x, this.settings.timezone);
      if (m.quiet) return `${symbol} is inside its usual hours, but there has been no price since ${t(m.quiet)}: treat it as SHUT (a half day, a holiday or a halt). Nothing can be traded on it until prices move again.`;
      return m.open ? `${symbol} is open${m.since ? ` since ${t(m.since)}` : ''}${m.changes ? ` and shuts ${t(m.changes)}` : ''}.` : `${symbol} is SHUT${m.holiday ? ` (${m.holiday})` : ''}${m.changes ? ` and opens again ${t(m.changes)}` : ''}. Nothing can be traded on it until then.`;
    } catch { return ''; }
  }
  async costs(symbol: string): Promise<Costs> {
    const q = await this.feed.quote(symbol), spread = q.ask - q.bid, mid = (q.ask + q.bid) / 2;
    let swap: SwapInfo | null = null, note: string | undefined;
    if (this.feed.swap) { try { swap = await this.feed.swap(symbol); } catch (e) { note = `The overnight charge could not be read: ${(e as Error).message}`; } }
    else note = 'This connection does not publish its overnight charge.';
    return { symbol, bid: q.bid, ask: q.ask, spread, spreadPct: mid > 0 ? +((100 * spread) / mid).toFixed(4) : 0, swap, note: note ?? (swap ? undefined : 'The broker sent no overnight charge for this market.') };
  }
  /** How jumpy a market is now against its own last 300 days. */
  async volatility(symbol: string): Promise<VolView | null> {
    const d = (await this.candles(symbol, 'D', Math.ceil(Date.now() / 1000) + 86400, 330, false, true)).slice(0, -1), a = atrCalc(d, 14);
    return volView(d.map((c, i) => (Number.isFinite(a[i]) && c.close > 0 ? (100 * a[i]) / c.close : NaN)).slice(-300));
  }
  async levels(symbol: string): Promise<KeyLevels> {
    const now = Date.now() / 1000;
    const d = await this.candles(symbol, 'D', Math.ceil(now) + 86400, 40, false, true), w = await this.candles(symbol, 'W', Math.ceil(now) + 7 * 86400, 4, false, true);
    if (d.length < 16) throw new Error('Not enough history');
    this.addToday(d, w, await this.candles(symbol, '1h', Math.ceil(now) + 3600, 30, false, true), now);
    const a = atrCalc(d.slice(0, -1), 14), A = a[a.length - 1], today = d[d.length - 1], prev = d[d.length - 2], price = today.close;
    const rows: KeyLevels['levels'] = [
      { name: "Today's high", price: today.high }, { name: "Today's open", price: today.open }, { name: "Today's low", price: today.low },
      { name: "Yesterday's high", price: prev.high }, { name: "Yesterday's close", price: prev.close }, { name: "Yesterday's low", price: prev.low },
    ];
    if (w.length >= 2) rows.push({ name: "This week's high", price: w[w.length - 1].high }, { name: "This week's low", price: w[w.length - 1].low }, { name: "Last week's high", price: w[w.length - 2].high }, { name: "Last week's low", price: w[w.length - 2].low });
    return { symbol, price, atrDaily: A, rangeToday: today.high - today.low, usedPct: A > 0 ? Math.round(((today.high - today.low) / A) * 100) : 0, levels: rows.map((r) => ({ ...r, away: r.price - price, awayAtr: A > 0 ? (r.price - price) / A : 0 })).sort((x, y) => y.price - x.price) };
  }

  /** A long history, fetched once in six hours and topped up with the newest candles each time. */
  async longHistory(symbol: string, tf: Tf, want: number): Promise<Candle[]> {
    const old = await this.kept(`long|${symbol}|${tf}|${want}`, 6 * 3600, async () => {
      const saved = this.settings.feedMode === 'ctrader' ? this.remembered?.(symbol, tf) ?? [] : []; // already on this server: no need to ask the broker again
      if (saved.length >= want * 0.8) { const fresh = await this.closedCandles(symbol, tf, 200, undefined, true); if (fresh.length && fresh[0].time <= saved[saved.length - 1].time) return mergeCandles(saved.slice(-want), fresh); } // it must join on, or there would be a hole
      return this.deepCandles(symbol, tf, want, undefined, true);
    });
    return mergeCandles(old, await this.closedCandles(symbol, tf, tf === '15m' ? 120 : 60, undefined, true)).slice(-want);
  }
  /** The Analytics page for one market (shared/analytics.ts has the sums). Finished candles only. */
  async analytics(symbol: string): Promise<MarketAnalytics> {
    if (isShareSymbol(symbol)) return { symbol, at: Math.floor(Date.now() / 1000), asOf: 0, note: 'This needs candles through the day, and free share data only has one a day. Pick the same share at your broker, or another market.' };
    return this.kept(`analytics|${symbol}`, 60, async () => {
      const [h1, m15, d, w] = await Promise.all([this.longHistory(symbol, '1h', 8000), this.longHistory(symbol, '15m', 4500), this.closedCandles(symbol, 'D', 420, undefined, true), this.closedCandles(symbol, 'W', 100, undefined, true)]);
      const now = Math.floor(Date.now() / 1000), last = m15[m15.length - 1];
      if (!last || !h1.length || d.length < 40) return { symbol, at: now, asOf: 0, note: 'There is not enough history for this market yet.' };
      const daily = withToday(d, 'D', m15), tz = marketTz(symbol), hours = sameClock(splitDays(h1, daily), tz), quarters = splitDays(m15, daily), gone = elapsedOf(hours, 3600), ranges = atrCalc(daily, 14), shut = now - last.time - 900 > 3900,
        base = { symbol, at: now, asOf: last.time + 900, price: last.close, atr: ranges[ranges.length - (daily.length > d.length && !shut ? 2 : 1)], /* a day that is still running never counts in the average */ ...(shut ? { shut } : {}), days: hours.length - 1, from: hours[0]?.start };
      if (daily.length === d.length || shut) return { ...base, note: 'Not trading right now. How busy today is, how far it might go and the next levels fill in after its first hour of trading. The rest is below.' };
      if (gone < 3600) return { ...base, unusual: unusual(quarters, marketTz(symbol)), note: 'The day has only just begun. The rest fills in after its first hour.' };
      return { ...base, unusual: unusual(quarters, marketTz(symbol)), range: rangeLeft(hours, gone), rangeTo: hours[hours.length - 1].start + gone, levels: levelOdds(hours, daily, w, gone) };
    });
  }
  private hourBook = new Map<string, { at: number; tz: string; byHour: HourBar[] }>(); private hourRun: Promise<void> | null = null;
  /** When each group of markets moves, hour by hour (shared/hours.ts). Reading 24 markets takes a while, so it answers with what is ready and says `more`. Kept half a day. */
  async hourGroups(): Promise<HourGroups> {
    const all = (await this.feed.symbols()).map((s) => ({ name: s.name, section: sectionOf(s.name, s.description) as string })), picks = groupMarkets(all, this.settings.watchlist), now = Date.now() / 1000, id = (s: string) => `${this.settings.feedMode}|${s}`, due = picks.flatMap((g) => g.markets).filter((s) => { const b = this.hourBook.get(id(s)); return !b || now - b.at > 12 * 3600; });
    if (due.length && !this.hourRun) this.hourRun = this.each(due, async (s) => {
      try { const c = (await this.marketProfile(s)).profile?.clock; this.hourBook.set(id(s), { at: Date.now() / 1000, tz: c?.tz ?? 'UTC', byHour: c?.byHour ?? [] }); }
      catch { if (!this.hourBook.has(id(s))) this.hourBook.set(id(s), { at: Date.now() / 1000 - 12 * 3600 + 600, tz: 'UTC', byHour: [] }); } // could not be read: left out, and tried again in ten minutes
    }, 2).finally(() => { this.hourRun = null; });
    return { groups: picks.map((g) => ({ id: g.id, name: g.name, of: g.markets.length, markets: g.markets.flatMap((symbol) => { const b = this.hourBook.get(id(symbol)); return b?.byHour.length ? [{ symbol, tz: b.tz, byHour: b.byHour }] : []; }) })), ...(this.hourRun ? { more: true } : {}) };
  }
  /** The deeper read-out of one market: how big its days are, what follows certain days, and when it moves (shared/profile.ts). */
  async marketProfile(symbol: string): Promise<{ profile: Profile | null; note?: string }> {
    if (isShareSymbol(symbol)) return { profile: null };
    return this.kept(`profile|${symbol}`, 1800, async () => {
      const [d, h1] = await Promise.all([this.longHistory(symbol, 'D', 2000), this.longHistory(symbol, '1h', 8000)]), p = profile(d, h1, marketTz(symbol));
      return p ? { profile: p } : { profile: null, note: 'This market has fewer than 100 days of history, which is too little for the deeper figures.' };
    });
  }
  /** Finished candles this server already keeps (server/candlestore.ts). Set at start-up; without it everything is asked of the broker. */
  remembered: ((symbol: string, tf: Tf) => Candle[]) | null = null;
  /** The history database (server/deephistory.ts). Set at start-up; without it a shorter stretch is asked of the feed. */
  deep: { state(symbol: string): { at: number; audit?: Audit } | undefined; years(symbol: string): number[]; year(symbol: string, y: number): Candle[]; daily(symbol: string): Candle[]; want(symbol: string): void; status: HistoryStatus } | null = null;
  /** Releases the kept calendar has seen since the built-in list was made. Set at start-up. */
  pastCalendar: () => { title: string; currency: string; time: number }[] = () => [];
  private books = new Map<string, { at: number; book: Promise<Book | null> }>();
  /** One market's whole history, ready to count. Big, so only the last few are held. */
  private bookFor(symbol: string, /** judge the history on the days from here on, for a count that uses nothing older */ since?: number): Promise<Book | null> {
    const kept = this.settings.feedMode !== 'mock' && this.deep ? this.deep.state(symbol) : undefined, k = `${this.settings.feedMode}|${symbol}|${kept?.at ?? 0}${since !== undefined && kept?.audit && !kept.audit.ok ? '|late' : ''}`, hit = this.books.get(k), now = Date.now() / 1000;
    if (hit && now - hit.at < 600) return hit.book;
    const build = async (): Promise<Book | null> => {
      const info = (await this.feed.symbols()).find((s) => s.name === symbol), parts: Candle[][] = []; let daily: Candle[] = [], bad: number[] = [];
      if (this.deep && this.settings.feedMode !== 'mock') {
        if (!kept?.audit) { this.deep.want(symbol); return null; } if (!kept.audit.ok && !(since !== undefined && goodSince(kept.audit, since))) return null; bad = kept.audit.bad; daily = this.deep.daily(symbol);
        for (const y of this.deep.years(symbol)) { parts.push(this.deep.year(symbol, y)); await new Promise((r) => setTimeout(r, 0)); }
        const end = parts.length ? parts[parts.length - 1].slice(-1)[0]?.time ?? 0 : 0, fresh = await this.closedCandles(symbol, '15m', Math.min(1000, Math.max(20, Math.ceil((now - end) / 900) + 5)), undefined, true).catch(() => []);
        if (fresh.length && fresh[0].time <= end) { parts.push(fresh); daily = mergeCandles(daily, await this.closedCandles(symbol, 'D', 10, undefined, true).catch(() => [])); } // it must join on, or there would be a hole
      } else { parts.push(await this.deepCandles(symbol, '15m', 20000, undefined, true)); daily = await this.closedCandles(symbol, 'D', 1000, undefined, true); }
      return bookOf(symbol, info?.description ?? '', tapeOf(parts), daily, bad);
    };
    const book = build(); this.books.delete(k); this.books.set(k, { at: now, book }); while (this.books.size > 6) this.books.delete(this.books.keys().next().value!);
    book.then((b) => { if (!b) this.books.delete(k); }, () => this.books.delete(k)); return book;
  }
  /** The other markets a question can start from: the ones with a history that passed its checks. */
  private leadsFor(symbol: string, listed: string[]): string[] { return LEADS.filter((s) => s !== symbol && listed.includes(s) && (this.settings.feedMode === 'mock' || !this.deep || this.deep.state(s)?.audit?.ok)); }
  /** "What happened after": every past time something happened on a market, and where price went next (shared/happened.ts). */
  async happened(symbol: string, ask?: Ask): Promise<HappenedPage> {
    const listed = (await this.feed.symbols()).map((s) => s.name), base = { symbol, at: Math.floor(Date.now() / 1000), tz: this.settings.timezone, status: this.deep && this.settings.feedMode !== 'mock' ? this.deep.status : undefined };
    if (isShareSymbol(symbol)) return { ...base, note: 'This needs candles through the day, and free share data only has one a day. Pick the same share at your broker, or another market.' };
    if (!listed.includes(symbol)) return { ...base, note: 'This market is not on your account.' };
    const audit = base.status ? this.deep!.state(symbol)?.audit : undefined, b = await this.bookFor(symbol);
    if (!b) return { ...base, audit, wait: !audit, note: audit ? 'This market\u2019s history did not pass its checks, so nothing is counted from it.' : 'This market\u2019s history is being collected now, going back to 2015. It moves to the front of the queue and takes a few minutes.' };
    if (b.days.filter((d) => d.whole).length < 40) return { ...base, audit, note: 'There is not enough history for this market yet.' };
    const leads = this.leadsFor(symbol, listed), cal = this.pastCalendar(), news = RELEASES.map((r) => ({ id: r.id, name: r.name, tz: r.tz, times: releaseTimes(r.id, cal, base.at) })), one = (k?: string) => news.find((n) => n.id === k);
    const now = await this.kept(`justnow|${symbol}`, 300, async () => justNow(b, [], news, base.at)), kinds = kindsFor(b).filter((k) => k !== 'other' || leads.length), q = ask && kinds.includes(ask.kind) ? ask : now[0] ?? { kind: b.gaps ? 'gap' as const : 'day' as const, dir: 'down' as const, size: b.gaps ? 0.25 : 1 };
    if (q.kind === 'other' && !leads.includes(q.what ?? '')) q.what = leads[0]; if (q.kind === 'news' && !one(q.what)) q.what = news[0].id;
    const lead = q.kind === 'other' ? await this.bookFor(q.what!) : undefined; if (lead === null) return { ...base, audit, wait: true, note: `${q.what}\u2019s history is being collected first.` };
    const found = await this.kept(`happened|${symbol}|${JSON.stringify(q)}|${b.x.t[b.x.t.length - 1]}`, 600, async () => countAfter(b, q, lead, one(q.what)));
    return { ...base, audit, kinds, leads, now, words: askWords(q, symbol, one(q.what)?.name), result: found };
  }
  /** What Wall Street did while an Asian share market was shut, and how such nights have gone before (shared/handover.ts). */
  async handover(symbol: string): Promise<Handover> {
    const base: Handover = { symbol, at: Math.floor(Date.now() / 1000), usName: LEAD }, e = exchangeFor(symbol), hours = cashHours(symbol); if (!HANDOVER.includes(symbol) || !e || !hours) return { ...base, note: `The overnight handover covers ${HANDOVER.join(', ')}.` };
    const listed = (await this.feed.symbols()).map((s) => s.name), gone = [symbol, LEAD].find((x) => !listed.includes(x)); if (gone) return { ...base, note: `Your broker has no market called ${gone}, which this needs.` };
    return this.kept(`handover|${symbol}`, 55, async () => {
      const now = Date.now() / 1000, recent = (s: string) => this.candles(s, '15m', Math.floor(now) + 60, 900, false, true).then((c) => bookOf(s, '', tapeOf([c]), [])), [a, b] = await Promise.all([recent(symbol), recent(LEAD)]);
      const closeAt = (open: number) => { const d = localDate(e.tz, open), [h, m] = hours.close(open).split(':').map(Number); return zonedToUnix(e.tz, d.y, d.m, d.d, h, m); }, live = handoverNow(a, b, e, now, closeAt); if (live.note) return live;
      const past = await this.kept(`nights|${this.settings.feedMode}|${symbol}`, 12 * 3600, async () => { const from = now - 5 * 365.25 * 86400, [x, y] = [await this.bookFor(symbol, from), await this.bookFor(LEAD, from)]; if (!x || !y) throw new Error('wait'); return pastOf(x, y, from); }).catch((err) => { if ((err as Error).message === 'wait') return undefined; throw err; });
      return past ? { ...live, ...past } : { ...live, wait: past === undefined, note: past === null ? 'There are not enough past nights to count yet.' : 'The count of past nights fills in once this market\u2019s history has been collected.' };
    });
  }
  private lastOpen: BeforeOpen | null = null;
  /** The plans written down so far, newest last. Once written, a day's plan is never changed. */
  openPlans: OpenPlan[] = load<OpenPlan[]>('openplans', []);
  /** What each US sector did overnight against the ASX sector that goes with it (shared/beforeopen.ts). Yahoo's daily prices, so it follows that switch. */
  async beforeOpen(): Promise<BeforeOpen> {
    const d = await this.readOpen(); if (!d.plan) return d; const kept = this.openPlans.find((p) => p.day === d.day), due = sydneyAt(d.day!, this.settings.openPlanTime || PLAN_TIME);
    return { ...d, plan: kept ? { ...kept, draft: false } : { ...d.plan, draft: true, due } };
  }
  /** Writes today's plan down. Undefined when there is nothing to go on yet: it is tried again a minute later. */
  async writePlan(day: string): Promise<OpenPlan | undefined> {
    const was = this.openPlans.find((p) => p.day === day); if (was) return was; const d = await this.readOpen(); if (d.day !== day || !d.plan || !d.usDay || d.early) return undefined;
    const { draft: _, due: __, ...p } = d.plan, plan: OpenPlan = { ...p, at: Math.floor(Date.now() / 1000) }; this.openPlans = [...this.openPlans, plan].slice(-250); save('openplans', this.openPlans); return plan;
  }
  private async readOpen(): Promise<BeforeOpen> {
    const now = Math.floor(Date.now() / 1000), base: BeforeOpen = { at: now, rows: [], backdrop: [], problems: [] }; if (this.settings.companyYahoo !== true) return { ...base, note: YAHOO_OFF };
    const job = this.kept('beforeopen', 240, async (): Promise<BeforeOpen> => {
      const syd = exchangeFor('AUS200')!, { day, last } = sydneyDays(now, (d) => tradesOn(syd, d)), names = new Set((await this.feed.symbols().catch(() => [])).map((s) => s.name)), problems: string[] = [];
      const get = async (t: string) => { try { return await this.shares.daily(t); } catch { problems.push(t.replace('.AX', '')); return []; } };
      const rows = await Promise.all(SECTORS.map(async (l) => {
        const [us, ...sh] = await Promise.all([get(l.us), ...l.shares.map(get)]), u = daysOf(us, 'us', now), s = sh.map((c) => daysOf(c, 'asx', now)), live = u.running && u.running.day >= last && u.running.day < day ? [...u.done, u.running] : u.done;
        return { l, sh, s, early: live !== u.done, usDay: overnight(live, last, day)?.day, row: { ...leadRow(l, live, s, last, day), strong: strongest(l, s.map((x) => x.done)).map((x) => { const own = x.ticker.replace('.AX', '.AU'); return { symbol: names.has(own) ? own : `$${x.ticker}`, month: x.month }; }) } };
      }));
      if (problems.length > 30) throw new Error('The share-price source is not answering. It will try again.');
      const close = lastSessions(syd, now, (open) => { const d = localDate(syd.tz, open); return zonedToUnix(syd.tz, d.y, d.m, d.d, 16, 0); }).find((x) => x.close <= now)?.close, backdrop: BeforeOpen['backdrop'] = [];
      if (close) await Promise.all(BACKDROP.map(async (b) => { const symbol = b.symbols.find((x) => names.has(x)); if (!symbol) return; try { const c = await this.candles(symbol, '15m', now + 60, 700, false, true), was = c.filter((x) => x.time + 900 <= close).pop(), end = c[c.length - 1]; if (was && end && close - was.time < 6 * 3600) backdrop.push({ name: b.name, symbol, pct: (end.close / was.close - 1) * 100 }); } catch { /* left out */ } }));
      backdrop.sort((a, b) => BACKDROP.findIndex((x) => x.name === a.name) - BACKDROP.findIndex((x) => x.name === b.name));
      const [y, m, d] = day.split('-').map(Number), opens = zonedToUnix(syd.tz, y, m, d, 10, 0), any = rows.find((r) => r.usDay), sorted = rows.map((r) => r.row).sort(byMove);
      const items: OpenPlan['items'] = planRows(sorted).flatMap((x) => { const q = rows.find((r) => r.row === x)!, way = x.move! > 0 ? 'up' as const : 'down' as const, shares = strongest(q.l, q.s.map((z) => z.done), 5, way === 'down').flatMap((z) => { const c = q.sh[q.l.shares.indexOf(z.ticker)].filter((k) => sydneyDay(k.time) < day), own = z.ticker.replace('.AX', '.AU'), one = planShare(names.has(own) ? own : `$${z.ticker}`, c, way); return one ? [one] : []; }).slice(0, 2); return shares.length ? [{ id: x.id, name: x.name, way, move: x.move!, carries: !!x.side?.carries, shares }] : []; });
      const out: BeforeOpen = { at: now, day, opens, state: now >= opens ? 'trading' : 'waiting', usDay: any?.usDay, early: rows.some((r) => r.early), more: usToCome(now, opens, (d) => tradesOn(exchangeFor('US500')!, d)), rows: sorted, backdrop, problems, ...(any ? {} : { note: 'Wall Street has not traded since Sydney last closed, so there is nothing to carry over yet.' }) };
      return (this.lastOpen = any ? { ...out, plan: { day, at: now, words: openWords(out), items, draft: true } } : out);
    });
    const old = this.lastOpen; if (old && now - old.at < 3600 && old.day === sydneyDays(now, (d) => tradesOn(exchangeFor('AUS200')!, d)).day) { const quick = await Promise.race([job, new Promise<null>((r) => setTimeout(() => r(null), 1500))]).catch(() => null); job.catch(() => undefined); return quick ?? old; } // about 80 prices are read, so the last answer is shown while a new one is made
    return job;
  }
  /** Every past visit to support and resistance on one market (shared/historysays.ts). Heavy, so it is kept for an hour. */
  private historyStudy(symbol: string, frame: Frame): Promise<Study | null> {
    return this.kept(`history|${symbol}|${frame}`, 3600, async () => {
      const day = frame === 'daily', [W, D, h4, h1] = await Promise.all([this.longHistory(symbol, 'W', 1000), day ? this.longHistory(symbol, 'D', 3000) : this.longHistory(symbol, 'D', 760), day ? [] : this.longHistory(symbol, '4h', 2200), day ? [] : this.longHistory(symbol, '1h', 7000)]);
      return study(frame, { W, D, h4, h1 }, () => new Promise((r) => setTimeout(r, 0)));
    });
  }
  /** Where price is now against the chart's own lines: the same rule and the same stretch of candles as the lines you see. */
  private async standing(symbol: string, frame: Frame) {
    const day = frame === 'daily', [W, D, h4, h1, m] = await Promise.all([this.closedCandles(symbol, 'W', 208, undefined, true), this.closedCandles(symbol, 'D', 400, undefined, true), day ? [] : this.closedCandles(symbol, '4h', 200, undefined, true), day ? [] : this.closedCandles(symbol, '1h', 300, undefined, true), isShareSymbol(symbol) ? [] : this.candles(symbol, '1m', Math.ceil(Date.now() / 1000) + 60, 2, false, true)]);
    const price = m[m.length - 1]?.close ?? D[D.length - 1]?.close, r = atrCalc(D, 14);
    return { price, bars: day ? D : h1, unit: r[r.length - 1], trend: dayTrends(D).pop() ?? 'flat' as const, lines: price === undefined ? [] : levelsFor(day ? 86400 : 3600, price, { W, D, h4, h1 }) };
  }
  /** "What history says" about the market and timeframe on the screen: up to five facts, each with its count and what is usual. Finished candles only. */
  async historySays(symbol: string, tf: Tf, /** a screen: answer with what is ready, and say `more` when the rest is still coming */ early = false): Promise<HistorySays> {
    const frame: Frame = TF_SECONDS[tf] >= 86400 || isShareSymbol(symbol) ? 'daily' : 'intraday', now = Math.floor(Date.now() / 1000), tz = this.settings.timezone, digits = (await this.feed.symbols()).find((s) => s.name === symbol)?.digits ?? 2;
    const whole = this.kept(`says|${symbol}|${tf}`, 60, async () => {
      const [s, at] = await Promise.all([this.historyStudy(symbol, frame), this.standing(symbol, frame)]);
      return this.historyFacts(symbol, tf, frame, s, at, now, tz, digits, await Promise.all([this.outlook(symbol, tf).catch(() => null), frame === 'intraday' ? this.analytics(symbol).catch(() => null) : null, frame === 'daily' ? this.seasonsFor(symbol).catch(() => null) : null]));
    });
    if (!early) return whole;
    const lines = Promise.all([this.historyStudy(symbol, frame), this.standing(symbol, frame)]).then(async ([s, at]) => { await new Promise((r) => setTimeout(r, 1500)); const h = this.historyFacts(symbol, tf, frame, s, at, now, tz, digits, [null, null, null]); return h.note ? h : { ...h, more: true }; });
    return Promise.race([whole, lines]).finally(() => { whole.catch(() => undefined); lines.catch(() => undefined); });
  }
  private historyFacts(symbol: string, tf: Tf, frame: Frame, s: Study | null, at: Awaited<ReturnType<App['standing']>>, now: number, tz: string, digits: number, [look, day, year]: [Outlook | null, MarketAnalytics | null, Awaited<ReturnType<App['seasonsFor']>> | null]): HistorySays {
      if (!s || !(at.unit > 0) || at.price === undefined) return { symbol, tf, at: now, facts: [], note: 'There is not enough history for this market yet.' };
      const facts = at.lines.map((l) => ({ l, d: Math.abs(l.price - at.price!) })).sort((a, b) => a.d - b.d).filter((x, i, all) => all.findIndex((y) => (y.l.price <= at.price!) === (x.l.price <= at.price!)) === i).map(({ l }) => levelFact(s, l, at.price!, at.unit, at.bars, digits, tz));
      if (look) facts.push(momentsFact(look)); if (day?.range) facts.push(...rangeFact(day.range, digits)); if (year) facts.push(...monthFact(year, now, tz));
      return { symbol, tf, at: now, price: at.price, frame, since: s.since, facts };
  }
  /** What is at risk across every open trade, with the last 60 days of each market to see which ones move together. */
  async openRisk(): Promise<{ risk: OpenRisk; bad: BadDay | null; balance?: number; currency?: string }> {
    const t = await this.trades(), { daily, prices } = await this.riskHistory(t), atrs = Object.fromEntries(Object.entries(daily).map(([s, c]) => [s, c.length > 20 ? atrOf(c, 14) : undefined]));
    return { risk: openRisk(t.positions, prices, daily, t.balance), bad: badDay(t.positions, prices, daily, atrs, t.balance), balance: t.balance, currency: t.currency };
  }
  /** What a trade of this shape has done before at this hour, what it costs, and what it does to the account. Nothing is sent anywhere. */
  async before(x: { symbol: string; side: 'buy' | 'sell'; entry: number; stop: number; target: number; size?: number; hold?: 'day' | 'week' }): Promise<BeforeTrade> {
    const gap = Math.abs(x.entry - x.stop), aim = Math.abs(x.target - x.entry); if (![x.entry, x.stop, x.target].every((n) => Number.isFinite(n) && n > 0) || !gap || !aim) throw new Error('Needs an entry, a stop and a target');
    let spread = await (this.feed.peek ? this.feed.peek(x.symbol) : this.feed.quote(x.symbol)).then((q): number | undefined => q.ask - q.bid).catch(() => undefined), trip: TripOdds | null = null, note: string | undefined, atrNow: number | undefined, shut = false;
    if (isShareSymbol(x.symbol)) note = 'Free share data has one candle a day, which cannot say what is reached first.';
    else {
      const k = await this.kept(`before|${x.symbol}`, 120, async () => { const [h1, d] = await Promise.all([this.longHistory(x.symbol, '1h', 8000), this.closedCandles(x.symbol, 'D', 420, undefined, true)]), daily = withToday(d, 'D', h1), end = daily[daily.length - 1], shut = daily.length === d.length || Date.now() / 1000 - h1[h1.length - 1].time - 3600 > 3900;
        return { days: d.length > 40 ? sameClock(splitDays(h1, shut ? [...daily, { ...end, time: end.time + 86400 }] : daily), marketTz(x.symbol)) : [], shut }; }); // shut: the trade would begin on the next day, so the last one is a finished day like the others
      shut = k.shut; if (shut) spread = undefined; // the last price left on a shut market can have a far wider spread than you would pay

      if (k.days.length > 1) { atrNow = k.days[k.days.length - 1].atr; trip = tripOdds(k.days, Math.max(3600, elapsedOf(k.days, 3600)), x.side, gap, aim, spread, x.hold, 250, k.shut); }
      if (!trip) note = 'There is not enough history for this market yet.';
    }
    const spot = isShareSymbol(x.symbol) ? null : await Promise.all([this.historyStudy(x.symbol, 'intraday'), this.standing(x.symbol, 'intraday'), this.feed.symbols()]).then(([s, at, all]) => s && spotOdds(s, at.lines, at.trend, at.unit, { side: x.side, entry: x.entry, stop: gap, target: aim }, all.find((q) => q.name === x.symbol)?.digits ?? 2, this.settings.timezone, at)).catch(() => null);
    let what: WhatIf | undefined;
    if (x.size && x.size > 0) { const t = await this.trades(), h = await this.riskHistory(t, x.symbol), rate = (await this.feed.moneyRate(x.symbol).catch(() => null))?.rate; what = whatIf(t.positions, { symbol: x.symbol, side: x.side, size: x.size, entry: x.entry, stop: x.stop, rate }, h.prices, h.daily, t.balance); }
    return { trip, ...(spot ? { spot } : {}), what, spread, atr: atrNow, note, ...(shut ? { shut } : {}) };
  }
  /** Prices and the last year of days for every market with an open trade (and one more). */
  private async riskHistory(t: BotTrades, extra?: string) {
    const symbols = [...new Set([...(extra ? [extra] : []), ...t.positions.filter((p) => p.kind === 'position').map((p) => p.symbol)])].slice(0, 30), daily: Record<string, Candle[]> = {}, prices: Record<string, number> = {};
    await this.each(symbols, async (s) => { try { daily[s] = await this.kept(`risk|${s}`, 3600, () => this.closedCandles(s, 'D', 270, undefined, true)); } catch { /* treated as moving with the rest */ } try { const c = await this.candles(s, '1m', Math.ceil(Date.now() / 1000) + 60, 2, false, true); if (c.length) prices[s] = c[c.length - 1].close; } catch { /* its value is left out */ } });
    return { daily, prices };
  }
  /** Best and worst price of a finished trade, from 1-minute candles (15-minute for one that ran longer than a day and a half). */
  async tradeExcursion(e: JournalEntry): Promise<{ best: number; worst: number } | null> {
    const a = e.auto!, to = Math.max(...Object.values(a.exits).map((x) => x.time || 0)), tf: Tf = to - e.time > 36 * 3600 ? '15m' : '1m', step = TF_SECONDS[tf], need = Math.ceil((to - e.time) / step) + 5;
    if (need > 3000) return null;
    let c = await this.candles(e.symbol, tf, to + step, Math.min(1000, need));
    for (let i = 0; i < 3 && c.length && c[0].time > e.time + step; i++) { const older = await this.candles(e.symbol, tf, c[0].time, 1000); if (!older.length || older[0].time >= c[0].time) break; c = mergeCandles(older, c); }
    return c.length && c[0].time <= e.time + 2 * step ? excursion(c, step, { side: e.side as 'long' | 'short', entry: a.entry, stop: a.stop!, from: e.time, to, exit: a.exit! }) : null;
  }

  /** When this market moves: by hour, by weekday, and what the first hour after its own open tends to lead to. */
  async timeStats(symbol: string): Promise<TimeStats | null> {
    const [h1, d, m15] = await Promise.all([this.longHistory(symbol, '1h', 3000), this.closedCandles(symbol, 'D', 400, undefined, true), this.longHistory(symbol, '15m', 9000)]);
    return timeStats(h1, d, this.settings.timezone, symbol, m15);
  }

  /** A long run of closed candles, fetched in pages (the broker gives at most 1000 at a time). */
  async deepCandles(symbol: string, tf: Tf, want: number, asOf?: number, urgent = false): Promise<Candle[]> {
    let all = await this.closedCandles(symbol, tf, 1000, asOf, urgent);
    for (let page = 0; page < 8 && all.length && all.length < want; page++) {
      const older = await this.candles(symbol, tf, all[0].time, 1000, false, urgent);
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
    if (!asOf && (tf === '15m' || tf === '1h' || tf === '4h')) return outlook(await this.longHistory(symbol, tf, 1500), tf);
    return outlook(await this.closedCandles(symbol, tf, tf === 'D' || tf === 'W' ? 400 : 1500, asOf, !asOf), tf);
  }

  async measure(symbol: string, tf: Tf, asOf?: number): Promise<Analysis> {
    return analyse(await this.closedCandles(symbol, tf, 300, asOf), tf, this.settings.engine);
  }

  /** Adds, changes or takes away single alerts. A screen sends only what its owner touched, so it can never undo an alert that has just gone off or drop one it has not heard of yet. */
  changeAlerts(put: unknown, drop: unknown): Alert[] {
    const gone = new Set(Array.isArray(drop) ? drop.map(String) : []), next = this.alerts.filter((a) => !gone.has(a.id));
    for (const x of Array.isArray(put) ? put : []) {
      if (!x || typeof x.id !== 'string' || typeof x.symbol !== 'string' || !['price', 'drawing', 'indicator', 'move'].includes(x.kind)) continue;
      if (x.kind === 'price' && !(Number(x.price) > 0)) continue;
      const i = next.findIndex((a) => a.id === x.id); if (i < 0) next.push(x as Alert); else next[i] = x as Alert;
    }
    this.setState('alerts', next); return this.alerts;
  }
  setState(key: string, value: unknown, from?: unknown) {
    // refuse anything of the wrong shape, so a bad save can never wipe what is in memory
    const isObj = !!value && typeof value === 'object' && !Array.isArray(value);
    if ((key === 'drawings' || key === 'alerts' || key === 'playbook' || key === 'aiNotes') ? !Array.isArray(value) : !isObj) throw new Error(`bad value for ${key}`);
    if (key === 'settings') {
      const next = merge(DEFAULT_SETTINGS, value) as Settings;
      next.listName = cleanListName(next.listName) || 'Favourites'; next.otherLists = cleanLists(next.otherLists); next.listGroups = cleanGroups(next.listGroups);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(next.push.digestTime)) next.push.digestTime = '08:00';
      next.push.backupUrl = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/|^https:\/\/hooks\.slack\.com\/services\//.test(String(next.push.backupUrl || '').trim()) ? String(next.push.backupUrl).trim().slice(0, 300) : '';
      next.feedMode = this.settings.feedMode; // feed mode only changes through useFeed()
      this.settings = next;
      save('settings', next);
    } else if (key === 'workspace') { this.workspace = merge(DEFAULT_WORKSPACE, value) as Workspace; oneLevels(this.workspace); save('workspace', this.workspace); }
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

export const isTf = isAnyTf;

export interface ScanRow { symbol: string; trends: Record<Tf, Trend>; agree: number; agreeDirection: Trend; events: ScanEvent[]; todayMoveAtr: number | null }
export interface ScanData { at: number; rows: ScanRow[]; corr: { symbols: string[]; matrix: (number | null)[][] }; problems: string[] }
export interface KeyLevels { symbol: string; price: number; atrDaily: number; rangeToday: number; usedPct: number; levels: { name: string; price: number; away?: number; awayAtr?: number }[] }

/** The account half of the Analytics page. Your own trades and the paper record are never mixed. */
export async function accountAnalytics(app: App, journal: JournalEntry[], paper: PaperTrade[]): Promise<AccountAnalytics> {
  const set = (dots: TradeDot[], rs: { r: number; at: number }[], closed: number): TradeSet => ({ dots: dots.slice(-400), handling: handling(dots), edge: edge(rs), closed });
  const done = journal.filter((e) => ['win', 'loss', 'even'].includes(e.result)).sort((x, y) => x.time - y.time), shut = paper.filter((t) => t.status !== 'open' && t.r !== undefined).sort((x, y) => (x.closedAt ?? 0) - (y.closedAt ?? 0));
  const paperDots = shut.filter((t) => t.best !== undefined && t.worst !== undefined).map((t) => ({ id: t.id, symbol: t.symbol, side: t.direction, time: t.at, r: t.r!, best: t.best!, worst: t.worst! }));
  const out: AccountAnalytics = { at: Math.floor(Date.now() / 1000), mine: set(dotsOf(done), done.filter((e) => e.r !== null).map((e) => ({ r: e.r!, at: e.time })), done.length), paper: set(paperDots, shut.map((t) => ({ r: t.r!, at: t.closedAt ?? t.at })), shut.length) };
  try { return { ...out, ...(await app.openRisk()) }; } catch (e) { return { ...out, riskError: (e as Error).message }; }
}
