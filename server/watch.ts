// Background jobs that run whether or not a browser is open: the bot trade journal, and phone notifications.
// Read-only towards cTrader (it only uses the existing view-only trade and candle reads). Phone notifications are
// OFF until the owner switches them on in Settings; when on, short alert texts are posted to the ntfy.sh service
// under a private random topic name. Nothing else leaves this computer.
import { randomBytes } from 'node:crypto';
import { isShareSymbol, tickerOf } from '../shared/sharelists';
import type { Alert, BotTrades, Candle, Tf } from '../shared/types';
import type { App } from './app';
import { load, log, save } from './store';
import { atr } from '../shared/indicators/math';
import { hourIn, trendOf } from '../shared/engine/scan';
import { breakdown, type JournalEntry } from '../shared/journal';
import { lineValueAt } from '../shared/lines';
import { OWN_LABEL, isOwn } from '../shared/orders';
import { alertText, indHit, indicatorHit, moveHit, moveOver } from '../shared/alerts';
import { cleanParams } from '../shared/indicators/api';
import { INDICATORS, loadAddons } from './addons';
import { currenciesFor } from '../shared/markets';
import { formatTime, sessionFor } from '../shared/sessions';

interface JournalFile { entries: JournalEntry[]; seen: string[]; own?: string[] }
/** One phone message for all the new chart events of a round. */
export function scanBundle(ev: { symbol: string; tf: string; text: string }[]): { title: string; body: string } {
  const markets = [...new Set(ev.map((e) => e.symbol))];
  if (ev.length === 1) return { title: `${ev[0].symbol} ${ev[0].tf}`, body: ev[0].text };
  const lines = ev.slice(0, 12).map((e) => (markets.length === 1 ? `${e.tf}: ${e.text}` : `${e.symbol} ${e.tf}: ${e.text}`));
  if (ev.length > 12) lines.push(`and ${ev.length - 12} more`);
  return { title: markets.length === 1 ? `${markets[0]}: ${ev.length} new events` : `${ev.length} new events on ${markets.length} markets`, body: lines.join('\n') };
}
const NTFY = 'https://ntfy.sh', RETRY_MIN = [1, 5, 15, 30, 60];
/** The request for the backup channel, or null if none is set or the address is not one we know how to post to.
 *  Discord "Execute Webhook": POST JSON { content } (2,000 characters at most), answers 204. Slack incoming webhook: POST JSON { text }, answers 200 "ok". */
