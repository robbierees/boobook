// Fake-price feed. Prices come from a fixed formula of time, so the same date always shows the
// same candles (useful for replay and tests) and no network is used.
import { fromDeals, type Fill } from '../../shared/history';
import { EventEmitter } from 'node:events';
import { OWN_LABEL, type AmendChange, type OrderPlan, type VolumeRules, NOT_OURS } from '../../shared/orders';
import type { BotTrades, Candle, FeedStatus, SymbolInfo, Tf, Depth } from '../../shared/types';
import { TF_SECONDS, aggregate, bucketStart } from '../../shared/timeframes';
import { marketOpenAt, type TradingHours } from '../../shared/sessions';
import type { Feed } from './types';

const SYMBOLS: (SymbolInfo & { base: number; seed: number })[] = [
  { name: 'AUS200', description: 'Australia 200 (fake prices)', digits: 1, base: 8600, seed: 11 },
  { name: 'US500', description: 'US 500 (fake prices)', digits: 1, base: 6900, seed: 23 },
  { name: 'JPN225', description: 'Japan 225 (fake prices)', digits: 1, base: 50500, seed: 37 },
  { name: 'HK50', description: 'Hong Kong 50 (fake prices)', digits: 1, base: 25800, seed: 41 },
  { name: 'NAS100', description: 'US Tech 100 (fake prices)', digits: 1, base: 25400, seed: 53 },
  { name: 'US30', description: 'US Wall Street 30 (fake prices)', digits: 1, base: 48000, seed: 67 },
  { name: 'GER40', description: 'Germany 40 (fake prices)', digits: 1, base: 24300, seed: 71 },
  { name: 'UK100', description: 'UK 100 (fake prices)', digits: 1, base: 9700, seed: 83 },
  { name: 'XAUUSD', description: 'Gold (fake prices)', digits: 2, base: 4300, seed: 97 },
  { name: 'AUDUSD', description: 'AUD/USD (fake prices)', digits: 5, base: 0.66, seed: 101 },
];

const OCT: [number, number][] = [ // [period seconds, amplitude]
  [60 * 86400, 0.08], [20 * 86400, 0.05], [7 * 86400, 0.03], [2 * 86400, 0.015], [43200, 0.008],
  [10800, 0.005], [3600, 0.003], [1200, 0.0018], [300, 0.001], [60, 0.0005], [15, 0.0002],
];

function hash(n: number, seed: number): number {
  let h = Math.imul(n | 0, 374761393) ^ Math.imul(seed, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 2147483648) - 1;
}
function vnoise(x: number, seed: number): number {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hash(i, seed) * (1 - u) + hash(i + 1, seed) * u;
}

export function mockPrice(sym: { base: number; seed: number; digits: number }, t: number): number {
  let e = 0;
  for (let k = 0; k < OCT.length; k++) e += OCT[k][1] * vnoise(t / OCT[k][0], sym.seed * 100 + k);
  const m = 10 ** sym.digits;
  return Math.round(sym.base * Math.exp(e) * m) / m;
}

const CHUNK = 14400; // 4h, aligned the same way as 4h candles so D and W nest exactly

export class MockFeed extends EventEmitter implements Feed {
  mode = 'mock' as const;
  private timer: NodeJS.Timeout | null = null;
  private subs = new Map<string, number>();
  private chunkCache = new Map<string, Candle[]>();
  private lastTick = 0;
  /** Tests can override the clock. */
  now: () => number = () => Date.now() / 1000;
  /** Tests can simulate an outage. */
  paused = false;

  private sym(name: string) {
    const s = SYMBOLS.find((x) => x.name === name);
    if (!s) throw new Error(`Unknown symbol ${name}`);
    return s;
  }

  async start() {
    this.timer = setInterval(() => this.pump(), 1000);
    this.lastTick = Date.now();
    this.emit('status');
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }

  status(): FeedStatus {
    return { mode: 'mock', state: this.paused ? 'down' : 'live', detail: 'Fake prices', lastTickAt: this.lastTick, marketOpen: marketOpenAt(this.now()), stale: false };
  }

  async symbols(): Promise<SymbolInfo[]> { return SYMBOLS.map(({ name, description, digits }) => ({ name, description, digits })); }

