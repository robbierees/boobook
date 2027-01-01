// The broker check: connects with a file from the brokers folder and tests it like a careful person would, then says pass or fail.
// The first part only reads. The order test is separate, needs the Trading switch on, and refuses to run on anything but a demo account.
import type { BrokerCheck, BrokerCheckItem } from '../shared/brokers';
import { TFS, type BotPosition, type Candle, type Tf } from '../shared/types';
import { TF_SECONDS } from '../shared/timeframes';
import { isOwn } from '../shared/orders';
import { BrokerFeed, brokerAllows, type BrokerFetch } from './feed/broker';
import { hereFetch, ownProgram } from './feed/herefetch';
import { hashOf, markPassed, ownFeed } from './brokers';

type Say = Omit<BrokerCheckItem, 'id' | 'name'>;
export interface CheckOpts { symbol?: string; /** how long to wait for a live price, in ms */ patience?: number; /** how long the broker may take to show a change, in ms */ settle?: number; make?: (id: string, f: BrokerFetch) => BrokerFeed; passed?: (id: string) => void; fetch?: BrokerFetch; onStep?: (c: BrokerCheck) => void; tradingOn?: () => boolean }
const nap = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ok = (detail: string): Say => ({ state: 'ok', detail }), bad = (detail: string, fix: string): Say => ({ state: 'bad', detail, fix }), warn = (detail: string, fix?: string): Say => ({ state: 'warn', detail, fix });
const until = async (test: () => boolean | Promise<boolean>, ms: number, every = 100) => { const end = Date.now() + ms; for (;;) { if (await test()) return true; if (Date.now() >= end) return false; await nap(every); } };
const good = (c: Candle) => [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) && c.low > 0 && c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close) && Number.isInteger(c.time);
const AI = 'Copy this line to the AI that wrote the file and ask it to fix it.';

/** Counts what is really sent, so "nothing was sent" is seen and not assumed. */
function watched(id: string, o: CheckOpts) {
  const sent: string[] = []; const real: BrokerFetch = o.fetch || ((u, i) => (ownProgram(u) ? hereFetch(u, i) : (globalThis as any).fetch(u, i)));
  const f = (o.make || ownFeed)(id, (u, i) => { sent.push(`${i.method} ${new URL(u).pathname}`); return real(u, i); });
  return { feed: f, orders: () => sent.filter((x) => { const [m, p] = x.split(' '); return !f.file || !brokerAllows(f.file, m, p, false); }).length };
}
async function connect(feed: BrokerFeed): Promise<Say> {
  const t = Date.now(); await feed.start(); await until(() => ['live', 'login-expired', 'down'].includes(feed.status().state) || (!!feed.file?.outside && !!feed.status().detail && feed.status().state === 'reconnecting'), 25000); const s = feed.status();
  if (s.state === 'live') return ok(`Connected in ${((Date.now() - t) / 1000).toFixed(1)} seconds.`);
  return bad(s.detail || 'It did not connect within 25 seconds.', feed.file?.outside ? 'Do that, then press Check again.' : s.state === 'login-expired' ? 'Check the details you typed above, and that you picked the right account type.' : AI);
}
async function runner(c: BrokerCheck, o: CheckOpts, steps: [string, string, () => Promise<Say>][], stopAt: string[]) {
  for (const [id, name, run] of steps) {
    let r: Say; try { r = await Promise.race([run(), nap(60000).then(() => bad('It took more than a minute.', AI))]); } catch (e) { r = bad((e as Error).message, AI); }
    c.items.push({ id, name, ...r }); o.onStep?.(c); if (r.state === 'bad' && stopAt.includes(id)) break;
  }
  const n = c.items.filter((x) => x.state === 'bad').length, w = c.items.filter((x) => x.state === 'warn').length;
  c.verdict = n ? 'fail' : 'pass'; c.running = false;
  return { n, w };
}