export function backupRequest(raw: string | undefined, title: string, body: string): { url: string; init: RequestInit } | null {
  let u: URL; try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const text = `${title}\n${body}`, headers = { 'content-type': 'application/json' };
  if ((u.hostname === 'discord.com' || u.hostname === 'discordapp.com') && u.pathname.startsWith('/api/webhooks/')) return { url: u.toString(), init: { method: 'POST', headers, body: JSON.stringify({ content: text.slice(0, 2000) }) } };
  if (u.hostname === 'hooks.slack.com' && u.pathname.startsWith('/services/')) return { url: u.toString(), init: { method: 'POST', headers, body: JSON.stringify({ text }) } };
  return null;
}
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export class Watch {
  private files = new Map<string, JournalFile>();
  private syncing = false;
  private subs = new Set<string>();
  private subFeed: unknown = null;
  private last = new Map<string, number>();
  private pushed = new Set<string>(load<string[]>('pushed', []));
  private sentAt: number[] = [];
  private scanSeeded = false;
  lastPushError = '';
  /** messages accepted by the notification service since this server started (for the log and the set-up check) */
  sentToday = 0;

  constructor(private app: App, private hasClients: () => boolean, private post: (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }> = fetch) {
    app.on('bar', (symbol: string, _tf: Tf, bar: { close: number; time: number }) => this.onPrice(symbol, bar.close));
    app.on('trades', () => { void this.tick(); });
    setInterval(() => { void this.tick(); }, 60000).unref();
    setTimeout(() => { void this.tick(); }, 8000).unref();
  }

  // ---------- journal ----------
  private file(): JournalFile {
    const key = this.app.settings.feedMode === 'ctrader' ? 'journal' : 'journal-practice';
    if (!this.files.has(key)) this.files.set(key, load<JournalFile>(key, { entries: [], seen: [] }));
    return this.files.get(key)!;
  }
  journal() { const f = this.file(); const entries = [...f.entries].sort((a, b) => (b.exitTime ?? b.entryTime) - (a.exitTime ?? a.entryTime)); return { entries: entries.slice(0, 300), ...breakdown(f.entries), practice: this.app.settings.feedMode !== 'ctrader' }; }

  private async context(symbol: string, t: number): Promise<JournalEntry['ctx']> {
    try {
      const s = this.app.settings;
      const [m15, h1, d] = [await this.app.closedCandles(symbol, '15m', 120, t), await this.app.closedCandles(symbol, '1h', 120, t), await this.app.closedCandles(symbol, 'D', 120, t)];
      const a = atr(m15, 14), A = a[a.length - 1];
      const sess = sessionFor(t, s.sessionTimezone, s.sessionOpen, s.sessionClose);
      let newsNearby: boolean | null = null;
      try {
        const cal = (await this.app.news.load()).calendar;
        if (cal.length && t >= Math.min(...cal.map((e) => e.time)) && t <= Math.max(...cal.map((e) => e.time))) { const ccy = currenciesFor(symbol); newsNearby = cal.some((e) => e.impact === 'High' && ccy.includes(e.currency) && Math.abs(e.time - t) <= 3600); }
      } catch { /* calendar not reachable: leave as not known */ }
      return { trend15m: trendOf(m15), trend1h: trendOf(h1), trendD: trendOf(d), hour: hourIn(s.timezone, t), weekday: DAYS[new Date((t + 36000) * 1000).getUTCDay()], inSession: !!sess && t >= sess.open && t < sess.close, newsNearby, atr15m: Number.isFinite(A) ? A : null };
    } catch (e) { log(`journal: no context for ${symbol}: ${(e as Error).message}`); return null; }
  }

  /** Set by index.ts: fills the owner's own journal in. */
  onTrades: ((t: BotTrades) => void) | null = null;
  async syncJournal(t: BotTrades) {
    if (this.syncing) return; this.syncing = true;
    try {
      const f = this.file(); let changed = false;
      const byId = new Map(f.entries.map((e) => [e.id, e]));
      const add = async (id: string, symbol: string, side: 'buy' | 'sell', volume: number, price: number, time: number) => {
        if (byId.has(id)) return;
        const e: JournalEntry = { id, symbol, side, volume, entryTime: time, entryPrice: price, ctx: await this.context(symbol, time) };
        f.entries.push(e); byId.set(id, e); changed = true;
      };
      // trades the owner placed by hand from Boobook are not the bot's, so they stay out of the bot journal
      const own = new Set(f.own || []); const before = own.size;
      for (const p of t.positions) if (p.kind === 'position' && isOwn(p.label)) own.add(p.id);
      if (own.size !== before) { f.own = [...own].slice(-500); changed = true; }
      for (const p of t.positions) if (p.kind === 'position' && !own.has(p.id)) await add(p.id, p.symbol, p.side, p.volume, p.price, p.openedAt);
      const seen = new Set(f.seen);
      for (const d of [...t.deals].sort((a, b) => a.time - b.time)) {
        if (seen.has(d.id)) continue;
        if (own.has(d.positionId)) { seen.add(d.id); changed = true; continue; }
        if (!d.closing) await add(d.positionId, d.symbol, d.side, d.volume, d.price, d.time);
        else {
          const e = byId.get(d.positionId);
          if (e) { e.exitTime = d.time; e.exitPrice = d.price; e.points = (d.price - e.entryPrice) * (e.side === 'buy' ? 1 : -1); if (e.ctx?.atr15m) e.resultAtr = e.points / e.ctx.atr15m; }
          else if (d.entryPrice !== undefined) { // opened before the journal started: result known, conditions at entry not known
            const side = d.side === 'buy' ? 'sell' : 'buy';
            const x: JournalEntry = { id: d.positionId, symbol: d.symbol, side, volume: d.volume, entryTime: 0, entryPrice: d.entryPrice, exitTime: d.time, exitPrice: d.price, points: (d.price - d.entryPrice) * (side === 'buy' ? 1 : -1), ctx: null };
            f.entries.push(x); byId.set(x.id, x);
          }
        }
        seen.add(d.id); changed = true;
      }
      if (changed) { f.seen = [...seen].slice(-5000); f.entries = f.entries.slice(-2000); save(this.app.settings.feedMode === 'ctrader' ? 'journal' : 'journal-practice', f); }
    } catch (e) { log(`journal: ${(e as Error).message}`); } finally { this.syncing = false; }
  }

  // ---------- phone notifications ----------
  /** Makes the private topic name the first time notifications are switched on. */
  ensureTopic() {
    const s = this.app.settings;
    if (s.push.enabled && !s.push.topic) this.app.setState('settings', { ...s, push: { ...s.push, topic: `boobook-${randomBytes(12).toString('hex')}` } });
  }
  /** Messages the notification service refused for now (busy or down), waiting to be tried again. Kept on disk so a restart does not lose them. */
  private waiting: { title: string; body: string; urgent: boolean; tries: number; next: number; first: number }[] = load('push-queue', []);
  queued() { return this.waiting.length; }
  /** True when the message was sent, or is safely queued to be tried again. False when notifications are off, the message is a repeat, or the hourly cap was hit. */
  async push(title: string, body: string, key?: string, urgent = false): Promise<boolean> {
    const p = this.app.settings.push;
    if (!p.enabled || !p.topic) return false;
    if (key) { if (this.pushed.has(key)) return false; this.pushed.add(key); save('pushed', [...this.pushed].slice(-500)); }
    const now = Date.now(); this.sentAt = this.sentAt.filter((x) => now - x < 3600000);
    if (this.sentAt.length >= 30) { this.lastPushError = 'More than 30 messages were sent in the last hour, so this one was held back.'; return false; } // never more than 30 an hour
    this.sentAt.push(now);
    if (await this.deliver(title, body, urgent)) return true;
    if (this.waiting.length < 40) { this.waiting.push({ title, body, urgent, tries: 1, next: now + 60000, first: now }); save('push-queue', this.waiting); return true; }
    return false;
  }
  /** One attempt: the ntfy channel first, then the backup channel if one is set. */
  private async deliver(title: string, body: string, urgent: boolean): Promise<boolean> {
    const p = this.app.settings.push;
    let why = '';
    try {
      const r = await this.post(`${NTFY}/${p.topic}`, { method: 'POST', body, headers: { Title: title.replace(/[^\x20-\x7e]/g, ''), Priority: urgent ? 'high' : 'default', Tags: 'chart_with_upwards_trend' } });
      if (r.ok) { this.lastPushError = ''; this.sentToday += 1; return true; }
      why = r.status === 429 ? 'The free notification service is limiting messages from this server right now (it answered 429, too many).' : `The notification service answered ${r.status}`;
    } catch (e) { why = `The notification service could not be reached (${(e as Error).message})`; }
    const hook = backupRequest(p.backupUrl, title, body);
    if (hook) {
      try { const r = await this.post(hook.url, hook.init); if (r.ok) { this.lastPushError = ''; this.sentToday += 1; log('phone message sent through the backup channel'); return true; } why += ` The backup channel answered ${r.status}.`; }
      catch (e) { why += ` The backup channel could not be reached (${(e as Error).message}).`; }
    }
    this.lastPushError = why; log(`phone message not sent: ${why}`);
    return false;
  }
  /** Tries the waiting messages again: after 1, 5, 15, 30 and 60 minutes, then gives up (three hours at most). */
  async retryWaiting() {
    const now = Date.now(), due = this.waiting.filter((m) => m.next <= now);
    if (!due.length) return;
    for (const m of due) {
      const sent = this.app.settings.push.enabled && (await this.deliver(m.title, m.tries > 1 && now - m.first > 20 * 60000 ? `${m.body}\n(delayed ${Math.round((now - m.first) / 60000)} minutes: the message service was busy)` : m.body, m.urgent));
      if (sent || !this.app.settings.push.enabled || m.tries >= RETRY_MIN.length) { this.waiting = this.waiting.filter((x) => x !== m); if (!sent) log('phone message dropped after its last retry'); }
      else { m.next = now + RETRY_MIN[m.tries] * 60000; m.tries += 1; break; } // still refused: leave the rest for the next round
    }
    save('push-queue', this.waiting);
  }

  private onPrice(symbol: string, price: number) {
    const prev = this.last.get(symbol); this.last.set(symbol, price);
    const p = this.app.settings.push;
    const pushOn = p.enabled && p.alerts, watchOn = !!this.app.settings.ai.watch;
    if (prev === undefined || (!pushOn && !watchOn)) return;
    const now = Math.floor(Date.now() / 1000); let changed = false;
    const next = this.app.alerts.map((a: Alert) => {
      if (!a.active || a.symbol !== symbol) return a;
      if (a.owner === 'ai' ? !watchOn && !pushOn : !pushOn) return a;
      const d = a.kind === 'drawing' ? this.app.drawings.find((x) => x.id === a.drawingId) : null;
      const level = a.kind === 'price' ? a.price ?? null : d ? lineValueAt(d, now) : null;
      if (level === null || !((prev < level && price >= level) || (prev > level && price <= level) || price === level)) return a;
      if (pushOn) void this.push(a.owner === 'ai' ? `${symbol}: AI alert` : `${symbol} alert`, `${symbol} ${a.kind === 'price' ? 'reached' : 'touched your line at'} ${Number(level.toPrecision(7))}${a.note ? ` - ${a.note}` : ''}`, `alert:${a.id}`, true);
      if (a.owner !== 'ai' && this.hasClients()) return a; // an open Boobook screen sounds the alert and switches it off itself
      changed = true; return { ...a, active: false, triggeredAt: now };
    });
    if (changed) this.app.setState('alerts', next);
  }

  /** Keeps a price subscription for every market with a live alert, so alerts work with the screen closed. */
  private syncSubs() {
    const p = this.app.settings.push, feed = this.app.feed;
    const pushOn = p.enabled && p.alerts, watchOn = !!this.app.settings.ai.watch;
    const want = new Set(this.app.alerts.filter((a) => a.active && !isShareSymbol(a.symbol) && (pushOn || (watchOn && a.owner === 'ai'))).map((a) => a.symbol));
    if (this.subFeed !== feed) { this.subs.clear(); this.subFeed = feed; this.last.clear(); }
    for (const s of want) if (!this.subs.has(s)) { feed.subscribe(s, '5m'); this.subs.add(s); }
    for (const s of [...this.subs]) if (!want.has(s)) { feed.unsubscribe(s, '5m'); this.subs.delete(s); }
  }

  /** Price and line alerts on shares: there are no live prices, so the latest daily close (up to half an hour old) is read here each minute. */
  async checkShareAlerts() {
    const todo = this.app.alerts.filter((a: Alert) => a.active && (a.kind === 'price' || a.kind === 'drawing') && isShareSymbol(a.symbol));
    if (!todo.length) return;
    const updates = new Map<string, Partial<Alert>>(), now = Math.floor(Date.now() / 1000), closes = new Map<string, number>();
    for (const a of todo) {
      try {
        if (!closes.has(a.symbol)) { const c = await this.app.shares.candles(tickerOf(a.symbol), 'D'); if (c.length) closes.set(a.symbol, c[c.length - 1].close); }
        const price = closes.get(a.symbol); if (price === undefined || price === a.seen) continue;
        const d = a.kind === 'drawing' ? this.app.drawings.find((x) => x.id === a.drawingId) : null;
        const level = a.kind === 'price' ? a.price ?? null : d ? lineValueAt(d, now) : null;
        if (level !== null && a.seen !== undefined && ((a.seen < level && price >= level) || (a.seen > level && price <= level))) {
          updates.set(a.id, { active: false, triggeredAt: now, seen: price });
          void this.push(`${tickerOf(a.symbol)} alert`, `${tickerOf(a.symbol)} ${a.kind === 'price' ? 'reached' : 'touched your line at'} ${Number(level.toPrecision(7))} (last price ${price.toFixed(2)})${a.note ? ` - ${a.note}` : ''}`, `alert:${a.id}`, true);
        } else updates.set(a.id, { seen: price }); // the first look only notes where the price is
      } catch (e) { log(`share alert ${a.symbol}: ${(e as Error).message}`); }
    }
    if (updates.size) this.app.setState('alerts', this.app.alerts.map((a: Alert) => (updates.has(a.id) ? { ...a, ...updates.get(a.id) } : a)));
  }

  /** Indicator alerts are checked here once a minute on closed candles, whether or not a Boobook screen is open. */
  async checkIndicatorAlerts() {
    const todo = this.app.alerts.filter((a: Alert) => a.active && a.kind === 'indicator' && (a.cond || a.ind) && a.tf);
    if (!todo.length) return;
    const updates = new Map<string, Partial<Alert>>();
    for (const a of todo) {
      try {
        const c = await this.app.closedCandles(a.symbol, a.tf!, a.ind ? 600 : 200);
        const bar = c[c.length - 1]; if (!bar || bar.time === a.lastBar) continue;
        if (a.lastBar !== undefined && (a.ind ? await this.indicatorRule(a, c) : indicatorHit(a.cond!, c.map((x) => x.close), a.value))) {
          const text = `${a.symbol} ${alertText(a)}`;
          updates.set(a.id, { active: false, triggeredAt: Math.floor(Date.now() / 1000), lastBar: bar.time });
          void this.push(`${a.symbol} alert`, text, `alert:${a.id}:${bar.time}`, true);
        } else updates.set(a.id, { lastBar: bar.time }); // the first look only notes where we are, so an old cross never fires
      } catch (e) { log(`indicator alert ${a.symbol}: ${(e as Error).message}`); }
    }
    if (updates.size) this.app.setState('alerts', this.app.alerts.map((a: Alert) => (updates.has(a.id) ? { ...a, ...updates.get(a.id) } : a)));
  }

  /** One rule on one of the indicator add-ons, worked out the way the chart does it but on finished candles only. */
  private async indicatorRule(a: Alert, c: Candle[]): Promise<boolean> {
    await loadAddons();
    const p = INDICATORS.get(a.ind!.plugin); if (!p) return false;
    const params = cleanParams(p, a.ind!.params), others = new Map<Tf, Candle[]>(), s = this.app.settings;
    for (const t of p.needs?.(params, a.tf!) || []) others.set(t, await this.app.closedCandles(a.symbol, t, p.needsCount || (t === 'D' || t === 'W' ? 400 : 1500)));
    const run = (candles: Candle[]) => p.compute({ symbol: a.symbol, tf: a.tf!, candles, params, other: (t) => others.get(t) || [], session: { tz: s.sessionTimezone, open: s.sessionOpen, close: s.sessionClose } });
    return indHit(a.ind!, c, run(c), run(c.slice(0, -1)));
  }

  /** Per-cent-move alerts, once a minute. After one fires it stays quiet for that day (or that stretch of time), even if it is switched on again. */
  async checkMoveAlerts() {
    const todo = this.app.alerts.filter((a: Alert) => a.active && a.kind === 'move' && a.move && a.move.pct > 0);
    if (!todo.length) return;
    const updates = new Map<string, Partial<Alert>>(), got = new Map<string, Promise<Candle[]>>(), now = Math.floor(Date.now() / 1000);
    for (const a of todo) {
      try {
        const m = a.move!, tf: Tf = m.mins ? '5m' : 'D', need = m.mins ? Math.ceil(m.mins / 5) + 3 : 3, key = `${a.symbol}|${tf}|${need}`;
        if (!got.has(key)) got.set(key, this.app.candles(a.symbol, tf, now + 10 * 86400, need));
        const c = await got.get(key)!, last = c[c.length - 1];
        if (!last || (m.mins && now - last.time > 1200)) continue; // the market is shut
        const v = moveOver(c, m.mins); if (!v || !moveHit(m, v.pct) || (a.lastBar !== undefined && (m.mins ? v.since < a.lastBar : last.time <= a.lastBar))) continue;
        updates.set(a.id, { active: false, triggeredAt: now, lastBar: last.time });
        void this.push(`${a.symbol} alert`, `${a.symbol} is ${v.pct >= 0 ? 'up' : 'down'} ${Math.abs(v.pct).toFixed(2)}% (${v.from} to ${v.to}). Your alert: ${alertText(a)}.`, `alert:${a.id}:${last.time}`, true);
      } catch (e) { log(`move alert ${a.symbol}: ${(e as Error).message}`); }
    }
    if (updates.size) this.app.setState('alerts', this.app.alerts.map((a: Alert) => (updates.has(a.id) ? { ...a, ...updates.get(a.id) } : a)));
  }

  private async tick() {
    try {
      this.ensureTopic(); this.syncSubs();
      const trades = await this.app.trades();
      await this.syncJournal(trades);
      if (this.app.settings.journalAuto) this.onTrades?.(trades);
      await this.retryWaiting();
      await this.checkIndicatorAlerts();
      await this.checkMoveAlerts();
      await this.checkShareAlerts();
      const p = this.app.settings.push;
      if (!p.enabled) return;
      const now = Date.now() / 1000, tz = this.app.settings.timezone;
      if (p.news) {
        const ccy = new Set(this.app.settings.watchlist.flatMap(currenciesFor));
        for (const e of (await this.app.news.load()).calendar) if (e.impact === 'High' && ccy.has(e.currency) && e.time - now > 0 && e.time - now <= 900) await this.push(`${e.currency} news in ${Math.max(1, Math.round((e.time - now) / 60))} min`, `${e.title} at ${formatTime(e.time, tz, false)}. Prices can jump around it.`, `news:${e.currency}:${e.title}:${e.time}`, true);
      }
      if (p.scanEvents) {
        const d = await this.app.scan();
        // every new event of one round goes in ONE message: a message each used up the free service's allowance in bursts
        const fresh: { symbol: string; tf: string; text: string }[] = [];
        for (const r of d.rows) for (const e of r.events) { const key = `scan:${r.symbol}:${e.tf}:${e.kind}:${e.time}`; if (this.pushed.has(key)) continue; this.pushed.add(key); if (this.scanSeeded) fresh.push({ symbol: r.symbol, tf: e.tf, text: e.text }); }
        if (fresh.length) { save('pushed', [...this.pushed].slice(-500)); const m = scanBundle(fresh); await this.push(m.title, m.body); }
        this.scanSeeded = true;
      } else this.scanSeeded = false;
    } catch (e) { log(`watch: ${(e as Error).message}`); }
  }
}