  /** One 5-minute candle starting at t, using prices up to `now` only. */
  private bar5(s: ReturnType<MockFeed['sym']>, t: number, now: number): Candle | null {
    if (!marketOpenAt(t) || t > now) return null;
    const end = Math.min(t + 300, now);
    const open = mockPrice(s, t);
    let high = open, low = open, close = open;
    for (let x = t + 60; x < end; x += 60) { const p = mockPrice(s, x); if (p > high) high = p; if (p < low) low = p; }
    close = mockPrice(s, end);
    if (close > high) high = close; if (close < low) low = close;
    const complete = end === t + 300;
    const vol = Math.round((120 + 100 * (hash(t / 300, s.seed + 7) + 1)) * (complete ? 1 : Math.max((end - t) / 300, 0.02)));
    return { time: t, open, high, low, close, volume: vol };
  }

  private chunk5(s: ReturnType<MockFeed['sym']>, start: number, now: number): Candle[] {
    const key = `${s.name}:${start}`;
    const done = start + CHUNK <= now;
    if (done) { const c = this.chunkCache.get(key); if (c) return c; }
    const out: Candle[] = [];
    for (let t = start; t < start + CHUNK; t += 300) { const b = this.bar5(s, t, now); if (b) out.push(b); }
    if (done) {
      if (this.chunkCache.size > 20000) this.chunkCache.clear();
      this.chunkCache.set(key, out);
    }
    return out;
  }

  async history(symbol: string, tf: Tf, to: number, count: number): Promise<Candle[]> {
    const s = this.sym(symbol);
    const now = this.now();
    const end = Math.min(to, now + 1);
    count = Math.min(count, tf === 'W' ? 220 : tf === 'M' ? 60 : 1500);
    if (tf === '1m') { // one-minute candles come straight from the pretend price path, so they add up to the 5-minute ones
      const out: Candle[] = [];
      for (let t = Math.floor((end - 1) / 60) * 60; out.length < count && t > end - 20 * 86400; t -= 60) {
        if (!marketOpenAt(t) || t > now) continue;
        const open = mockPrice(s, t), close = mockPrice(s, Math.min(t + 60, now));
        out.push({ time: t, open, close, high: Math.max(open, close), low: Math.min(open, close), volume: 30 });
      }
      return out.reverse();
    }
    let chunkStart = bucketStart(end - 1, '4h');
    const earliest = end - 6 * 365 * 86400;
    const chunks: Candle[][] = [];
    const buckets = new Set<number>();
    // walk back 4h at a time until enough candles are collected
    while (chunkStart > earliest) {
      const five = this.chunk5(s, chunkStart, now);
      const use = chunkStart + CHUNK <= end ? five : five.filter((c) => c.time < end);
      chunks.push(use);
      for (const c of use) buckets.add(tf === '5m' ? c.time : bucketStart(c.time, tf));
      if (buckets.size > count + 1) break;
      chunkStart -= CHUNK;
    }
    const all = ([] as Candle[]).concat(...chunks.reverse());
    const bars = tf === '5m' ? all : aggregate(all, tf);
    return bars.slice(-count);
  }

  /** Pretend bot trades, so the "Bot trades" layer can be seen and tested on fake prices. */
  async trades(): Promise<BotTrades> {
    const now = Math.floor(this.now()); let day = Math.floor(now / 86400) * 86400;
    while (!marketOpenAt(day - 3600) || !marketOpenAt(day - 86400) || !marketOpenAt(day - 86400 * 2)) day -= 86400; // keep the pretend fills on trading days
    const a = this.sym('AUS200'), u = this.sym('US500');
    const r = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
    const entry = mockPrice(a, day - 3600), closedIn = mockPrice(a, day - 86400 * 2), closedOut = mockPrice(a, day - 86400);
    const limit = r(mockPrice(u, now) * 0.992, u.digits);
    return {
      balance: 10000, currency: 'AUD', accountKind: 'pretend', at: now,
      positions: [...this.mine, ...([
        { id: 'p1', kind: 'position', symbol: 'AUS200', side: 'buy', volume: 2, price: entry, stopLoss: r(entry * 0.994, a.digits), takeProfit: r(entry * 1.012, a.digits), openedAt: day - 3600, label: 'pretend trade' },
        { id: 'o1', kind: 'order', symbol: 'US500', side: 'buy', volume: 1, price: limit, stopLoss: r(limit * 0.995, u.digits), takeProfit: r(limit * 1.01, u.digits), openedAt: now - 7200, orderType: 'limit', label: 'pretend order' },
      ] as BotTrades['positions']).filter((x) => !this.gone.has(x.id)).map((x) => ({ ...x, ...(this.moved.get(x.id) || {}) }))],
      deals: [
        { id: 'd1', positionId: 'p0', symbol: 'AUS200', side: 'sell', volume: 2, price: closedIn, time: day - 86400 * 2, closing: false },
        { id: 'd2', positionId: 'p0', symbol: 'AUS200', side: 'buy', volume: 2, price: closedOut, time: day - 86400, closing: true, entryPrice: closedIn },
        { id: 'd3', positionId: 'p1', symbol: 'AUS200', side: 'buy', volume: 2, price: entry, time: day - 3600, closing: false },
        ...this.done,
      ],
    };
  }

