// Gathers the candles and the trade records the thirteen models need (shared/models.ts has the sums). Read only.
import { armsOf, badAverage, bigCandles, burstOf, calmOf, changes, finishOf, forecastOf, jumpsOf, leadOf, oneSided, proofOf, themesOf, treeOf, type Lead, type MarketModels, type TradeModels, type WideModels } from '../shared/models';
import type { JournalEntry } from '../shared/myjournal';
import type { PaperTrade } from '../shared/paper';
import { splitLike } from '../shared/profile';
import { isShareSymbol } from '../shared/sharelists';
import type { App } from './app';
import type { MarketBook } from './marketbook';

/** Lets waiting requests through between two heavy sums, so live prices never pause for them. */
const breathe = () => new Promise<void>((ok) => { setTimeout(ok, 0); });

export async function marketModels(app: App, symbol: string): Promise<MarketModels> {
  const at = Math.floor(Date.now() / 1000); if (isShareSymbol(symbol)) return { symbol, at, note: 'This needs candles through the day, and free share data only has one a day. Pick the same share at your broker, or another market.' };
  return app.kept(`models|${symbol}`, 600, async () => {
    const [m15, d] = await Promise.all([app.longHistory(symbol, '15m', 4500), app.longHistory(symbol, 'D', 2000)]); if (m15.length < 500 || d.length < 60) return { symbol, at, note: 'There is not enough history for this market yet.' };
    let from = 0; for (let i = 1; i < d.length; i++) if (splitLike([d[i - 1], d[i]])) from = i;
    const daily = d.slice(from), r = changes(daily), out: MarketModels = { symbol, at, price: m15[m15.length - 1].close, days: r.length }; // a share split is not a crash: only the days since it count
    const parts: (() => void)[] = [() => { out.burst = burstOf(bigCandles(m15)); }, () => { out.oneSided = oneSided(m15); }, () => { out.calm = calmOf(r); }, () => { out.finish = finishOf(r); }, () => { out.jumps = jumpsOf(r); }, () => { out.forecast = forecastOf(r); }, () => { out.worst = badAverage(r); }];
    for (const p of parts) { p(); await breathe(); } return out;
  });
}
export async function wideModels(app: App, book: MarketBook, symbol: string): Promise<WideModels> {
  return app.kept(`models-wide|${symbol}`, 1800, async () => {
    const near = [...(book.partners(symbol)?.alike ?? []), ...(book.partners(symbol)?.opposite ?? [])].slice(0, 3).map((x) => x.symbol), leads: Lead[] = [];
    if (near.length && !isShareSymbol(symbol)) { const mine = await app.closedCandles(symbol, '1m', 1500, undefined, true).catch(() => []); for (const o of near) { const c = await app.closedCandles(o, '1m', 1500, undefined, true).catch(() => []), l = leadOf(o, mine, c); if (l) leads.push(l); await breathe(); } }
    const open = await app.trades().then((t) => t.positions.filter((p) => p.kind === 'position').map((p) => p.symbol)).catch(() => [] as string[]), names = [...new Set([symbol, ...open, ...app.settings.watchlist])].filter((s) => book.has(s)).slice(0, 14), m = book.matrix(names);
    const themes = themesOf(book.sameDays(symbol)); await breathe(); return { leads, themes, tree: treeOf(m.symbols, m.m) };
  });
}
export async function tradeModels(app: App, journal: JournalEntry[], paper: PaperTrade[]): Promise<TradeModels> {
  const mine = journal.filter((e) => ['win', 'loss', 'even'].includes(e.result) && e.r !== null).map((e) => ({ r: e.r!, at: e.time })), shut = paper.filter((t) => t.status !== 'open' && t.r !== undefined), done = shut.map((t) => ({ r: t.r!, at: t.closedAt ?? t.at }));
  const groups = new Map<string, { won: number; n: number }>(); for (const t of shut) { const g = groups.get(t.section) ?? { won: 0, n: 0 }; g.n++; if (t.r! > 0) g.won++; groups.set(t.section, g); }
  const from = mine.length >= 30 ? { list: mine, whose: 'mine' as const } : done.length >= 30 ? { list: done, whose: 'paper' as const } : null, avg = (l: number[]) => l.reduce((s, x) => s + x, 0) / l.length; let record: TradeModels['record'];
  if (from) { const w = from.list.filter((t) => t.r > 0).map((t) => t.r), l = from.list.filter((t) => t.r < 0).map((t) => -t.r); if (w.length && l.length) record = { win: w.length / (w.length + l.length), pays: avg(w) / avg(l), n: w.length + l.length, whose: from.whose }; }
  const bad = await app.openRisk().then((o) => { const b = o.bad && o.balance ? badAverage(o.bad.line.map((x) => x.v)) : null; return b === null ? null : (100 * b) / o.balance!; }).catch(() => null);
  return { mine: proofOf(mine), paper: proofOf(done), mineN: mine.length, paperN: done.length, arms: armsOf([...groups].map(([name, g]) => ({ name, ...g })).filter((g) => g.n >= 10)), armDays: new Set(done.map((t) => Math.floor(t.at / 86400))).size, ...(record ? { record } : {}), bad };
}
