// What the app learns from: the past year replayed market by market. At one moment in every two hours the checklist is worked out from
// only what had finished by then, both ways, and the candles that followed say how it ended. Plain code, no AI, no orders, no requests:
// it reads the candles already kept by server/candlestore.ts and writes to the memory (server/memory.ts). Run as its own quiet process.
import path from 'node:path';
import { gradeSetup } from '../shared/engine/grade';
import { trendOf } from '../shared/engine/scan';
import { atr } from '../shared/indicators/math';
import { PAPER_RULES } from '../shared/paper';
import { sectionOf } from '../shared/markets';
import { TF_SECONDS } from '../shared/timeframes';
import type { Candle, Tf } from '../shared/types';
import { NEED } from './grade';

export const LEARN_TFS = ['15m', '1h', '4h', 'D', 'W'] as Tf[], LEARN_STEP = 7200;
export interface Moment { symbol: string; section: string; at: number; dir: 1 | -1; grade: string; met: number; of: number; kind: string; flow: string; /** ids of the conditions met */ on: string[]; /** result as a share of the amount risked, after the spread: about 2 at target, -1 at the stop */ r: number; bars: number }

/** How many candles had finished by `now`. */
export const finished = (c: Candle[], tf: Tf, now: number): number => { let a = 0, b = c.length; const d = TF_SECONDS[tf]; while (a < b) { const m = (a + b) >> 1; if (c[m].time + d <= now) a = m + 1; else b = m; } return a; };
/** The quarter hour looked at in each two hours: always the same one for a market, but not the same one each time. */
const pick = (symbol: string, block: number) => { let h = block | 0; for (const ch of symbol) h = Math.imul(h ^ ch.charCodeAt(0), 0x5bd1e995); h ^= h >>> 15; return Math.abs(h) % 8; };

/**
 * How a trade entered at the next candle's open would have gone. Candles are the selling price, so a buy pays the spread going in and a
 * sell's stop is touched by the higher buying price. The stop comes first when one candle touches both.
 */
export function outcome(m15: Candle[], i: number, dir: 1 | -1, risk: number, spread: number, reward: number = PAPER_RULES.targetR): { r: number; bars: number } | null {
  const last = i + PAPER_RULES.expireBars, L = dir === 1; if (last >= m15.length) return null;
  const pay = L ? spread : 0, q = L ? 0 : spread, entry = m15[i + 1].open, stop = entry - dir * risk, target = entry + dir * risk * reward;
  for (let j = i + 1; j <= last; j++) {
    const c = m15[j], op = c.open + q, h = c.high + q, l = c.low + q;
    if (L ? l <= stop : h >= stop) return { r: -1 - ((j > i + 1 ? Math.max(0, L ? stop - op : op - stop) : 0) + pay) / risk, bars: j - i };
    if (L ? h >= target : l <= target) return { r: reward - pay / risk, bars: j - i };
  }
  return { r: (dir * (m15[last].close + q - entry) - pay) / risk, bars: PAPER_RULES.expireBars };
}

/** Every moment after `after` whose trade has had its full time. One still running is left for a later day, or only the quick ones would be counted. */
export function* moments(symbol: string, all: Record<Tf, Candle[]>, spreadPct: number | undefined, after = 0, section: string = sectionOf(symbol)): Generator<Moment> {
  const m15 = all['15m'], need = Object.fromEntries(NEED) as Record<Tf, number>;
  for (let i = need['15m']; i < m15.length - PAPER_RULES.expireBars - 1; i++) {
    const block = Math.floor(m15[i].time / LEARN_STEP), now = m15[i].time + 900;
    if (now <= after || Math.floor((m15[i].time % LEARN_STEP) / 900) !== pick(symbol, block) || m15[i + 1].time - m15[i].time > 6 * 3600) continue;
    const candles = {} as Record<Tf, Candle[]>; for (const t of LEARN_TFS) { const n = t === '15m' ? i + 1 : finished(all[t], t, now); candles[t] = all[t].slice(Math.max(0, n - need[t]), n); }
    if (candles['1h'].length < 100 || candles['4h'].length < 100 || candles.D.length < 100) continue;
    const a = atr(candles['1h'], PAPER_RULES.atrPeriod), size = a[a.length - 1]; if (!(size > 0)) continue;
    const risk = PAPER_RULES.stopAtr * size, spread = spreadPct !== undefined && spreadPct >= 0 ? (spreadPct / 100) * m15[i].close : 0.06 * size;
    const trends = Object.fromEntries((['W', 'D', '4h', '1h'] as Tf[]).map((t) => [t, candles[t].length < 55 ? 'none' : trendOf(candles[t])]));
    for (const dir of [1, -1] as const) {
      const end = outcome(m15, i, dir, risk, spread); if (!end) continue;
      const g = gradeSetup({ direction: dir === 1 ? 'long' : 'short', candles, now, off: ['reward'], trends: trends as never, cashSession: /^(AUS|ASX|SPI)/i.test(symbol) ? { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } : undefined });
      yield { symbol, section, at: now, dir, grade: g.grade, met: g.met, of: g.of, kind: g.play?.kind ?? '', flow: g.play?.flow ?? '', on: g.checks.filter((c) => c.met).map((c) => c.id), r: +end.r.toFixed(3), bars: end.bars };
    }
  }
}

// run by itself (server/memory.ts starts it): bring the memory up to date, one market at a time, then stop
if (process.argv[1] && path.basename(process.argv[1]).startsWith('learn.') && process.argv[2] === 'go') {
  const { CandleStore } = await import('./candlestore'), { MemoryDb } = await import('./memory'), { load } = await import('./store');
  const store = new CandleStore({} as never), db = await MemoryDb.open(false), spreads = load<Record<string, number[]>>('spreads', {}), names = load<Record<string, string>>('candlestore-sections', {});
  if (db) for (const symbol of store.held()) {
    const s = spreads[symbol], mid = s?.length ? [...s].sort((a, b) => a - b)[s.length >> 1] : undefined, all = Object.fromEntries(LEARN_TFS.map((t) => [t, store.read(symbol, t)])) as Record<Tf, Candle[]>;
    if (all['15m'].length < 3000) continue;
    let batch: Moment[] = [], first: number | undefined; for (const m of moments(symbol, all, mid, db.newest(symbol), names[symbol])) { first ??= m.at; batch.push(m); if (batch.length >= 400 && batch.length % 2 === 0) { db.add(batch); batch = []; } } db.add(batch); db.finish(symbol, first);
  }
  db?.close(); process.exit(0);
}
