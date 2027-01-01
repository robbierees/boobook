import { createHash } from 'node:crypto';
// cTrader live feed over the official JSON WebSocket (port 5036). VIEW ONLY.
// - Every outgoing message goes through guardOutgoing() (see allowlist.ts). There is no order code.
// - Uses its own connection, separate from the bot's.
// - Reads the bot's current token from disk on every connect. It NEVER refreshes the token and
//   NEVER runs the authorisation flow. If the token is rejected it re-reads the file once, and if
//   that is rejected too it shows LOGIN EXPIRED and stops.
// - Heartbeat every 8 seconds (the rule is at least every 10).
// - At most 2 history requests and 10 other requests per second (stricter than cTrader's own 5 / 50).
import { swapFromCtrader, type SwapInfo } from '../../shared/positioning';
import { EventEmitter } from 'node:events';
import { conversionLegs, currencyName, rateOf, type MoneyRate, type Pair } from '../../shared/money';
import WebSocket from 'ws';
import { NOT_OURS, OWN_LABEL, OrderUnknown, isOwn, type AmendChange, type OrderPlan, type VolumeRules } from '../../shared/orders';
import type { Fill } from '../../shared/history';
import type { BotDeal, BotPosition, BotTrades, Candle, FeedStatus, SymbolInfo, Tf, Depth } from '../../shared/types';
import { TF_SECONDS, aggregate, bucketStart, mergeCandles } from '../../shared/timeframes';
import { marketOpenAt, sessionOpenSince, type MarketHoliday, type TradingHours } from '../../shared/sessions';
import type { Feed } from './types';
import { guardOutgoing, HANDLED_INCOMING, HISTORY_TYPES, RateLimiter, type OutMsg, BlockedMessageError, type Urgency } from './allowlist';
import { readCreds, type Creds } from './token';
import { log } from '../store';

const HOSTS = { demo: 'demo.ctraderapi.com', live: 'live.ctraderapi.com' } as const;
const JSON_PORT = 5036;
const HEARTBEAT_MS = 8000;
// ProtoOATrendbarPeriod numbers from the official reference
const PERIOD: Record<Tf, number> = { '1m': 1, '5m': 5, '15m': 7, '30m': 8, '1h': 9, '2h': 9, '4h': 10, D: 12, W: 13, M: 14 }; // the broker has no 2-hour candle: ours is built from its 1-hour ones
const PERIOD_TF: Record<number, Tf> = { 1: '1m', 5: '5m', 7: '15m', 8: '30m', 9: '1h', 10: '4h', 12: 'D', 13: 'W', 14: 'M' };
const PRICE_SCALE = 100000; // prices arrive in 1/100000 of a unit
const TOKEN_ERRORS = new Set(['CH_ACCESS_TOKEN_INVALID', 'OA_AUTH_TOKEN_EXPIRED']);
// first guess at how far back one history request may reach; halved automatically if the server objects
const WINDOW: Record<Tf, number> = { '1m': 2 * 86400, '5m': 7 * 86400, '15m': 21 * 86400, '30m': 30 * 86400, '1h': 60 * 86400, '2h': 60 * 86400, '4h': 240 * 86400, D: 2 * 365 * 86400, W: 5 * 365 * 86400, M: 25 * 365 * 86400 };

interface Pending { resolve: (p: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout; /** an order message: 'answer' = the first reply settles it; 'fill' = wait until it is really filled or refused */ order?: 'answer' | 'fill'; orderId?: string; /** part of it was filled so far */ part?: any }
const NO_ANSWER = 'The broker did not answer, so this may or may not have gone through. Check your open trades before trying again.';
type SocketLike = { send(data: string): void; close(): void; readyState: number; on(ev: string, cb: (...a: any[]) => void): void };

export const CTRADER_HISTORY_PER_SECOND = 2;

/** ProtoOAHoliday, as documented: days since 1970, and seconds from that day's midnight in its own time zone. No times given = the whole day. */
export function holidaysOf(list: any): MarketHoliday[] {
  return (Array.isArray(list) ? list : []).flatMap((x: any) => { const day = Number(x?.holidayDate), a = Number(x?.startSecond ?? 0), b = Number(x?.endSecond ?? 0); return Number.isFinite(day) && day > 0 && Number.isFinite(a) && Number.isFinite(b) ? [{ name: String(x.name || x.description || 'Holiday').slice(0, 80), tz: String(x.scheduleTimeZone || 'UTC'), day, yearly: x.isRecurring === true, start: Math.max(0, a), end: b > a ? b : 86400 }] : []; });
}

export class CTraderFeed extends EventEmitter implements Feed {
  mode = 'ctrader' as const;
  private ws: SocketLike | null = null;
  private state: FeedStatus['state'] = 'stopped';
  private detail = '';
  private lastTick = 0;
  private seq = 0;
  private pending = new Map<string, Pending>();
  private hb: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private retries = 0;
  private stopped = true;
  private rereadDone = false;
  private accountId = 0;
  private symbolsByName = new Map<string, { id: number; info: SymbolInfo; /** ids of the two currencies: what is bought and what it is priced in */ base?: string; quote?: string }>();
  private depositAsset = ''; // id of the account's currency
  private symbolsById = new Map<number, string>();
  private digitsLoaded = new Set<number>();
  private digitsBusy = new Map<number, Promise<void>>(); // everyone who asks while the answer is on its way waits for the same answer
  private hours = new Map<number, TradingHours>(); // each watched market's own trading hours, from the broker
  private hoursAsked = new Set<number>();
  private hoursAt = new Map<number, number>();
  private subs = new Map<string, number>(); // "symbol|tf" -> count
  private spotSubs = new Set<number>();
  private why = ''; // what the broker said just before it closed the connection
  private bids = new Map<number, number>();
  private asks = new Map<number, number>();
  // depth of market: one market at a time, dropped again when nobody has looked for 30 seconds
  private depthId: number | null = null;
  private depthBook = new Map<string, { price: number; size: number; side: 'bid' | 'ask' }>();
  private depthSeen = 0;
  private depthTimer: ReturnType<typeof setInterval> | null = null;
  // cTrader documents 5 history requests a second per connection, but it refused at 4 on 29/12/2026 (BLOCKED_PAYLOAD_TYPE). 2 is proven; do not raise it without testing.
  private limitHistory = new RateLimiter(CTRADER_HISTORY_PER_SECOND);
  private limitOther = new RateLimiter(10);
  private everConnected = false;

