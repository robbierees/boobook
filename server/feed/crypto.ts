// Free crypto prices with no broker and no key. VIEW ONLY: there is no account, so there is nothing to trade.
// Uses Binance's public market-data-only addresses (data-api.binance.vision and data-stream.binance.vision), from
// Binance's own docs (binance-spot-api-docs: rest-api.md, web-socket-streams.md, faqs/market_data_only.md):
//   GET /api/v3/exchangeInfo, /api/v3/klines, /api/v3/ticker/bookTicker, /api/v3/depth
//   wss://data-stream.binance.vision:443/ws/<symbol>@kline_<interval>
// `cryptoAllowed` below is the complete list of requests this file may send. Nothing here needs or sends a key.
import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type { OrderPlan, VolumeRules } from '../../shared/orders';
import type { BotTrades, Candle, Depth, FeedStatus, SymbolInfo, Tf } from '../../shared/types';
import { RateLimiter } from './allowlist';
import type { Feed } from './types';

export const CRYPTO_REST = 'https://data-api.binance.vision';
export const CRYPTO_STREAM = 'wss://data-stream.binance.vision:443/ws';
/** Binance's name for each Boobook timeframe (the `interval` values in its docs). */
export const CRYPTO_INTERVAL: Record<Tf, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '2h': '2h', '4h': '4h', D: '1d', W: '1w', M: '1M' };
/** Shown first, and used when a chart is on a market crypto does not have. */
export const CRYPTO_STARTERS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'];

const ALLOWED = new Set(['/api/v3/exchangeInfo', '/api/v3/klines', '/api/v3/ticker/bookTicker', '/api/v3/depth']);
export function cryptoAllowed(method: string, path: string): boolean { return method === 'GET' && ALLOWED.has(path); }

export type CryptoFetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<any> }>;
export interface SocketLike { on(ev: string, fn: (...a: any[]) => void): unknown; close(): void; terminate?: () => void }
export type SocketFactory = (url: string) => SocketLike;

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const NO_ACCOUNT = 'Free crypto prices have no account behind them, so there is nothing to trade. Connect a broker to place orders.';
interface Market { name: string; base: string; digits: number; step: number; min: number }

export class CryptoFeed extends EventEmitter implements Feed {
  mode = 'crypto' as const;
  trading = false;
  manageOthers = false;
  viewOnly = true;
  private state: FeedStatus['state'] = 'stopped';
  private detail = '';
  private stopped = true;
  private markets = new Map<string, Market>();
  private subs = new Map<string, { symbol: string; tf: Tf; sock: SocketLike | null; retry: ReturnType<typeof setTimeout> | null; tries: number; lastAt: number }>();
  private lastTick = 0;
  private histLimit = new RateLimiter(8); // Binance allows far more; this just keeps Boobook polite
  private otherLimit = new RateLimiter(10);
  private watchdog: ReturnType<typeof setInterval> | null = null;

  constructor(private fetchImpl: CryptoFetch = (globalThis as any).fetch, private socket: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike, private now: () => number = Date.now) { super(); }

  private setState(s: FeedStatus['state'], detail = '') { if (this.state === s && this.detail === detail) return; this.state = s; this.detail = detail; this.emit('status'); }
  status(): FeedStatus { return { mode: 'crypto', state: this.state, detail: this.detail, lastTickAt: this.lastTick, marketOpen: true, stale: false }; } // crypto never closes

  private async get(path: string, query: Record<string, string>) {
    if (!cryptoAllowed('GET', path)) throw new Error(`Blocked: GET ${path} is not on the crypto allow-list`);
    const res = await this.fetchImpl(`${CRYPTO_REST}${path}?${new URLSearchParams(query)}`);
    if (res.status === 451 || res.status === 403) throw new Error('This free crypto source is not available from your region. Connect a broker for real prices instead.');
    if (res.status === 429 || res.status === 418) throw new Error('The crypto source says too many requests. Slowing down');
    if (!res.ok) { let why = ''; try { why = String((await res.json())?.msg || ''); } catch { /* no body */ } throw new Error(`The crypto source answered ${res.status}${why ? `: ${why}` : ''}`); }
    return res.json();
  }

