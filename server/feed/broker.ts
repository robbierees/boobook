// Drop-in broker connections. A broker is ONE file in the `brokers` folder that says what is particular to that broker: its address,
// the keys it needs, and how to ask it for markets, candles, prices and the account. Everything else (live candles, missing
// timeframes, reconnecting, speed limits, the order locks) is done here, once, the same for every broker.
//
// Every request goes through `ask` below. A request that is not on the broker's own list never leaves this computer, order requests
// are refused unless the owner switched Trading on AND this exact file has passed the order test on a demo account, and nothing that
// moves money in or out is ever allowed. This guards against mistakes. It is not a cage: the file is ordinary code, so only use one
// that you or your AI wrote, or have read.
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { conversionLegs, rateOf, type MoneyRate } from '../../shared/money';
import { NOT_OURS, OWN_LABEL, OrderUnknown, isOwn, type AmendChange, type OrderPlan, type VolumeRules } from '../../shared/orders';
import { TFS, type BotDeal, type BotTrades, type Candle, type Depth, type FeedStatus, type SymbolInfo, type Tf } from '../../shared/types';
import { TF_SECONDS, barEnd, bucketStart } from '../../shared/timeframes';
import { RateLimiter, type Urgency } from './allowlist';
import { hereFetch, isThisComputer as isHere, ownProgram } from './herefetch';
import type { Feed } from './types';

export interface BrokerKey { /** what the file calls it: kit.keys.<id> */ id: string; label: string; hint?: string; /** false = shown while typing (an account number) */ secret?: boolean; optional?: boolean; /** a fixed choice, the first is the default */ options?: string[] }
export interface BrokerMarket {
  symbol: string; /** the full name, for the search */ about?: string; /** decimal places of its price */ digits: number;
  /** the currency its price is in, such as USD */ currency?: string; /** for a currency pair, the first currency */ base?: string;
  /** what a price move of 1.0 on one unit is worth in `currency`. 1 unless the broker's units are contracts */ perPoint?: number;
  /** sizes, in units */ min?: number; max?: number; step?: number; /** units in one lot */ lot?: number;
  /** anything this file needs about it later, such as the broker's own code for it. Read it back with kit.market(symbol).own */ own?: Record<string, string>;
}
export interface BrokerPrice { symbol: string; bid: number; ask: number; /** last traded price, when candles are built from trades */ last?: number; /** false while this market is shut */ open?: boolean; /** true when the broker says this price is delayed (15 to 20 minutes). It is shown as late and never drawn as a live candle */ late?: boolean }
export interface BrokerTrade { id: string; kind: 'position' | 'order'; symbol: string; side: 'buy' | 'sell'; volume: number; price: number; stopLoss?: number; takeProfit?: number; /** Unix seconds */ openedAt: number; orderType?: 'limit' | 'stop'; /** the tag this order was sent with */ label?: string; /** for an open trade: the id of the waiting order it came from, so Boobook still knows it as its own */ fromOrder?: string; trailing?: boolean }
export interface BrokerAccount { /** true only when the broker itself says this is a practice account */ demo: boolean; balance: number; currency: string; openProfit?: number; trades: BrokerTrade[]; /** finished trades, newest last */ closed?: Omit<BotDeal, 'symbol'>[] & { symbol: string }[]; /** true when the account keeps one trade per market */ netting?: boolean }
export interface BrokerOrder { type: 'market' | 'limit' | 'stop'; symbol: string; side: 'buy' | 'sell'; volume: number; entry: number; stopLoss: number; takeProfit: number; digits: number; /** send this as the order's tag, so Boobook can tell its own trades from yours */ tag: string }

