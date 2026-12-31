// OANDA connection (v20 REST API). It reads markets, candles, live prices, the balance and open trades.
// Orders are OFF unless the owner turns the Trading switch on in Settings; then it may place an order, and change or
// close ONLY trades Boobook placed itself (tagged "Boobook"). `oandaAllowed` below is the complete list of requests
// this file may ever send. Anything else is blocked before it leaves the computer.
//
// Written from OANDA's own documentation (developer.oanda.com/rest-live-v20): development guide, authentication,
// pricing, account, order and trade endpoints and the instrument, pricing, account, order and transaction definitions.
// The access token is read from the private keys file each time it connects. It is never logged or sent to the browser.
import { EventEmitter } from 'node:events';
import { conversionLegs, rateOf, type MoneyRate, type Pair } from '../../shared/money';
import fs from 'node:fs';
import { NOT_OURS, OWN_LABEL, OrderUnknown, isOwn, type AmendChange, type OrderPlan, type VolumeRules } from '../../shared/orders';
import type { BotPosition, BotTrades, Candle, Depth, FeedStatus, SymbolInfo, Tf } from '../../shared/types';
import { TF_SECONDS, barEnd } from '../../shared/timeframes';
import { RateLimiter, type Urgency } from './allowlist';
import type { Feed } from './types';

export const OANDA_HOSTS = {
  practice: { rest: 'https://api-fxpractice.oanda.com', stream: 'https://stream-fxpractice.oanda.com' },
  live: { rest: 'https://api-fxtrade.oanda.com', stream: 'https://stream-fxtrade.oanda.com' },
} as const;

/** OANDA's name for each Boobook timeframe (CandlestickGranularity in their docs). */
export const GRANULARITY: Record<Tf, string> = { '1m': 'M1', '5m': 'M5', '15m': 'M15', '30m': 'M30', '1h': 'H1', '2h': 'H2', '4h': 'H4', D: 'D', W: 'W', M: 'M' };

/** The ONLY requests this feed may send while Trading is off. All are GET (reading). */
const ALLOWED: RegExp[] = [
  /^\/v3\/accounts\/[0-9-]+$/, // account details: balance, open trades, waiting orders
  /^\/v3\/accounts\/[0-9-]+\/instruments$/, // the market list
  /^\/v3\/accounts\/[0-9-]+\/trades$/, // finished trades, for the journal
  /^\/v3\/accounts\/[0-9-]+\/pricing$/, // current prices
  /^\/v3\/accounts\/[0-9-]+\/pricing\/stream$/, // live price stream
  /^\/v3\/accounts\/[0-9-]+\/instruments\/[A-Za-z0-9_]+\/candles$/, // candle history
];
/** The five order requests, allowed ONLY while the Trading switch is on. Account changes and money movements are never on any list. */
const ORDER_ALLOWED: [string, RegExp][] = [
  ['POST', /^\/v3\/accounts\/[0-9-]+\/orders$/], // place an order
  ['PUT', /^\/v3\/accounts\/[0-9-]+\/orders\/\d+$/], // replace a waiting order (new stop and target)
  ['PUT', /^\/v3\/accounts\/[0-9-]+\/orders\/\d+\/cancel$/], // cancel a waiting order
  ['PUT', /^\/v3\/accounts\/[0-9-]+\/trades\/\d+\/orders$/], // change an open trade's stop and target
  ['PUT', /^\/v3\/accounts\/[0-9-]+\/trades\/\d+\/close$/], // close an open trade
];
export function oandaAllowed(method: string, path: string, trading = false): boolean {
  if (method === 'GET') return ALLOWED.some((r) => r.test(path));
  return trading && ORDER_ALLOWED.some(([m, r]) => m === method && r.test(path));
}
export class BlockedRequestError extends Error {
  constructor(method: string, path: string) { super(`Blocked: ${method} ${path.replace(/\/accounts\/[0-9-]+/, '/accounts/…')} is not on the OANDA allow-list`); this.name = 'BlockedRequestError'; }
}