  accountKey() { return 'pretend'; }
  /** Pretend finished trades, about one a trading day, the same ones every time. */
  async fills(from: number, to: number) {
    const fills: Fill[] = []; let balance = 10000;
    for (let d = 20454; d * 86400 < to; d++) { // from 1 January 2026, so the balance adds up
      const s = this.sym(['AUS200', 'US500', 'JPN225', 'HK50'][d % 4]), t0 = d * 86400 + 7200, t1 = t0 + 3600 * (3 + (d % 7)), long = d % 3 !== 0, size = 1 + (d % 3); if (!marketOpenAt(t0) || !marketOpenAt(t1)) continue;
      const a = mockPrice(s, t0), b = mockPrice(s, t1), gross = Math.round((b - a) * (long ? 1 : -1) * size * 100) / 100, commission = -1.5 * size; balance = Math.round((balance + gross + commission) * 100) / 100; const base = { pos: `h${d}`, symbol: s.name, volume: size };
      fills.push({ id: `h${d}a`, ...base, side: long ? 'buy' : 'sell', price: a, time: t0, closing: false, own: d % 2 === 0 }, { id: `h${d}b`, ...base, side: long ? 'sell' : 'buy', price: b, time: t1, closing: true, entry: a, gross, commission, balance });
    }
    return { fills: [...fills, ...fromDeals(this.done).map((f) => ({ ...f, own: true }))].filter((f) => f.time >= from && f.time < to && f.time <= this.now()), more: false };
  }

  // ---------- pretend orders, so the order screens can be tried on fake prices ----------
  trading = false;
  manageOthers = false;
  private mine: BotTrades['positions'] = [];
  private mineSeq = Math.floor(Date.now() / 1000); // never the same number twice, even after a restart
  /** closing fills of trades closed from here, so the closed list and the journal see them finish */
  private done: BotTrades['deals'] = [];
  /** Pretend trades placed "somewhere else" that were closed or changed from here while manageOthers was on. */
  private gone = new Set<string>(); private moved = new Map<string, { stopLoss?: number; takeProfit?: number; trailing?: boolean; volume?: number }>();
  private async other(id: string) { const x = this.manageOthers ? (await this.trades()).positions.find((p) => p.id === id && p.label !== OWN_LABEL) : undefined; if (!x) throw new Error(NOT_OURS); return x; }
  /** The pretend week: Sunday 22:00 to Friday 22:00 UTC. */
  async tradingHours(_symbol: string): Promise<TradingHours | null> { return { tz: 'UTC', intervals: [{ start: 79200, end: 5 * 86400 + 79200 }] }; }
  /** Pretend overnight charges, steady for each market. */
  async swap(symbol: string) { const s = this.sym(symbol), k = (s.seed % 7) + 1; return { long: -(k * 0.9), short: k * 0.35 - 1, unit: 'pips' as const, tripleDay: 'Wednesday', everyHours: 24, weekends: false }; }
  latest(symbol: string) { const s = this.sym(symbol), mid = mockPrice(s, this.now()), half = Math.max(10 ** -s.digits, mid * 0.00008), r = (v: number) => +v.toFixed(s.digits); return { bid: r(mid - half), ask: r(mid + half) }; }
  async quote(symbol: string) { const d = await this.depth(symbol); return { bid: d.bid!, ask: d.ask! }; }
  /** Pretend, fixed exchange rates to a pretend Australian dollar account. */
  async moneyRate(symbol: string) {
    const RATES: Record<string, number> = { AUD: 1, USD: 1.5, JPY: 0.01, HKD: 0.19, EUR: 1.7, GBP: 2 };
    this.sym(symbol);
    const from = /^AUS/.test(symbol) || /\.AU$/.test(symbol) ? 'AUD' : /^JPN|JPY$/.test(symbol) ? 'JPY' : /^HK/.test(symbol) ? 'HKD' : /AUD$/.test(symbol) ? 'AUD' : /GBP$/.test(symbol) || /^UK/.test(symbol) ? 'GBP' : /^(GER|EU50|EUSTX|FRA)/.test(symbol) || /EUR$/.test(symbol) ? 'EUR' : 'USD';
    return { rate: RATES[from], from, to: 'AUD' };
  }
  async volumeRules(symbol: string): Promise<VolumeRules> { return { min: 0.1, max: 500, step: 0.1, digits: this.sym(symbol).digits }; }
  async placeOrder(plan: OrderPlan) {
    if (!this.trading) throw new Error('BLOCKED: trading is switched off');
    const id = `${plan.type === 'market' ? 'p' : 'o'}${++this.mineSeq}`;
    this.mine.push({ id, kind: plan.type === 'market' ? 'position' : 'order', symbol: plan.symbol, side: plan.side, volume: plan.volume, price: plan.entry, stopLoss: plan.stopLoss, takeProfit: plan.takeProfit, openedAt: Math.floor(this.now()), orderType: plan.type, label: OWN_LABEL });
    this.emit('trades-changed');
    return plan.type === 'market' ? { status: 'filled', positionId: id } : { status: 'accepted', orderId: id };
  }
  async amendOwn(id: string, change: AmendChange) {
    if (!this.trading) throw new Error('BLOCKED: trading is switched off');
    const x = this.mine.find((p) => p.id === id);
    const only = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
    if (x) Object.assign(x, only); else { await this.other(id); this.moved.set(id, { ...(this.moved.get(id) || {}), ...only }); }
    this.emit('trades-changed');
    return { status: 'changed' };
  }
  async closeOwn(id: string, volume?: number) {
    if (!this.trading) throw new Error('BLOCKED: trading is switched off');
    const x = this.mine.find((p) => p.id === id) ?? await this.other(id);
    if (x.kind === 'position') { // sold back at the bid, bought back at the ask
      const q = await this.quote(x.symbol), size = volume !== undefined && volume < x.volume ? volume : x.volume, out = x.side === 'buy' ? q.bid : q.ask;
      this.done.push({ id: `c${++this.mineSeq}`, positionId: x.id, symbol: x.symbol, side: x.side === 'buy' ? 'sell' : 'buy', volume: size, price: out, time: Math.floor(this.now()), closing: true, entryPrice: x.price });
    }
    if (volume !== undefined && x.kind === 'position' && volume < x.volume) { // only part of it
      const left = Number((x.volume - volume).toFixed(8));
      if (this.mine.includes(x)) x.volume = left; else this.moved.set(id, { ...(this.moved.get(id) || {}), volume: left });
    } else if (this.mine.includes(x)) this.mine = this.mine.filter((p) => p !== x); else this.gone.add(id);
    this.emit('trades-changed');
    return { status: x.kind === 'order' ? 'cancelled' : 'closing' };
  }

