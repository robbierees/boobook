// What the beginner's chart teaches from: one market's finished days, read with the same rules as the full charts.
import type { Candle } from './types';
import { findSwings } from './engine/index';
import { levelsFor } from './engine/reallevels';
import { atr, ema } from './indicators/math';
import { REACT } from './reactions';
import { storyOf } from './story';

export interface MarketRead {
  days: Candle[]; now: number; /** a usual day's move */ usual: number; /** half the height of a floor or ceiling */ zone: number; avg: number[]; way: 'up' | 'down' | 'flat'; head: string;
  up: number | null; dn: number | null; buyStop: number | null; sellStop: number | null; /** the floor or ceiling price is beside */ near: 'support' | 'resistance' | null;
  /** the last turning points, high and low in turn, each against the one before it of its own kind */ turns: { time: number; price: number; high: boolean; name: string }[];
  /** the three biggest days in view */ biggest: number[]; /** candles shown to begin with */ view: number;
}
export function readMarket(all: Candle[], weeks: Candle[], digits: number, tz: string): MarketRead | null {
  if (all.length < 80) return null; const now = all[all.length - 1].close, view = 75, days = all, a = atr(all, 14), usual = a[a.length - 1];
  const lv = levelsFor(86400, now, { W: weeks, D: all, h4: [], h1: [] }, 1).map((l) => l.price), up = lv.filter((p) => p > now).sort((x, y) => x - y)[0] ?? null, dn = lv.filter((p) => p <= now).sort((x, y) => y - x)[0] ?? null;
  const st = storyOf(all, 'D', now, lv.map((p) => ({ price: p, name: p > now ? 'resistance' : 'support' })), digits, tz), from = all.length - view;
  const turns: MarketRead['turns'] = [], last: { high?: number; low?: number } = {};
  for (const s of findSwings(all, 'D', 4)) {
    const high = s.kind === 'high', prev = turns[turns.length - 1];
    if (prev && prev.high === high) { if (high ? s.price <= prev.price : s.price >= prev.price) continue; turns.pop(); last[s.kind] = (prev as { was?: number }).was; } // two highs in a row: keep the higher
    const was = last[s.kind], name = was === undefined ? (high ? 'High' : 'Low') : s.price > was ? (high ? 'Higher high' : 'Higher low') : high ? 'Lower high' : 'Lower low';
    turns.push({ time: s.time, price: s.price, high, name, was } as MarketRead['turns'][number]); last[s.kind] = s.price;
  }
  const seen = all.slice(from), biggest = [...seen].sort((x, y) => y.high - y.low - (x.high - x.low)).slice(0, 3).map((c) => c.time), close = (p: number | null) => p !== null && Math.abs(p - now) <= usual;
  return { days, now, usual, zone: usual * REACT.daily.zone, avg: ema(all.map((c) => c.close), 50), way: st?.way ?? 'flat', head: st?.head ?? 'Not clear yet', up, dn, buyStop: dn === null ? null : dn - usual / 2, sellStop: up === null ? null : up + usual / 2, near: close(dn) ? 'support' : close(up) ? 'resistance' : null, turns: [...turns.slice(-7).map(({ time, price, high, name }) => ({ time, price, high, name })), { time: all[all.length - 1].time, price: now, high: now > (turns.at(-1)?.price ?? now), name: 'Now' }], biggest, view };
}
