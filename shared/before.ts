// Before you place a trade: would the stop or the target usually be reached first, what does it cost, and what does it do to the account?
// Plain arithmetic on finished candles, no AI and no forecast. It describes ANY trade of this shape begun at this hour, not your reason for taking it.
import type { BotPosition, Candle } from './types';
import { FEW, dailyCorrelation, odds, openRisk, quantile, type Day, type Odds, type OpenRisk } from './analytics';

export interface TripOdds {
  n: number; hold: 'day' | 'week'; /** the stop is smaller than an ordinary hourly candle, so hourly candles cannot say which came first */ tight?: number;
  target?: Odds; stop?: Odds; neither?: Odds; /** of the days that reached one or the other, how many reached the target, and what pure chance would give */ won?: Odds; chance: number;
  /** average result in multiples of the risk after the spread, and its likely range */ avg?: number; lo?: number; hi?: number;
  /** the spread as a share of the risk, and the share of trades that must win to break even */ cost?: number; need: number; /** stop and target in average days */ stopAtr: number; targetAtr: number;
}
/** From the same hour on each past day, at the price of that moment, with the stop and target the same share of an average day away as yours. `days` = hourly candles by day, today last. */
export function tripOdds(days: Day[], elapsed: number, side: 'buy' | 'sell', stop: number, target: number, spread: number | undefined, hold: 'day' | 'week' = 'day', back = 250, /** the market is shut: begin after the first hour of each day instead */ fromOpen = false): TripOdds | null {
  const today = days[days.length - 1]; if (!today || !(today.atr > 0) || !(stop > 0) || !(target > 0)) return null;
  const s = stop / today.atr, g = target / today.atr, sign = side === 'buy' ? 1 : -1, cost = spread !== undefined ? spread / stop : undefined, hour = quantile(days.slice(-21, -1).flatMap((d) => d.candles.map((c) => (c.high - c.low) / d.atr)), 0.5);
  const base: TripOdds = { n: 0, hold, chance: Math.round((100 * stop) / (stop + target)), need: Math.round((100 * (1 + (cost ?? 0))) / (1 + target / stop)), stopAtr: s, targetAtr: g, ...(cost !== undefined ? { cost } : {}) };
  if (s < hour) return { ...base, tight: hour * today.atr };
  const past = days.slice(0, -1), span = hold === 'week' ? 5 : 1, rs: number[] = []; let hitT = 0, hitS = 0;
  for (let i = Math.max(0, past.length - back - span + 1); i + span <= past.length; i++) {
    const d = past[i], cut = fromOpen ? (d.candles[0]?.time ?? d.start) + 3600 : d.start + elapsed + (d.shift ?? 0), before = d.candles.filter((c) => c.time < cut), after = past.slice(i, i + span).flatMap((x) => x.candles).filter((c) => c.time >= cut); if (!before.length || !after.length) continue;
    const entry = before[before.length - 1].close, sl = entry - sign * s * d.atr, tp = entry + sign * g * d.atr; let r: number | undefined;
    for (const c of after) {
      if (sign > 0 ? c.low <= sl : c.high >= sl) { const out = sign > 0 ? Math.min(sl, c.open) : Math.max(sl, c.open); r = (sign * (out - entry)) / (s * d.atr); hitS++; break; } // one candle that touches both counts as the stop; a gap past the stop is filled where it opened
      if (sign > 0 ? c.high >= tp : c.low <= tp) { r = g / s; hitT++; break; }
    }
    rs.push((r ?? (sign * (after[after.length - 1].close - entry)) / (s * d.atr)) - (cost ?? 0));
  }
  const n = rs.length; if (n < FEW) return { ...base, n };
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, avgs: number[] = []; // neighbouring days are drawn together when trades run into each other
  for (let k = 0; k < 1000; k++) { let t = 0, m = 0; while (m < n) { const at = Math.floor(rnd() * n); for (let j = 0; j < span && m < n; j++, m++) t += rs[(at + j) % n]; } avgs.push(t / n); }
  const two = (v: number) => +v.toFixed(2);
  return { ...base, n, target: odds(hitT, n), stop: odds(hitS, n), neither: odds(n - hitT - hitS, n), won: odds(hitT, hitT + hitS), avg: two(rs.reduce((a, b) => a + b, 0) / n), lo: two(quantile(avgs, 0.025)), hi: two(quantile(avgs, 0.975)) };
}

