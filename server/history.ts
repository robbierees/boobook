// Reads the account's finished trades from the broker, a week at a time, and keeps the weeks that are over (they never change), so a
// long history is only fetched once. Read only: it sends nothing but the broker's "list of fills" request.
import { balanceCheck, fromDeals, joinFills, type Fill, type HistoryReply } from '../shared/history';
import { load, saveCache } from './store';
import type { App } from './app';

const WEEK = 7 * 86400, KEY = 'trade-history', GAP_MS = 700, FRESH_MS = 15000;
interface Book { account: string; weeks: Record<string, Fill[]> }

export class TradeHistory {
  private busy: Promise<void> | null = null; private want = 0; private error = ''; private live: { week: number; at: number; fills: Fill[] } | null = null;
  constructor(private app: App, private now: () => number = () => Date.now() / 1000, private gap = GAP_MS) {}

  private book(account: string): Book { const b = load<Book>(KEY, { account, weeks: {} }); return b.account === account ? b : { account, weeks: {} }; }

  /** The finished trades of the last `days` days. Answers with what it has straight away and reads the rest behind it: ask again while `loading` is above zero. */
  async list(days: number): Promise<HistoryReply> {
    const span = Math.max(1, Math.min(366, Math.round(days) || 30)), t = await this.app.trades(), open = new Set(t.positions.filter((p) => p.kind === 'position').map((p) => p.id)), from = this.now() - span * 86400;
    const tidy = (f: Fill[]) => joinFills(f, open).filter((x) => x.closed >= from);
    if (!this.app.feed.fills || !this.app.feed.accountKey) return { trades: tidy(fromDeals(t.deals)), currency: t.currency, loading: 0, recentOnly: true };
    const key = this.app.feed.accountKey(); if (!key) return { trades: tidy(fromDeals(t.deals)), currency: t.currency, loading: 0, recentOnly: true, error: 'The broker is not connected right now.' };
    const cur = Math.floor(this.now() / WEEK), first = Math.floor(from / WEEK), left = () => { const b = this.book(key); let n = this.live?.week === cur && Date.now() - this.live.at < FRESH_MS ? 0 : 1; for (let w = cur - 1; w >= first; w--) if (!b.weeks[w]) n++; return n; };
    this.want = this.busy ? Math.min(this.want, first) : first;
    if (left() && !this.busy) { this.error = ''; this.busy = this.read(key).finally(() => { this.busy = null; }); }
    if (this.busy) await Promise.race([this.busy, new Promise((r) => setTimeout(r, 2500))]); // a short list is usually complete by then
    const b = this.book(key), all = Object.values(b.weeks).flat(); if (this.live) all.push(...this.live.fills);
    const sums = balanceCheck(all), loading = this.error ? 0 : left(), error = this.error || (!sums.ok && !loading ? 'The money figures did not add up with your broker\'s balance, so only prices are shown.' : '');
    return { trades: tidy(sums.ok ? all : all.map(({ gross: _g, ...f }) => f)), currency: t.currency, loading, check: { steps: sums.steps, agree: sums.agree }, ...(error ? { error } : {}) };
  }

  private async read(key: string): Promise<void> {
    try {
      const cur = Math.floor(this.now() / WEEK);
      if (!(this.live?.week === cur && Date.now() - this.live.at < FRESH_MS)) this.live = { week: cur, fills: await this.span(cur * WEEK, Math.ceil(this.now()) + 1), at: Date.now() };
      for (let w = cur - 1; w >= this.want; w--) {
        if (this.book(key).weeks[w]) continue;
        await new Promise((r) => setTimeout(r, this.gap)); // never in the way of prices
        const fills = await this.span(w * WEEK, (w + 1) * WEEK); if (this.app.feed.accountKey?.() !== key) return; // the account changed while reading
        const b = this.book(key); saveCache(KEY, { account: key, weeks: { ...b.weeks, [w]: fills } });
      }
    } catch (e) { this.error = `The broker did not give all of the history (${(e as Error).message.slice(0, 80)}). Press Refresh to try again.`; }
  }

  /** Fills from `a` up to `b` (Unix seconds). When the broker says there are more than it sent, the time is cut in half and asked again. */
  private async span(a: number, b: number): Promise<Fill[]> {
    const r = await this.app.feed.fills!(a, b); if (!r.more) return r.fills;
    if (b - a <= 60) throw new Error('too many trades in one minute');
    const mid = Math.floor((a + b) / 2); await new Promise((x) => setTimeout(x, this.gap)); const x = await this.span(a, mid); await new Promise((z) => setTimeout(z, this.gap)); return [...x, ...(await this.span(mid, b))];
  }
}
