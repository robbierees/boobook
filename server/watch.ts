// Background jobs that run whether or not a browser is open: the bot trade journal, and phone notifications.
// Read-only towards cTrader (it only uses the existing view-only trade and candle reads). Phone notifications are
// OFF until the owner switches them on in Settings; when on, short alert texts are posted to the ntfy.sh service
// under a private random topic name. Nothing else leaves this computer.
import { WAKE } from '../shared/wake';
import type { NoticeGo, NoticeSee } from '../shared/types';
import { noticeLink, Notices } from './notices';
import { randomBytes } from 'node:crypto';
import type { Alert, BotTrades, Candle, Tf } from '../shared/types';
import type { App } from './app';
import { load, log, save } from './store';
import { atr } from '../shared/indicators/math';
import { hourIn, trendOf } from '../shared/engine/scan';
import { breakdown, type JournalEntry } from '../shared/journal';
import { OWN_LABEL, isOwn } from '../shared/orders';
import { AlertWatch } from './alerts';
import { INDICATORS, loadAddons } from './addons';
import { currenciesFor } from '../shared/markets';
import { formatTime, sessionFor } from '../shared/sessions';
import { eventTitle, eventWords, seeOf, withTrend } from '../shared/events';

interface JournalFile { entries: JournalEntry[]; seen: string[]; own?: string[] }
/** One phone message for all the new chart events of a round. */
export function scanBundle(ev: { symbol: string; tf: string; text: string; title?: string; words?: string }[]): { title: string; body: string } {
  const markets = [...new Set(ev.map((e) => e.symbol))];
  if (ev.length === 1) return { title: ev[0].title ?? `${ev[0].symbol} ${ev[0].tf}`, body: ev[0].words ?? ev[0].text };
  const lines = ev.slice(0, 12).map((e) => e.words ? `${e.title}\n${e.words}\n` : (markets.length === 1 ? `${e.tf}: ${e.text}` : `${e.symbol} ${e.tf}: ${e.text}`));
  if (ev.length > 12) lines.push(`and ${ev.length - 12} more`);
  return { title: markets.length === 1 ? `${markets[0]}: ${ev.length} new events` : `${ev.length} new events on ${markets.length} markets`, body: lines.join('\n').trim() };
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

/** The next AI alert worth a look. One look a market each 15 minutes: it only reads finished 15-minute candles, so a second look sooner sees the same thing. An alert more than 45 minutes old is left: price has moved on. */
export function alertsWaiting<T extends { symbol: string; owner?: string; active: boolean; triggeredAt?: number }>(alerts: T[], looked: Map<string, number>, now: number): T[] {
  return alerts.filter((a) => a.owner === 'ai' && !a.active && (a.triggeredAt ?? 0) > (looked.get(a.symbol) ?? 0) && now - a.triggeredAt! <= WAKE.waitHours * 3600 && now - (looked.get(a.symbol) ?? -Infinity) >= WAKE.gapSeconds);
}
/** Each drop-in broker keeps its own journal; pretend trades never mix with real ones. */
const journalKey = (mode: string) => (mode === 'ctrader' ? 'journal' : mode.startsWith('own-') ? `journal-${mode}` : 'journal-practice');
export class Watch {
  private files = new Map<string, JournalFile>();
  private syncing = false;
  private pushed = new Set<string>(load<string[]>('pushed', []));
  private sentAt: number[] = [];
  private scanSeeded = false;
  lastPushError = '';
  /** messages accepted by the notification service since this server started (for the log and the set-up check) */
  sentToday = 0;

  /** every alert is checked in here; a message goes to the phone when that is switched on */
  readonly alerts: AlertWatch;
  /** the same messages, for the bell and pop-ups inside the app */
  readonly notices = new Notices();
  /** the web address of the online copy, so a tap on a phone message can open it; not set on a home PC */
  publicHost: string | undefined;
  constructor(private app: App, private post: (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }> = fetch) {
    this.alerts = new AlertWatch(app, async () => { await loadAddons(); return INDICATORS; }, (title, body, key) => { if (app.settings.push.alerts) void this.push(title, body, key, true); else this.notices.add(title, body, key, true); });
    app.on('trades', () => { void this.tick(); });
    setInterval(() => { void this.tick(); }, 60000).unref();
    setTimeout(() => { void this.tick(); }, 8000).unref();
  }

  // ---------- journal ----------
  private file(): JournalFile {
    const key = journalKey(this.app.settings.feedMode);
    if (!this.files.has(key)) this.files.set(key, load<JournalFile>(key, { entries: [], seen: [] }));
    return this.files.get(key)!;
  }
  journal() { const f = this.file(); const entries = [...f.entries].sort((a, b) => (b.exitTime ?? b.entryTime) - (a.exitTime ?? a.entryTime)); return { entries: entries.slice(0, 300), ...breakdown(f.entries), practice: journalKey(this.app.settings.feedMode) === 'journal-practice' }; }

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
      if (changed) { f.seen = [...seen].slice(-5000); f.entries = f.entries.slice(-2000); save(journalKey(this.app.settings.feedMode), f); }
    } catch (e) { log(`journal: ${(e as Error).message}`); } finally { this.syncing = false; }
  }

  // ---------- phone notifications ----------
  /** Makes the private topic name the first time notifications are switched on. */
  ensureTopic() {
    const s = this.app.settings;
    if (s.push.enabled && !s.push.topic) this.app.setState('settings', { ...s, push: { ...s.push, topic: `boobook-${randomBytes(12).toString('hex')}` } });
  }
  /** Messages the notification service refused for now (busy or down), waiting to be tried again. Kept on disk so a restart does not lose them. */
  private waiting: { title: string; body: string; urgent: boolean; click?: string; tries: number; next: number; first: number }[] = load('push-queue', []);
  queued() { return this.waiting.length; }
  /** True when the message was sent, or is safely queued to be tried again. False when notifications are off, the message is a repeat, or the hourly cap was hit. */
  async push(title: string, body: string, key?: string, urgent = false, go?: NoticeGo, see?: NoticeSee[]): Promise<boolean> {
    const p = this.app.settings.push;
    if (key && this.pushed.has(key)) return false;
    const note = this.notices.add(title, body, key, urgent, go, undefined, see), click = note ? noticeLink(this.publicHost, note.id) : undefined;
    if (!p.enabled || !p.topic) return false;
    if (key) { this.pushed.add(key); save('pushed', [...this.pushed].slice(-500)); }
    const now = Date.now(); this.sentAt = this.sentAt.filter((x) => now - x < 3600000);
    if (this.sentAt.length >= 30) { this.lastPushError = 'More than 30 messages were sent in the last hour, so this one was held back.'; return false; } // never more than 30 an hour
    this.sentAt.push(now);
    if (await this.deliver(title, body, urgent, click)) return true;
    if (this.waiting.length < 40) { this.waiting.push({ title, body, urgent, click, tries: 1, next: now + 60000, first: now }); save('push-queue', this.waiting); return true; }
    return false;
  }
  /** One attempt: the ntfy channel first, then the backup channel if one is set. */
  private async deliver(title: string, body: string, urgent: boolean, click?: string): Promise<boolean> {
    const p = this.app.settings.push;
    let why = '';
    try {
      const r = await this.post(`${NTFY}/${p.topic}`, { method: 'POST', body, headers: { Title: title.replace(/[^\x20-\x7e]/g, ''), Priority: urgent ? 'high' : 'default', Tags: 'chart_with_upwards_trend', ...(click ? { Click: click } : {}) } });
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
      const sent = this.app.settings.push.enabled && (await this.deliver(m.title, m.tries > 1 && now - m.first > 20 * 60000 ? `${m.body}\n(delayed ${Math.round((now - m.first) / 60000)} minutes: the message service was busy)` : m.body, m.urgent, m.click));
      if (sent || !this.app.settings.push.enabled || m.tries >= RETRY_MIN.length) { this.waiting = this.waiting.filter((x) => x !== m); if (!sent) log('phone message dropped after its last retry'); }
      else { m.next = now + RETRY_MIN[m.tries] * 60000; m.tries += 1; break; } // still refused: leave the rest for the next round
    }
    save('push-queue', this.waiting);
  }

  private ticking = false;
  private async tick() {
    if (this.ticking) return; // the last round is still running
    this.ticking = true;
    try { await this.alerts.tick(); await this.round(); } finally { this.ticking = false; }
  }
  private async round() {
    try {
      this.ensureTopic();
      const trades = await this.app.trades();
      await this.syncJournal(trades);
      if (this.app.settings.journalAuto) this.onTrades?.(trades);
      await this.retryWaiting();
      const p = this.app.settings.push;
      const now = Date.now() / 1000, tz = this.app.settings.timezone;
      if (p.news) {
        const ccy = new Set(this.app.settings.watchlist.flatMap(currenciesFor));
        for (const e of (await this.app.news.load()).calendar) if (e.impact === 'High' && ccy.has(e.currency) && e.time - now > 0 && e.time - now <= 900) await this.push(`${e.currency} news in ${Math.max(1, Math.round((e.time - now) / 60))} min`, `${e.title} at ${formatTime(e.time, tz, false)}. Prices can jump around it.`, `news:${e.currency}:${e.title}:${e.time}`, true);
      }
      if (p.enabled && p.scanEvents) {
        const d = await this.app.scan(), digits = new Map((await this.app.feed.symbols()).map((x) => [x.name, x.digits]));
        // every new event of one round goes in ONE message: a message each used up the free service's allowance in bursts
        const fresh: { symbol: string; tf: string; text: string; title: string; words: string; see: NoticeSee; at: number }[] = [];
        for (const r of d.rows) for (const e of r.events) { const key = `scan:${r.symbol}:${e.tf}:${e.kind}:${e.time}`; if (this.pushed.has(key)) continue; this.pushed.add(key); if (this.scanSeeded && withTrend(e, r.trends) && !fresh.some((x) => x.symbol === r.symbol && x.tf === e.tf && x.at === e.time)) fresh.push({ at: e.time, ...({ symbol: r.symbol, tf: e.tf, text: e.text, title: eventTitle(r.symbol, e, digits.get(r.symbol) ?? 5), words: eventWords(e, digits.get(r.symbol) ?? 5), see: seeOf(r.symbol, e, digits.get(r.symbol) ?? 5) }) }); }
        save('pushed', [...this.pushed].slice(-500));
        if (fresh.length) { const m = scanBundle(fresh); await this.push(m.title, m.body, undefined, false, undefined, fresh.slice(0, 12).map((x) => x.see)); }
        this.scanSeeded = true;
      } else this.scanSeeded = false;
    } catch (e) { log(`watch: ${(e as Error).message}`); }
  }
}