  constructor(private tokenFile: string, private makeSocket: (url: string) => SocketLike = (url) => new WebSocket(url) as unknown as SocketLike) { super(); }

  status(): FeedStatus {
    const now = Date.now() / 1000;
    // open = at least one market being watched is inside its own trading hours (index markets shut for a break every day)
    let known = 0, since: number | null = null;
    for (const id of this.spotSubs) {
      const h = this.hours.get(id);
      if (!h) { void this.loadHours(id); continue; }
      known++;
      const t = sessionOpenSince(h, now);
      if (t !== null && (since === null || t < since)) since = t;
    }
    const open = marketOpenAt(now) && (known === 0 || known < this.spotSubs.size || since !== null);
    return { mode: 'ctrader', state: this.state, detail: this.detail, lastTickAt: this.lastTick, marketOpen: open, openSince: since !== null && known === this.spotSubs.size ? since * 1000 : undefined, stale: false };
  }
  private keepHours(id: number, y: any) {
    const list = Array.isArray(y?.schedule) ? y.schedule.map((i: any) => ({ start: Number(i.startSecond), end: Number(i.endSecond) })).filter((i: any) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start) : [];
    if (list.length) this.hours.set(id, { tz: typeof y.scheduleTimeZone === 'string' && y.scheduleTimeZone ? y.scheduleTimeZone : 'UTC', intervals: list, holidays: holidaysOf(y.holiday) });
    if (list.length) this.hoursAt.set(id, Date.now());
  }
  /** A market's weekly hours and coming holidays, as the broker has them. Read again after six hours. Message 2116, already on the allowed list. */
  async tradingHours(symbol: string): Promise<TradingHours | null> {
    const s = this.symbolsByName.get(symbol); if (!s) throw new Error(`Unknown symbol ${symbol}`);
    if (Date.now() - (this.hoursAt.get(s.id) ?? 0) > 6 * 3600000) { const r = await this.request(2116, { ctidTraderAccountId: this.accountId, symbolId: [s.id] }); this.keepHours(s.id, r.symbol?.[0]); this.hoursAsked.add(s.id); }
    return this.hours.get(s.id) ?? null;
  }
  private async loadHours(id: number) {
    if (this.hoursAsked.has(id) || this.state !== 'live') return;
    this.hoursAsked.add(id);
    try { const r = await this.request(2116, { ctidTraderAccountId: this.accountId, symbolId: [id] }); this.keepHours(id, r.symbol?.[0]); }
    catch { setTimeout(() => this.hoursAsked.delete(id), 60_000); }
  }
  private setState(s: FeedStatus['state'], detail = '') { this.state = s; this.detail = detail; this.emit('status'); }

  async start() { this.stopped = false; this.rereadDone = false; this.retries = 0; await this.connect(); }

  stop() {
    this.stopped = true;
    if (this.hb) clearInterval(this.hb);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.hb = null; this.retryTimer = null;
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
    this.failAll(new Error('stopped'));
    this.setState('stopped');
  }

  /** The ONLY place anything is written to the cTrader socket. */
  private rawSend(msg: OutMsg) {
    const text = guardOutgoing(msg, this.trading); // throws BlockedMessageError for anything not on the allow list
    if (!this.ws || this.ws.readyState !== 1) throw new Error('not connected');
    this.ws.send(text);
  }

  private async request(payloadType: number, payload: Record<string, unknown>, timeoutMs = 20000, urgent: Urgency = false, order?: 'answer' | 'fill'): Promise<any> {
    guardOutgoing({ payloadType, payload }, this.trading); // refuse early, before waiting in the queue
    await (HISTORY_TYPES.has(payloadType) ? this.limitHistory : this.limitOther).wait(urgent);
    const id = `m${++this.seq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const w = this.pending.get(id); this.pending.delete(id);
        reject(!order ? new Error('timeout') : new OrderUnknown(w?.orderId ? 'The broker accepted this but has not said that it was filled. Check your open trades before trying again.' : NO_ANSWER));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, order });
      try { this.rawSend({ clientMsgId: id, payloadType, payload }); } catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e as Error); }
    });
  }

  private failAll(e: Error) {
    for (const p of this.pending.values()) { clearTimeout(p.timer); if (p.part) p.resolve(p.part); else p.reject(p.order ? new OrderUnknown(NO_ANSWER) : e); }
    this.pending.clear();
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    let creds: Creds;
    try { creds = readCreds(this.tokenFile); } // fresh read on every connect
    catch (e) { this.setState('login-expired', (e as Error).message === 'KEY_FILE_NOT_READABLE' ? "No broker details yet. Add them in Settings, Connections" : "The broker details are incomplete. Check Settings, Connections"); return; }
    this.setState(this.everConnected ? 'reconnecting' : 'connecting', `cTrader ${creds.env}`);
    const ws = this.makeSocket(`wss://${HOSTS[creds.env]}:${JSON_PORT}`);
    this.ws = ws;
    ws.on('open', () => { this.login(creds).catch((e) => this.onLoginError(e as Error)); });
    ws.on('message', (data: unknown) => this.onMessage(String(data)));
    ws.on('error', () => { /* the close event follows */ });
    ws.on('close', (code?: unknown) => { if (this.ws === ws) { if (this.state === 'live') log(`feed: the broker connection closed (${String(this.why || code || 'no reason given').slice(0, 120)}). Connecting again.`); this.why = ''; this.onClose(); } });
  }