export async function checkBroker(id: string, o: CheckOpts = {}): Promise<BrokerCheck> {
  const c: BrokerCheck = { id, kind: 'read', running: true, at: Math.floor(Date.now() / 1000), items: [] }, { feed, orders } = watched(id, o); let symbol = ''; const got = new Map<Tf, Candle[]>(), now = () => Date.now() / 1000;
  try {
    const { n, w } = await runner(c, o, [
      ['connect', 'Connects', () => connect(feed)],
      ['markets', 'Market list', async () => {
        const l = await feed.symbols(), names = new Set(l.map((s) => s.name)); if (names.size !== l.length) return bad('Some markets are listed twice.', AI);
        const odd = l.find((s) => !s.name || !Number.isInteger(s.digits) || s.digits < 0 || s.digits > 10); if (odd) return bad(`${odd.name || 'A market'} has no proper number of decimal places.`, AI);
        symbol = [o.symbol, ...(feed.file!.starters || []), 'EURUSD', 'EUR_USD', 'EUR/USD'].find((s) => s && names.has(s)) || l[0].name; return ok(`${l.length} markets. The rest of this check uses ${symbol}.`);
      }],
      ['candles', 'Candles', async () => {
        const own = TFS.filter((t) => feed.file!.timeframes[t]), old: string[] = [];
        for (const tf of TFS) {
          const s = TF_SECONDS[tf]; let l: Candle[]; try { l = await feed.history(symbol, tf, Math.floor(now()) + 60, 60, true); } catch (e) { return bad(`${tf}: ${(e as Error).message}`, AI); }
          if (l.length < (tf === 'M' || tf === 'W' ? 3 : 20)) return bad(`${tf}: only ${l.length} candles came back when 60 were asked for.`, AI); got.set(tf, l);
          const x = l.find((k) => !good(k)); if (x) return bad(`${tf}: the candle at ${new Date(x.time * 1000).toISOString()} has numbers that cannot be right (for example a high below its close, or a time in the wrong unit).`, AI);
          for (let i = 1; i < l.length; i++) { const g = l[i].time - l[i - 1].time; if (g <= 0) return bad(`${tf}: candles are out of order or repeated.`, AI); if (g < s * (tf === 'M' ? 0.85 : 0.9)) return bad(`${tf}: candles are only ${Math.round(g / 60)} minutes apart, too close together for this timeframe.`, AI); }
          const last = l[l.length - 1].time; if (last > now() + 60) return bad(`${tf}: the newest candle starts in the future, so its times are wrong.`, 'The broker probably gives the time a candle ends, or a local clock. Boobook needs the time it starts, in UTC.');
          if (now() - last > s * 2 + 4 * 86400) old.push(tf);
        }
        const built = TFS.length - own.length; return old.length ? warn(`All ${TFS.length} timeframes work, but the newest candles are days old on ${old.join(', ')}.`, 'Fine if this market has been closed. Otherwise the file is asking for the wrong dates.') : ok(`All ${TFS.length} timeframes work${built ? ` (${built} built from smaller candles)` : ''}.`);
      }],
      ['times', 'Candle times', async () => { // the classic mistake: a broker that stamps a candle with its end. Every big candle must match the small ones inside it
        const own = TFS.filter((t) => feed.file!.timeframes[t] && TF_SECONDS[t] <= 14400), big = own.find((t) => TF_SECONDS[t] === 3600) || own[own.length - 1], small = own.filter((t) => TF_SECONDS[t] < TF_SECONDS[big] && TF_SECONDS[big] % TF_SECONDS[t] === 0).pop();
        if (!big || !small) return warn('It has only one timeframe within the day, so its times could not be cross-checked.');
        const at = Math.floor(now()) + 60, s = await feed.history(symbol, small, at, 200, true), b = got.get(big)!.slice(0, -1); let same = 0, seen = 0, shifted = 0;
        const fits = (x: Candle, from: number) => { const l = s.filter((k) => k.time >= from && k.time < from + TF_SECONDS[big]); return l.length ? Math.max(...l.map((k) => k.high)) === x.high && Math.min(...l.map((k) => k.low)) === x.low && l[l.length - 1].close === x.close : null; };
        for (const x of b) { if (x.time < s[0].time + TF_SECONDS[big]) continue; const f = fits(x, x.time); if (f === null) continue; seen++; if (f) same++; if (fits(x, x.time - TF_SECONDS[big] + TF_SECONDS[small]) || fits(x, x.time - TF_SECONDS[big])) shifted++; }
        if (seen < 5) return warn('Not enough candles to cross-check the times.'); if (same / seen >= 0.8) return ok(`${same} of ${seen} ${big} candles match the ${small} candles inside them.`);
        return bad(`Only ${same} of ${seen} ${big} candles match the ${small} candles inside them.`, shifted > same ? 'The times look one candle out: the broker probably gives the time a candle ends. Boobook needs the time it starts.' : AI);
      }],
      ['back', 'Going back in time', async () => {
        const tf = TFS.find((t) => feed.file!.timeframes[t] && TF_SECONDS[t] >= 900) || TFS.find((t) => feed.file!.timeframes[t])!, l = got.get(tf)!, cut = l[Math.floor(l.length / 2)], b = await feed.history(symbol, tf, cut.time, 20, true);
        if (!b.length) return bad('Asking for older candles brings back nothing, so charts could not scroll back.', AI); if (b[b.length - 1].time >= cut.time) return bad('Asking for candles before a date also brings back later ones. Replay would show the future.', AI);
        const by = new Map(l.map((x) => [x.time, x])), both = b.filter((x) => by.has(x.time)); if (both.length < 5) return bad('Older candles do not line up with the ones already on the chart.', AI);
        if (both.some((x) => x.close !== by.get(x.time)!.close || x.high !== by.get(x.time)!.high)) return bad('The same candle has different numbers when asked for twice.', AI); return ok('Older candles arrive, line up, and never include later ones.');
      }],
      ['price', 'Bid and ask', async () => {
        const q = await feed.quote(symbol), last = [...got.values()][0]?.at(-1)?.close ?? q.bid; if (q.bid > q.ask) return bad(`The bid (${q.bid}) is above the ask (${q.ask}). They may be swapped.`, AI);
        if (Math.abs(q.bid / last - 1) > 0.1) return bad(`The price (${q.bid}) is nowhere near the newest candle (${last}).`, AI); if (q.ask / q.bid - 1 > 0.05) return warn(`The gap between bid ${q.bid} and ask ${q.ask} is very wide.`, 'Normal only for a market that is shut or hardly traded.'); return ok(`Bid ${q.bid}, ask ${q.ask}.`);
      }],
      ['live', 'Live prices', async () => {
        const tf = TFS.find((t) => feed.file!.timeframes[t])!, bars: Candle[] = []; let ticks = 0; const onTick = () => { ticks++; }, onBar = (s: string, t: Tf, b: Candle) => { if (s === symbol && t === tf) bars.push(b); };
        feed.on('tick', onTick); feed.on('bar', onBar); feed.subscribe(symbol, tf); const t0 = Date.now(), seen = await until(() => feed.status().lastTickAt >= t0 && bars.length > 0, o.patience ?? 25000); feed.unsubscribe(symbol, tf); feed.off('tick', onTick); feed.off('bar', onBar);
        const s = feed.status(); if (s.state !== 'live') return bad(s.detail || 'The connection dropped while waiting.', AI);
        if (seen) return bars.every(good) ? ok('Prices are arriving and the newest candle moves with them.') : bad('Live candles have numbers that cannot be right.', AI);
        return !s.marketOpen ? warn(`${symbol} is shut right now, so live prices could not be tested.`, 'Run this again while the market is open.') : bad(`No live price for ${symbol} arrived.`, `If this market is shut right now, run this again when it is open. Otherwise: ${AI}`);
      }],
      ['account', 'Account', async () => {
        if (!feed.file!.account) return ok('Prices only: this connection has no account.'); const t = await feed.trades(); if (!Number.isFinite(t.balance)) return bad('The balance is missing.', AI); if (!/^[A-Z]{3,5}$/.test(t.currency || '')) return bad('The account\'s currency is missing.', AI);
        const names = new Set((await feed.symbols()).map((s) => s.name)), x = t.positions.find((p) => !p.id || !(p.volume > 0) || !(p.price > 0) || !['buy', 'sell'].includes(p.side) || !names.has(p.symbol)); if (x) return bad(`A trade in ${x.symbol || 'an unknown market'} did not read properly.`, AI);
        return ok(`${t.accountKind === 'demo' ? 'Demo' : 'LIVE'} account in ${t.currency}, ${t.positions.length} open trade${t.positions.length === 1 ? '' : 's'} and orders.`);
      }],
      ['sizes', 'Sizes and money', async () => {
        if (!feed.file!.orders?.length) return ok('Not needed: this connection does not place orders.'); const r = await feed.volumeRules(symbol), m = await feed.moneyRate(symbol).catch(() => null);
        if (!((r.min ?? 0) > 0) || !((r.step ?? 0) > 0)) return bad(`The smallest size or size step for ${symbol} is missing.`, AI); if (!m || !(m.rate > 0)) return bad(`What a price move in ${symbol} is worth in your money could not be worked out, so orders would be refused.`, AI); return ok(`Smallest size ${r.min}, in steps of ${r.step}. A move of 1.0 on one unit is worth ${m.rate.toPrecision(4)} ${m.to}.`);
      }],
      ['locked', 'Orders are locked', async () => {
        const f = feed.file!; if (!f.orders?.length) return ok('It has no way to place an order at all.'); feed.trading = false; const p = await feed.quote(symbol), d = (await feed.volumeRules(symbol)).digits, before = orders(), r = (v: number) => +v.toFixed(d), plan = { type: 'limit', symbol, side: 'buy', volume: 1, entry: r(p.bid * 0.9), stopLoss: r(p.bid * 0.85), takeProfit: r(p.bid * 1.1), digits: d, tag: 'Boobook' } as const, fake = { id: '1', kind: 'position', symbol, side: 'buy', volume: 1, price: p.bid, openedAt: 0 } as const, kit = feed.lockedKit();
        for (const go of [() => feed.placeOrder(plan as never), () => feed.amendOwn('p1', { stopLoss: 1 }), () => feed.closeOwn('p1'), () => f.place!(kit, plan), () => f.change!(kit, fake, { stopLoss: 1 }), () => f.close!(kit, fake)]) try { await (go as () => Promise<unknown>)(); } catch { /* refused, as it should be */ }
        return orders() === before ? ok('Six tries to place, change and close a trade were all stopped before leaving this computer.') : bad('An order request got out while trading was off.', 'Do not use this file. Ask for it to be rewritten.');
      }],
      ['again', 'Reconnects', async () => { feed.stop(); await nap(1100); const r = await connect(feed); return r.state === 'ok' ? ok('Disconnected and connected again without trouble.') : r; }],
    ], ['connect', 'markets', 'candles']);
    c.summary = n ? `Not ready: ${n} thing${n === 1 ? '' : 's'} to fix.` : w ? `Works, with ${w} thing${w === 1 ? '' : 's'} that could not be fully checked.` : 'Everything passed. This connection is ready for charts.';
  } finally { feed.stop(); c.running = false; o.onStep?.(c); }
  return c;
}