/** What a broker file is given to work with. */
export interface BrokerKit {
  /** what was typed in Settings. Never log these */ keys: Record<string, string>;
  /** somewhere to keep a session token while connected. Forgotten on disconnect */ session: Record<string, string>;
  get(path: string, query?: Record<string, string | number | undefined>): Promise<any>;
  send(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, query?: Record<string, string | number | undefined>): Promise<any>;
  /** the same as get and send, with the answer's headers too (some brokers put the session token there) */
  full(method: string, path: string, body?: unknown, query?: Record<string, string | number | undefined>): Promise<{ body: any; header: (name: string) => string }>;
  /** a price stream. The address must be on the file's `sockets` list. For prices only */
  socket(url: string, on: { open?: (send: (text: string) => void) => void; message: (text: string) => void }, signal: AbortSignal): Promise<void>;
  market(symbol: string): BrokerMarket; /** every market this connection listed */ all(): BrokerMarket[];
  /** throw this when the broker clearly said no, so Boobook knows nothing was placed */ refused(why: string): Error;
}
export interface BrokerFile {
  /** lower-case letters and digits, the same as the file name */ id: string; name: string; about: string;
  /** who wrote it */ by?: string; /** the broker's official API pages it was written from */ docs?: string;
  keys: BrokerKey[];
  /** the start of every address. https only, or a program on this computer (http://127.0.0.1:5000) */ base: string | ((keys: Record<string, string>) => string);
  /** price stream addresses, if it uses any */ sockets?: string[];
  /** every request that only reads, such as "GET /v1/candles/*". A star is one part of the address. Signing in goes here too */ reads: string[];
  /** every request that places, changes or closes a trade. Leave out for a view-only connection */ orders?: string[];
  /** most requests a second: candles, and everything else. Stay under the broker's own limit */ speed?: { candles?: number; other?: number; /** most requests in any minute, candles and everything else together */ minute?: number };
  /** true when the broker only lets you read so much price history a week. Boobook then keeps what it has read, never asks for the same candle twice, and only reads the charts you open */ scarce?: boolean;
  /** the headers for every request, such as the key */ headers?: (kit: BrokerKit, request: { method: string; path: string }) => Record<string, string>;
  /** signs in and keeps the token in kit.session. Called when connecting, and once more if the broker says the session has ended */ signIn?: (kit: BrokerKit) => Promise<void>;
  /** for a broker where you sign in to its own program, not here: what to tell the person to do. Boobook then waits and keeps trying, instead of stopping */ outside?: (keys: Record<string, string>) => string;
  /** asked once a minute while connected, for a broker that ends a quiet session */ beat?: (kit: BrokerKit) => Promise<void>;
  /** the broker's name for each timeframe it has. Any left out are built from smaller ones */ timeframes: Partial<Record<Tf, string>>;
  /** most candles in one answer */ maxCandles?: number;
  /** which price its candles are made of */ candlesFrom?: 'mid' | 'bid' | 'last';
  markets(kit: BrokerKit): Promise<BrokerMarket[]>;
  /** for a broker whose list leaves out sizes or the currency: the rest about one market, asked once, when it is first needed */ more?: (kit: BrokerKit, symbol: string) => Promise<Partial<BrokerMarket>>;
  /** up to `count` candles that start before `to`, times in Unix seconds, including the one still forming */
  candles(kit: BrokerKit, q: { symbol: string; tf: Tf; /** your name for it, from `timeframes` */ name: string; to: number; count: number; /** true when the newest candles are wanted */ newest: boolean }): Promise<Candle[]>;
  prices(kit: BrokerKit, symbols: string[]): Promise<BrokerPrice[]>;
  /** live prices as they happen. Leave out and `prices` is asked every `every` seconds instead */ stream?: (kit: BrokerKit, symbols: string[], on: (p: BrokerPrice) => void, signal: AbortSignal) => Promise<void>;
  every?: number;
  /** markets to open first and to offer as favourites */ starters?: string[];
  depth?: (kit: BrokerKit, symbol: string) => Promise<{ bids: { price: number; size: number }[]; asks: { price: number; size: number }[]; note?: string }>;
  account?: (kit: BrokerKit) => Promise<BrokerAccount>;
  place?: (kit: BrokerKit, o: BrokerOrder) => Promise<{ filled: boolean; tradeId?: string; orderId?: string }>;
  /** only what is in `change` may be altered. `trailing` is only ever sent when `trails` is true. Give back its new id if the broker renumbers it */ change?: (kit: BrokerKit, t: BrokerTrade, change: AmendChange) => Promise<void | { id: string }>;
  trails?: boolean;
  /** closes a trade or cancels a waiting order. `volume` = only that much of it */ close?: (kit: BrokerKit, t: BrokerTrade, volume?: number) => Promise<void>;
}

