// The one place every alert is checked, on the server for the real app and in the browser for the try-it copy: price and line touches on each
// live price, and once a minute indicator rules, per cent moves and shares. Screens only sound what is found here, so nothing fires twice.
import { withToday } from '../shared/today';
import { isShareSymbol, tickerOf } from '../shared/sharelists';
import type { Alert, AlertHit, Candle, Drawing, Tf } from '../shared/types';
import { TF_SECONDS, barEnd, closedOnly } from '../shared/timeframes';
import { linesAt, touched } from '../shared/lines';
import { alertText, indHit, indicatorHit, moveHit, moveIn, moveSince } from '../shared/alerts';
import { cleanParams, type IndicatorPlugin } from '../shared/indicators/api';
import type { App } from './app';
import { appendLine, log, readLines } from './store';

const GRACE = 20; // seconds after a candle ends before it is read: the broker needs a moment to finish it
const CATCH_UP = 40; // candles looked at after a break, at most
const HISTORY = 'alert-history.jsonl';
/** The last alerts that went off, newest first. */
export const alertHistory = (): AlertHit[] => readLines<AlertHit>(HISTORY).slice(-200).reverse();
const shown = (n: number) => String(Number(n.toPrecision(7)));

export class AlertWatch {
  private subs = new Set<string>();
  private subFeed: unknown = null;
  private last = new Map<string, number>();
  private lines = new Map<string, { at: number; times: number[]; tf: Tf }>();

  constructor(private app: App, private plugins: () => Promise<{ get(id: string): IndicatorPlugin | undefined }>, private tell: (title: string, body: string, key: string) => void) {
    app.on('bar', (symbol: string, _tf: Tf, bar: { close: number }) => this.onPrice(symbol, bar.close));
  }

  private save(updates: Map<string, Partial<Alert>>) {
    if (updates.size) this.app.setState('alerts', this.app.alerts.map((a: Alert) => (updates.has(a.id) ? { ...a, ...updates.get(a.id) } : a)));
  }
  /** One alert has gone off: tell the owner, write it down, and stop it, unless it is one that goes off again. */
  private fire(updates: Map<string, Partial<Alert>>, a: Alert, patch: Partial<Alert> & { triggeredAt: number }, title: string, body: string, key: string) {
    updates.set(a.id, { ...patch, active: !!a.again });
    appendLine(HISTORY, { id: a.id, time: patch.triggeredAt, symbol: a.symbol, text: body, ...(patch.hitAt !== undefined ? { price: patch.hitAt } : {}), ...(a.owner ? { owner: a.owner } : {}) } satisfies AlertHit);
    this.tell(title, body, a.again ? `${key}:${patch.triggeredAt}` : key);
  }
  /** Past its end, or one that goes off again and has only just done so. */
  private quiet(a: Alert, now: number) { return (a.until !== undefined && now >= a.until) || (!!a.again && a.triggeredAt !== undefined && now - a.triggeredAt < a.again * 60); }
  /** Alerts that reached their end without going off again are switched off, and say so in the list. */
  expire(now = Math.floor(Date.now() / 1000)) {
    const updates = new Map<string, Partial<Alert>>(); for (const a of this.app.alerts) if (a.active && a.until !== undefined && now >= a.until) updates.set(a.id, { active: false, expired: true });
    this.save(updates);
  }
  /** The prices an alert is waiting for right now: one for a price or a line, two for a channel, one for each level of a fib. */
  private levels(a: Alert, now: number): { price: number; name?: string }[] {
    if (a.kind === 'price') return a.price === undefined ? [] : [{ price: a.price }];
    const d = a.kind === 'drawing' ? this.app.drawings.find((x) => x.id === a.drawingId) : undefined;
    return d ? linesAt(d, now, { log: !!this.app.workspace.logScale, ...(this.lines.get(d.id) || {}) }) : [];
  }

  onPrice(symbol: string, price: number) {
    const prev = this.last.get(symbol); this.last.set(symbol, price);
    if (prev === undefined || !(price > 0)) return;
    const now = Math.floor(Date.now() / 1000), updates = new Map<string, Partial<Alert>>();
    for (const a of this.app.alerts) {
      if (!a.active || a.symbol !== symbol || this.quiet(a, now)) continue;
      const hit = touched(this.levels(a, now), prev, price); if (!hit) continue;
      const level = hit.price;
      this.fire(updates, a, { triggeredAt: now, hitAt: Number(shown(level)) }, a.owner === 'ai' ? `${symbol}: AI alert` : `${symbol} alert`, `${symbol} ${a.kind === 'price' ? 'reached' : 'touched your line at'} ${shown(level)}${hit.name ? ` (${hit.name})` : ''}${a.note ? ` - ${a.note}` : ''}`, `alert:${a.id}:${a.armedAt || 0}`);
    }
    this.save(updates);
  }

