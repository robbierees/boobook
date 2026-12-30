// Gathers the finished trades the past-losses check needs (shared/pastlosses.ts has the counting). Read only.
import { trendOf, type Trend } from '../shared/engine/scan';
import type { JournalEntry } from '../shared/journal';
import { sectionOf } from '../shared/markets';
import type { JournalEntry as MyEntry } from '../shared/myjournal';
import type { PaperTrade } from '../shared/paper';
import { pastLosses, type PastLosses, type PastTrade } from '../shared/pastlosses';
import type { BotTrades } from '../shared/types';
import type { App } from './app';

/** A finished trade with its id and when it was opened (0 = not known). */
export type Finished = PastTrade & { id: string; opened: number };
/**
 * Every finished trade on the account, each once. Three records are read: the owner's journal (kept for good, and the only one that
 * knows trades placed from Boobook), the background journal (knows the trend at entry) and the broker's recent fills.
 * `from` = a fresh start: only trades OPENED at or after it count.
 */
export function finished(entries: JournalEntry[], mine: MyEntry[], t: BotTrades | null, from = 0, name: (symbol: string) => string = () => ''): Finished[] {
  const out = new Map<string, Finished>(), pct = (x: number | undefined) => (x !== undefined && t?.balance ? { pct: +((100 * x) / t.balance).toFixed(3) } : {}), won = (x: number) => (x === 0 ? null : x > 0);
  const open = new Set((t?.positions ?? []).filter((p) => p.kind === 'position').map((p) => p.id)), account = t?.account || t?.accountKind; // half closed is not finished
  const put = (x: Omit<Finished, 'section'>) => { if (!open.has(x.id)) { const had = out.get(x.id); out.set(x.id, { ...had, ...x, opened: x.opened || had?.opened || 0, section: sectionOf(x.symbol, name(x.symbol)) }); } };
  for (const e of entries) if (e.exitTime !== undefined && e.points !== undefined) put({ id: e.id, opened: e.entryTime, symbol: e.symbol, side: e.side === 'buy' ? 'long' : 'short', at: e.exitTime, won: won(e.points), ...(e.ctx ? { trendD: e.ctx.trendD } : {}) });
  for (const e of mine) {
    if (e.side === 'none' || !['win', 'loss', 'even'].includes(e.result) || (e.auto && account && e.auto.account !== account)) continue;
    const times = Object.values(e.auto?.exits ?? {}).map((x) => x.time ?? 0);
    put({ id: e.auto?.pos ?? e.id, opened: e.time, symbol: e.symbol, side: e.side, at: Math.max(e.time, ...times), won: e.result === 'even' ? null : e.result === 'win', ...pct(e.auto?.profit) });
  }
  const fills = new Map<string, NonNullable<typeof t>['deals']>(), begun = new Map<string, number>();
  for (const d of t?.deals ?? []) if (d.closing && d.entryPrice !== undefined) fills.set(d.positionId, [...(fills.get(d.positionId) ?? []), d]); else if (!d.closing) begun.set(d.positionId, Math.min(begun.get(d.positionId) ?? Infinity, d.time));
  for (const [id, l] of fills) { // the closing fill of a buy is a sell
    const money = l.every((d) => d.profit !== undefined) ? l.reduce((s, d) => s + d.profit!, 0) : undefined, gain = l.reduce((s, d) => s + d.volume * (d.side === 'sell' ? d.price - d.entryPrice! : d.entryPrice! - d.price), 0);
    put({ id, opened: begun.get(id) ?? 0, symbol: l[0].symbol, side: l[0].side === 'sell' ? 'long' : 'short', at: Math.max(...l.map((d) => d.time)), won: won(money ?? gain), ...pct(money) });
  }
  return [...out.values()].filter((x) => x.opened >= from);
}

const trends = new Map<string, Trend>(); // the daily trend when a trade was opened never changes, so it is worked out once
export async function lossCheck(app: App, symbol: string, side: 'long' | 'short', entries: JournalEntry[], mine: MyEntry[], paper: PaperTrade[], asked?: string | null): Promise<PastLosses> {
  const from = asked && Number(asked) >= 0 ? Number(asked) : app.settings.lossesFrom || 0, /* the screen may be a moment ahead of the saved setting */ [t, d, all] = await Promise.all([app.trades().catch(() => null), app.closedCandles(symbol, 'D', 120).catch(() => []), app.feed.symbols().catch(() => [])]), names = new Map(all.map((s) => [s.name, s.description ?? ''])), name = (s: string) => names.get(s) ?? '';
  const list = finished(entries, mine, t, from, name);
  for (const x of list.filter((y) => !y.trendD && y.opened > 0).sort((a, b) => b.at - a.at).slice(0, 40)) {
    const key = `${x.symbol}|${x.opened}`; if (!trends.has(key)) { const c = await app.closedCandles(x.symbol, 'D', 120, x.opened).catch(() => []); if (c.length >= 30) trends.set(key, trendOf(c)); }
    x.trendD = trends.get(key);
  }
  const tried: PastTrade[] = paper.filter((p) => p.status !== 'open' && p.r !== undefined).map((p) => ({ symbol: p.symbol, section: p.section, side: p.direction, at: p.closedAt ?? p.at, won: p.r === 0 ? null : p.r! > 0 }));
  const r = pastLosses({ symbol, section: sectionOf(symbol, name(symbol)), side, ...(d.length >= 30 ? { trendD: trendOf(d) } : {}), now: Math.floor(Date.now() / 1000), ...(app.plan.on && app.plan.stopAfterLosses > 0 ? { runLimit: app.plan.stopAfterLosses } : {}) }, list, tried);
  return { ...r, ...(from ? { from } : {}) };
}