const MONEY = /withdraw|transfer|deposit|payment|payout|beneficiar|wire/i, ORDERISH = /order|position|trade|deal|execut/i;
const ruleOf = (r: string) => { const m = String(r).match(/^(GET|POST|PUT|PATCH|DELETE) (\/[^\s?#]*)$/); return m && { method: m[1], path: new RegExp(`^${m[2].split('*').map((x) => x.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('[^/]+')}$`), text: m[2] }; };
export function brokerAllows(b: BrokerFile, method: string, path: string, orders: boolean): boolean {
  if (/\.\.|\/\/|[?#\\\s]/.test(path) || (method !== 'GET' && MONEY.test(path))) return false;
  const on = (l: string[] | undefined) => (l || []).some((r) => { const x = ruleOf(r); return !!x && x.method === method && x.path.test(path); });
  return on(b.reads) || (orders && on(b.orders));
}
/** What is wrong with a broker file before it is even tried. Empty = fine. */
export function brokerFaults(b: Partial<BrokerFile> | undefined, fileName: string): string[] {
  if (!b || typeof b !== 'object') return ['It has no "export default { ... } satisfies BrokerFile".'];
  const out: string[] = [], need = (ok: unknown, say: string) => { if (!ok) out.push(say); };
  need(/^[a-z][a-z0-9]{1,24}$/.test(String(b.id)), 'Its id must be lower-case letters and digits, such as "mybroker".'); need(b.id === fileName, `Its id must be the same as the file name (${fileName}).`);
  need(b.name && b.about, 'It needs a name and a line about it.');
  need(Array.isArray(b.keys) && b.keys.every((k) => /^[A-Za-z][A-Za-z0-9]{0,30}$/.test(k?.id) && k.label), 'Each key it asks for needs an id and a label.');
  for (const f of ['markets', 'candles', 'prices'] as const) need(typeof b[f] === 'function', `"${f}" is missing.`);
  need(b.timeframes && Object.keys(b.timeframes).length && Object.keys(b.timeframes).every((t) => (TFS as readonly string[]).includes(t)), `"timeframes" must name at least one of ${TFS.join(', ')}.`);
  need(Array.isArray(b.reads) && b.reads.length, '"reads" must list the requests it may send.');
  for (const r of [...(b.reads || []), ...(b.orders || [])]) { const x = ruleOf(r); if (!x) out.push(`"${r}" is not a request such as "GET /v1/candles/*".`); else if (x.method !== 'GET' && MONEY.test(x.text)) out.push(`"${r}" looks like moving money, which Boobook never does.`); }
  for (const r of b.reads || []) { const x = ruleOf(r); if (x && x.method !== 'GET' && (ORDERISH.test(x.text) || x.method !== 'POST')) out.push(`"${r}" can change trades, so it belongs under "orders".`); }
  const any = !!(b.orders?.length || b.place || b.change || b.close); if (any) need(b.orders?.length && b.place && b.change && b.close && b.account, 'To place orders it needs all of: orders, account, place, change and close.');
  for (const s of b.sockets || []) need(/^wss:\/\/[^/]+/.test(s) || /^ws:\/\/(127\.0\.0\.1|localhost)[:/]/.test(s), `"${s}" must start with wss://`);
  return out;
}

export class BrokerError extends Error { constructor(message: string, readonly status: number) { super(message); this.name = 'BrokerError'; } }
export class BrokerBlocked extends Error { constructor(what: string) { super(`Blocked: ${what}`); this.name = 'BrokerBlocked'; } }
export type BrokerFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal; redirect: 'error' }) => Promise<{ status: number; ok: boolean; text(): Promise<string>; headers?: { get(n: string): string | null } }>;
export interface BrokerDeps {
  id: string; name: string; load: () => Promise<BrokerFile>; keys: () => Record<string, string>;
  /** has this exact file passed the order test on a demo account? */ proven: () => boolean;
  /** ids of the orders Boobook sent, for a broker that has no tags */ mine: { has(id: string): boolean; add(id: string): void };
  /** where candles already read are kept, for a broker that limits them */ kept?: { read(key: string): Candle[]; write(key: string, list: Candle[]): void };
  fetch?: BrokerFetch; now?: () => number;
}
const real = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export class BrokerFeed extends EventEmitter implements Feed {
  mode: `own-${string}`;
  trading = false; manageOthers = false;
  /** only while the order test runs, on a demo account */ testing = false;
  private b: BrokerFile | null = null;
  private keys: Record<string, string> = {}; private session: Record<string, string> = {}; private base = '';
  private state: FeedStatus['state'] = 'stopped'; private detail = ''; private stopped = true;
  private markets_ = new Map<string, BrokerMarket>();
  private subs = new Map<string, number>(); private cur = new Map<string, Candle>(); private read = new Map<string, number>();
  private last = new Map<string, BrokerPrice & { at: number }>(); private lastTick = 0; private wasLive = false;
  private candleLimit = new RateLimiter(2); private otherLimit = new RateLimiter(5);
  private minuteLimit: RateLimiter | null = null;
  private timer: NodeJS.Timeout | null = null; private flow: AbortController | null = null; private flowFor = ''; private flowBusy = false; private nextTry = 0; private wait = 2000; private polled = 0; private polling = false; private beatAt = 0;
  private kind: 'demo' | 'live' | undefined; private home = '';
  private fetchImpl: BrokerFetch; private now: () => number;
  constructor(private d: BrokerDeps) { super(); this.mode = `own-${d.id}`; this.fetchImpl = d.fetch || ((u, i) => (ownProgram(u) ? hereFetch(u, i) : (globalThis as any).fetch(u, i))); this.now = d.now || Date.now; }

  get viewOnly() { return !(this.b?.orders?.length && (this.testing || this.d.proven())); }
  get file(): BrokerFile | null { return this.b; }
  private set(s: FeedStatus['state'], detail = '') { detail = this.hide(detail); if (this.state === s && this.detail === detail) return; this.state = s; this.detail = detail; this.emit('status'); }
  status(): FeedStatus { const seen = [...this.watched()].map((s) => this.last.get(s)).filter(Boolean); return { ...(seen.some((p) => p!.late) ? { late: true } : {}), mode: this.mode, name: this.b?.name || this.d.name, state: this.state, detail: this.detail, lastTickAt: this.lastTick, marketOpen: !seen.length || seen.some((p) => p!.open !== false), stale: false }; }
  /** Keys and session tokens never appear in anything shown or logged. */
  private hide(text: string): string { for (const v of [...Object.values(this.keys), ...Object.values(this.session)]) if (String(v).length >= 5) text = text.split(String(v)).join('•••'); return text; }
  private async run<T>(fn: () => Promise<T>): Promise<T> { try { return await fn(); } catch (e) { if (e instanceof Error) { e.message = this.hide(e.message); throw e; } throw new Error(this.hide(String(e))); } }

  // ---- the one gate
  private signing: Promise<void> | null = null;
  private signIn(): Promise<void> { return this.signing ??= (async () => { this.session = {}; await this.b!.signIn?.(this.kit); })().finally(() => { this.signing = null; }); }
  private async ask(method: string, path: string, body: unknown, query: Record<string, string | number | undefined> | undefined, wait: () => Promise<void>, again = true, locked = false): Promise<{ body: any; header: (n: string) => string }> {
    const b = this.b; if (!b) throw new Error('Feed not connected');
    if (!brokerAllows(b, method, path, !locked && this.trading && !this.viewOnly)) throw new BrokerBlocked(`${method} ${path} is not on ${b.name}'s list${brokerAllows(b, method, path, true) ? ' while orders are off' : ''}`);
    const isOrder = !brokerAllows(b, method, path, false); let done = false;
    const qs = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString();
    if (!isOrder && this.state === 'login-expired') throw new Error('LOGIN EXPIRED');
    await wait(); if (this.minuteLimit) await this.minuteLimit.wait(true); // the speed limits are on every single request, however many a file makes
    if (isOrder && !this.trading) throw new BrokerBlocked('trading is switched off');
    let r: Awaited<ReturnType<BrokerFetch>>;
    try { r = await this.fetchImpl(this.base + path + (qs ? `?${qs}` : ''), { method, headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(b.headers?.(this.kit, { method, path }) || {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000), redirect: 'error' }); done = true; }
    catch (e) { throw new Error(`Could not reach ${b.name} at ${new URL(this.base).host}${(e as Error).name === 'TimeoutError' ? ' within 20 seconds' : ''}`); }
    finally { if (!done && isOrder) this.emit('trades-changed'); }
    if (r.status === 401 && this.signing) throw new BrokerError(`${b.name} did not accept the sign-in details`, 401);
    if (r.status === 401) { // the session or key was refused: sign in once more (or read the keys again), then stop
      if (again) { try { this.keys = { ...this.d.keys() }; await this.signIn(); } catch { /* said below */ } return this.ask(method, path, body, query, wait, false, locked); }
      if (b.outside) throw new Error(b.outside(this.keys));
      this.set('login-expired', `${b.name} refused the login. Check the details in Settings, Connections`); this.flow?.abort(); throw new Error('LOGIN EXPIRED');
    }
    const text = await r.text(); let out: any = text; try { out = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
    if (!r.ok) { const why = typeof out === 'string' ? '' : out?.message || out?.errorMessage || out?.error_description || out?.errorCode || (typeof out?.error === 'string' ? out.error : out?.error?.message) || out?.reason || ''; throw new BrokerError(`${b.name} answered ${r.status}${r.status === 429 ? ' (too many requests)' : ''}${why ? `: ${String(why).slice(0, 200)}` : ''}`, r.status); }
    return { body: out, header: (n) => r.headers?.get(n) || '' };
  }
  /** for the check: the same tools a broker file normally gets, with orders locked whatever else is switched on */
  lockedKit(): BrokerKit { return this.kitFor(() => this.otherLimit.wait(), true); }
  private kit = this.kitFor(() => this.otherLimit.wait());
  private kitFor(wait: () => Promise<void>, locked = false): BrokerKit { const f = this; return {
    get keys() { return f.keys; }, get session() { return f.session; },
    get: async (p: string, q?: any) => (await f.ask('GET', p, undefined, q, wait, true, locked)).body, send: async (m: string, p: string, body?: unknown, q?: any) => (await f.ask(m, p, body, q, wait, true, locked)).body, full: (m: string, p: string, body?: unknown, q?: any) => f.ask(m, p, body, q, wait, true, locked),
    market: (s: string) => f.market(s), all: () => [...f.markets_.values()], refused: (why: string) => Object.assign(new Error(why), { refused: true }),
    socket: (url: string, on: any, signal: AbortSignal) => new Promise<void>((ok, no) => {
      if (!(f.b?.sockets || []).some((s) => url === s || url.startsWith(s.replace(/[/?]*$/, '/')) || url.startsWith(`${s.replace(/[/?]*$/, '')}?`))) { no(new BrokerBlocked('that price stream address is not on the file\'s list')); return; }
      const w = new WebSocket(url), stop = () => { try { w.terminate(); } catch { /* already closed */ } };
      signal.addEventListener('abort', stop, { once: true });
      w.on('open', () => on.open?.((t: string) => { if (w.readyState === 1) w.send(String(t)); })); w.on('message', (m) => { try { on.message(String(m)); } catch { /* one odd message never stops the stream */ } });
      w.on('close', () => { signal.removeEventListener('abort', stop); ok(); }); w.on('error', (e) => no(e));
    }),
  } as BrokerKit; }

  // ---- connecting
  async start(): Promise<void> {
    this.stopped = false; this.set('connecting');
    try { this.b = await this.d.load(); } catch (e) { this.set('down', (e as Error).message); return; }
    if (this.stopped) return;
    this.keys = { ...this.d.keys() };
    const lack = this.b.keys.filter((k) => !k.optional && !this.keys[k.id]); if (lack.length) { this.set('login-expired', `${this.b.name} still needs: ${lack.map((k) => k.label).join(', ')}. Add it in Settings, Connections`); return; }
    this.base = String(typeof this.b.base === 'function' ? this.b.base(this.keys) : this.b.base).replace(/\/+$/, '');
    let u: URL; try { u = new URL(this.base); } catch { this.set('down', 'Its web address is not right'); return; }
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isHere(u.hostname))) { this.set('down', 'Its web address must start with https'); return; }
    this.candleLimit = new RateLimiter(this.b.speed?.candles || 2); this.otherLimit = new RateLimiter(this.b.speed?.other || 5); this.minuteLimit = this.b.speed?.minute ? new RateLimiter(this.b.speed.minute, Date.now, undefined, 60000) : null;
    await this.connect();
    if (!this.stopped) { this.timer = setInterval(() => { void this.tend(); }, 1000); (this.timer as any).unref?.(); }
  }
  private connecting = false;
  private async connect() {
    if (this.connecting) return; this.connecting = true;
    try {
      if (this.b!.signIn) await this.run(() => this.signIn());
      const got = await this.run(() => this.b!.markets(this.kit));
      if (this.stopped) return; if (!Array.isArray(got) || !got.length) throw new Error(`${this.b!.name} sent no markets`);
      this.markets_ = new Map(got.filter((m) => m?.symbol).map((m) => [m.symbol, m]));
      this.wait = 2000; this.up();
    } catch (e) {
      if (this.stopped || this.state === 'login-expired') return;
      if (e instanceof BrokerError && e.status === 401) { this.set('login-expired', (e as Error).message); return; }
      this.nextTry = this.now() + this.wait; this.wait = Math.min(60000, this.wait * 2); this.set('reconnecting', (e as Error).message);
    } finally { this.connecting = false; }
  }
  private up() { const back = this.wasLive && this.state !== 'live'; this.wasLive = true; this.set('live'); if (back) this.emit('reconnected'); }
  stop(): void { this.stopped = true; if (this.timer) clearInterval(this.timer); this.timer = null; this.flow?.abort(); this.flow = null; this.flowFor = ''; this.session = {}; this.set('stopped'); }
  /** Once a second: reconnect, ask for prices (or keep the stream on the right markets), and re-read forming candles now and then. */
  private async tend() {
    if (this.stopped || this.state === 'login-expired') return;
    const t = this.now(); if (t < this.nextTry) return;
    if (!this.markets_.size) { await this.connect(); return; }
    if (!this.b!.scarce) for (const k of this.subs.keys()) if (t - (this.read.get(k) || 0) > 120000) void this.refresh(k);
    if (this.b!.beat && t - this.beatAt >= 60000) { this.beatAt = t; try { await this.run(() => this.b!.beat!(this.kit)); } catch (e) { this.beatAt = 0; this.trouble(e); return; } if (this.stopped) return; if (this.state !== 'live') this.up(); }
    const list = [...this.watched()].sort(); if (this.b!.stream) { this.stream(list); return; }
    if (!list.length || this.polling || t - this.polled < (this.b!.every || 2) * 1000) return;
    this.polling = true; this.polled = t;
    try { const got = await this.run(() => this.b!.prices(this.kit, list)); if (this.stopped) return; for (const p of got) this.onPrice(p); this.wait = 2000; if (this.state !== 'live') this.up(); }
    catch (e) { this.trouble(e); } finally { this.polling = false; }
  }
  private trouble(e: unknown) { if (this.stopped || this.state === 'login-expired') return; this.nextTry = this.now() + this.wait; this.wait = Math.min(30000, this.wait * 2); this.set('reconnecting', (e as Error).message); }
  private stream(list: string[]) {
    const key = list.join(','); if (key === this.flowFor && this.flowBusy) return;
    this.flow?.abort(); this.flowFor = key; if (!key) { this.flowBusy = false; return; }
    const ac = this.flow = new AbortController(); this.flowBusy = true;
    const end = (e?: unknown) => { if (this.flow !== ac || this.stopped) return; this.flowBusy = false; this.trouble(e || new Error(`${this.b!.name} closed the price stream`)); };
    void this.run(() => this.b!.stream!(this.kit, list, (p) => { if (this.flow !== ac || this.stopped) return; this.wait = 2000; if (this.state !== 'live') this.up(); this.onPrice(p); }, ac.signal)).then(() => end(), end);
  }
  private ready() { if (this.state === 'login-expired') throw new Error('LOGIN EXPIRED'); if (!this.markets_.size) throw new Error(this.detail || (this.state === 'connecting' ? 'Connecting…' : 'Feed not connected')); }

  // ---- markets
  private market(symbol: string): BrokerMarket {
    const m = this.markets_.get(symbol); if (m) return m;
    const flat = String(symbol).replace(/[^A-Za-z0-9]/g, '').toUpperCase(); for (const x of this.markets_.values()) if (x.symbol.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === flat) return x;
    throw new Error(`${symbol} is not a market at ${this.b?.name || 'this broker'}`);
  }
  async symbols(): Promise<SymbolInfo[]> { this.ready(); return [...this.markets_.values()].map((m) => ({ name: m.symbol, description: m.about, digits: m.digits })).sort((a, b) => a.name.localeCompare(b.name)); }

  // ---- candles
  /** Weeks and months can both be built from the same days, so those are asked for once and shared for a minute. */
  private shared = new Map<string, { at: number; count: number; to: number; p: Promise<Candle[]> }>();
  private days(symbol: string, tf: Tf, to: number, count: number, urgent: Urgency): Promise<Candle[]> {
    const k = `${symbol}|${tf}`, had = this.shared.get(k); if (had && this.now() - had.at < 60000 && Math.abs(had.to - to) < 120 && had.count >= count) return had.p.then((l) => l.filter((c) => c.time < to).slice(-count));
    const p = this.fetchCandles(symbol, tf, to, count, urgent); this.shared.set(k, { at: this.now(), count, to, p }); p.catch(() => { if (this.shared.get(k)?.p === p) this.shared.delete(k); }); if (this.shared.size > 200) this.shared.delete(this.shared.keys().next().value!); return p;
  }
  private async fetchCandles(symbol: string, tf: Tf, to: number, count: number, urgent: Urgency): Promise<Candle[]> {
    const kit = this.kitFor(() => this.candleLimit.wait(urgent)), most = this.b!.maxCandles || 500, got = new Map<number, Candle>(); let end = to;
    for (let page = 0; page < 6 && got.size < count; page++) {
      const n = got.size;
      const c = (await this.run(() => this.b!.candles(kit, { symbol, tf, name: this.b!.timeframes[tf]!, to: end, count: Math.min(most, count - got.size), newest: end * 1000 > this.now() }))).filter((x) => x.time < end);
      for (const x of c) got.set(x.time, x);
      if (got.size === n || !c.length) break; end = Math.min(...got.keys());
    }
    return [...got.values()].sort((a, b) => a.time - b.time).slice(-count);
  }
  // ---- a broker that limits how much history you may read: keep every finished candle, and ask only for what is missing
  private store = new Map<string, { done: Candle[]; tip?: Candle; at: number; whole: boolean }>(); private turn = new Map<string, Promise<unknown>>();
  private sparing(symbol: string, tf: Tf, to: number, count: number, urgent: Urgency): Promise<Candle[]> {
    const k = `${symbol}|${tf}`, go = (this.turn.get(k) || Promise.resolve()).catch(() => { /* its own caller was told */ }).then(() => this.sparingNow(k, symbol, tf, to, Math.min(count, 300), urgent)); this.turn.set(k, go); return go;
  }
  private async sparingNow(k: string, symbol: string, tf: Tf, to: number, count: number, urgent: Urgency): Promise<Candle[]> {
    let s = this.store.get(k); if (!s) { const done = this.d.kept?.read(k) || []; s = { done, tip: undefined, at: 0, whole: false }; this.store.set(k, s); }
    const t = Math.floor(this.now() / 1000), sec = TF_SECONDS[tf], all = () => [...s.done, ...(s.tip ? [this.cur.get(k)?.time === s.tip.time ? this.cur.get(k)! : s.tip] : [])], cut = () => all().filter((c) => c.time < to).slice(-count);
    if (urgent !== true) { const l = cut(); if (l.length) return l; throw new Error(`${this.b!.name} limits how much price history you can read, so only the charts you open are read`); }
    const take = (l: Candle[]) => {
      if (!l.length) return; const last = s.done[s.done.length - 1], first = s.done[0], joins = !last || (l[0].time <= last.time && l[l.length - 1].time >= first.time) || l[l.length - 1].time < first.time; // never leave a hole in the middle
      const m = new Map((joins ? s.done : []).map((c) => [c.time, c])); for (const c of l) if (barEnd(c.time, tf) <= t) m.set(c.time, c);
      s.done = [...m.values()].sort((a, b) => a.time - b.time).slice(-3000); if (!joins) s.whole = false; this.d.kept?.write(k, s.done);
    };
    const shut = this.last.get(symbol)?.open === false, fresh = s.at && (t - s.at < (shut ? 3600 : 15) || (!!s.tip && t < barEnd(s.tip.time, tf)));
    if (to > t && !fresh) {
      const last = s.done[s.done.length - 1], need = last ? Math.ceil((t - last.time) / sec) + 1 : count, l = await this.fetchCandles(symbol, tf, to, Math.min(need, count), true);
      take(l); const end = l[l.length - 1]; s.tip = end && barEnd(end.time, tf) > t ? end : undefined; s.at = t;
    }
    const lack = count - cut().length; if (lack > 0 && s.done.length && !s.whole) { const l = await this.fetchCandles(symbol, tf, s.done[0].time, lack, true); if (l.length) take(l); else s.whole = true; }
    return cut();
  }
  async history(symbol: string, tf: Tf, to: number, count: number, urgent: Urgency = false): Promise<Candle[]> {
    this.ready(); const m = this.market(symbol).symbol, have = this.b!.timeframes; count = Math.max(1, Math.min(5000, Math.floor(count) || 500));
    if (have[tf]) return this.b!.scarce ? this.sparing(m, tf, to, count, urgent) : this.fetchCandles(m, tf, to, count, urgent);
    const from = [...TFS].filter((x) => have[x] && TF_SECONDS[x] < TF_SECONDS[tf] && (tf === 'M' ? x !== 'W' : TF_SECONDS[tf] % TF_SECONDS[x] === 0)).sort((a, b) => TF_SECONDS[b] - TF_SECONDS[a])[0]; // months are not whole weeks
    if (!from) throw new Error(`${this.b!.name} has no ${tf} candles, and none small enough to build them from`);
    const per = Math.ceil(TF_SECONDS[tf] / TF_SECONDS[from]), days = TF_SECONDS[from] >= 86400, want = Math.min(5000, (count + 1) * per), small = await (this.b!.scarce ? this.sparing(m, from, to, want, urgent) : days && count > 5 ? this.days(m, from, to, want, urgent) : this.fetchCandles(m, from, to, want, urgent)), out: Candle[] = []; let at = NaN;
    for (const c of small) { const s = bucketStart(c.time, tf), l = out[out.length - 1]; if (s !== at) { at = s; out.push({ ...c, time: days ? c.time : s }); } else { l.high = Math.max(l.high, c.high); l.low = Math.min(l.low, c.low); l.close = c.close; l.volume += c.volume; } }
    return (out.length > 1 && small.length >= (count + 1) * per ? out.slice(1) : out).slice(-count); // the oldest may be missing its first part
  }
  private watched(): Set<string> { const s = new Set<string>(); for (const k of this.subs.keys()) { try { s.add(this.market(k.split('|')[0]).symbol); } catch { /* not a market here */ } } return s; }
  subscribe(symbol: string, tf: Tf): void { const k = `${symbol}|${tf}`; this.subs.set(k, (this.subs.get(k) || 0) + 1); if (this.subs.get(k) === 1) void this.refresh(k); }
  unsubscribe(symbol: string, tf: Tf): void { const k = `${symbol}|${tf}`, n = (this.subs.get(k) || 0) - 1; if (n > 0) { this.subs.set(k, n); return; } this.subs.delete(k); this.cur.delete(k); this.read.delete(k); }
  /** Reads the newest candles, so the forming one starts where the broker says it does and the finished one ends with its numbers. */
  private async refresh(k: string) {
    const t = this.now(); if (this.stopped || !this.markets_.size || this.state === 'login-expired' || t - (this.read.get(k) || 0) < 2000) return; this.read.set(k, t);
    const [symbol, tf] = k.split('|') as [string, Tf];
    try {
      const got = await this.history(symbol, tf, Math.floor(t / 1000) + 60, 2, !!this.b!.scarce), now = got[got.length - 1]; if (!this.subs.has(k) || !now) return;
      const was = this.cur.get(k), done = was && now.time > was.time ? got.find((c) => c.time === was.time) : undefined;
      if (done) this.emit('bar', symbol, tf, done); this.cur.set(k, now); this.emit('bar', symbol, tf, now);
    } catch { /* tried again on the next round */ }
  }
  private onPrice(p: BrokerPrice) {
    if (!p || !real(p.bid) || !real(p.ask) || p.bid <= 0 || p.ask <= 0 || !this.markets_.has(p.symbol)) return;
    const at = this.now(), was = this.last.get(p.symbol), m = this.market(p.symbol), of = (x: BrokerPrice) => (this.b!.candlesFrom === 'bid' ? x.bid : this.b!.candlesFrom === 'last' && real(x.last) ? x.last : Number(((x.bid + x.ask) / 2).toFixed(m.digits)));
    this.last.set(p.symbol, { ...p, at }); if (p.open === false) return; this.lastTick = at;
    if (p.late) { if (!was || of(was) !== of(p)) this.emit('tick', p.symbol, of(p)); return; } // a late price belongs to a candle 20 minutes ago: the candles are read again every two minutes instead
    const price = of(p), same = !!was && of(was) === price, told = new Set<string>();
    for (const k of this.subs.keys()) {
      const [symbol, tf] = k.split('|') as [string, Tf]; let hit = false; try { hit = this.market(symbol).symbol === p.symbol; } catch { /* not this one */ } if (!hit) continue;
      if (!same && !told.has(symbol)) { told.add(symbol); this.emit('tick', symbol, price); }
      const c = this.cur.get(k); if (!c) { void this.refresh(k); continue; }
      if (at / 1000 >= barEnd(c.time, tf)) { if (at / 1000 - barEnd(c.time, tf) < 60 || at - (this.read.get(k) || 0) > 30000) void this.refresh(k); continue; } // a new candle has begun: the broker says where
      if (same) continue; const next = { ...c, high: Math.max(c.high, price), low: Math.min(c.low, price), close: price }; this.cur.set(k, next); this.emit('bar', symbol, tf, next);
    }
  }
  private async price(symbol: string): Promise<BrokerPrice> {
    this.ready(); const m = this.market(symbol), had = this.last.get(m.symbol); if (had && this.now() - had.at < 2500) return had;
    const p = (await this.run(() => this.b!.prices(this.kit, [m.symbol]))).find((x) => x.symbol === m.symbol);
    if (!p || !(p.bid > 0) || !(p.ask > 0)) throw new Error(`${this.b!.name} has no price for ${symbol} right now`); this.last.set(m.symbol, { ...p, at: this.now() }); return p;
  }
  async quote(symbol: string) { const p = await this.price(symbol); return { bid: p.bid, ask: p.ask }; }
  latest(symbol: string) { try { const p = this.last.get(this.market(symbol).symbol); return p && this.now() - p.at < 10000 ? { bid: p.bid, ask: p.ask } : undefined; } catch { return undefined; } }
  async depth(symbol: string): Promise<Depth> {
    this.ready(); const m = this.market(symbol), at = Math.floor(this.now() / 1000);
    if (!this.b!.depth) { const p = await this.price(symbol); return { symbol: m.symbol, bids: [], asks: [], bid: p.bid, ask: p.ask, at, note: `${this.b!.name} does not send its depth.` }; }
    const d = await this.run(() => this.b!.depth!(this.kit, m.symbol)); return { symbol: m.symbol, bids: d.bids, asks: d.asks, bid: d.bids[0]?.price, ask: d.asks[0]?.price, at, note: d.note };
  }

  // ---- the account
  private asked = new Map<string, Promise<BrokerMarket>>();
  /** A market with its sizes and currency, for a broker that only gives those one market at a time. */
  private full(symbol: string): Promise<BrokerMarket> {
    const m = this.market(symbol); if (!this.b!.more) return Promise.resolve(m); const had = this.asked.get(m.symbol); if (had) return had;
    const p = this.run(() => this.b!.more!(this.kit, m.symbol)).then((x) => { const all = { ...m, ...x, own: { ...m.own, ...x.own }, symbol: m.symbol }; this.markets_.set(m.symbol, all); return all; }); p.catch(() => this.asked.delete(m.symbol)); this.asked.set(m.symbol, p); return p;
  }
  private rates = new Map<string, { at: number; v: MoneyRate }>(); private had: { at: number; t: BotTrades } | null = null;
  accountKey() { return this.kind ? `${this.mode}-${this.kind}` : undefined; }
  async trades(): Promise<BotTrades> {
    this.ready(); const at = Math.floor(this.now() / 1000); if (!this.b!.account) return { positions: [], deals: [], at };
    if (this.b!.speed?.minute && this.had && this.now() - this.had.at < 30000 && !this.trading) return this.had.t; // a slow lane: do not spend it on the account
    const a = await this.run(() => this.b!.account!(this.kit)); this.kind = a.demo === true ? 'demo' : 'live'; this.home = String(a.currency || '');
    const id = (t: { kind: string; id: string }) => `${t.kind === 'order' ? 'o' : 'p'}${t.id}`;
    const t: BotTrades = { at, balance: a.balance, currency: this.home || undefined, openProfit: a.openProfit, accountKind: this.kind, ...(a.netting ? { netting: true } : {}),
      positions: a.trades.map(({ fromOrder, ...t }) => ({ ...t, id: id(t), label: isOwn(t.label) || this.d.mine.has(id(t)) || (fromOrder && this.d.mine.has(`o${fromOrder}`)) ? OWN_LABEL : t.label })), deals: (a.closed || []).map((x) => ({ ...x, positionId: `p${x.positionId}` })) as BotDeal[] };
    this.had = { at: this.now(), t }; return t;
  }
  async moneyRate(symbol: string): Promise<MoneyRate | null> {
    const m = await this.full(symbol); if (!m.currency || !this.b!.account) return null; if (!this.home) await this.trades();
    const per = m.perPoint ?? 1, key = m.currency, hit = this.rates.get(key); if (hit && this.now() - hit.at < 60000) return { ...hit.v, rate: hit.v.rate * per };
    const fx = [...this.markets_.values()].filter((x) => x.base && x.currency), by = new Map(fx.map((x) => [`${x.base}${x.currency}`, x.symbol])), legs = conversionLegs(fx.map((x) => ({ symbol: `${x.base}${x.currency}`, base: x.base!, quote: x.currency! })), m.currency, this.home); if (!legs) return null;
    const v = { rate: await rateOf(legs, async (x) => { const q = await this.quote(by.get(x)!); return (q.bid + q.ask) / 2; }), from: m.currency, to: this.home }; this.rates.set(key, { at: this.now(), v }); return { ...v, rate: v.rate * per };
  }
  async volumeRules(symbol: string): Promise<VolumeRules> { const m = await this.full(symbol); return { min: m.min, max: m.max, step: m.step, lot: m.lot, digits: m.digits }; }

  // ---- orders: only with the Trading switch on, only once this file has passed the order test, and only Boobook's own trades
  private lock() { if (!this.trading) throw new BrokerBlocked('trading is switched off'); if (this.viewOnly) throw new BrokerBlocked('this connection is view-only until it passes the order test on a demo account'); }
  private async order<T>(fn: () => Promise<T>): Promise<T> {
    this.lock(); this.ready();
    try { return await this.run(fn); }
    catch (e) { // the broker saying no is a clear no. A dropped line, a server fault or an answer that made no sense is not
      if (e instanceof BrokerBlocked || (e instanceof BrokerError && e.status >= 400 && e.status < 500 && e.status !== 408) || /^LOGIN EXPIRED/.test((e as Error).message) || (e as { refused?: boolean }).refused) throw e;
      throw new OrderUnknown(`${this.b!.name} did not answer clearly, so this may or may not have gone through. Check your open trades before trying again.`);
    } finally { this.emit('trades-changed'); }
  }
  private async own(id: string) {
    const a = await this.trades(), x = a.positions.find((p) => p.id === id); if (!x) throw new Error('That trade is no longer open.'); if (!isOwn(x.label) && (!this.manageOthers || this.testing)) throw new Error(NOT_OURS); return { ...x, id: id.slice(1) } as BrokerTrade;
  }
  async placeOrder(plan: OrderPlan) {
    this.lock(); const m = await this.full(plan.symbol);
    const r = await this.order(() => this.b!.place!(this.kit, { type: plan.type, symbol: m.symbol, side: plan.side, volume: plan.volume, entry: plan.entry, stopLoss: plan.stopLoss, takeProfit: plan.takeProfit, digits: m.digits, tag: OWN_LABEL }));
    const positionId = r?.tradeId ? `p${r.tradeId}` : undefined, orderId = r?.orderId ? `o${r.orderId}` : undefined; for (const i of [positionId, orderId]) if (i) this.d.mine.add(i);
    return { status: r?.filled ? 'filled' : 'accepted', positionId, orderId };
  }
  async amendOwn(id: string, change: AmendChange) { this.lock(); if (change.trailing && !this.b!.trails) throw new Error(`A trailing stop is not part of the ${this.b!.name} connection.`); const t = await this.own(id), { trailing, ...rest } = change; const r = await this.order(() => this.b!.change!(this.kit, t, this.b!.trails ? change : rest)); if (r?.id && r.id !== t.id && this.d.mine.has(id)) this.d.mine.add(`${id[0]}${r.id}`); return { status: 'changed' }; }
  async closeOwn(id: string, volume?: number) { this.lock(); const t = await this.own(id); await this.order(() => this.b!.close!(this.kit, t, volume !== undefined && volume < t.volume ? volume : undefined)); return { status: t.kind === 'order' ? 'cancelled' : 'closing' }; }
}