  private ready: Promise<void> = Promise.resolve();
  async start(): Promise<void> { this.ready = this.load(); return this.ready; }
  /** Waits for the market list, so a chart that asks in the first second is not told its market does not exist. */
  private async loaded() { await this.ready.catch(() => undefined); }
  private async load(): Promise<void> {
    this.stopped = false;
    this.setState('connecting');
    try {
      await this.otherLimit.wait();
      const info = await this.get('/api/v3/exchangeInfo', { permissions: 'SPOT', symbolStatus: 'TRADING' });
      this.markets.clear();
      for (const s of info?.symbols || []) {
        if (s?.quoteAsset !== 'USDT' || s?.status !== 'TRADING' || !s.symbol) continue; // US-dollar-priced pairs keep the list readable
        const tick = String((s.filters || []).find((f: any) => f.filterType === 'PRICE_FILTER')?.tickSize || '0.01');
        const lot = (s.filters || []).find((f: any) => f.filterType === 'LOT_SIZE') || {};
        const digits = tick.includes('.') ? tick.replace(/0+$/, '').split('.')[1]?.length || 0 : 0;
        this.markets.set(s.symbol, { name: s.symbol, base: String(s.baseAsset || ''), digits: Math.min(8, digits), step: num(lot.stepSize) || 0.00001, min: num(lot.minQty) });
      }
      if (!this.markets.size) throw new Error('The crypto source sent no markets');
      this.setState('live');
      for (const [key, s] of this.subs) { if (this.markets.has(s.symbol)) this.open(key); else this.subs.delete(key); }
      this.watchdog = setInterval(() => this.check(), 5000); (this.watchdog as any).unref?.();
    } catch (e) {
      this.setState('down', (e as Error).message);
      throw e;
    }
  }
  stop(): void {
    this.stopped = true;
    if (this.watchdog) clearInterval(this.watchdog);
    for (const s of this.subs.values()) { if (s.retry) clearTimeout(s.retry); try { s.sock?.close(); } catch { /* already closed */ } s.sock = null; }
    this.subs.clear();
    this.setState('stopped');
  }

  private market(symbol: string): Market {
    const m = this.markets.get(String(symbol).toUpperCase().replace(/[^A-Z0-9]/g, ''));
    if (!m) throw new Error(`${symbol} is not a crypto market here. Search for one such as BTCUSDT.`);
    return m;
  }
  async symbols(): Promise<SymbolInfo[]> {
    await this.loaded();
    const rank = (n: string) => { const i = CRYPTO_STARTERS.indexOf(n); return i < 0 ? 99 : i; };
    return [...this.markets.values()].map((m) => ({ name: m.name, description: `${m.base} in US dollars (USDT) · Crypto`, digits: m.digits })).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  }

  async history(symbol: string, tf: Tf, to: number, count: number, urgent = false): Promise<Candle[]> {
    await this.loaded();
    const m = this.market(symbol);
    await this.histLimit.wait(urgent);
    const q: Record<string, string> = { symbol: m.name, interval: CRYPTO_INTERVAL[tf], limit: String(Math.max(1, Math.min(1000, Math.round(count)))) };
    if (to * 1000 < this.now()) q.endTime = String(to * 1000 - 1); // candles that START before `to`
    const rows = await this.get('/api/v3/klines', q);
    return (Array.isArray(rows) ? rows : []).map((r: any[]) => ({ time: Math.floor(num(r[0]) / 1000), open: num(r[1]), high: num(r[2]), low: num(r[3]), close: num(r[4]), volume: num(r[5]) })).filter((c) => c.time < to && c.open > 0);
  }

