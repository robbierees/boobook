import { isUnknown } from '../shared/orders';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CTRADER_HISTORY_PER_SECOND } from '../server/feed/ctrader';
import { ALLOWED_OUTGOING, BlockedMessageError, RateLimiter, guardOutgoing } from '../server/feed/allowlist';
import { CTraderFeed } from '../server/feed/ctrader';

const SRC = path.resolve(import.meta.dirname, '..');

describe('message block: this app can only look, never trade', () => {
  it('allows exactly login, heartbeat, symbols, live prices and candle history', () => {
    expect(Object.keys(ALLOWED_OUTGOING).map(Number).sort((a, b) => a - b)).toEqual([51, 2100, 2102, 2114, 2116, 2121, 2124, 2127, 2129, 2133, 2135, 2136, 2137, 2149, 2156, 2158]);
  });

  it('blocks every other message number from 0 to 5000', () => {
    let blocked = 0;
    for (let t = 0; t <= 5000; t++) {
      if (t in ALLOWED_OUTGOING) { expect(() => guardOutgoing({ payloadType: t, payload: {} })).not.toThrow(); continue; }
      expect(() => guardOutgoing({ payloadType: t, payload: {} })).toThrow(BlockedMessageError);
      blocked++;
    }
    expect(blocked).toBe(5001 - 16);
  });

  it('blocks the order, position and token-renewal messages by name', () => {
    const dangerous: Record<string, number> = {
      NEW_ORDER_REQ: 2106, CANCEL_ORDER_REQ: 2108, AMEND_ORDER_REQ: 2109, AMEND_POSITION_SLTP_REQ: 2110, CLOSE_POSITION_REQ: 2111,
      REFRESH_TOKEN_REQ: 2173, ACCOUNT_LOGOUT_REQ: 2162, CASH_FLOW_HISTORY_REQ: 2143,
    };
    for (const [name, t] of Object.entries(dangerous)) expect(() => guardOutgoing({ payloadType: t, payload: {} }), name).toThrow(BlockedMessageError);
  });

  it('blocks malformed messages and a payload pretending to be another type', () => {
    expect(() => guardOutgoing({ payloadType: '2137' as any, payload: {} })).toThrow(BlockedMessageError);
    expect(() => guardOutgoing(undefined as any)).toThrow(BlockedMessageError);
    expect(() => guardOutgoing({ payloadType: 2137, payload: { payloadType: 2106 } })).toThrow(BlockedMessageError);
  });

  it('the cTrader code has exactly one place that writes to the socket, and it is behind the guard', () => {
    const code = fs.readFileSync(path.join(SRC, 'server/feed/ctrader.ts'), 'utf8');
    expect(code.match(/\.send\(/g)).toHaveLength(1);
    const rawSend = code.slice(code.indexOf('private rawSend'), code.indexOf('private async request'));
    expect(rawSend.indexOf('guardOutgoing(msg, this.trading)')).toBeGreaterThan(0);
    expect(rawSend.indexOf('guardOutgoing(msg, this.trading)')).toBeLessThan(rawSend.indexOf('.send('));
  });

  it('no token-renewal, authorisation-flow or order-changing code exists anywhere in the server', () => {
    const files = ['server/feed/ctrader.ts', 'server/feed/token.ts', 'server/app.ts', 'server/index.ts', 'server/agent.ts', 'server/feed/mock.ts', 'server/watch.ts'];
    for (const f of files) {
      const code = fs.readFileSync(path.join(SRC, f), 'utf8');
      for (const bad of ['apps/token', 'grant_type', 'refresh_token', 'REFRESH_TOKEN', 'writeFileSync(this.tokenFile', 'openapi.ctrader.com']) expect(code.includes(bad), `${f} contains ${bad}`).toBe(false);
    }
    expect(fs.readFileSync(path.join(SRC, 'server/feed/token.ts'), 'utf8')).not.toMatch(/writeFile|appendFile|rename|unlink/);
  });

  // Since 28/12/2026 the owner can place a trade by hand from a buy/sell plan. The AI must never be able to.
  it('the AI agent has no way to place, close or cancel a trade', () => {
    for (const f of ['server/agent.ts', 'server/mcp-charts.mjs', 'server/watch.ts', 'server/news.ts']) {
      const code = fs.readFileSync(path.join(SRC, f), 'utf8');
      for (const bad of ['NewOrder', 'ClosePosition', 'CancelOrder', 'AmendOrder', 'AmendPosition', 'placeOrder', 'closeOwn', 'amendOwn', '/api/order', '.order(', '2106', '2108', '2109', '2110', '2111']) expect(code.includes(bad), `${f} contains ${bad}`).toBe(false);
    }
  });
  it('order messages are sent from one file only, and that file refuses them while trading is off', () => {
    const code = fs.readFileSync(path.join(SRC, 'server/feed/ctrader.ts'), 'utf8');
    for (const fn of ['async placeOrder', 'async closeOwn', 'async amendOwn']) { const body = code.slice(code.indexOf(fn)); expect(body.indexOf('if (!this.trading) throw new BlockedMessageError')).toBeGreaterThan(0); expect(body.indexOf('if (!this.trading) throw new BlockedMessageError')).toBeLessThan(body.indexOf('this.request(')); }
    expect(code).toContain('trading = false;');
    for (const f of ['server/app.ts', 'server/index.ts']) expect(fs.readFileSync(path.join(SRC, f), 'utf8')).not.toMatch(/2106|2108|2109|2110|2111/);
  });

  it('the local server only listens on 127.0.0.1', () => {
    const code = fs.readFileSync(path.join(SRC, 'server/index.ts'), 'utf8');
    expect(code).toContain("const HOST = '127.0.0.1'");
    expect(code).toMatch(/server\.listen\(PORT, HOST/);
  });
});

// ---- a pretend cTrader server so the connection can be tested without any network
class FakeSocket {
  static all: FakeSocket[] = [];
  static tokenOk = true;
  /** what the pretend broker answers an order with: a list of [delay in ms, message type, payload]; empty = silence */
  static orderReplies: [number, number, any][] | null = null;
  static restricted = false;
  /** how long the broker takes to say how many decimals a market has; 'never' = it refuses */
  static decimals: { after: number; digits: number } | 'never' | null = null;
  readyState = 0; sent: any[] = []; sentAt: number[] = [];
  private h: Record<string, ((...a: any[]) => void)[]> = {};
  constructor(public url: string) { FakeSocket.all.push(this); setTimeout(() => { this.readyState = 1; this.fire('open'); }, 5); }
  on(ev: string, cb: (...a: any[]) => void) { (this.h[ev] ||= []).push(cb); }
  fire(ev: string, ...a: any[]) { for (const cb of this.h[ev] || []) cb(...a); }
  close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.fire('close'), 1); }
  send(text: string) {
    const m = JSON.parse(text); this.sent.push(m); this.sentAt.push(Date.now());
    const reply = (payloadType: number, payload: any) => setTimeout(() => this.fire('message', JSON.stringify({ clientMsgId: m.clientMsgId, payloadType, payload })), 2);
    if (m.payloadType === 2100) reply(2101, {});
    else if (m.payloadType === 2149) FakeSocket.tokenOk ? reply(2150, { ctidTraderAccount: [{ ctidTraderAccountId: 777, traderLogin: 12345 }] }) : reply(2142, { errorCode: 'CH_ACCESS_TOKEN_INVALID' });
    else if (m.payloadType === 2102) reply(2103, { ctidTraderAccountId: 777 });
    else if (m.payloadType === 2114) reply(2115, { symbol: [{ symbolId: 1, symbolName: 'AUS200', enabled: true }] });
    else if (m.payloadType === 2116 && FakeSocket.decimals) { const f = FakeSocket.decimals; if (f === 'never') reply(2142, { errorCode: 'NOPE' }); else setTimeout(() => reply(2117, { symbol: [{ symbolId: 1, digits: f.digits }] }), f.after); }
    else if (m.payloadType === 2137 && FakeSocket.decimals) reply(2138, { trendbar: [{ volume: 5, low: 64872, deltaOpen: 52, deltaClose: 27, deltaHigh: 77, utcTimestampInMinutes: 29000000 }] });
    else if (m.payloadType === 2116) reply(2117, { symbol: [{ symbolId: 1, digits: 1, ...(FakeSocket.restricted ? { tradingMode: 3 } : {}) }] });
    else if (m.payloadType === 2156) { reply(2157, { ctidTraderAccountId: 777 }); setTimeout(() => this.fire('message', JSON.stringify({ payloadType: 2155, payload: { ctidTraderAccountId: 777, symbolId: 1, newQuotes: [{ id: 1, size: 500, bid: 860000000 }, { id: 2, size: 300, bid: 860000000 }, { id: 3, size: 700, ask: 860100000 }, { id: 4, size: 100, bid: 859900000 }], deletedQuotes: [] } })), 4); setTimeout(() => this.fire('message', JSON.stringify({ payloadType: 2155, payload: { ctidTraderAccountId: 777, symbolId: 1, newQuotes: [], deletedQuotes: [4] } })), 6); }
    else if (m.payloadType === 2158) reply(2159, { ctidTraderAccountId: 777 });
    else if (m.payloadType === 2121) reply(2122, { ctidTraderAccountId: 777, trader: { ctidTraderAccountId: 777, balance: 1234567, moneyDigits: 2, depositAssetId: 1 } });
    else if (m.payloadType === 2124) reply(2125, {
      position: [{ positionId: 9, tradeData: { symbolId: 1, volume: 200, tradeSide: 1, openTimestamp: 1700000000000, label: 'x' }, positionStatus: 1, swap: 0, price: 8601.5, stopLoss: 8550, takeProfit: 8700 }],
      order: [
        { orderId: 21, tradeData: { symbolId: 1, volume: 100, tradeSide: 'SELL', openTimestamp: 1700000100000 }, orderType: 2, orderStatus: 1, limitPrice: 8650.5, stopLoss: 8690 },
        { orderId: 22, tradeData: { symbolId: 1, volume: 200, tradeSide: 2 }, orderType: 4, orderStatus: 1, closingOrder: true, stopPrice: 8550 }, // the position's own stop: not shown twice
        { orderId: 23, tradeData: { symbolId: 999, volume: 100, tradeSide: 1 }, orderType: 2, orderStatus: 1, limitPrice: 1 }, // unknown symbol: skipped
      ],
    });
    else if (m.payloadType === 2133) reply(2134, { hasMore: false, deal: [
      { dealId: 31, orderId: 1, positionId: 8, volume: 200, filledVolume: 200, symbolId: 1, executionTimestamp: 1700000200000, executionPrice: 8620, tradeSide: 2, dealStatus: 2, closePositionDetail: { entryPrice: 8600, grossProfit: 1, swap: 0, commission: 0, balance: 1 } },
      { dealId: 32, orderId: 2, positionId: 9, volume: 200, filledVolume: 0, symbolId: 1, executionTimestamp: 1700000300000, tradeSide: 1, dealStatus: 4 }, // rejected: skipped
    ] });
    else if (m.payloadType === 2137) reply(2138, { trendbar: [{ volume: 5, low: 860000000, deltaOpen: 100000, deltaClose: 200000, deltaHigh: 300000, utcTimestampInMinutes: 29000000 }] });
    else if (m.payloadType >= 2106 && m.payloadType <= 2111 && FakeSocket.orderReplies) FakeSocket.orderReplies.forEach(([ms, type, payload], i) => setTimeout(() => this.fire('message', JSON.stringify({ ...(i ? {} : { clientMsgId: m.clientMsgId }), payloadType: type, payload: { ctidTraderAccountId: 777, ...payload } })), ms));
    else if (m.payloadType >= 2106 && m.payloadType <= 2111) reply(2126, { ctidTraderAccountId: 777, executionType: 3 }); // cTrader answers orders with an execution event
    else if (m.payloadType !== 51) reply(m.payloadType + 1, {});
  }
}