export interface OandaCreds { token: string; account: string; env: 'practice' | 'live' }
/** Reads the OANDA details from the private keys file. Never writes. */
export function readOandaCreds(file: string): OandaCreds {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new Error('KEY_FILE_NOT_READABLE'); }
  const kv: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) kv[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  if (!kv.OANDA_ACCESS_TOKEN || !kv.OANDA_ACCOUNT_ID) throw new Error('KEY_FILE_INCOMPLETE');
  return { token: kv.OANDA_ACCESS_TOKEN, account: kv.OANDA_ACCOUNT_ID, env: kv.OANDA_ENV === 'live' ? 'live' : 'practice' };
}

/** Boobook's usual market names and what OANDA calls the same market (used only when the account really has it). */
const ALIASES: Record<string, string> = {
  AUS200: 'AU200_AUD', US500: 'SPX500_USD', JPN225: 'JP225_USD', HK50: 'HK33_HKD', NAS100: 'NAS100_USD', US30: 'US30_USD',
  GER40: 'DE30_EUR', UK100: 'UK100_GBP', XAUUSD: 'XAU_USD', XAGUSD: 'XAG_USD',
};

interface Instrument { name: string; type?: string; displayName?: string; displayPrecision?: number; tradeUnitsPrecision?: number; minimumTradeSize?: string; maximumOrderUnits?: string }
interface PriceMsg { type?: string; instrument?: string; time?: string; tradeable?: boolean; bids?: { price: string; liquidity?: number }[]; asks?: { price: string; liquidity?: number }[]; closeoutBid?: string; closeoutAsk?: string }
export type FetchLike = (url: string, init?: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<any>; body?: any }>;

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export class OandaFeed extends EventEmitter implements Feed {
  mode = 'oanda' as const;
  trading = false;
  manageOthers = false;
  private state: FeedStatus['state'] = 'stopped';
  private detail = '';
  private creds: OandaCreds | null = null;
  private stopped = true;
  private instruments = new Map<string, Instrument>();
  private subs = new Map<string, number>(); // "symbol|tf" -> how many watchers
  private cur = new Map<string, Candle>(); // "symbol|tf" -> the candle that is still forming
  private refreshing = new Map<string, number>(); // "symbol|tf" -> when it was last re-read (ms)
  private last = new Map<string, { bid: number; ask: number; at: number; tradeable: boolean; msg: PriceMsg }>(); // by OANDA instrument
  private lastTick = 0;
  private lastBeat = 0;
  private streamAbort: AbortController | null = null;
  private streamFor = '';
  private restartTimer: NodeJS.Timeout | null = null;
  private watchdog: NodeJS.Timeout | null = null;
  private backoff = 1000;
  private wasLive = false;
  private histLimit = new RateLimiter(2); // candle history: at most 2 a second
  private otherLimit = new RateLimiter(10); // everything else: at most 10 a second

  constructor(private keysFile: string, private fetchImpl: FetchLike = (globalThis as any).fetch, private now: () => number = Date.now) { super(); }

  // ---- connection
  private setState(s: FeedStatus['state'], detail = '') {
    if (this.state === s && this.detail === detail) return;
    this.state = s; this.detail = detail; this.emit('status');
  }
  status(): FeedStatus {
    let known = 0, open = 0;
    for (const ins of this.watched()) { const p = this.last.get(ins); if (!p) continue; known++; if (p.tradeable) open++; }
    return { mode: 'oanda', state: this.state, detail: this.detail, lastTickAt: this.lastTick, marketOpen: known === 0 || open > 0, stale: false };
  }

  async start(): Promise<void> {
    this.stopped = false;
    try { this.creds = readOandaCreds(this.keysFile); }
    catch { this.setState('login-expired', 'No OANDA details yet. Add your access token and account number in Settings, Connections'); return; }
    this.setState('connecting');
    await this.connect();
    this.watchdog = setInterval(() => this.tend(), 5000);
    (this.watchdog as any).unref?.();
  }
  private async connect() {
    try {
      await this.loadInstruments();
      this.setState('live');
      this.backoff = 1000;
      this.restartStream();
    } catch (e) {
      if (this.stopped || this.state === 'login-expired') return;
      this.setState('reconnecting', (e as Error).message);
    }
  }
  stop(): void {
    this.stopped = true;
    if (this.watchdog) clearInterval(this.watchdog);
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.watchdog = null; this.restartTimer = null;
    this.streamAbort?.abort(); this.streamAbort = null; this.streamFor = '';
    this.setState('stopped');
  }
  /** Every 5 seconds: reconnect if needed, restart a silent stream, and re-read the forming candles now and then. */
  private tend() {
    if (this.stopped || this.state === 'login-expired') return;
    const t = this.now();
    if (this.state === 'connecting' || (this.state === 'reconnecting' && !this.instruments.size)) { void this.connect(); return; }
    if (this.streamFor && t - this.lastBeat > 15000) { this.setState('reconnecting', 'The price stream went quiet'); this.streamAbort?.abort(); return; } // OANDA sends a heartbeat every 5 seconds
    for (const key of this.subs.keys()) if (t - (this.refreshing.get(key) || 0) > 60000) void this.refresh(key);
  }

  /** One gate for every request. Nothing that is not on the allow-list gets past the first line. */
  private async request(host: 'rest' | 'stream', path: string, query: Record<string, string> = {}, signal?: AbortSignal, method: 'GET' | 'POST' | 'PUT' = 'GET', body?: unknown) {
    if (!oandaAllowed(method, path, this.trading)) throw new BlockedRequestError(method, path);
    if (!this.creds) throw new Error('LOGIN EXPIRED');
    const qs = new URLSearchParams(query).toString();
    const url = OANDA_HOSTS[this.creds.env][host] + path + (qs ? `?${qs}` : '');
    const send = () => this.fetchImpl(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { Authorization: `Bearer ${this.creds!.token}`, 'Accept-Datetime-Format': 'UNIX', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }) }, signal });
    let res = await send();
    if (res.status === 401) { // the token was refused: read the keys file once more (it may have just been replaced), then stop
      try { this.creds = readOandaCreds(this.keysFile); res = await send(); } catch { /* fall through */ }
      if (res.status === 401) { this.setState('login-expired', 'OANDA refused the access token. Make a new one in your OANDA account and paste it in Settings, Connections'); this.streamAbort?.abort(); throw new Error('LOGIN EXPIRED'); }
    }
    if (res.status === 429) throw new Error('OANDA says too many requests. Slowing down');
    if (!res.ok) {
      let why = '';
      try { const b = await res.json(); why = String(b?.errorMessage || b?.orderRejectTransaction?.rejectReason || ''); } catch { /* no body */ }
      throw new Error(`OANDA answered ${res.status}${why ? `: ${why}` : ''}`);
    }
    return res;
  }
  private acct() { return `/v3/accounts/${this.creds?.account}`; }
  private ready() { if (this.state === 'login-expired') throw new Error('LOGIN EXPIRED'); if (this.state !== 'live' && this.state !== 'reconnecting') throw new Error('Feed not connected'); }

  // ---- markets
  private async loadInstruments() {
    await this.otherLimit.wait();
    const r = await (await this.request('rest', `${this.acct()}/instruments`)).json();
    this.instruments.clear();
    for (const i of (r?.instruments || []) as Instrument[]) if (i?.name) this.instruments.set(i.name, i);
  }
  /** Finds OANDA's instrument for a name typed or saved in Boobook: its exact name, a known alias, or the same letters without the underscore. */
  private resolve(symbol: string): Instrument {
    const direct = this.instruments.get(symbol) || this.instruments.get(ALIASES[symbol] || '');
    if (direct) return direct;
    const flat = symbol.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    for (const i of this.instruments.values()) if (i.name.replace(/_/g, '') === flat) return i;
    throw new Error(`${symbol} is not a market on this OANDA account`);
  }
  async symbols(): Promise<SymbolInfo[]> {
    this.ready();
    if (!this.instruments.size) await this.loadInstruments();
    const kind: Record<string, string> = { CURRENCY: 'Forex', CFD: 'CFD', METAL: 'Metal' };
    return [...this.instruments.values()].map((i) => ({ name: i.name, description: [i.displayName, kind[i.type || '']].filter(Boolean).join(' · '), digits: num(i.displayPrecision) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  private digits(ins: Instrument) { return Math.max(0, Math.min(8, num(ins.displayPrecision))); }
  private round(ins: Instrument, v: number) { const m = 10 ** this.digits(ins); return Math.round(v * m) / m; }

  // ---- candles
  private toCandle(ins: Instrument, c: any): Candle | null {
    const m = c?.mid; const time = Math.floor(num(c?.time));
    if (!m || !time) return null;
    return { time, open: this.round(ins, num(m.o)), high: this.round(ins, num(m.h)), low: this.round(ins, num(m.l)), close: this.round(ins, num(m.c)), volume: num(c.volume) };
  }
  /** Up to `count` candles that start before `to` (Unix seconds), oldest first. Midpoint prices; volume is the number of price updates. */
  async history(symbol: string, tf: Tf, to: number, count: number, urgent: Urgency = false): Promise<Candle[]> {
    this.ready();
    const ins = this.resolve(symbol), g = GRANULARITY[tf];
    if (!g) throw new Error(`OANDA has no ${tf} candles`);
    const q: Record<string, string> = { price: 'M', granularity: g, count: String(Math.max(1, Math.min(5000, Math.floor(count) || 500))) };
    if (to < this.now() / 1000 - 1) q.to = String(Math.floor(to)); // an end time in the future is refused, so "up to now" is asked for by leaving it out
    await this.histLimit.wait(urgent);
    const r = await (await this.request('rest', `${this.acct()}/instruments/${ins.name}/candles`, q)).json();
    const out: Candle[] = [];
    for (const c of r?.candles || []) { const k = this.toCandle(ins, c); if (k && k.time < to) out.push(k); }
    return out.sort((a, b) => a.time - b.time);
  }

  // ---- live prices
  private watched(): Set<string> {
    const s = new Set<string>();
    for (const key of this.subs.keys()) { try { s.add(this.resolve(key.split('|')[0]).name); } catch { /* not a market here */ } }
    return s;
  }
  subscribe(symbol: string, tf: Tf): void {
    const key = `${symbol}|${tf}`;
    this.subs.set(key, (this.subs.get(key) || 0) + 1);
    if (this.subs.get(key) === 1) { void this.refresh(key); this.restartStream(); }
  }
  unsubscribe(symbol: string, tf: Tf): void {
    const key = `${symbol}|${tf}`, n = (this.subs.get(key) || 0) - 1;
    if (n > 0) { this.subs.set(key, n); return; }
    this.subs.delete(key); this.cur.delete(key); this.refreshing.delete(key);
    this.restartStream();
  }
  /** Re-reads the last two candles from OANDA so the forming candle always starts where OANDA says it does. */
  private async refresh(key: string) {
    if (this.stopped || (this.state !== 'live' && this.state !== 'reconnecting')) return;
    const t = this.now();
    if (t - (this.refreshing.get(key) || 0) < 2000) return;
    this.refreshing.set(key, t);
    const [symbol, tf] = key.split('|') as [string, Tf];
    try {
      const got = await this.history(symbol, tf, Math.floor(t / 1000) + 86400 * 8, 2);
      if (!this.subs.has(key) || !got.length) return;
      const prev = this.cur.get(key), latest = got[got.length - 1];
      if (prev && latest.time > prev.time) { const done = got.find((c) => c.time === prev.time); if (done) this.emit('bar', symbol, tf, done); } // the finished candle, with OANDA's final numbers
      this.cur.set(key, latest);
      this.emit('bar', symbol, tf, latest);
    } catch { /* tried again on the next round */ }
  }
  /** One stream carries every watched market. It is restarted (after a short pause) whenever the list changes. */
  private restartStream() {
    if (this.stopped || this.restartTimer) return;
    this.restartTimer = setTimeout(() => { this.restartTimer = null; void this.runStream(); }, 400);
    (this.restartTimer as any).unref?.();
  }
  private async runStream() {
    if (this.stopped || this.state === 'login-expired' || !this.creds || !this.instruments.size) return;
    const list = [...this.watched()].sort().join(',');
    if (list === this.streamFor && this.streamAbort && !this.streamAbort.signal.aborted) return;
    this.streamAbort?.abort();
    this.streamFor = list;
    if (!list) { this.streamAbort = null; return; }
    const ac = new AbortController();
    this.streamAbort = ac;
    this.lastBeat = this.now();
    try {
      const res = await this.request('stream', `${this.acct()}/pricing/stream`, { instruments: list }, ac.signal);
      if (this.wasLive && this.state !== 'live') this.emit('reconnected'); // candles missed while it was away are read again
      this.wasLive = true; this.backoff = 1000;
      this.setState('live');
      const reader = res.body?.getReader?.();
      if (!reader) throw new Error('OANDA sent no price stream');
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += typeof value === 'string' ? value : dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (line) this.onLine(line); }
      }
      throw new Error('OANDA closed the price stream');
    } catch (e) {
      if (this.stopped || this.streamAbort !== ac) return; // switched off, or replaced by a newer stream
      if ((this.state as string) === 'login-expired') return;
      this.setState('reconnecting', ac.signal.aborted ? 'The price stream went quiet' : (e as Error).message);
      this.streamFor = '';
      const wait = this.backoff; this.backoff = Math.min(30000, this.backoff * 2);
      const tm = setTimeout(() => { void this.runStream(); }, wait);
      (tm as any).unref?.();
    }
  }
  private onLine(line: string) {
    let m: PriceMsg;
    try { m = JSON.parse(line); } catch { return; }
    this.lastBeat = this.now();
    if (m.type === 'HEARTBEAT' || !m.instrument) return;
    this.onPrice(m);
  }
  private onPrice(m: PriceMsg) {
    const ins = this.instruments.get(m.instrument || '');
    if (!ins) return;
    const bid = num(m.bids?.[0]?.price ?? m.closeoutBid), ask = num(m.asks?.[0]?.price ?? m.closeoutAsk);
    if (!bid || !ask) return;
    const tradeable = m.tradeable !== false;
    this.last.set(ins.name, { bid, ask, at: this.now(), tradeable, msg: m });
    if (!tradeable) return; // a price repeated while the market is shut is not a new tick
    const price = this.round(ins, (bid + ask) / 2), at = num(m.time) || this.now() / 1000;
    this.lastTick = this.now();
    const told = new Set<string>();
    for (const key of this.subs.keys()) {
      const [symbol, tf] = key.split('|') as [string, Tf];
      let hit = false;
      try { hit = this.resolve(symbol).name === ins.name; } catch { /* not this market */ }
      if (!hit) continue;
      if (!told.has(symbol)) { told.add(symbol); this.emit('tick', symbol, price); }
      const c = this.cur.get(key);
      if (!c) continue;
      if (at >= barEnd(c.time, tf)) { void this.refresh(key); continue; } // a new candle has begun: ask OANDA where it starts
      const next: Candle = { ...c, high: Math.max(c.high, price), low: Math.min(c.low, price), close: price, volume: c.volume + 1 };
      this.cur.set(key, next);
      this.emit('bar', symbol, tf, next);
    }
  }
  private async price(symbol: string) {
    this.ready();
    const ins = this.resolve(symbol), had = this.last.get(ins.name);
    if (had && this.now() - had.at < 5000) return { ins, p: had };
    await this.otherLimit.wait();
    const r = await (await this.request('rest', `${this.acct()}/pricing`, { instruments: ins.name })).json();
    const m = (r?.prices || [])[0] as PriceMsg | undefined;
    const bid = num(m?.bids?.[0]?.price ?? m?.closeoutBid), ask = num(m?.asks?.[0]?.price ?? m?.closeoutAsk);
    if (!m || !bid || !ask) throw new Error(`OANDA has no price for ${symbol} right now`);
    const p = { bid, ask, at: this.now(), tradeable: m.tradeable !== false, msg: m };
    this.last.set(ins.name, p);
    return { ins, p };
  }
  async quote(symbol: string): Promise<{ bid: number; ask: number }> { const { p } = await this.price(symbol); return { bid: p.bid, ask: p.ask }; }
  /** OANDA's own price ladder: the sizes it will deal at each price. Small (a few levels), but real. */
  async depth(symbol: string): Promise<Depth> {
    const { p } = await this.price(symbol);
    const side = (rows?: { price: string; liquidity?: number }[]) => (rows || []).map((b) => ({ price: num(b.price), size: num(b.liquidity) })).filter((b) => b.price > 0);
    return { symbol, bids: side(p.msg.bids), asks: side(p.msg.asks), bid: p.bid, ask: p.ask, at: Math.floor(this.now() / 1000), note: 'OANDA shows the sizes it quotes at each price, not other traders\' orders.' };
  }

  // ---- the account
  private home = '';
  private rateCache = new Map<string, { at: number; v: MoneyRate }>();
  /** OANDA names every market BASE_QUOTE (AU200_AUD, EUR_USD), so the currency it is priced in is the last part. Kept for a minute. */
  async moneyRate(symbol: string): Promise<MoneyRate | null> {
    const from = this.resolve(symbol).name.split('_').pop() || '';
    if (!this.home) await this.trades();
    const hit = this.rateCache.get(from); if (hit && this.now() - hit.at < 60000) return hit.v;
    const pairs: Pair[] = [...this.instruments.values()].map((i) => { const [base, quote] = i.name.split('_'); return { symbol: i.name, base, quote }; });
    const legs = conversionLegs(pairs, from, this.home); if (!legs) return null;
    const v = { rate: await rateOf(legs, async (x) => { const q = await this.quote(x); return (q.bid + q.ask) / 2; }), from, to: this.home };
    this.rateCache.set(from, { at: this.now(), v });
    return v;
  }
  async trades(): Promise<BotTrades> {
    this.ready();
    await this.otherLimit.wait();
    const a = (await (await this.request('rest', this.acct())).json())?.account || {};
    if (a.currency) this.home = String(a.currency); // the account's home currency
    const stops = new Map<string, number>(), trails = new Map<string, number>(), targets = new Map<string, number>();
    const positions: BotPosition[] = [];
    for (const o of a.orders || []) {
      if (o.type === 'STOP_LOSS' && o.tradeID) stops.set(String(o.tradeID), num(o.price));
      else if (o.type === 'TRAILING_STOP_LOSS' && o.tradeID) trails.set(String(o.tradeID), num(o.trailingStopValue)); // where OANDA has moved it to so far
      else if (o.type === 'TAKE_PROFIT' && o.tradeID) targets.set(String(o.tradeID), num(o.price));
      else if ((o.type === 'LIMIT' || o.type === 'STOP' || o.type === 'MARKET_IF_TOUCHED') && o.instrument) {
        const u = num(o.units);
        positions.push({ id: `o${o.id}`, kind: 'order', symbol: String(o.instrument), side: u < 0 ? 'sell' : 'buy', volume: Math.abs(u), price: num(o.price), openedAt: Math.floor(num(o.createTime)), orderType: String(o.type).toLowerCase().replace(/_/g, ' '), stopLoss: num(o.stopLossOnFill?.price) || undefined, takeProfit: num(o.takeProfitOnFill?.price) || undefined, label: o.clientExtensions?.tag });
      }
    }
    for (const t of a.trades || []) {
      const u = num(t.currentUnits);
      if (!u || !t.instrument) continue;
      const id = String(t.id), trail = trails.get(id) || undefined, fixed = stops.get(id);
      const nearer = trail === undefined ? fixed : fixed === undefined ? trail : u < 0 ? Math.min(trail, fixed) : Math.max(trail, fixed); // whichever stop would be hit first
      positions.push({ id: `p${id}`, kind: 'position', symbol: String(t.instrument), side: u < 0 ? 'sell' : 'buy', volume: Math.abs(u), price: num(t.price), stopLoss: nearer, takeProfit: targets.get(id), openedAt: Math.floor(num(t.openTime)), label: t.clientExtensions?.tag, ...(trails.has(id) ? { trailing: true } : {}) });
    }
    // finished trades, and the closed part of open ones. OANDA gives one average price for everything that has been closed of a trade.
    const deals: BotTrades['deals'] = []; let dealsMissing = false;
    const fills = (t: any) => {
      const u = num(t.initialUnits), size = Math.abs(u), out = Number((size - Math.abs(num(t.currentUnits))).toFixed(6)), id = `p${t.id}`, symbol = String(t.instrument);
      if (!u || !t.instrument) return;
      deals.push({ id: `i${t.id}`, positionId: id, symbol, side: u < 0 ? 'sell' : 'buy', volume: size, price: num(t.price), time: Math.floor(num(t.openTime)), closing: false });
      if (out > 0 && num(t.averageClosePrice) > 0) deals.push({ id: `c${t.id}`, positionId: id, symbol, side: u < 0 ? 'buy' : 'sell', volume: out, price: num(t.averageClosePrice), time: Math.floor(num(t.closeTime) || this.now() / 1000), closing: true, entryPrice: num(t.price), profit: num(t.realizedPL) });
    };
    for (const t of a.trades || []) if (Math.abs(num(t.initialUnits)) > Math.abs(num(t.currentUnits))) fills(t);
    try { await this.otherLimit.wait(); for (const t of (await (await this.request('rest', `${this.acct()}/trades`, { state: 'CLOSED', count: '50' })).json())?.trades || []) fills(t); } catch { dealsMissing = true; }
    return { positions, deals, ...(dealsMissing ? { dealsMissing } : {}), at: Math.floor(this.now() / 1000), balance: a.balance === undefined ? undefined : num(a.balance), currency: this.home || undefined, openProfit: a.unrealizedPL === undefined ? undefined : num(a.unrealizedPL), accountKind: this.creds?.env === 'live' ? 'live' : 'demo' };
  }
  async volumeRules(symbol: string): Promise<VolumeRules> {
    const i = this.resolve(symbol);
    return { min: num(i.minimumTradeSize) || undefined, max: num(i.maximumOrderUnits) || undefined, step: 10 ** -num(i.tradeUnitsPrecision), digits: this.digits(i) };
  }

  // ---- orders: only while the Trading switch is on, and only for trades Boobook placed itself
  // Fields from OANDA's order and trade endpoint pages: MarketOrderRequest, LimitOrderRequest, StopOrderRequest,
  // StopLossDetails, TakeProfitDetails and ClientExtensions. The tag "Boobook" is how its own trades are recognised.
  private px(ins: Instrument, v: number) { return v.toFixed(this.digits(ins)); }
  private orderBody(ins: Instrument, type: 'MARKET' | 'LIMIT' | 'STOP', side: 'buy' | 'sell', volume: number, entry: number, stopLoss: number, takeProfit: number | undefined) {
    const tag = { tag: OWN_LABEL, comment: 'Placed by hand from Boobook' };
    const units = (side === 'sell' ? -volume : volume).toFixed(Math.max(0, num(ins.tradeUnitsPrecision)));
    const order: Record<string, unknown> = {
      type, instrument: ins.name, units, timeInForce: type === 'MARKET' ? 'FOK' : 'GTC', positionFill: 'OPEN_ONLY', // never eats into another trade you have in the same market
      
      clientExtensions: tag, tradeClientExtensions: tag,
      stopLossOnFill: { price: this.px(ins, stopLoss), timeInForce: 'GTC' }, ...(takeProfit !== undefined ? { takeProfitOnFill: { price: this.px(ins, takeProfit), timeInForce: 'GTC' } } : {}),
    };
    if (type !== 'MARKET') order.price = this.px(ins, entry);
    else order.priceBound = this.px(ins, entry + (side === 'buy' ? 1 : -1) * Math.max(Math.abs(entry - stopLoss) * 0.1, 2 * 10 ** -this.digits(ins))); // the worst fill allowed: at most a tenth more risk than was shown
    return { order };
  }
  private async send(method: 'POST' | 'PUT', path: string, body: unknown) {
    if (!this.trading) throw new BlockedRequestError(method, path);
    this.ready();
    await this.otherLimit.wait();
    let r: any;
    try { r = await (await this.request('rest', path, {}, undefined, method, body)).json(); }
    catch (e) { // OANDA refusing is a clear no; a broken connection or a server fault is not
      const m = String((e as Error).message);
      if (e instanceof BlockedRequestError || /^LOGIN EXPIRED|too many requests|^OANDA answered 4/.test(m)) throw e;
      this.emit('trades-changed');
      throw new OrderUnknown('OANDA did not answer clearly, so this may or may not have gone through. Check your open trades before trying again.');
    }
    this.emit('trades-changed');
    return r || {};
  }
  private async own(id: string, verb: string) {
    const x = (await this.trades()).positions.find((p) => p.id === id);
    if (!x) throw new Error('That trade is no longer open.');
    if (!isOwn(x.label) && !this.manageOthers) throw new Error(NOT_OURS);
    if (!/^[op]\d+$/.test(id)) throw new Error('Bad trade id');
    return x;
  }

  async placeOrder(plan: OrderPlan): Promise<{ status: string; positionId?: string; orderId?: string }> {
    if (!this.trading) throw new BlockedRequestError('POST', `${this.acct()}/orders`);
    const ins = this.resolve(plan.symbol);
    const type = plan.type === 'market' ? 'MARKET' : plan.type === 'limit' ? 'LIMIT' : 'STOP';
    const r = await this.send('POST', `${this.acct()}/orders`, this.orderBody(ins, type, plan.side, plan.volume, plan.entry, plan.stopLoss, plan.takeProfit));
    if (r.orderCancelTransaction) throw new Error(`OANDA cancelled the order: ${String(r.orderCancelTransaction.reason || 'no reason given').replace(/_/g, ' ').toLowerCase()}`);
    const tradeId = r.orderFillTransaction?.tradeOpened?.tradeID, orderId = r.orderCreateTransaction?.id;
    return { status: r.orderFillTransaction ? 'filled' : 'accepted', positionId: tradeId != null ? `p${tradeId}` : undefined, orderId: orderId != null ? `o${orderId}` : undefined };
  }

  /**
   * Only what changes is sent: OANDA leaves everything else as it is. A trailing stop is OANDA's own TrailingStopLossDetails: a distance behind
   * the price, kept next to the ordinary stop, which stays as the backstop. Sending null cancels it. A waiting order is replaced by the same order with the new stop and target.
   */
  async amendOwn(id: string, change: AmendChange): Promise<{ status: string }> {
    if (!this.trading) throw new BlockedRequestError('PUT', `${this.acct()}/${id.startsWith('o') ? 'orders' : 'trades'}/${id.slice(1)}`);
    const x = await this.own(id, 'changes'), ins = this.resolve(x.symbol), n = id.slice(1);
    const trailing = change.trailing, stopLoss = change.stopLoss ?? (trailing !== undefined ? x.stopLoss : undefined); // switching trailing on or off keeps the stop where it is now
    if (x.kind === 'position') {
      const trail: Record<string, unknown> = {};
      if (stopLoss !== undefined && (trailing ?? x.trailing)) { const q = await this.quote(x.symbol); trail.trailingStopLoss = { distance: this.px(ins, Math.abs((x.side === 'buy' ? q.bid : q.ask) - stopLoss)), timeInForce: 'GTC' }; }
      else if (trailing === false && x.trailing) trail.trailingStopLoss = null;
      await this.send('PUT', `${this.acct()}/trades/${n}/orders`, { ...(stopLoss !== undefined ? { stopLoss: { price: this.px(ins, stopLoss), timeInForce: 'GTC' } } : {}), ...(change.takeProfit !== undefined ? { takeProfit: { price: this.px(ins, change.takeProfit), timeInForce: 'GTC' } } : {}), ...trail });
    }
    else {
      if (x.orderType !== 'limit' && x.orderType !== 'stop') throw new Error('This kind of waiting order cannot be changed from Boobook.');
      await this.send('PUT', `${this.acct()}/orders/${n}`, this.orderBody(ins, x.orderType === 'limit' ? 'LIMIT' : 'STOP', x.side, x.volume, x.price, change.stopLoss ?? x.stopLoss!, change.takeProfit ?? x.takeProfit));
    }
    return { status: 'changed' };
  }

  async closeOwn(id: string, volume?: number): Promise<{ status: string }> {
    if (!this.trading) throw new BlockedRequestError('PUT', `${this.acct()}/${id.startsWith('o') ? 'orders' : 'trades'}/${id.slice(1)}`);
    const x = await this.own(id, 'closes'), n = id.slice(1);
    if (x.kind === 'order') await this.send('PUT', `${this.acct()}/orders/${n}/cancel`, undefined);
    else await this.send('PUT', `${this.acct()}/trades/${n}/close`, { units: volume !== undefined && volume < x.volume ? volume.toFixed(Math.max(0, num(this.resolve(x.symbol).tradeUnitsPrecision))) : 'ALL' });
    return { status: x.kind === 'order' ? 'cancelled' : 'closing' };
  }
}