  // ---- live candles: one small stream per chart
  subscribe(symbol: string, tf: Tf): void {
    const name = String(symbol).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!name || (this.markets.size && !this.markets.has(name))) return; // not a crypto market: nothing to stream
    const key = `${name}|${tf}`;
    if (this.subs.has(key)) return;
    this.subs.set(key, { symbol: name, tf, sock: null, retry: null, tries: 0, lastAt: this.now() });
    if (!this.stopped && this.state !== 'connecting') this.open(key);
  }
  unsubscribe(symbol: string, tf: Tf): void {
    const key = `${String(symbol).toUpperCase()}|${tf}`, s = this.subs.get(key);
    if (!s) return;
    if (s.retry) clearTimeout(s.retry);
    this.subs.delete(key);
    try { s.sock?.close(); } catch { /* already closed */ }
  }
  private open(key: string) {
    const s = this.subs.get(key);
    if (!s || s.sock || this.stopped) return;
    const sock = this.socket(`${CRYPTO_STREAM}/${s.symbol.toLowerCase()}@kline_${CRYPTO_INTERVAL[s.tf]}`);
    s.sock = sock; s.lastAt = this.now();
    sock.on('message', (raw: unknown) => {
      let k: any; try { k = JSON.parse(String(raw))?.k; } catch { return; }
      if (!k || this.subs.get(key) !== s) return;
      if (s.tries) { s.tries = 0; this.emit('reconnected'); } // read again the candles missed while it was away
      s.lastAt = this.lastTick = this.now();
      if (this.state !== 'live') this.setState('live');
      const bar: Candle = { time: Math.floor(num(k.t) / 1000), open: num(k.o), high: num(k.h), low: num(k.l), close: num(k.c), volume: num(k.v) };
      if (!(bar.open > 0)) return;
      this.emit('tick', s.symbol, bar.close);
      this.emit('bar', s.symbol, s.tf, bar);
    });
    const lost = () => {
      if (s.sock !== sock) return;
      s.sock = null;
      if (this.stopped || this.subs.get(key) !== s) return;
      s.tries++;
      if (this.state === 'live') this.setState('reconnecting', 'The crypto price stream dropped. Reconnecting');
      s.retry = setTimeout(() => { s.retry = null; this.open(key); }, Math.min(30000, 1000 * 2 ** Math.min(5, s.tries - 1)));
      (s.retry as any).unref?.();
    };
    sock.on('close', lost);
    sock.on('error', () => { try { sock.close(); } catch { /* already closed */ } lost(); });
  }
  /** A stream that has gone quiet for 60 seconds is closed and opened again. */
  private check() {
    for (const s of this.subs.values()) if (s.sock && this.now() - s.lastAt > 60000) { const dead = s.sock; try { (dead.terminate || dead.close).call(dead); } catch { /* already closed */ } }
  }

  // ---- prices and depth
  async quote(symbol: string): Promise<{ bid: number; ask: number }> {
    await this.loaded();
    const m = this.market(symbol);
    await this.otherLimit.wait();
    const r = await this.get('/api/v3/ticker/bookTicker', { symbol: m.name });
    return { bid: num(r?.bidPrice), ask: num(r?.askPrice) };
  }
  async depth(symbol: string): Promise<Depth> {
    await this.loaded();
    const m = this.market(symbol);
    await this.otherLimit.wait();
    const r = await this.get('/api/v3/depth', { symbol: m.name, limit: '10' });
    const side = (rows: unknown) => (Array.isArray(rows) ? rows : []).map((x: any) => ({ price: num(x?.[0]), size: num(x?.[1]) })).filter((x) => x.price > 0);
    const bids = side(r?.bids), asks = side(r?.asks);
    return { symbol: m.name, bids, asks, bid: bids[0]?.price, ask: asks[0]?.price, at: Math.floor(this.now() / 1000), note: 'Binance spot order book (public data)' };
  }

  // ---- no account, so no trades and no orders
  async moneyRate() { return null; } // there is no account to convert to
  async trades(): Promise<BotTrades> { return { positions: [], deals: [], at: Math.floor(this.now() / 1000) }; }
  async volumeRules(symbol: string): Promise<VolumeRules> { await this.loaded(); const m = this.market(symbol); return { min: m.min || undefined, step: m.step, digits: m.digits }; }
  async placeOrder(_plan: OrderPlan): Promise<{ status: string }> { throw new Error(NO_ACCOUNT); }
  async closeOwn(_id: string, _volume?: number): Promise<{ status: string }> { throw new Error(NO_ACCOUNT); }
  async amendOwn(_id: string, _stopLoss: number, _takeProfit: number | undefined, _trailing?: boolean): Promise<{ status: string }> { throw new Error(NO_ACCOUNT); }
}