  /** A pretend order book around the pretend price, so the Depth screen can be seen on fake prices. */
  async depth(symbol: string): Promise<Depth> {
    const s = this.sym(symbol), now = this.now(), mid = mockPrice(s, now), step = 10 ** -s.digits, half = Math.max(step, mid * 0.00008);
    const r = (v: number) => Math.round(v * 10 ** s.digits) / 10 ** s.digits;
    const size = (i: number, side: number) => Math.round((1 + ((Math.sin(now / 7 + i * 1.7 + side * 3 + s.seed) + 1) * 4) + i * 0.8) * 10) / 10;
    const bid = r(mid - half), ask = r(mid + half);
    return { symbol, bid, ask, at: Math.floor(now), note: 'Pretend depth (fake prices)',
      bids: Array.from({ length: 10 }, (_, i) => ({ price: r(bid - i * Math.max(step, half)), size: size(i, 0) })),
      asks: Array.from({ length: 10 }, (_, i) => ({ price: r(ask + i * Math.max(step, half)), size: size(i, 1) })) };
  }

  subscribe(symbol: string, tf: Tf) { const k = `${symbol}|${tf}`; this.subs.set(k, (this.subs.get(k) || 0) + 1); }
  unsubscribe(symbol: string, tf: Tf) {
    const k = `${symbol}|${tf}`; const n = (this.subs.get(k) || 0) - 1;
    if (n <= 0) this.subs.delete(k); else this.subs.set(k, n);
  }

  private async pump() {
    if (this.paused) return;
    const now = this.now();
    if (!marketOpenAt(now)) { this.emit('status'); return; }
    this.lastTick = Date.now();
    const seen = new Set<string>();
    for (const k of this.subs.keys()) {
      const [symbol, tf] = k.split('|') as [string, Tf];
      try {
        const bars = await this.history(symbol, tf, now + TF_SECONDS[tf], tf === '2h' || tf === 'M' ? 2 : 1);
        if (bars.length) this.emit('bar', symbol, tf, bars[bars.length - 1]);
        if (!seen.has(symbol) && bars.length) { seen.add(symbol); this.emit('tick', symbol, bars[bars.length - 1].close); }
      } catch { /* unknown symbol: ignore */ }
    }
  }
}
