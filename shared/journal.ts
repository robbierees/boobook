// The bot trade journal: one entry per bot position, with what the chart looked like when it was opened and
// how it ended. The breakdown answers "in which conditions does the bot win and lose?". Read-only bookkeeping.
import type { Trend } from './engine/scan';

export interface JournalEntry {
  id: string; // the position id
  symbol: string; side: 'buy' | 'sell'; volume: number;
  entryTime: number; entryPrice: number;
  exitTime?: number; exitPrice?: number;
  points?: number; // result in price points (+ = profit), before costs
  resultAtr?: number; // the same, in average 15-minute candle sizes, so markets compare fairly
  ctx: {
    trend15m: Trend; trend1h: Trend; trendD: Trend;
    hour: number; weekday: string; inSession: boolean;
    newsNearby: boolean | null; // a high-impact release for this market's currency within an hour either side (null = not known)
    atr15m: number | null;
  } | null;
}
export interface Bucket { name: string; trades: number; wonPct: number; avgPoints: number; avgAtr: number | null }
export interface Breakdown { group: string; buckets: Bucket[] }

export function breakdown(entries: JournalEntry[]): { closed: number; open: number; overall: Bucket | null; groups: Breakdown[] } {
  const closed = entries.filter((e) => e.points !== undefined);
  const bucket = (name: string, list: JournalEntry[]): Bucket | null => {
    if (!list.length) return null;
    const atr = list.filter((e) => e.resultAtr !== undefined);
    return { name, trades: list.length, wonPct: Math.round((list.filter((e) => e.points! > 0).length / list.length) * 100), avgPoints: list.reduce((a, e) => a + e.points!, 0) / list.length, avgAtr: atr.length ? atr.reduce((a, e) => a + e.resultAtr!, 0) / atr.length : null };
  };
  const group = (name: string, key: (e: JournalEntry) => string | null): Breakdown => {
    const m = new Map<string, JournalEntry[]>();
    for (const e of closed) { const k = key(e); if (k !== null) (m.get(k) ?? m.set(k, []).get(k)!).push(e); }
    return { group: name, buckets: [...m].map(([k, l]) => bucket(k, l)!).sort((a, b) => b.trades - a.trades) };
  };
  const withTrend = (t: Trend | undefined, side: string) => (!t ? null : t === 'flat' ? 'no clear trend' : (t === 'up') === (side === 'buy') ? 'with the trend' : 'against the trend');
  const groups = [
    group('Side', (e) => (e.side === 'buy' ? 'buys' : 'sells')),
    group('Market', (e) => e.symbol),
    group('Against the 1-hour trend?', (e) => withTrend(e.ctx?.trend1h, e.side)),
    group('Against the daily trend?', (e) => withTrend(e.ctx?.trendD, e.side)),
    group('Cash session', (e) => (e.ctx ? (e.ctx.inSession ? 'inside the cash session' : 'outside the cash session') : null)),
    group('Time of day', (e) => (e.ctx ? `${String(Math.floor(e.ctx.hour / 4) * 4).padStart(2, '0')}:00 to ${String(Math.floor(e.ctx.hour / 4) * 4 + 4).padStart(2, '0')}:00` : null)),
    group('Weekday', (e) => e.ctx?.weekday ?? null),
    group('Big news within an hour', (e) => (e.ctx?.newsNearby == null ? null : e.ctx.newsNearby ? 'yes' : 'no')),
  ].filter((g) => g.buckets.length);
  return { closed: closed.length, open: entries.length - closed.length, overall: bucket('All closed trades', closed), groups };
}
