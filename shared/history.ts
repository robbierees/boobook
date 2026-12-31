// Trade history: turns the broker's list of fills into finished trades, with what each one really made after costs. Plain sums, no screen.
import type { BotDeal } from './types';

/** One fill as the broker reports it. Money is in the account's currency; costs are signed (a charge is below zero). */
export interface Fill { id: string; pos: string; symbol: string; side: 'buy' | 'sell'; volume: number; price: number; time: number; closing: boolean; /** placed from Boobook */ own?: boolean; entry?: number; gross?: number; swap?: number; commission?: number; fee?: number; /** the account right after this fill */ balance?: number }
export interface PastTrade {
  id: string; symbol: string; side: 'long' | 'short'; volume: number; entry: number; exit: number;
  /** when it was opened; missing when that was before the fills we have */ opened?: number; closed: number;
  /** what it made or lost after costs */ net?: number; gross?: number; /** overnight charges, commission and fees together */ costs?: number; /** the broker's commission alone, below zero for a charge */ commission?: number; /** overnight charges and any currency conversion fee */ other?: number;
  /** net as per cent of the balance just before it closed */ pct?: number;
  /** true = placed from Boobook, false = placed elsewhere, missing = not known */ own?: boolean;
  /** part of it is still open */ part?: boolean;
}
export interface HistoryStats { trades: number; wins: number; losses: number; net?: number; costs?: number; commission?: number; other?: number; /** net as per cent of the balance when the period began */ pct?: number; best?: PastTrade; worst?: PastTrade; avgWin?: number; avgLoss?: number }
export interface HistoryReply { trades: PastTrade[]; currency?: string; /** weeks still being read from the broker */ loading: number; error?: string; /** this broker connection only gives its recent trades */ recentOnly?: boolean; /** how the money figures compare with the broker's own balance after each trade: how many steps were compared and how many agreed to the cent */ check?: { steps: number; agree: number } }

const two = (x: number) => Math.round(x * 100) / 100;
const sum = (l: Fill[], f: (x: Fill) => number) => l.reduce((a, x) => a + f(x), 0);

/** One row per trade, newest first. A trade closed in pieces is one row: average exit, everything added up. */
export function joinFills(fills: Fill[], openNow: Set<string> = new Set()): PastTrade[] {
  const by = new Map<string, Fill[]>(), seen = new Set<string>();
  for (const f of fills) { if (seen.has(f.id)) continue; seen.add(f.id); by.set(f.pos, [...(by.get(f.pos) ?? []), f]); }
  const out: PastTrade[] = [];
  for (const [id, l] of by) {
    const outs = l.filter((f) => f.closing && f.entry !== undefined).sort((a, b) => a.time - b.time), ins = l.filter((f) => !f.closing); if (!outs.length) continue;
    const volume = sum(outs, (f) => f.volume); if (!(volume > 0)) continue;
    const t: PastTrade = { id, symbol: outs[0].symbol, side: outs[0].side === 'sell' ? 'long' : 'short', volume, entry: sum(outs, (f) => f.entry! * f.volume) / volume, exit: sum(outs, (f) => f.price * f.volume) / volume, closed: outs[outs.length - 1].time }; // a closing sell ended a buy
    if (ins.length) { t.opened = Math.min(...ins.map((f) => f.time)); if (ins.some((f) => f.own !== undefined)) t.own = ins.some((f) => f.own); }
    if (outs.every((f) => f.gross !== undefined)) {
      const cost = (f: Fill) => (f.swap ?? 0) + (f.commission ?? 0) + (f.fee ?? 0), gross = sum(outs, (f) => f.gross!), costs = sum(outs, cost), net = gross + costs, before = outs[0].balance === undefined ? undefined : outs[0].balance - outs[0].gross! - cost(outs[0]);
      t.gross = two(gross); t.costs = two(costs); t.commission = two(sum(outs, (f) => f.commission ?? 0)); t.other = two(sum(outs, (f) => (f.swap ?? 0) + (f.fee ?? 0))); t.net = two(net); if (before !== undefined && before > 0) t.pct = (100 * net) / before;
    }
    if (openNow.has(id)) t.part = true;
    out.push(t);
  }
  return out.sort((a, b) => b.closed - a.closed);
}

/**
 * Does the money add up? From one closing fill to the next the broker's balance must move by exactly what we say that fill made after
 * costs. A deposit or a withdrawal breaks a step here and there; a cost read the wrong way round breaks nearly all of them.
 */
export function balanceCheck(fills: Fill[]): { steps: number; agree: number; ok: boolean } {
  const seen = new Set<string>(), num = (f: Fill) => Number(f.id.replace(/\D/g, '')) || 0, l = fills.filter((f) => f.closing && f.balance !== undefined && f.gross !== undefined && !seen.has(f.id) && seen.add(f.id)).sort((a, b) => a.time - b.time || num(a) - num(b));
  const fits = (f: Fill, from: number) => Math.abs(f.balance! - from - (f.gross! + (f.swap ?? 0) + (f.commission ?? 0) + (f.fee ?? 0))) < 0.015;
  let steps = 0, agree = 0, bal = l[0]?.balance; const left = l.slice(1);
  while (left.length && bal !== undefined) { // trades closed in the same moment can be listed in any order: take the one that follows on
    let k = left.findIndex((f, i) => i < 200 && f.time - left[0].time <= 2 && fits(f, bal!)); steps++; if (k >= 0) agree++; else k = 0; bal = left[k].balance; left.splice(k, 1);
  }
  return { steps, agree, ok: steps < 4 || agree / steps >= 0.6 };
}

/** The totals for a list of trades. Won or lost is judged after costs, or on price alone when the broker gives no money figures. */
export function historyStats(trades: PastTrade[]): HistoryStats {
  const made = (t: PastTrade) => t.net ?? (t.exit - t.entry) * (t.side === 'long' ? 1 : -1), win = trades.filter((t) => made(t) > 0), loss = trades.filter((t) => made(t) < 0);
  const s: HistoryStats = { trades: trades.length, wins: win.length, losses: loss.length }; if (!trades.length || !trades.every((t) => t.net !== undefined)) return s;
  const add = (l: PastTrade[]) => l.reduce((a, t) => a + t.net!, 0), sorted = [...trades].sort((a, b) => a.net! - b.net!), first = [...trades].sort((a, b) => a.closed - b.closed).find((t) => t.pct);
  s.net = two(add(trades)); s.costs = two(trades.reduce((a, t) => a + (t.costs ?? 0), 0)); s.commission = two(trades.reduce((a, t) => a + (t.commission ?? 0), 0)); s.other = two(trades.reduce((a, t) => a + (t.other ?? 0), 0)); s.best = sorted[sorted.length - 1]; s.worst = sorted[0];
  if (win.length) s.avgWin = two(add(win) / win.length); if (loss.length) s.avgLoss = two(add(loss) / loss.length);
  if (first) s.pct = (100 * s.net) / ((100 * first.net!) / first.pct!); // the balance just before the first of them closed
  return s;
}

/** The recent fills every connection gives, in the same shape. No costs are known, so no money is shown for them. */
export const fromDeals = (deals: BotDeal[]): Fill[] => deals.map((d) => ({ id: d.id, pos: d.positionId, symbol: d.symbol, side: d.side, volume: d.volume, price: d.price, time: d.time, closing: d.closing, ...(d.entryPrice !== undefined ? { entry: d.entryPrice } : {}) }));