describe('cTrader connection behaviour (against a pretend server)', () => {
  let envFile: string;
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.all = []; FakeSocket.tokenOk = true; FakeSocket.orderReplies = null; FakeSocket.restricted = false; FakeSocket.decimals = null;
    envFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-env-')), '.env');
    fs.writeFileSync(envFile, 'CTRADER_CLIENT_ID=test-id\nCTRADER_CLIENT_SECRET=test-secret\nCTRADER_ACCESS_TOKEN=test-token\nCTRADER_REFRESH_TOKEN=test-refresh\nCTRADER_ACCOUNT_ID=12345\nCTRADER_ENV=demo\n');
  });
  afterEach(() => { vi.useRealTimers(); });
  const make = () => new CTraderFeed(envFile, (url) => new FakeSocket(url) as any);

  it('four charts of one market opened together all get exact prices, even while the broker is still saying how many decimals it has', async () => {
    const exact = { open: 0.64924, high: 0.64949, low: 0.64872, close: 0.64899 };
    for (const decimals of [{ after: 700, digits: 5 }, 'never'] as const) {
      FakeSocket.all = []; FakeSocket.decimals = decimals;
      const feed = make(); await feed.start(); await vi.advanceTimersByTimeAsync(3000);
      const all = Promise.all((['15m', '1h', '4h', 'D'] as const).map((tf) => feed.history('AUS200', tf, 29000000 * 60 + 86400 * 30, 10, true)));
      await vi.advanceTimersByTimeAsync(20000);
      for (const bars of await all) { expect(bars.length).toBeGreaterThan(0); expect(bars[0]).toMatchObject(exact); } // AUDUSD, 31/12/2026: three of these came back as 0.65
      const asked = FakeSocket.all.flatMap((x) => x.sent).filter((m) => m.payloadType === 2116).length;
      if (decimals !== 'never') expect(asked).toBe(1);
      feed.stop?.();
    }
  });

  it('uses the JSON port 5036 on the demo host, logs in, and only ever sends allowed messages', async () => {
    const feed = make();
    await feed.start();
    await vi.advanceTimersByTimeAsync(3000);
    expect(FakeSocket.all[0].url).toBe('wss://demo.ctraderapi.com:5036');
    expect(feed.status().state).toBe('live');
    feed.subscribe('AUS200', '15m');
    const bars = feed.history('AUS200', '15m', Math.floor(Date.now() / 1000), 10);
    await vi.advanceTimersByTimeAsync(3000);
    expect((await bars)[0]).toMatchObject({ open: 8601, high: 8603, low: 8600, close: 8602, volume: 5 });
    for (const m of FakeSocket.all[0].sent) expect(m.payloadType in ALLOWED_OUTGOING).toBe(true);
    await expect((feed as any).request(2106, { symbolId: 1, volume: 100 })).rejects.toBeInstanceOf(BlockedMessageError);
    expect(() => (feed as any).rawSend({ payloadType: 2111, payload: {} })).toThrow(BlockedMessageError);
    expect(FakeSocket.all[0].sent.some((m) => m.payloadType === 2106 || m.payloadType === 2111)).toBe(false);
    feed.stop();
  });

  it("reads the bot's positions, waiting orders and fills without sending anything but the two read-only requests", async () => {
    const feed = make();
    await feed.start();
    await vi.advanceTimersByTimeAsync(3000);
    const before = FakeSocket.all[0].sent.length;
    const pending = feed.trades();
    await vi.advanceTimersByTimeAsync(3000);
    const t = await pending;
    expect(t.positions).toEqual([
      { id: 'p9', kind: 'position', symbol: 'AUS200', side: 'buy', volume: 2, price: 8601.5, stopLoss: 8550, takeProfit: 8700, openedAt: 1700000000, label: 'x' },
      { id: 'o21', kind: 'order', symbol: 'AUS200', side: 'sell', volume: 1, price: 8650.5, stopLoss: 8690, takeProfit: undefined, openedAt: 1700000100, orderType: 'limit', label: undefined },
    ]);
    expect(t.deals).toEqual([{ id: 'd31', positionId: 'p8', symbol: 'AUS200', side: 'sell', volume: 2, price: 8620, time: 1700000200, closing: true, entryPrice: 8600, profit: 0.01 }]);
    expect(FakeSocket.all[0].sent.slice(before).map((m) => m.payloadType)).toEqual([2124, 2133, 2121]);
    expect(t.balance).toBe(12345.67);
    expect(t.accountKind).toBe('demo');
    // an account event only makes the app re-read; it never answers the server
    let nudged = 0; feed.on('trades-changed', () => nudged++);
    const n = FakeSocket.all[0].sent.length;
    FakeSocket.all[0].fire('message', JSON.stringify({ payloadType: 2126, payload: { ctidTraderAccountId: 777, executionType: 3 } }));
    FakeSocket.all[0].fire('message', JSON.stringify({ payloadType: 2126, payload: { ctidTraderAccountId: 1, executionType: 3 } })); // someone else's account: ignored
    expect(nudged).toBe(1);
    expect(FakeSocket.all[0].sent.length).toBe(n);
    feed.stop();
  });
  it('part closes, stop moves and trailing stops use the same two order messages, and nothing goes out while trading is off', async () => {
    const feed = make(); await feed.start(); await vi.advanceTimersByTimeAsync(3000);
    const run = async (p: Promise<unknown>) => { const r = p.then((v) => v, (e) => e); await vi.advanceTimersByTimeAsync(4000); return r; };
    const orders = () => FakeSocket.all[0].sent.filter((m) => m.payloadType >= 2106 && m.payloadType <= 2111);
    expect(await run(feed.closeOwn('p9', 1))).toBeInstanceOf(BlockedMessageError); expect(await run(feed.amendOwn('p9', { stopLoss: 8601.5, takeProfit: 8700, trailing: true }))).toBeInstanceOf(BlockedMessageError);
    expect(orders()).toHaveLength(0);
    feed.trading = true; feed.manageOthers = true;
    await run(feed.closeOwn('p9', 1)); await run(feed.closeOwn('p9', 50)); await run(feed.closeOwn('p9'));
    await run(feed.amendOwn('p9', { stopLoss: 8601.5, takeProfit: 8700 })); await run(feed.amendOwn('p9', { stopLoss: 8590, trailing: true })); await run(feed.amendOwn('p9', { stopLoss: 8590, takeProfit: 8700, trailing: false }));
    const id = { ctidTraderAccountId: 777, positionId: 9 };
    expect(orders().map((m) => [m.payloadType, m.payload])).toEqual([
      [2111, { ...id, volume: 100 }], [2111, { ...id, volume: 200 }], [2111, { ...id, volume: 200 }], // sizes are in hundredths, and never more than the trade holds
      [2110, { ...id, stopLoss: 8601.5, takeProfit: 8700 }], [2110, { ...id, stopLoss: 8590, takeProfit: 8700, trailingStopLoss: true }], [2110, { ...id, stopLoss: 8590, takeProfit: 8700, trailingStopLoss: false }],
    ]);
    feed.stop();
  });

  const plan = { ok: true as const, type: 'market' as const, symbol: 'AUS200', side: 'buy' as const, volume: 1, entry: 8600, stopLoss: 8590, takeProfit: 8620, risk: 1, reward: 2, digitsHint: 1 };
  it('an order that is accepted and then refused is reported as refused, not as placed', async () => {
    const feed = make(); await feed.start(); await vi.advanceTimersByTimeAsync(3000); feed.trading = true; feed.manageOthers = true;
    const run = async (p: Promise<unknown>, ms = 4000) => { const r = p.then((v) => v, (e) => e); await vi.advanceTimersByTimeAsync(ms); return r as any; };
    FakeSocket.orderReplies = [[2, 2126, { executionType: 2, order: { orderId: 70 } }], [40, 2126, { executionType: 7, order: { orderId: 70 }, errorCode: 'NOT_ENOUGH_MONEY' }]];
    const no = await run(feed.placeOrder(plan)); expect(no).toBeInstanceOf(Error); expect(no.message).toMatch(/refused.*NOT_ENOUGH_MONEY/); expect(isUnknown(no)).toBe(false);
    expect((await run(feed.closeOwn('p9'))).message).toMatch(/refused/);
    FakeSocket.orderReplies = [[2, 2126, { executionType: 2, order: { orderId: 71 } }], [40, 2126, { executionType: 3, order: { orderId: 71 }, position: { positionId: 5 } }]];
    expect(await run(feed.placeOrder(plan))).toMatchObject({ status: 'filled', positionId: 'p5' }); expect(await run(feed.closeOwn('p9'))).toEqual({ status: 'closed' });
    FakeSocket.orderReplies = [[2, 2126, { executionType: 2, order: { orderId: 72 } }], [40, 2126, { executionType: 11, order: { orderId: 72 } }], [60, 2126, { executionType: 5, order: { orderId: 72 } }]];
    expect(await run(feed.placeOrder(plan))).toMatchObject({ status: 'part-filled' });
    FakeSocket.orderReplies = [[2, 2126, { executionType: 2, order: { orderId: 73 } }]]; // a waiting order is settled by being accepted
    expect(await run(feed.placeOrder({ ...plan, type: 'limit' }))).toMatchObject({ status: 'accepted', orderId: 'o73' });
    feed.stop();
  });
  it('silence, or a line that drops, is never called a failure: the order may be live', async () => {
    const feed = make(); await feed.start(); await vi.advanceTimersByTimeAsync(3000); feed.trading = true; FakeSocket.orderReplies = [];
    const wait = async (p: Promise<unknown>, ms: number) => { const r = p.then((v) => v, (e) => e); await vi.advanceTimersByTimeAsync(ms); return r as any; };
    const quiet = await wait(feed.placeOrder(plan), 16000); expect(isUnknown(quiet)).toBe(true); expect(quiet.message).toMatch(/may or may not/);
    const p = feed.placeOrder(plan).then((v) => v, (e) => e); await vi.advanceTimersByTimeAsync(500); FakeSocket.all[0].close(); await vi.advanceTimersByTimeAsync(10); expect(isUnknown(await p)).toBe(true);
    feed.stop();
  });
  it('a market in close-only mode still lets a trade be managed, and takes no new one', async () => {
    FakeSocket.restricted = true; const feed = make(); await feed.start(); await vi.advanceTimersByTimeAsync(3000);
    const p = feed.volumeRules('AUS200'); await vi.advanceTimersByTimeAsync(1000); const rules = await p; expect(rules.digits).toBe(1); expect(rules.noNew).toMatch(/not taking new trades/); feed.stop();
  });

  it('reads depth of market, merging quotes at the same price and removing deleted ones', async () => {
    FakeSocket.all = []; FakeSocket.tokenOk = true;
    const feed = make();
    await feed.start();
    await vi.advanceTimersByTimeAsync(3000);
    const first = feed.depth('AUS200');
    await vi.advanceTimersByTimeAsync(3000);
    await first;
    const d = await feed.depth('AUS200');
    expect(d.bids).toEqual([{ price: 8600, size: 8 }]);
    expect(d.asks).toEqual([{ price: 8601, size: 7 }]);
    const types = FakeSocket.all[0].sent.map((m) => m.payloadType);
    expect(types.filter((x) => x === 2156)).toHaveLength(1); // subscribed once, not on every look
    for (const x of types) expect(Object.keys(ALLOWED_OUTGOING).map(Number)).toContain(x);
    feed.stop();
  });


  it('sends a heartbeat at least every 10 seconds', async () => {
    const feed = make();
    await feed.start();
    await vi.advanceTimersByTimeAsync(65000);
    const s = FakeSocket.all[0];
    const beats = s.sentAt.filter((_, i) => s.sent[i].payloadType === 51);
    expect(beats.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < beats.length; i++) expect(beats[i] - beats[i - 1]).toBeLessThanOrEqual(10000);
    feed.stop();
  });

  it('token rejected: re-reads the file once, then shows LOGIN EXPIRED and stops. It never renews the token or rewrites the key file', async () => {
    FakeSocket.tokenOk = false;
    const before = fs.readFileSync(envFile, 'utf8');
    const mtime = fs.statSync(envFile).mtimeMs;
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const feed = make();
    await feed.start();
    await vi.advanceTimersByTimeAsync(120000);
    expect(FakeSocket.all).toHaveLength(2); // first try + exactly one re-read
    expect(feed.status().state).toBe('login-expired');
    for (const s of FakeSocket.all) expect(s.sent.every((m) => m.payloadType !== 2173)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fs.readFileSync(envFile, 'utf8')).toBe(before);
    expect(fs.statSync(envFile).mtimeMs).toBe(mtime);
    await vi.advanceTimersByTimeAsync(600000);
    expect(FakeSocket.all).toHaveLength(2); // stays stopped
    fetchSpy.mockRestore();
  });

  it('dropped connection: reconnects by itself, restores live subscriptions and asks the charts to refill', async () => {
    const feed = make();
    let refills = 0;
    feed.on('reconnected', () => refills++);
    await feed.start();
    await vi.advanceTimersByTimeAsync(3000);
    feed.subscribe('AUS200', '15m');
    await vi.advanceTimersByTimeAsync(3000);
    FakeSocket.all[0].close(); // the line drops
    await vi.advanceTimersByTimeAsync(1000);
    expect(feed.status().state).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(20000);
    expect(FakeSocket.all.length).toBe(2);
    expect(feed.status().state).toBe('live');
    expect(refills).toBe(1);
    expect(FakeSocket.all[1].sent.some((m) => m.payloadType === 2127)).toBe(true); // prices re-subscribed
    expect(FakeSocket.all[1].sent.some((m) => m.payloadType === 2135)).toBe(true); // live candle re-subscribed
    feed.stop();
  });

  it('missing key file: no connection attempt at all', async () => {
    const feed = new CTraderFeed(path.join(os.tmpdir(), 'does-not-exist.env'), (url) => new FakeSocket(url) as any);
    await feed.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(FakeSocket.all).toHaveLength(0);
    expect(feed.status().state).toBe('login-expired');
  });

  it('rate limits: no more than 2 history requests and 10 other requests in any second', async () => {
    // the broker documents 5 history requests a second, but on 29/12/2026 it refused at 4 (BLOCKED_PAYLOAD_TYPE), so 2 stays
    expect(CTRADER_HISTORY_PER_SECOND).toBe(2);
    for (const per of [CTRADER_HISTORY_PER_SECOND, 10]) {
      const rl = new RateLimiter(per);
      const stamps: number[] = [];
      const all = Array.from({ length: per * 4 }, () => rl.wait().then(() => stamps.push(Date.now())));
      await vi.advanceTimersByTimeAsync(10000);
      await Promise.all(all);
      for (let i = per; i < stamps.length; i++) expect(stamps[i] - stamps[i - per]).toBeGreaterThanOrEqual(1000);
    }
  });
});