export interface WhatIf { risk?: number; riskPct?: number; /** everything at its stop, before and after */ before?: number; after?: number; beforePct?: number; afterPct?: number; betsBefore?: number; betsAfter?: number; trades: number; value?: number; leverage?: number; /** the open trades it moves with, most alike first */ same: { symbol: string; corr: number }[]; offset: { symbol: string; corr: number }[]; /** open trades with too little shared history to say */ unsure: string[]; noStop: string[]; unknown: string[] }
/** What one more trade does to the whole account. */
export function whatIf(open: BotPosition[], add: { symbol: string; side: 'buy' | 'sell'; size: number; entry: number; stop: number; rate?: number }, prices: Record<string, number | undefined>, daily: Record<string, Candle[] | undefined>, balance?: number): WhatIf {
  const mine = open.filter((p) => p.kind === 'position'), extra = { id: 'new', kind: 'position', symbol: add.symbol, side: add.side, volume: add.size, price: add.entry, stopLoss: add.stop, openedAt: 0, rate: add.rate } as BotPosition;
  const a = openRisk(mine, prices, daily, balance), b = openRisk([...mine, extra], { ...prices, [add.symbol]: prices[add.symbol] ?? add.entry }, daily, balance), row = b.rows[b.rows.length - 1];
  const sign = add.side === 'buy' ? 1 : -1, links = mine.map((p) => { const real = p.symbol === add.symbol ? 1 : dailyCorrelation(daily[p.symbol] || [], daily[add.symbol] || []); return { symbol: p.symbol, known: real !== null, corr: (real ?? 0) * sign * (p.side === 'buy' ? 1 : -1) }; }); // every open trade, also one with no stop
  const plain = ({ symbol, corr }: { symbol: string; corr: number }) => ({ symbol, corr }), one = links.filter((x, i) => links.findIndex((y) => y.symbol === x.symbol) === i), pct = (v: number) => (balance ? (100 * v) / balance : undefined);
  return { trades: mine.length, risk: row.atStop, riskPct: row.atStop !== undefined ? pct(row.atStop) : undefined, before: a.allStops, after: b.allStops, beforePct: pct(a.allStops), afterPct: pct(b.allStops), betsBefore: a.bets ?? (mine.length === 1 && !a.noStop.length ? 1 : mine.length ? undefined : 0), betsAfter: b.bets ?? (mine.length ? undefined : 1), value: b.value, leverage: b.leverage, same: one.filter((x) => x.corr >= 0.5).sort((x, y) => y.corr - x.corr).map(plain), offset: one.filter((x) => x.corr <= -0.5).sort((x, y) => x.corr - y.corr).map(plain), unsure: one.filter((x) => !x.known).map((x) => x.symbol), noStop: a.noStop, unknown: b.unknown };
}

export interface BadDay { days: number; from: number; /** each past day's result on today's trades, oldest first */ line: { time: number; v: number }[]; worst: { time: number; v: number }[]; /** one day in 20 was this bad or worse */ bad: number; pct?: number; badPct?: number; missing: string[]; /** every stop filled half an average day worse than asked */ slip: number }
/** The last year of days replayed on the trades you have on now, at their size now and with no stops. Days every market shares only. */
export function badDay(open: BotPosition[], prices: Record<string, number | undefined>, daily: Record<string, Candle[] | undefined>, atrs: Record<string, number | undefined>, balance?: number): BadDay | null {
  const mine = open.filter((p) => p.kind === 'position'), use = mine.filter((p) => p.rate !== undefined && prices[p.symbol] !== undefined && (daily[p.symbol]?.length ?? 0) > 120), missing = [...new Set(mine.filter((p) => !use.includes(p)).map((p) => p.symbol))]; if (!use.length) return null;
  const key = (t: number) => Math.floor((t + 43200) / 86400), closes = new Map(use.map((p) => [p.symbol, new Map(daily[p.symbol]!.map((c) => [key(c.time), c.close]))])), days = [...closes.values()].map((m) => [...m.keys()]).reduce((a, b) => { const s = new Set(b); return a.filter((x) => s.has(x)); }).sort((a, b) => a - b).slice(-251);
  if (days.length < 121) return null;
  const line = days.slice(1).map((d, i) => ({ time: d * 86400, v: use.reduce((sum, p) => { const c = closes.get(p.symbol)!; return sum + (p.side === 'buy' ? 1 : -1) * prices[p.symbol]! * p.volume * p.rate! * (c.get(d)! / c.get(days[i])! - 1); }, 0) })), worst = [...line].sort((a, b) => a.v - b.v).slice(0, 5), bad = quantile(line.map((x) => x.v), 0.05);
  return { days: line.length, from: line[0].time, line, worst, bad, missing, slip: use.filter((p) => p.stopLoss !== undefined).reduce((s, p) => s + 0.5 * (atrs[p.symbol] ?? 0) * p.volume * p.rate!, 0), ...(balance ? { pct: (100 * worst[0].v) / balance, badPct: (100 * bad) / balance } : {}) };
}
export interface BeforeTrade { /** the same trade begun at past visits to a line like the one it starts from */ spot?: import('./historysays').SpotOdds; /** the market is shut, so the past days begin after their first hour of trading */ shut?: boolean; trip: TripOdds | null; what?: WhatIf; spread?: number; atr?: number; note?: string }