/** Places, changes and closes two of the smallest trades possible, on a demo account only. Passing is what unlocks orders for this exact file. */
export async function checkOrders(id: string, o: CheckOpts = {}): Promise<BrokerCheck> {
  const c: BrokerCheck = { id, kind: 'orders', running: true, at: Math.floor(Date.now() / 1000), items: [] }, { feed } = watched(id, o); let symbol = '', min = 0, d = 0, before = new Set<string>(); const on = o.tradingOn || (() => false);
  const list = async () => (await feed.trades()).positions, mine = async () => (await list()).filter((p) => isOwn(p.label) && p.symbol === symbol && !before.has(p.id)), tick = () => 1.5 * 10 ** -d, r = (v: number) => +v.toFixed(d), near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) <= tick();
  const wait = async (test: (l: BotPosition[]) => boolean) => { let l: BotPosition[] = []; const yes = await until(async () => { l = await mine(); return test(l); }, o.settle ?? 12000, Math.min(700, (o.settle ?? 12000) / 4)); return yes ? l : null; };
  const arm = () => { if (!on()) throw new Error('Trading was switched off, so the test stopped.'); feed.testing = true; feed.trading = true; };
  try {
    const { n } = await runner(c, o, [
      ['connect', 'Connects', () => connect(feed)],
      ['demo', 'Demo account', async () => {
        if (!feed.file!.orders?.length) return bad('This connection does not place orders, so there is nothing to test.', 'It works as a view-only connection.'); if (!on()) return bad('Trading is switched off in Settings.', 'Switch Trading on, run this, then switch it off again if you like.');
        const t = await feed.trades(); if (t.accountKind !== 'demo') return bad('This is not a demo account, so no order was sent.', 'Save your demo account\'s details above and run this again. This test never runs on a live account.');
        const names = (await feed.symbols()).map((s) => s.name); symbol = [o.symbol, ...(feed.file!.starters || []), 'EURUSD', 'EUR_USD', 'EUR/USD'].find((s) => s && names.includes(s)) || names[0];
        if (t.positions.some((p) => p.symbol === symbol)) return bad(`You already have a trade or order in ${symbol} on this demo account.`, 'Close it first, so the test cannot touch it.'); before = new Set(t.positions.map((p) => p.id)); const v = await feed.volumeRules(symbol); min = v.min || v.step || 0; d = v.digits; if (!(min > 0)) return bad(`The smallest size for ${symbol} is missing.`, AI); return ok(`Demo account. Testing with ${min} of ${symbol}.`);
      }],
      ['place', 'Waiting order', async () => {
        const p = (await feed.quote(symbol)).bid, plan = { type: 'limit', symbol, side: 'buy', volume: min, entry: r(p * 0.95), stopLoss: r(p * 0.93), takeProfit: r(p * 1.02) }; arm(); await feed.placeOrder(plan as never); const l = await wait((x) => x.length > 0); if (!l) return bad('An order was sent but never showed up on the account as one of Boobook\'s.', AI);
        const x = l[0]; if (x.kind !== 'order') return bad('A waiting order far from the price was filled straight away.', AI); if (x.side !== 'buy' || Math.abs(x.volume - min) > 1e-9 || !near(x.price, plan.entry)) return bad(`Asked for buy ${min} at ${plan.entry}; the broker shows ${x.side} ${x.volume} at ${x.price}.`, AI);
        if (!near(x.stopLoss, plan.stopLoss)) return bad(`The stop was not set: asked for ${plan.stopLoss}, the broker shows ${x.stopLoss ?? 'none'}.`, 'Never trade with this file as it is. The stop is what limits a loss.'); if (!near(x.takeProfit, plan.takeProfit)) return bad(`The target was not set: asked for ${plan.takeProfit}, the broker shows ${x.takeProfit ?? 'none'}.`, AI); return ok(`Buy ${x.volume} at ${x.price}, stop ${x.stopLoss}, target ${x.takeProfit}: exactly what was asked.`);
      }],
      ['change', 'Moving the stop', async () => { const x = (await mine())[0], to = r(x.price * 0.985); arm(); await feed.amendOwn(x.id, { stopLoss: to }); const l = await wait((y) => near(y[0]?.stopLoss, to)); if (!l) return bad('The stop did not move.', AI); return near(l[0].takeProfit, x.takeProfit!) ? ok(`Stop moved to ${to} and the target was left alone.`) : bad('Moving the stop also changed or removed the target.', AI); }],
      ['cancel', 'Cancelling', async () => { const x = (await mine())[0]; arm(); await feed.closeOwn(x.id); return (await wait((y) => !y.length)) ? ok('The order was cancelled and is gone.') : bad('The order is still there after cancelling.', AI); }],
      ['market', 'A real demo trade', async () => {
        const q = await feed.quote(symbol), stop = r(q.bid * 0.97), target = r(q.ask * 1.03); arm(); await feed.placeOrder({ type: 'market', symbol, side: 'buy', volume: min, entry: q.ask, stopLoss: stop, takeProfit: target } as never); const l = await wait((x) => x.some((p) => p.kind === 'position')); if (!l) return bad('The trade never showed up on the account as one of Boobook\'s.', `If the market is shut, run this again when it is open. Otherwise: ${AI}`);
        const x = l.find((p) => p.kind === 'position')!; if (x.side !== 'buy' || Math.abs(x.volume - min) > 1e-9) return bad(`Asked to buy ${min}; the broker shows ${x.side} ${x.volume}.`, AI); if (Math.abs((x.stopLoss ?? 0) / stop - 1) > 0.005) return bad(`The trade opened without the stop that was asked for (${stop}). It shows ${x.stopLoss ?? 'none'}.`, 'Never trade with this file as it is. The stop is what limits a loss.'); return ok(`Bought ${x.volume} at ${x.price} with its stop at ${x.stopLoss}.`);
      }],
      ['close', 'Closing it', async () => { const x = (await mine()).find((p) => p.kind === 'position')!; arm(); await feed.closeOwn(x.id); return (await wait((y) => !y.length)) ? ok('Closed, and nothing was left behind.') : bad('The trade is still open after closing it.', AI); }],
    ], ['connect', 'demo', 'place', 'change', 'cancel', 'market']);
    // whatever went wrong, leave nothing of ours behind
    let left: BotPosition[] = []; if (symbol && min) { left = await mine().catch(() => []); for (const x of left) { try { arm(); await feed.closeOwn(x.id); } catch { /* reported below */ } } if (left.length) left = (await wait((y) => !y.length)) ? [] : await mine().catch(() => left); }
    if (left.length) { c.verdict = 'fail'; c.items.push({ id: 'left', name: 'Left behind', state: 'bad', detail: `${left.length} test trade${left.length === 1 ? ' is' : 's are'} still on your demo account in ${symbol}.`, fix: 'Close it in your broker\'s own app.' }); }
    if (c.verdict === 'pass') { const h = hashOf(id); if (o.passed) o.passed(id); else if (h) markPassed(id, h); }
    c.summary = c.verdict === 'pass' ? 'Orders work on a demo account. This exact file may now send orders while Trading is switched on.' : n ? 'Orders stay locked for this connection.' : 'Orders stay locked: a test trade was left behind.';
  } finally { feed.trading = false; feed.testing = false; feed.stop(); c.running = false; o.onStep?.(c); }
  return c;
}
