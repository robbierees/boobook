// Which strategies have just fired, each only on the charts its own documentation uses (shared/references.ts). Reads finished candles. Finds candidates and judges nothing.
import { DEFAULT_RULE, SETUPS, signals } from '../shared/engine/backtest';
import { atr } from '../shared/indicators/math';
import { STRATEGY_REFS } from '../shared/references';
import { isShareSymbol } from '../shared/sharelists';
import type { Tf } from '../shared/types';
import { loadAddons } from './addons';
import type { App } from './app';

export interface Hit { symbol: string; id: string; name: string; tf: Tf; long: boolean; entry: number; stop: number; resting?: boolean; ago: number; time: number; match: string }
export interface StrategyScan { at: number; looked: string[]; hits: Hit[]; problems: string[] }
/** Gaps come up in every market all day and ICT's own finder reads them properly, so they are left to it. */
const LEAVE = new Set(['fvg']);
/** How old, in candles, a signal may be. */
const FRESH: Partial<Record<Tf, number>> = { D: 0, '4h': 1 }, MOST = 12, NEEDED = 700;

const kept = new WeakMap<App, { key: string; data: StrategyScan }>();
export async function strategyScan(app: App, symbol?: string): Promise<StrategyScan> {
  await loadAddons();
  const looked = symbol ? [symbol] : app.settings.watchlist.filter((s) => !isShareSymbol(s)).slice(0, MOST), now = Math.floor(Date.now() / 1000), key = looked.join();
  const had = kept.get(app); if (had && had.key === key && now - had.data.at < 60) return had.data;
  const hits: Hit[] = [], problems: string[] = [], by = new Map<Tf, typeof SETUPS>();
  for (const s of SETUPS) if (!LEAVE.has(s.id)) for (const tf of STRATEGY_REFS[s.id]?.charts ?? []) by.set(tf, [...(by.get(tf) || []), s]);
  await Promise.all(looked.flatMap((m) => [...by].map(async ([tf, list]) => {
    try {
      const c = await app.closedCandles(m, tf, NEEDED, undefined, true); if (c.length < 60) { problems.push(`${m} ${tf}: not enough candles`); return; }
      const A = atr(c, 14), oldest = c.length - 1 - (FRESH[tf] ?? 2);
      for (const s of list) for (const x of signals(c, tf, { ...DEFAULT_RULE, setup: s.id }, A)) {
        if (x.index < oldest || x.index >= c.length) continue;
        const after = c.slice(x.index + 1); if (after.some((q) => (x.long ? q.low <= x.stop : q.high >= x.stop))) continue; // already stopped
        hits.push({ symbol: m, id: s.id, name: s.name, tf, long: x.long, entry: x.entry, stop: x.stop, ...(x.resting ? { resting: true } : {}), ago: c.length - 1 - x.index, time: c[x.index].time, match: STRATEGY_REFS[s.id].match });
      }
    } catch (e) { problems.push(`${m} ${tf}: ${(e as Error).message}`); }
  })));
  hits.sort((a, b) => a.symbol.localeCompare(b.symbol) || a.id.localeCompare(b.id) || a.ago - b.ago);
  const data = { at: now, looked, hits, problems }; if (!problems.length) kept.set(app, { key, data });
  return data;
}