  private async login(creds: Creds) {
    await this.request(2100, { clientId: creds.clientId, clientSecret: creds.clientSecret });
    this.hb = setInterval(() => { try { this.rawSend({ payloadType: 51, payload: {} }); } catch { /* socket gone; close handler deals with it */ } }, HEARTBEAT_MS);
    const list = await this.request(2149, { accessToken: creds.accessToken });
    const accounts: any[] = list.ctidTraderAccount || [];
    const acct = accounts.find((a) => String(a.traderLogin) === creds.accountLogin) || accounts.find((a) => String(a.ctidTraderAccountId) === creds.accountLogin);
    if (!acct) throw new Error('ACCOUNT_NOT_FOUND');
    this.accountId = Number(acct.ctidTraderAccountId);
    await this.request(2102, { ctidTraderAccountId: this.accountId, accessToken: creds.accessToken });
    const sy = await this.request(2114, { ctidTraderAccountId: this.accountId, includeArchivedSymbols: false });
    this.symbolsByName.clear(); this.symbolsById.clear(); this.depositAsset = ''; this.rateCache.clear();
    for (const s of sy.symbol || []) {
      if (s.enabled === false || !s.symbolName) continue;
      const old = this.symbolsByName.get(s.symbolName);
      this.symbolsByName.set(s.symbolName, { id: Number(s.symbolId), info: { name: s.symbolName, description: s.description, digits: old?.info.digits ?? 2 }, base: s.baseAssetId != null ? String(s.baseAssetId) : undefined, quote: s.quoteAssetId != null ? String(s.quoteAssetId) : undefined });
      this.symbolsById.set(Number(s.symbolId), s.symbolName);
    }
    const wasReconnect = this.everConnected;
    this.everConnected = true; this.retries = 0; this.rereadDone = false;
    this.lastTick = Date.now();
    this.envKind = creds.env;
    this.setState('live', `cTrader ${creds.env}`);
    // restore live subscriptions
    this.spotSubs.clear(); this.bids.clear(); this.asks.clear(); // prices from before a break are never used again
    for (const k of this.subs.keys()) { const [symbol, tf] = k.split('|') as [string, Tf]; this.liveSubscribe(symbol, tf).catch(() => undefined); }
    if (wasReconnect) this.emit('reconnected'); // the app refills any candles missed while away
  }

  private onLoginError(e: Error) {
    const code = (e as any).code || e.message;
    if (TOKEN_ERRORS.has(code)) return this.tokenRejected();
    this.detail = `Login failed: ${String(code).slice(0, 60)}`;
    try { this.ws?.close(); } catch { /* ignore */ }
  }

  /** Token refused: re-read the bot's file ONCE (the bot may have renewed it). Never renew it ourselves. */
  private tokenRejected() {
    if (this.hb) clearInterval(this.hb);
    this.hb = null;
    const ws = this.ws; this.ws = null;
    try { ws?.close(); } catch { /* ignore */ }
    this.failAll(new Error('token rejected'));
    if (!this.rereadDone && !this.stopped) {
      this.rereadDone = true;
      setTimeout(() => { this.connect().catch(() => undefined); }, 1500);
      return;
    }
    this.stopped = true;
    this.setState('login-expired', 'cTrader refused the bot\'s current token. Not renewing it (that could break the bot).');
  }

  private onClose() {
    this.depthId = null; this.depthBook.clear();
    if (this.hb) clearInterval(this.hb);
    this.hb = null; this.ws = null;
    this.failAll(new Error('connection closed'));
    if (this.stopped || this.state === 'login-expired') return;
    this.retries++;
    const wait = Math.min(30000, 1000 * 2 ** Math.min(this.retries, 5));
    this.setState('reconnecting', this.detail || 'Connection lost');
    this.retryTimer = setTimeout(() => { this.connect().catch(() => undefined); }, wait);
  }

  private onMessage(text: string) {
    let m: any;
    try { m = JSON.parse(text); } catch { return; }
    const type = Number(m.payloadType);
    if (!Object.prototype.hasOwnProperty.call(HANDLED_INCOMING, type)) return; // not something a viewer needs: dropped unread
    const p = m.payload || {};
    if (type === 50 || type === 2142) {
      const err = Object.assign(new Error(String(p.errorCode || 'ERROR')), { code: String(p.errorCode || 'ERROR') });
      const pend = m.clientMsgId ? this.pending.get(m.clientMsgId) : undefined;
      if (pend) { clearTimeout(pend.timer); this.pending.delete(m.clientMsgId); pend.reject(err); }
      else if (TOKEN_ERRORS.has(err.code)) this.tokenRejected();
      return;
    }
    if (type === 2147) { this.tokenRejected(); return; } // token invalidated (e.g. the bot renewed it)
    if (type === 2148 || type === 2164) { this.why = `message ${type} ${String(p.reason || '')}`; try { this.ws?.close(); } catch { /* ignore */ } return; }
    if (type === 2131) { this.onSpot(p); return; }
    if (type === 2155) { // depth of market changed (field names from the official ProtoOADepthEvent / ProtoOADepthQuote definitions)
      if (Number(p.symbolId) !== this.depthId) return;
      for (const id of p.deletedQuotes || []) this.depthBook.delete(String(id));
      for (const q of p.newQuotes || []) {
        const side = q.bid != null ? 'bid' : q.ask != null ? 'ask' : null;
        if (side) this.depthBook.set(String(q.id), { price: Number(side === 'bid' ? q.bid : q.ask) / PRICE_SCALE, size: Number(q.size || 0) / 100, side });
      }
      return;
    }
    if (type === 2126 || type === 2132) { // the account changed, or the broker refused an order
      if (Number(p.ctidTraderAccountId) !== this.accountId) return;
      const oid = p.order?.orderId ?? p.orderId, is = (n: number, name: string) => p.executionType === n || p.executionType === name;
      let key: string | undefined = m.clientMsgId && this.pending.has(m.clientMsgId) ? m.clientMsgId : undefined;
      if (!key && oid != null) for (const [k, w] of this.pending) if (w.orderId === String(oid)) key = k; // later news about an order we are waiting on
      const pend = key ? this.pending.get(key) : undefined;
      const refused = type === 2132 || p.executionType === 7 || p.executionType === 'ORDER_REJECTED' || p.executionType === 8 || p.executionType === 'ORDER_CANCEL_REJECTED';
      if (pend) {
        const fill = pend.order === 'fill', settle = () => { clearTimeout(pend.timer); this.pending.delete(key!); };
        if (fill && !refused && is(2, 'ORDER_ACCEPTED')) { if (oid != null) pend.orderId = String(oid); } // passed the first checks only: it can still be refused
        else if (fill && is(11, 'ORDER_PARTIAL_FILL')) { // give the rest a moment to arrive
          if (oid != null) pend.orderId = String(oid);
          pend.part = p; clearTimeout(pend.timer); pend.timer = setTimeout(() => { this.pending.delete(key!); pend.resolve(p); }, 2500);
        }
        else if (fill && pend.part && (refused || is(5, 'ORDER_CANCELLED') || is(6, 'ORDER_EXPIRED'))) { settle(); pend.resolve(pend.part); }
        else if (fill && (is(5, 'ORDER_CANCELLED') || is(6, 'ORDER_EXPIRED'))) { settle(); pend.reject(new Error('The broker cancelled it before it was filled. Nothing changed.')); }
        else if (refused) { settle(); pend.reject(Object.assign(new Error(`The broker refused it: ${String(p.description || p.errorCode || 'no reason given').slice(0, 200)}`), { code: String(p.errorCode || 'REJECTED') })); }
        else { settle(); pend.resolve(p); }
      }
      this.emit('trades-changed');
      return;
    }
    if (type === 51) return;
    const pend = m.clientMsgId ? this.pending.get(m.clientMsgId) : undefined;
    if (pend) { clearTimeout(pend.timer); this.pending.delete(m.clientMsgId); pend.resolve(p); }
  }