  /** Keeps a price subscription for every market with a live alert, so alerts work with the screen closed. */
  syncSubs() {
    const feed = this.app.feed, want = new Set(this.app.alerts.filter((a) => a.active && !isShareSymbol(a.symbol)).map((a) => a.symbol));
    if (this.subFeed !== feed) { this.subs.clear(); this.subFeed = feed; this.last.clear(); this.lines.clear(); }
    for (const s of want) if (!this.subs.has(s)) { feed.subscribe(s, '5m'); this.subs.add(s); }
    for (const s of [...this.subs]) if (!want.has(s)) { feed.unsubscribe(s, '5m'); this.subs.delete(s); this.last.delete(s); }
  }

  /** Reads the candles each watched line was drawn on, so the line is followed candle by candle as the chart draws it. */
  async syncLines() {
    const now = Math.floor(Date.now() / 1000), ids = new Set<string>();
    for (const a of this.app.alerts) {
      const d: Drawing | undefined = a.active && a.kind === 'drawing' ? this.app.drawings.find((x) => x.id === a.drawingId) : undefined;
      if (!d || d.type === 'hline' || d.points.length < 2) continue;
      ids.add(d.id);
      const tf: Tf = isShareSymbol(d.symbol) && d.createdTf !== 'W' ? 'D' : d.createdTf || '15m', had = this.lines.get(d.id);
      if (had && now - had.at < Math.min(900, TF_SECONDS[tf] / 5)) continue;
      try {
        const span = (now - Math.min(...d.points.map((p) => p.time))) / TF_SECONDS[tf];
        const c = await this.app.candles(d.symbol, tf, now + 10 * 86400, Math.max(50, Math.min(3000, Math.ceil(span) + 10)));
        if (c.length) this.lines.set(d.id, { at: now, times: c.map((x) => x.time), tf });
      } catch (e) { log(`line alert ${d.symbol}: ${(e as Error).message}`); }
    }
    for (const id of [...this.lines.keys()]) if (!ids.has(id)) this.lines.delete(id);
  }

  /** Price and line alerts on shares: there are no live prices, so the latest daily close (up to half an hour old) is read here each minute. */
  async checkShares() {
    const updates = new Map<string, Partial<Alert>>(), now = Math.floor(Date.now() / 1000), closes = new Map<string, number>();
    for (const a of this.app.alerts.filter((x: Alert) => x.active && (x.kind === 'price' || x.kind === 'drawing') && isShareSymbol(x.symbol))) {
      try {
        if (!closes.has(a.symbol)) { const c = await this.app.shares.candles(tickerOf(a.symbol), 'D'); if (c.length) closes.set(a.symbol, c[c.length - 1].close); }
        const price = closes.get(a.symbol); if (price === undefined || price === a.seen) continue;
        const hit = a.seen === undefined || this.quiet(a, now) ? undefined : touched(this.levels(a, now), a.seen, price);
        if (hit) {
          const level = hit.price;
          this.fire(updates, a, { triggeredAt: now, seen: price, hitAt: Number(shown(level)) }, `${tickerOf(a.symbol)} alert`, `${tickerOf(a.symbol)} ${a.kind === 'price' ? 'reached' : 'touched your line at'} ${shown(level)}${hit.name ? ` (${hit.name})` : ''} (last price ${price.toFixed(2)})${a.note ? ` - ${a.note}` : ''}`, `alert:${a.id}:${a.armedAt || 0}`);
        } else updates.set(a.id, { seen: price }); // the first look only notes where the price is
      } catch (e) { log(`share alert ${a.symbol}: ${(e as Error).message}`); }
    }
    this.save(updates);
  }

  /** Indicator alerts: every candle that has finished since the last look is checked, so a cross during a break is not missed. */
  async checkIndicators() {
    const updates = new Map<string, Partial<Alert>>();
    for (const a of this.app.alerts.filter((x: Alert) => x.active && x.kind === 'indicator' && (x.cond || x.ind) && x.tf)) {
      try {
        const c = closedOnly(await this.app.closedCandles(a.symbol, a.tf!, a.ind ? 640 : 240), a.tf!, Date.now() / 1000 - GRACE);
        const bar = c[c.length - 1]; if (!bar || bar.time === a.lastBar) continue;
        updates.set(a.id, { lastBar: bar.time }); if (a.lastBar === undefined || this.quiet(a, Math.floor(Date.now() / 1000))) continue; // the first look only notes where we are, so an old cross never fires
        const from = Math.max(c.length - CATCH_UP, c.findIndex((x) => x.time > a.lastBar!));
        const test = a.ind ? await this.rule(a, c) : (k: number) => indicatorHit(a.cond!, c.slice(0, k + 1).map((x) => x.close), a.value);
        for (let k = from; k < c.length; k++) {
          if (!test(k)) continue;
          this.fire(updates, a, { triggeredAt: Math.min(Math.floor(Date.now() / 1000), barEnd(c[k].time, a.tf!)), lastBar: bar.time }, `${a.symbol} alert`, `${a.symbol} ${alertText(a)}${k < c.length - 1 ? ` (${c.length - 1 - k} candle${c.length - 1 - k === 1 ? '' : 's'} ago)` : ''}`, `alert:${a.id}:${c[k].time}`);
          break;
        }
      } catch (e) { log(`indicator alert ${a.symbol}: ${(e as Error).message}`); }
    }
    this.save(updates);
  }

