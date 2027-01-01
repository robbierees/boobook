// Which strategies have just fired, each only on the charts its own documentation uses (shared/references.ts). Reads finished candles. Finds candidates and judges nothing.
import { DEFAULT_RULE, SETUPS, signals } from '../shared/engine/backtest';
import { factBase, signalFacts, type SignalFacts } from '../shared/signalfacts';
import { STRATEGY_REFS } from '../shared/references';
import { isShareSymbol } from '../shared/sharelists';
import type { Candle, Tf } from '../shared/types';
import { loadAddons } from './addons';
import type { App } from './app';

export interface Hit { symbol: string; id: string; name: string; tf: Tf; long: boolean; entry: number; stop: number; resting?: boolean; ago: number; time: number; match: string; /** measured at the signal, for its card */ facts: SignalFacts; /** where the live price is now, in % of the entry, in the trade's favour */ now: number }
export interface StrategyScan { at: number; looked: string[]; hits: Hit[]; problems: string[] }
/** Gaps come up in every market all day and ICT's own finder reads them properly, so they are left to it. */
const LEAVE = new Set(['fvg']);
/** How old, in candles, a signal may be. */
const FRESH: Partial<Record<Tf, number>> = { D: 0, '4h': 1 }, MOST = 12, NEEDED = 700;

/** One market on its own is looked at further back, for trades that are still alive. */
export const BACK_ONE = 10;
const kept = new WeakMap<App, { key: string; data: StrategyScan }>();
export async function strategyScan(app: App, symbol?: string, among?: string[]): Promise<StrategyScan> {
  await loadAddons();
  const looked = symbol ? [symbol] : (among ?? app.settings.watchlist).filter((s) => !isShareSymbol(s)).slice(0, MOST), now = Math.floor(Date.now() / 1000), key = `${symbol ? 'one' : 'favourites'}:${looked.join()}`;
  const had = kept.get(app); if (had && had.key === key && now - had.data.at < 60) return had.data;
  const hits: Hit[] = [], problems: string[] = [], days = new Map<string, Promise<Candle[]>>(), by = new Map<Tf, typeof SETUPS>();
  for (const s of SETUPS) if (!LEAVE.has(s.id)) for (const tf of STRATEGY_REFS[s.id]?.charts ?? []) by.set(tf, [...(by.get(tf) || []), s]);
  // the live price, so a running candle counts: a trade it has already stopped or run past is not listed
  const live = new Map<string, number>();
  await Promise.all(looked.map(async (m) => { try { const q = await (app.feed.peek ? app.feed.peek(m) : app.feed.quote(m)); const mid = (q.bid + q.ask) / 2; if (Number.isFinite(mid) && mid > 0) live.set(m, mid); } catch { /* no live price: the last finished candle is used */ } }));
  /** The daily candles are read once a market: strategies are looked for on them, and the size of an average day comes from them. */
  const daily = (m: string) => { if (!days.has(m)) days.set(m, app.closedCandles(m, 'D', NEEDED, undefined, true)); return days.get(m)!; };
  await Promise.all(looked.flatMap((m) => [...by].map(async ([tf, list]) => {
    try {
      const c = tf === 'D' ? await daily(m) : await app.closedCandles(m, tf, NEEDED, undefined, true); if (c.length < 60) { problems.push(`${m} ${tf}: not enough candles`); return; }
      const base = factBase(c), A = base.atr, oldest = c.length - 1 - (symbol ? BACK_ONE : FRESH[tf] ?? 2), last = live.get(m) ?? c[c.length - 1].close;
      let day: Candle[] | undefined;
      for (const s of list) for (const x of signals(c, tf, { ...DEFAULT_RULE, setup: s.id }, A)) {
        if (x.index < oldest || x.index >= c.length) continue;
        const after = [...c.slice(x.index + 1), { high: last, low: last }]; if (after.some((q) => (x.long ? q.low <= x.stop : q.high >= x.stop))) continue; // already stopped
        const goal = x.entry + (x.entry - x.stop) * 2; if (after.some((q) => (x.long ? q.high >= goal : q.low <= goal))) continue; // already went twice the risk: gone
        day ??= await daily(m).catch(() => []);
        hits.push({ symbol: m, id: s.id, name: s.name, tf, long: x.long, entry: x.entry, stop: x.stop, ...(x.resting ? { resting: true } : {}), ago: c.length - 1 - x.index, time: c[x.index].time, match: STRATEGY_REFS[s.id].match, facts: signalFacts(c, base, x, day), now: Number((((x.long ? last - x.entry : x.entry - last) / x.entry) * 100).toFixed(2)) });
      }
    } catch (e) { problems.push(`${m} ${tf}: ${(e as Error).message}`); }
  })));
  if (symbol) { // one market: newest first, and only the latest of the same strategy on the same chart
    hits.sort((a, b) => b.time - a.time || a.id.localeCompare(b.id)); const seen = new Set<string>();
    hits.splice(0, hits.length, ...hits.filter((h) => { const k = `${h.id}|${h.tf}`; if (seen.has(k)) return false; seen.add(k); return true; }));
  } else hits.sort((a, b) => a.symbol.localeCompare(b.symbol) || a.id.localeCompare(b.id) || a.ago - b.ago);
  const data = { at: now, looked, hits, problems }; if (!problems.length) kept.set(app, { key, data });
  return data;
}