  private toCandle(tb: any, fallbackClose?: number): Candle | null {
    if (tb.low == null || tb.utcTimestampInMinutes == null) return null;
    const low = Number(tb.low);
    const open = low + Number(tb.deltaOpen || 0), high = low + Number(tb.deltaHigh || 0);
    const close = tb.deltaClose != null ? low + Number(tb.deltaClose) : fallbackClose ?? open;
    return { time: Number(tb.utcTimestampInMinutes) * 60, open: open / PRICE_SCALE, high: high / PRICE_SCALE, low: low / PRICE_SCALE, close: close / PRICE_SCALE, volume: Number(tb.volume || 0) };
  }

  private onSpot(p: any) {
    const id = Number(p.symbolId);
    const name = this.symbolsById.get(id);
    if (!name) return;
    if (p.bid != null) this.bids.set(id, Number(p.bid));
    if (p.ask != null) this.asks.set(id, Number(p.ask));
    const bid = this.bids.get(id);
    this.lastTick = Date.now();
    if (bid != null && this.spotSubs.has(id)) this.emit('tick', name, bid / PRICE_SCALE); // a background look is not a live price for the screen
    for (const tb of p.trendbar || []) {
      const tf = PERIOD_TF[Number(tb.period)];
      const two = tf === '1h' && this.subs.has(`${name}|2h`);
      if (!tf || !(two || this.subs.has(`${name}|${tf}`))) continue;
      const c = this.toCandle(tb, bid);
      if (!c) continue;
      if (this.subs.has(`${name}|${tf}`)) this.emit('bar', name, tf, c);
      if (two) this.twoHour(name, c);
    }
  }

  /** The newest 1-hour candles of markets shown on 2h, so the live 2-hour candle includes its first hour. Filled by history(). */
  private hourBars = new Map<string, Candle[]>();
  private twoHour(name: string, c: Candle) {
    const held = this.hourBars.get(name); if (!held) return; // no history yet: wait, rather than show half a candle
    const next = mergeCandles(held, [c]).slice(-3); this.hourBars.set(name, next);
    const two = aggregate(next, '2h'); this.emit('bar', name, '2h', two[two.length - 1]);
  }
  private async twoHourHistory(symbol: string, to: number, count: number, urgent: Urgency): Promise<Candle[]> {
    const end = bucketStart(to - 1, '2h') + TF_SECONDS['2h']; // always whole pairs of hours
    let hours: Candle[] = [], t = end;
    for (let page = 0; page < 3 && hours.length < count * 2 + 1; page++) {
      const part = await this.history(symbol, '1h', t, Math.min(1000, count * 2 + 1 - hours.length), urgent);
      if (!part.length) break;
      hours = [...part, ...hours]; t = part[0].time;
    }
    if (end * 1000 > Date.now()) this.hourBars.set(symbol, hours.slice(-3));
    const out = aggregate(hours, '2h');
    if (hours.length && out[0].time !== hours[0].time) out.shift(); // its first hour may be missing
    return out.slice(-count);
  }

  async symbols(): Promise<SymbolInfo[]> { return [...this.symbolsByName.values()].map((s) => s.info).sort((a, b) => a.name.localeCompare(b.name)); }

  private async ensureDigits(symbol: string) {
    const s = this.symbolsByName.get(symbol);
    if (!s || this.digitsLoaded.has(s.id)) return;
    const asked = this.digitsBusy.get(s.id); if (asked) return asked;
    const ask = (async () => {
      try {
        const r = await this.request(2116, { ctidTraderAccountId: this.accountId, symbolId: [s.id] });
        const d = r.symbol?.[0]?.digits, now = this.symbolsByName.get(symbol) ?? s; // the list may have been read again meanwhile
        if (typeof d === 'number') { now.info.digits = d; this.digitsLoaded.add(s.id); }
        this.keepHours(s.id, r.symbol?.[0]); this.hoursAsked.add(s.id);
      } catch { /* not known yet: asked again next time, and nothing is rounded until it is */ } finally { this.digitsBusy.delete(s.id); }
    })();
    this.digitsBusy.set(s.id, ask);
    return ask;
  }