  /** One rule on one of the indicator add-ons, worked out the way the chart does it, on finished candles only. Gives back a test for any of the candles. */
  private async rule(a: Alert, c: Candle[]): Promise<(k: number) => boolean> {
    const p = (await this.plugins()).get(a.ind!.plugin); if (!p) return () => false;
    const params = cleanParams(p, a.ind!.params), others = new Map<Tf, Candle[]>(), s = this.app.settings;
    for (const t of p.needs?.(params, a.tf!) || []) others.set(t, await this.app.closedCandles(a.symbol, t, p.needsCount || (t === 'D' || t === 'W' ? 400 : 1500)));
    const run = (candles: Candle[]) => {
      const now = barEnd(candles[candles.length - 1].time, a.tf!);
      const other = (t: Tf) => { const done = closedOnly(others.get(t) || [], t, now); return p.wantsToday ? withToday(done, t, candles) : done; };
      return p.compute({ symbol: a.symbol, tf: a.tf!, candles, params, other, session: { tz: s.sessionTimezone, open: s.sessionOpen, close: s.sessionClose } });
    };
    return (k) => indHit(a.ind!, c.slice(0, k + 1), run(c.slice(0, k + 1)), run(c.slice(0, k)));
  }

  /** Per cent moves, from one-minute candles with their highs and lows, so a spike between two looks counts. After one fires it stays quiet for that day (or that stretch of time). */
  async checkMoves() {
    const updates = new Map<string, Partial<Alert>>(), got = new Map<string, Promise<Candle[]>>(), now = Math.floor(Date.now() / 1000);
    const read = (symbol: string, tf: Tf, need: number) => { const key = `${symbol}|${tf}|${need}`; if (!got.has(key)) got.set(key, tf === 'D' && !isShareSymbol(symbol) ? this.app.closedCandles(symbol, tf, need) : this.app.candles(symbol, tf, now + 10 * 86400, need)); return got.get(key)!; };
    for (const a of this.app.alerts.filter((x: Alert) => x.active && x.kind === 'move' && x.move && x.move.pct > 0 && !this.quiet(x, now))) {
      try {
        const m = a.move!, share = isShareSymbol(a.symbol), days = m.mins ? [] : await read(a.symbol, 'D', 12); // enough days to reach back over a long holiday
        const mins = share ? days.slice(-1) : await read(a.symbol, '1m', m.mins + 5), last = mins[mins.length - 1];
        if (!last || (!share && now - last.time > 1200)) continue; // the market is shut
        const ref = share ? days[days.length - 2] : days[days.length - 1]; // the last finished day
        if (!m.mins && (!ref || (a.lastBar !== undefined && ref.time <= a.lastBar))) continue;
        const hit = (m.mins ? moveIn(mins, m.mins, a.lastBar) : moveSince(ref!.close, share ? days.slice(-1).map((x) => ({ ...x, high: x.close, low: x.close })) : mins.slice(-3))).find((v) => moveHit(m, v.pct));
        if (!hit) continue;
        this.fire(updates, a, { triggeredAt: now, lastBar: m.mins ? last.time : ref!.time }, `${a.symbol} alert`, `${a.symbol} ${hit.pct >= 0 ? 'rose' : 'fell'} ${Math.abs(hit.pct).toFixed(2)}% (${hit.from} to ${hit.to}). Your alert: ${alertText(a)}.`, `alert:${a.id}:${m.mins ? last.time : ref!.time}`);
      } catch (e) { log(`move alert ${a.symbol}: ${(e as Error).message}`); }
    }
    this.save(updates);
  }

  /** Everything that is looked at once a minute. One part failing never stops the others. */
  async tick() {
    this.expire();
    this.syncSubs();
    for (const f of [() => this.syncLines(), () => this.checkIndicators(), () => this.checkMoves(), () => this.checkShares()]) await f().catch((e) => log(`alerts: ${(e as Error).message}`));
  }
}
export { withToday };