  async history(symbol: string, tf: Tf, to: number, count: number, urgent: Urgency = false): Promise<Candle[]> {
    const s = this.symbolsByName.get(symbol);
    if (this.state !== 'live') throw new Error(this.state === 'login-expired' ? 'LOGIN EXPIRED' : 'Feed not connected');
    if (!s) throw new Error(`Your broker has no market called ${symbol}.${/^[A-Z0-9]+\.AX$/i.test(symbol) ? ` Search for $${symbol} instead.` : ''}`);
    await this.ensureDigits(symbol);
    count = Math.min(count, urgent === false ? 4000 : 1000); // the history database asks for bigger pages, so it needs fewer of them
    if (tf === '2h') return this.twoHourHistory(symbol, to, count, urgent);
    const toMs = Math.min(to * 1000, Date.now() + TF_SECONDS[tf] * 1000);
    let window = Math.min(count > 1000 ? Infinity : WINDOW[tf], Math.ceil(count * TF_SECONDS[tf] * 1.6));
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const r = await this.request(2137, { ctidTraderAccountId: this.accountId, fromTimestamp: Math.max(0, toMs - window * 1000), toTimestamp: toMs, period: PERIOD[tf], symbolId: s.id, count }, 20000, urgent);
        const bars = ((r.trendbar || []) as any[]).map((tb) => this.toCandle(tb)).filter((c): c is Candle => !!c && c.time < to);
        bars.sort((a, b) => a.time - b.time);
        // never round to a guess: until the broker has said how many decimals this market has, its prices are left exactly as sent
        const m = 10 ** (this.digitsLoaded.has(s.id) ? this.symbolsByName.get(symbol)?.info.digits ?? 5 : 5);
        for (const c of bars) { c.open = Math.round(c.open * m) / m; c.high = Math.round(c.high * m) / m; c.low = Math.round(c.low * m) / m; c.close = Math.round(c.close * m) / m; }
        return bars.slice(-count);
      } catch (e) {
        if ((e as any).code === 'INCORRECT_BOUNDARIES') { window = Math.floor(window / 2); continue; }
        throw e;
      }
    }
    return [];
  }

  /** READ ONLY market data: the broker's depth of market for one market. Subscribes on first use and lets go after 30 quiet seconds. */
  async depth(symbol: string): Promise<Depth> {
    if (this.state !== 'live') throw new Error(this.state === 'login-expired' ? 'LOGIN EXPIRED' : 'Feed not connected');
    const s = this.symbolsByName.get(symbol);
    if (!s) throw new Error(`Unknown symbol ${symbol}`);
    this.depthSeen = Date.now();
    if (this.depthId !== s.id) {
      const old = this.depthId;
      this.depthId = s.id; this.depthBook.clear();
      if (old !== null) this.request(2158, { ctidTraderAccountId: this.accountId, symbolId: [old] }).catch(() => undefined);
      if (!this.spotSubs.has(s.id)) { this.spotSubs.add(s.id); await this.request(2127, { ctidTraderAccountId: this.accountId, symbolId: [s.id] }).catch(() => undefined); }
      await this.request(2156, { ctidTraderAccountId: this.accountId, symbolId: [s.id] }).catch((e) => { if ((e as any).code !== 'ALREADY_SUBSCRIBED') { this.depthId = null; throw e; } });
      if (!this.depthTimer) {
        this.depthTimer = setInterval(() => {
          if (this.depthId === null || Date.now() - this.depthSeen < 30000) return;
          const id = this.depthId; this.depthId = null; this.depthBook.clear();
          if (this.state === 'live') {
            this.request(2158, { ctidTraderAccountId: this.accountId, symbolId: [id] }).catch(() => undefined);
            const name = this.symbolsById.get(id);
            if (name && ![...this.subs.keys()].some((x) => x.startsWith(`${name}|`))) { this.dropSpot(id); this.request(2129, { ctidTraderAccountId: this.accountId, symbolId: [id] }).catch(() => undefined); }
          }
        }, 10000);
        this.depthTimer.unref?.();
      }
    }
    const rows = [...this.depthBook.values()];
    const merge = (side: 'bid' | 'ask') => {
      const m = new Map<number, number>();
      for (const r of rows) if (r.side === side) m.set(r.price, (m.get(r.price) || 0) + r.size);
      return [...m].map(([price, size]) => ({ price, size })).sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price)).slice(0, 15);
    };
    const bid = this.bids.get(s.id), ask = this.asks.get(s.id);
    return { symbol, bids: merge('bid'), asks: merge('ask'), bid: bid != null ? bid / PRICE_SCALE : undefined, ask: ask != null ? ask / PRICE_SCALE : undefined, at: Math.floor(Date.now() / 1000) };
  }

  /** READ ONLY: the bot's open positions, waiting orders and the last week's fills. Field names from the official message reference. */
  // ---------- orders placed by hand from the chart (only while the owner has trading switched on) ----------
  trading = false;
  manageOthers = false;
  private rulesCache = new Map<number, { at: number; v: VolumeRules }>();

  /** Stops watching a market and forgets its last price, so an old price can never be taken for a live one. */
  private dropSpot(id: number) { this.spotSubs.delete(id); this.bids.delete(id); this.asks.delete(id); }
  /** A background look: subscribes, reads one bid and ask, and unsubscribes. Never joins the watched list, so it cannot disturb the check for stale prices. */
  latest(symbol: string): { bid: number; ask: number } | undefined {
    const s = this.symbolsByName.get(symbol), b = s && this.bids.get(s.id), a = s && this.asks.get(s.id);
    return this.state === 'live' && s && this.spotSubs.has(s.id) && b != null && a != null ? { bid: b / PRICE_SCALE, ask: a / PRICE_SCALE } : undefined;
  }
  async peek(symbol: string): Promise<{ bid: number; ask: number }> {
    if (this.state !== 'live') throw new Error('Feed not connected');
    const s = this.symbolsByName.get(symbol); if (!s) throw new Error(`Unknown symbol ${symbol}`);
    if (this.spotSubs.has(s.id)) return this.quote(symbol);
    this.bids.delete(s.id); this.asks.delete(s.id);
    await this.request(2127, { ctidTraderAccountId: this.accountId, symbolId: [s.id] }).catch(() => undefined);
    try {
      for (let i = 0; i < 20; i++) { const b = this.bids.get(s.id), a = this.asks.get(s.id); if (b != null && a != null) return { bid: b / PRICE_SCALE, ask: a / PRICE_SCALE }; await new Promise((r) => setTimeout(r, 100)); }
      throw new Error('No live price for this market right now (it may be closed).');
    } finally {
      if (!this.spotSubs.has(s.id)) { this.bids.delete(s.id); this.asks.delete(s.id); if (this.state === 'live') this.request(2129, { ctidTraderAccountId: this.accountId, symbolId: [s.id] }).catch(() => undefined); }
    }
  }
  async quote(symbol: string): Promise<{ bid: number; ask: number }> {
    if (this.state !== 'live') throw new Error(this.state === 'login-expired' ? 'LOGIN EXPIRED' : 'Feed not connected');
    const s = this.symbolsByName.get(symbol); if (!s) throw new Error(`Unknown symbol ${symbol}`);
    if (!this.spotSubs.has(s.id)) { this.spotSubs.add(s.id); await this.request(2127, { ctidTraderAccountId: this.accountId, symbolId: [s.id] }).catch(() => undefined); }
    for (let i = 0; i < 30; i++) {
      const b = this.bids.get(s.id), a = this.asks.get(s.id);
      if (b != null && a != null) return { bid: b / PRICE_SCALE, ask: a / PRICE_SCALE };
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('No live price for this market right now (it may be closed).');
  }

  private rateCache = new Map<string, { at: number; v: MoneyRate }>();
  private pairs(): Pair[] { return [...this.symbolsByName.entries()].filter(([, s]) => s.base && s.quote).map(([symbol, s]) => ({ symbol, base: s.base!, quote: s.quote! })); }
  /** The three-letter name of a currency id, read off the forex pairs (AUDUSD: its base is AUD, its quote is USD). */
  private assetName(id: string | undefined): string | undefined {
    return id ? currencyName(this.pairs(), id) : undefined;
  }
  /** Uses only what the symbol list (2114) and account (2121) messages already say, and live prices. Kept for a minute. */
  async moneyRate(symbol: string): Promise<MoneyRate | null> {
    const s = this.symbolsByName.get(symbol); if (!s?.quote) return null;
    if (!this.depositAsset) { const t = (await this.request(2121, { ctidTraderAccountId: this.accountId })).trader; if (t?.depositAssetId != null) this.depositAsset = String(t.depositAssetId); }
    const hit = this.rateCache.get(s.quote); if (hit && Date.now() - hit.at < 60000) return hit.v;
    const legs = conversionLegs(this.pairs(), s.quote, this.depositAsset); if (!legs) return null;
    const v = { rate: await rateOf(legs, async (x) => { const q = await this.quote(x); return (q.bid + q.ask) / 2; }), from: this.assetName(s.quote), to: this.assetName(this.depositAsset) };
    this.rateCache.set(s.quote, { at: Date.now(), v });
    return v;
  }

  private swapCache = new Map<number, { at: number; v: SwapInfo | null }>();
  /** The overnight charge from the symbol details (message 2116, already on the allowed list). Kept for an hour. */
  async swap(symbol: string): Promise<SwapInfo | null> {
    const s = this.symbolsByName.get(symbol); if (!s) throw new Error(`Unknown symbol ${symbol}`);
    const hit = this.swapCache.get(s.id); if (hit && Date.now() - hit.at < 3600000) return hit.v;
    const r = await this.request(2116, { ctidTraderAccountId: this.accountId, symbolId: [s.id] });
    const v = swapFromCtrader(r.symbol?.[0]); this.swapCache.set(s.id, { at: Date.now(), v });
    return v;
  }

  async volumeRules(symbol: string): Promise<VolumeRules> {
    const s = this.symbolsByName.get(symbol); if (!s) throw new Error(`Unknown symbol ${symbol}`);
    const hit = this.rulesCache.get(s.id); if (hit && Date.now() - hit.at < 600000) return hit.v; // asked again now and then: a broker can restrict a market during the day
    const r = await this.request(2116, { ctidTraderAccountId: this.accountId, symbolId: [s.id] });
    const y = r.symbol?.[0]; if (!y) throw new Error('The broker did not send the trading rules for this market.');
    const mode = y.tradingMode;
    const cents = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? undefined : Number(v) / 100);
    const rules: VolumeRules = { ...(cents(y.lotSize) ? { lot: cents(y.lotSize) } : {}), min: cents(y.minVolume), max: cents(y.maxVolume), step: cents(y.stepVolume), digits: typeof y.digits === 'number' ? y.digits : s.info.digits };
    if (mode !== undefined && mode !== 0 && mode !== 'ENABLED') rules.noNew = 'The broker is not taking new trades in this market right now. You can still close or change a trade you have.';
    this.rulesCache.set(s.id, { at: Date.now(), v: rules });
    return rules;
  }

  /** Field names and units are from the official ProtoOANewOrderReq definition: volume in 0.01 of a unit; a market order takes its stop and target as distances in 1/100000 of a price. */
  async placeOrder(plan: OrderPlan): Promise<{ status: string; positionId?: string; orderId?: string }> {
    if (!this.trading) throw new BlockedMessageError(2106);
    if (this.state !== 'live') throw new Error('Feed not connected');
    const s = this.symbolsByName.get(plan.symbol); if (!s) throw new Error(`Unknown symbol ${plan.symbol}`);
    const payload: Record<string, unknown> = {
      ctidTraderAccountId: this.accountId, symbolId: s.id, tradeSide: plan.side === 'buy' ? 1 : 2, volume: Math.round(plan.volume * 100),
      orderType: plan.type === 'market' ? 1 : plan.type === 'limit' ? 2 : 3, label: OWN_LABEL, comment: 'Placed by hand from Boobook',
    };
    if (plan.type === 'market') {
      const rel = (a: number, b: number) => Math.round(Math.abs(a - b) * 10 ** plan.digitsHint!) * 10 ** (5 - plan.digitsHint!);
      payload.relativeStopLoss = rel(plan.entry, plan.stopLoss); payload.relativeTakeProfit = rel(plan.entry, plan.takeProfit);
    } else {
      payload[plan.type === 'limit' ? 'limitPrice' : 'stopPrice'] = plan.entry; payload.stopLoss = plan.stopLoss; payload.takeProfit = plan.takeProfit;
    }
    const r = await this.request(2106, payload, 15000, false, plan.type === 'market' ? 'fill' : 'answer');
    const st = String(r.executionType ?? '');
    return { status: st === '3' || st === 'ORDER_FILLED' ? 'filled' : st === '11' || st === 'ORDER_PARTIAL_FILL' ? 'part-filled' : 'accepted', positionId: r.position?.positionId != null ? `p${r.position.positionId}` : undefined, orderId: r.order?.orderId != null ? `o${r.order.orderId}` : undefined };
  }

  /** Fields from the official ProtoOAAmendPositionSLTPReq / ProtoOAAmendOrderReq definitions. The stop, the target (when there is one) and the trailing flag are always sent together, so none is dropped by accident. */
  async amendOwn(id: string, change: AmendChange): Promise<{ status: string }> {
    if (!this.trading) throw new BlockedMessageError(id.startsWith('o') ? 2109 : 2110);
    const t = await this.trades();
    const x = t.positions.find((p) => p.id === id);
    if (!x) throw new Error('That trade is no longer open.');
    if (!isOwn(x.label) && !this.manageOthers) throw new Error(NOT_OURS);
    const n = Number(id.slice(1)); if (!Number.isFinite(n)) throw new Error('Bad trade id');
    // what is not being changed is taken from the list read a moment ago, so a stop the broker has trailed is never put back
    const stopLoss = change.stopLoss ?? x.stopLoss, takeProfit = change.takeProfit ?? x.takeProfit, trailing = change.trailing;
    const rest = { ...(stopLoss !== undefined ? { stopLoss } : {}), ...(takeProfit !== undefined ? { takeProfit } : {}), ...(trailing ?? x.trailing ? { trailingStopLoss: true } : trailing === false ? { trailingStopLoss: false } : {}) };
    if (x.kind === 'position') await this.request(2110, { ctidTraderAccountId: this.accountId, positionId: n, ...rest }, 15000, false, 'answer');
    else {
      if (x.orderType !== 'limit' && x.orderType !== 'stop') throw new Error('This kind of waiting order cannot be changed from Boobook.');
      await this.request(2109, { ctidTraderAccountId: this.accountId, orderId: n, volume: Math.round(x.volume * 100), [x.orderType === 'limit' ? 'limitPrice' : 'stopPrice']: x.price, ...rest }, 15000, false, 'answer');
    }
    return { status: 'changed' };
  }

  async closeOwn(id: string, volume?: number): Promise<{ status: string }> {
    if (!this.trading) throw new BlockedMessageError(id.startsWith('o') ? 2108 : 2111);
    const t = await this.trades();
    const x = t.positions.find((p) => p.id === id);
    if (!x) throw new Error('That trade is no longer open.');
    if (!isOwn(x.label) && !this.manageOthers) throw new Error(NOT_OURS);
    const n = Number(id.slice(1)); if (!Number.isFinite(n)) throw new Error('Bad trade id');
    if (x.kind === 'order') { await this.request(2108, { ctidTraderAccountId: this.accountId, orderId: n }, 15000, false, 'answer'); return { status: 'cancelled' }; }
    const r = await this.request(2111, { ctidTraderAccountId: this.accountId, positionId: n, volume: Math.round((volume !== undefined ? Math.min(volume, x.volume) : x.volume) * 100) }, 15000, false, 'fill');
    const st = String(r.executionType ?? '');
    return { status: st === '3' || st === 'ORDER_FILLED' ? 'closed' : st === '11' || st === 'ORDER_PARTIAL_FILL' ? 'part-closed' : 'closing' };
  }

  private envKind: 'demo' | 'live' = 'demo';

  async trades(): Promise<BotTrades> {
    if (this.state !== 'live') throw new Error(this.state === 'login-expired' ? 'LOGIN EXPIRED' : 'Feed not connected');
    const side = (v: unknown): 'buy' | 'sell' => (v === 2 || v === 'SELL' ? 'sell' : 'buy');
    const ORDER_TYPES: Record<string, string> = { 1: 'market', 2: 'limit', 3: 'stop', 5: 'market', 6: 'stop-limit', MARKET: 'market', LIMIT: 'limit', STOP: 'stop', MARKET_RANGE: 'market', STOP_LIMIT: 'stop-limit' };
    const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) || Number(v) === 0 ? undefined : Number(v));
    const rec = await this.request(2124, { ctidTraderAccountId: this.accountId });
    const positions: BotPosition[] = [];
    for (const p of (rec.position || []) as any[]) {
      const td = p.tradeData || {}; const symbol = this.symbolsById.get(Number(td.symbolId)); const price = num(p.price);
      if (!symbol || price === undefined) continue;
      positions.push({ id: `p${p.positionId}`, kind: 'position', symbol, side: side(td.tradeSide), volume: Number(td.volume || 0) / 100, price, stopLoss: num(p.stopLoss), takeProfit: num(p.takeProfit), openedAt: Math.floor(Number(td.openTimestamp || 0) / 1000), label: td.label ? String(td.label).slice(0, 40) : undefined, ...(p.trailingStopLoss ? { trailing: true } : {}) });
    }
    for (const o of (rec.order || []) as any[]) {
      const td = o.tradeData || {}; const symbol = this.symbolsById.get(Number(td.symbolId)); const type = ORDER_TYPES[String(o.orderType)];
      const price = num(o.limitPrice) ?? num(o.stopPrice);
      if (!symbol || price === undefined || !type || o.closingOrder) continue; // skip the stop-loss / take-profit helper orders: positions already carry those
      positions.push({ id: `o${o.orderId}`, kind: 'order', symbol, side: side(td.tradeSide), volume: Number(td.volume || 0) / 100, price, stopLoss: num(o.stopLoss), takeProfit: num(o.takeProfit), openedAt: Math.floor(Number(td.openTimestamp || 0) / 1000), orderType: type, label: td.label ? String(td.label).slice(0, 40) : undefined, ...(o.trailingStopLoss ? { trailing: true } : {}) });
    }
    const deals: BotDeal[] = []; let dealsMissing = false;
    try {
      const now = Date.now();
      const dl = await this.request(2133, { ctidTraderAccountId: this.accountId, fromTimestamp: now - 7 * 86400 * 1000, toTimestamp: now, maxRows: 500 });
      for (const d of (dl.deal || []) as any[]) {
        const symbol = this.symbolsById.get(Number(d.symbolId)); const price = num(d.executionPrice);
        if (!symbol || price === undefined || !(d.dealStatus === 2 || d.dealStatus === 'FILLED' || d.dealStatus === 3 || d.dealStatus === 'PARTIALLY_FILLED')) continue;
        deals.push({ id: `d${d.dealId}`, positionId: `p${d.positionId}`, symbol, side: side(d.tradeSide), volume: Number(d.filledVolume || 0) / 100, price, time: Math.floor(Number(d.executionTimestamp || 0) / 1000), closing: !!d.closePositionDetail, entryPrice: num(d.closePositionDetail?.entryPrice), profit: d.closePositionDetail ? Number(d.closePositionDetail.grossProfit || 0) / 10 ** (Number(d.closePositionDetail.moneyDigits) || 2) : undefined, rate: num(d.closePositionDetail?.quoteToDepositConversionRate) });
      }
      if (dl.hasMore) dealsMissing = true;
    } catch { dealsMissing = true; /* fills are a nice-to-have; positions still show */ }
    let balance: number | undefined, netting = false;
    try { // account balance: stored as a whole number with `moneyDigits` decimal places
      const t = (await this.request(2121, { ctidTraderAccountId: this.accountId })).trader;
      if (t && Number.isFinite(Number(t.balance))) balance = Number(t.balance) / 10 ** (Number(t.moneyDigits) || 2);
      if (t?.depositAssetId != null) this.depositAsset = String(t.depositAssetId);
      netting = t?.accountType === 1 || t?.accountType === 'NETTED'; // one trade per market
    } catch { /* balance is a nice-to-have; positions still show */ }
    return { positions, deals, at: Math.floor(Date.now() / 1000), balance, currency: this.assetName(this.depositAsset), accountKind: this.envKind, ...(netting ? { netting } : {}), ...(dealsMissing ? { dealsMissing } : {}) };
  }

  accountKey() { return this.accountId ? createHash('sha256').update(String(this.accountId)).digest('hex').slice(0, 12) : undefined; }

  /** Every fill in a stretch of time, with the costs the broker reports (help.ctrader.com/open-api, ProtoOADeal and ProtoOAClosePositionDetail). */
  async fills(from: number, to: number): Promise<{ fills: Fill[]; more: boolean }> {
    if (this.state !== 'live') throw new Error('not connected');
    const r = await this.request(2133, { ctidTraderAccountId: this.accountId, fromTimestamp: from * 1000, toTimestamp: to * 1000 - 1, maxRows: 500 }), out: Fill[] = [];
    for (const d of (r.deal || []) as any[]) {
      if (![2, 3, 'FILLED', 'PARTIALLY_FILLED'].includes(d.dealStatus) || !(Number(d.executionPrice) > 0)) continue;
      const c = d.closePositionDetail, money = (v: unknown) => Number(v || 0) / 10 ** (Number(c?.moneyDigits) || 2);
      out.push({ id: `d${d.dealId}`, pos: `p${d.positionId}`, symbol: this.symbolsById.get(Number(d.symbolId)) ?? `Market ${d.symbolId}`, side: d.tradeSide === 2 || d.tradeSide === 'SELL' ? 'sell' : 'buy', volume: Number(d.filledVolume || 0) / 100, price: Number(d.executionPrice), time: Math.floor(Number(d.executionTimestamp || 0) / 1000), closing: !!c,
        ...(c ? { entry: Number(c.entryPrice), gross: money(c.grossProfit), swap: money(c.swap), commission: money(c.commission), ...(c.pnlConversionFee ? { fee: money(c.pnlConversionFee) } : {}), balance: money(c.balance) } : { own: isOwn(d.label) }) });
    }
    return { fills: out, more: !!r.hasMore };
  }

  private async liveSubscribe(symbol: string, tf: Tf) {
    const s = this.symbolsByName.get(symbol);
    if (!s || this.state !== 'live') return;
    if (!this.spotSubs.has(s.id)) {
      this.spotSubs.add(s.id);
      await this.request(2127, { ctidTraderAccountId: this.accountId, symbolId: [s.id] });
    }
    await this.request(2135, { ctidTraderAccountId: this.accountId, period: PERIOD[tf], symbolId: s.id }).catch((e) => { if ((e as any).code !== 'ALREADY_SUBSCRIBED') throw e; });
  }

  subscribe(symbol: string, tf: Tf) {
    const k = `${symbol}|${tf}`;
    const n = this.subs.get(k) || 0;
    this.subs.set(k, n + 1);
    if (n === 0) this.liveSubscribe(symbol, tf).catch(() => undefined);
  }

  unsubscribe(symbol: string, tf: Tf) {
    const k = `${symbol}|${tf}`;
    const n = (this.subs.get(k) || 0) - 1;
    if (n > 0) { this.subs.set(k, n); return; }
    this.subs.delete(k);
    const s = this.symbolsByName.get(symbol);
    if (!s || this.state !== 'live') return;
    const twin = tf === '2h' ? '1h' : tf === '1h' ? '2h' : null; // both live off the 1-hour candle: keep it while the other is still shown
    if (!(twin && this.subs.has(`${symbol}|${twin}`))) this.request(2136, { ctidTraderAccountId: this.accountId, period: PERIOD[tf], symbolId: s.id }).catch(() => undefined);
    if (![...this.subs.keys()].some((x) => x.startsWith(`${symbol}|`))) {
      this.dropSpot(s.id);
      this.request(2129, { ctidTraderAccountId: this.accountId, symbolId: [s.id] }).catch(() => undefined);
    }
  }
}
