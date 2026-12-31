// Strategy back-tester. Plain arithmetic on CLOSED candles, no AI.
//
// Honesty rules built in:
//  - A signal at candle i uses only candles 0..i. Zones and swings are only used from the candle that confirmed them.
//  - Entries are at a price that candle really traded at (a resting order at a zone edge, or the close of the signal candle).
//  - If the stop and the target are both inside the same candle, it is counted as a LOSS (we cannot know which came first).
//  - On the entry candle only the stop is checked. One trade at a time.
//  - A cost per trade (spread) is taken off every result.
//  - The same number of trades is taken at RANDOM moments with the same stop size, target and time limit, many times
//    over, so the result can be compared with luck.
// Past results say nothing certain about the future, and a small sample means very little.
import type { Candle, Tf } from '../types';
import { atr as atrCalc, ema, sma, rsi, highest, lowest } from '../indicators/math';
import { emaFrom } from '../indicators/extra';
import { supertrend } from '../indicators/plugins/supertrend';
import { sessionsBetween } from '../sessions';
import { TF_SECONDS, tradingDay } from '../timeframes';
import { findSwings } from './index';
import { findFvgs, findOrderBlocks } from './smc';

import type { StrategyPlugin } from '../strategies/api';

type BuiltIn = 'order-block' | 'fvg' | 'sweep' | 'break' | 'ema-pullback' | 'donchian-breakout' | 'donchian-pullback' | 'london-breakout' | 'ny-opening-range' | 'dual-thrust' | 'connors-rsi2' | 'bb-rsi' | 'supertrend-flip' | 'macd-cross' | 'ma-cross';
/** A built-in setup, or the id of a strategy add-on file (shared/strategies/plugins). */
export type Setup = BuiltIn | (string & {});
export const SETUPS: { id: Setup; name: string; rule: string; group?: string; about?: string }[] = [
  { id: 'order-block', name: 'Order block retest', rule: 'After an order block forms, wait for price to come back to it. Enter at the near edge. Stop beyond the far edge. An order block is the last opposite candle at the start of a move that closes beyond the last swing; the move, from the far edge of the block to that close, has to be at least 1 ATR. The order waits up to 60 candles.' },
  { id: 'fvg', name: 'Fair value gap retest', rule: 'After a fair value gap forms, wait for price to come back into it. Enter at the near edge. Stop beyond the far edge. A gap is the space between the wicks of the first and third candle; gaps under 0.3 ATR, or with a weak middle candle, are left out. The order waits up to 60 candles.' },
  { id: 'sweep', name: 'Liquidity sweep', rule: 'A wick goes through a swing low (high) that nothing has gone through yet, and the candle closes back inside. Then wait for the turn: a close above that candle\'s high (below its low) within five candles. Enter at that close. Stop beyond the furthest point of the spike.' },
  { id: 'break', name: 'Break of structure', rule: 'A candle closes beyond a confirmed swing high (low). Enter at that close, in the direction of the break. Each swing counts once. Stop beyond the last opposite swing.' },
  { id: 'ema-pullback', name: 'Pullback to the 20 EMA', rule: 'In a trend (20 EMA beyond the 50 EMA), price dips to the 20 EMA without closing beyond the 50 EMA. The first close back on the trend side of the 20 EMA is the entry. Stop beyond the furthest point of the dip.' },
  { id: 'donchian-breakout', name: 'Turtle breakout (20-candle high or low)', rule: 'A candle closes above the highest high (below the lowest low) of the 20 candles before it. Only the first such close counts. Enter at that close. Stop 2 ATR (20) away.' },
  { id: 'donchian-pullback', name: 'Donchian pullback', rule: 'After a 20-candle breakout, price pulls back to the middle of the 20-candle range within 30 candles, and a candle in the breakout direction closes back on the breakout side. Enter at that close. Stop beyond the pullback.' },
  { id: 'london-breakout', name: 'London breakout', rule: 'Mark the high and low from midnight to 08:00 London time. The first candle after 08:00 (and before midday) to close outside that range is the entry, in that direction. Stop at the middle of the range. One trade a day. Charts of 1 hour or less.' },
  { id: 'ny-opening-range', name: 'New York opening range breakout', rule: 'Mark the high and low of the first 30 minutes after 09:30 New York. The first candle after that (and before 12:00) to close outside it is the entry. Stop at the other side of the range. One trade a day. Charts of 15 minutes or less.' },
  { id: 'dual-thrust', name: 'Dual thrust', rule: 'From the day before, take the bigger of (high minus last close) and (last close minus low). Enter when a candle closes more than half of that above (below) today\'s open. Stop 2 ATR away. One trade a day. Charts of 1 hour or less.' },
  { id: 'connors-rsi2', name: 'Connors 2-period RSI', rule: 'Above the 200-candle average, buy the first close with the 2-period RSI under 10 (mirror: below it, sell with RSI over 90). Stop 2 ATR away. The original exits on a close back over the 5-candle average; here the target and time limit below are used. The with-trend switch is ignored: the 200 average is the filter.' },
  { id: 'bb-rsi', name: 'Bollinger band and RSI fade', rule: 'A candle closes outside the Bollinger band (20, 2) with the 14 RSI under 30 (over 70 at the top). Wait for the first close back inside the band with the RSI back over 30 (under 70), within five candles. Enter at that close, toward the middle. Stop 1 ATR beyond the furthest point. The with-trend switch is ignored: this trades against the last move.' },
  { id: 'supertrend-flip', name: 'Supertrend flip', rule: 'Supertrend (10, 3) changes side. Enter at that close in the new direction. Stop at the Supertrend line.' },
  { id: 'macd-cross', name: 'MACD cross', rule: 'MACD (12, 26, 9) crosses up through its signal line while below zero (down through it while above zero). Enter at that close. Stop 2 ATR away.' },
  { id: 'ma-cross', name: 'Moving-average cross (9 and 21 EMA)', rule: 'The 9 EMA crosses the 21 EMA. Enter at that close in the direction of the cross. Stop 2 ATR away.' },
];
/** Setups that carry their own trend rule, or trade against the last move: the with-trend switch does not apply to them. */
const OWN_FILTER = new Set<Setup>(['connors-rsi2', 'bb-rsi']);
/** Strategy add-on files, by id. They join SETUPS when they are registered, so every list in the app shows them. */
export const STRATEGIES = new Map<string, StrategyPlugin>();
export function registerStrategy(p: StrategyPlugin): void {
  if (!p?.id || typeof p.signals !== 'function' || STRATEGIES.has(p.id) || SETUPS.some((s) => s.id === p.id)) return;
  STRATEGIES.set(p.id, p);
  SETUPS.push({ id: p.id, name: p.name, rule: p.rule, group: p.group, about: p.about });
  if (p.ownTrend) OWN_FILTER.add(p.id);
}
export interface BacktestRule {
  setup: Setup;
  direction: 'both' | 'long' | 'short';
  withTrend: boolean; // only take trades in the direction of the 50 EMA trend
  targetR: number; // target as a multiple of the risk (1 = same distance as the stop)
  maxBars: number; // close the trade after this many candles if neither stop nor target was hit
  stopPadAtr: number; // extra room beyond the stop level, in ATRs
  cost: number; // cost per trade in price points (spread)
}
export const DEFAULT_RULE: BacktestRule = { setup: 'order-block', direction: 'both', withTrend: true, targetR: 2, maxBars: 40, stopPadAtr: 0.25, cost: 0 };

export interface BtTrade { entryTime: number; exitTime: number; long: boolean; entry: number; stop: number; target: number; exit: number; r: number; how: 'target' | 'stop' | 'time' }
export interface BtStats { trades: number; wins: number; winRate: number; avgR: number; totalR: number; profitFactor: number | null; maxLosingStreak: number; maxDrawdownR: number; avgBarsHeld: number }
export interface BacktestResult {
  tf: Tf; rule: BacktestRule; from: number; to: number; candles: number;
  stats: BtStats; trades: BtTrade[]; equity: number[]; // running total in R after each trade
  random: { runs: number; avgR: number; winRate: number; beatPct: number }; // beatPct: share of random runs this strategy did better than
  halves: [BtStats, BtStats]; // first half and second half of the trades, to show whether it held up over time
  verdict: string; warnings: string[];
}
interface Signal { index: number; long: boolean; entry: number; stop: number; expires?: number; resting?: boolean }

function stats(t: BtTrade[], tfSec = 1): BtStats {
  const wins = t.filter((x) => x.r > 0), gain = wins.reduce((a, x) => a + x.r, 0), loss = -t.filter((x) => x.r < 0).reduce((a, x) => a + x.r, 0);
  let streak = 0, maxStreak = 0, eq = 0, peak = 0, dd = 0;
  for (const x of t) { streak = x.r < 0 ? streak + 1 : 0; maxStreak = Math.max(maxStreak, streak); eq += x.r; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); }
  const total = t.reduce((a, x) => a + x.r, 0);
  return { trades: t.length, wins: wins.length, winRate: t.length ? wins.length / t.length : 0, avgR: t.length ? total / t.length : 0, totalR: total, profitFactor: loss > 0 ? gain / loss : null, maxLosingStreak: maxStreak, maxDrawdownR: dd, avgBarsHeld: t.length ? t.reduce((a, x) => a + (x.exitTime - x.entryTime) / tfSec, 0) / t.length : 0 };
}

/** Play one trade forward from candle `at` (the candle it is entered on). */
export function play(c: Candle[], at: number, long: boolean, entry: number, stop: number, rule: BacktestRule): BtTrade | null {
  const risk = Math.abs(entry - stop);
  if (!(risk > 0)) return null;
  const target = long ? entry + rule.targetR * risk : entry - rule.targetR * risk;
  const done = (k: number, exit: number, how: BtTrade['how']): BtTrade => ({ entryTime: c[at].time, exitTime: c[k].time, long, entry, stop, target, exit, r: ((long ? exit - entry : entry - exit) - rule.cost) / risk, how });
  for (let k = at; k < c.length; k++) {
    const hitStop = long ? c[k].low <= stop : c[k].high >= stop;
    if (hitStop) return done(k, k > at ? (long ? Math.min(stop, c[k].open) : Math.max(stop, c[k].open)) : stop, 'stop'); // a price that opens beyond the stop is filled there, not at the stop Stop first whenever both are possible.
    if (k > at && (long ? c[k].high >= target : c[k].low <= target)) return done(k, target, 'target');
    if (k - at >= rule.maxBars) return done(k, c[k].close, 'time');
  }
  return null; // still open at the end of the data: not counted
}

export function signals(c: Candle[], tf: Tf, rule: BacktestRule, A: number[]): Signal[] {
  const out: Signal[] = [];
  const plug = STRATEGIES.get(rule.setup);
  if (plug) { // an add-on file: keep only signals that make sense, in time order
    const ok = (x: Signal) => Number.isInteger(x.index) && x.index >= 0 && x.index < c.length && Number.isFinite(x.entry) && Number.isFinite(x.stop) && Number.isFinite(A[x.index]) && (x.long ? x.stop < x.entry : x.stop > x.entry);
    return plug.signals({ candles: c, tf, atr: A }).filter(ok).sort((a, b) => a.index - b.index);
  }
  const swings = findSwings(c, tf, 3);
  const pad = (i: number) => rule.stopPadAtr * A[i];
  if (rule.setup === 'order-block' || rule.setup === 'fvg') {
    const zones = rule.setup === 'fvg' ? findFvgs(c, A, swings, 0.3, 0.5, true) : findOrderBlocks(c, A, swings, 1, true);
    for (const z of zones) {
      const long = !z.inverted ? z.direction === 'up' : z.direction === 'down'; // the direction it had when it FORMED
      const i = z.confirmedIndex; if (!Number.isFinite(A[i])) continue;
      out.push({ index: i, long, entry: long ? z.top : z.bottom, stop: long ? z.bottom - pad(i) : z.top + pad(i), resting: true, expires: i + 60 });
    }
  } else if (rule.setup === 'sweep') {
    out.push(...sweeps(c, findSwings(c, tf, 5), A, rule.stopPadAtr));
  } else if (rule.setup === 'break') {
    const done = new Set<object>(); // a swing is broken once: after a close beyond it, it is no longer a level
    for (let i = 20; i < c.length; i++) {
      if (!Number.isFinite(A[i])) continue;
      let hi: typeof swings[number] | undefined, lo: typeof swings[number] | undefined; // latest swings already confirmed before candle i
      for (const s of swings) { if (s.confirmedIndex >= i) continue; if (s.kind === 'high' && (!hi || s.index > hi.index)) hi = s; if (s.kind === 'low' && (!lo || s.index > lo.index)) lo = s; }
      if (!hi || !lo) continue;
      if (c[i].close > hi.price && c[i - 1].close <= hi.price && !done.has(hi) && lo.price < c[i].close) out.push({ index: i, long: true, entry: c[i].close, stop: lo.price - pad(i) });
      if (c[i].close < lo.price && c[i - 1].close >= lo.price && !done.has(lo) && hi.price > c[i].close) out.push({ index: i, long: false, entry: c[i].close, stop: hi.price + pad(i) });
      if (c[i].close > hi.price) done.add(hi); if (c[i].close < lo.price) done.add(lo);
    }
  } else if (rule.setup !== 'ema-pullback') {
    out.push(...moreSignals(c, tf, rule, A));
  } else {
    const closes = c.map((x) => x.close), e20 = ema(closes, 20), e50 = ema(closes, 50); let side: boolean | null = null, dip = NaN;
    for (let i = 55; i < c.length; i++) {
      if (!Number.isFinite(A[i]) || !Number.isFinite(e50[i])) continue;
      const up = e20[i] > e50[i], x = c[i];
      if (side !== up) { side = up; dip = NaN; } // the averages changed places: start again
      if (up ? x.close < e50[i] : x.close > e50[i]) { dip = NaN; continue; } // closed beyond the 50: not a pullback any more
      if (Number.isNaN(dip) && (up ? x.low > e20[i] || c[i - 1].low <= e20[i - 1] : x.high < e20[i] || c[i - 1].high >= e20[i - 1])) continue; // a dip starts on the first touch after a candle that was clear of the 20
      dip = Number.isNaN(dip) ? (up ? x.low : x.high) : up ? Math.min(dip, x.low) : Math.max(dip, x.high);
      if (up ? x.close > e20[i] : x.close < e20[i]) { out.push({ index: i, long: up, entry: x.close, stop: up ? dip - pad(i) : dip + pad(i) }); dip = NaN; }
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * Liquidity sweeps the way the published guides trade them. A level is a swing high (low) with five lower (higher) candles each side, from the
 * last 100 candles, that no candle has gone through yet. A wick goes beyond it and the candle closes back. Then wait: only a close beyond
 * the other end of that candle, within five candles, confirms it. The stop goes beyond the furthest point of the sweep.
 */
function sweeps(c: Candle[], swings: { kind: string; price: number; index: number; confirmedIndex: number }[], A: number[], padAtr: number): Signal[] {
  const out: Signal[] = [];
  for (const up of [true, false]) { // up: a low is swept, then a buy
    const all = swings.filter((s) => s.kind === (up ? 'low' : 'high')).sort((a, b) => a.confirmedIndex - b.confirmedIndex); let next = 0, live: typeof all = [];
    let at = -1, level = 0, far = 0, near = 0; // the sweep waiting to be confirmed
    for (let i = 20; i < c.length; i++) {
      const k = c[i], out1 = (p: number) => (up ? k.low < p : k.high > p), back = (p: number) => (up ? k.close > p : k.close < p);
      while (next < all.length && all[next].confirmedIndex < i) live.push(all[next++]);
      live = live.filter((s) => i - s.index <= 100);
      if (at >= 0) {
        far = up ? Math.min(far, k.low) : Math.max(far, k.high);
        if (!back(level) || i - at > 5) at = -1; // closed beyond the level, so it was a real break; or it took too long
        else if (up ? k.close > near : k.close < near) { if (Number.isFinite(A[i])) out.push({ index: i, long: up, entry: k.close, stop: up ? far - padAtr * A[i] : far + padAtr * A[i] }); at = -1; }
      }
      const hit = live.filter((s) => out1(s.price)); if (!hit.length) continue;
      live = live.filter((s) => !out1(s.price)); // each level is swept once
      const held = hit.filter((s) => back(s.price)); if (!held.length) continue;
      level = up ? Math.min(...held.map((s) => s.price)) : Math.max(...held.map((s) => s.price)); far = up ? k.low : k.high; near = up ? k.high : k.low; at = i;
    }
  }
  return out;
}

/** The strategy pack. Every signal at candle i uses candles 0..i only, and is entered at that candle's close. */
function moreSignals(c: Candle[], tf: Tf, rule: BacktestRule, A: number[]): Signal[] {
  const out: Signal[] = [], n = c.length, cl = c.map((x) => x.close), s = rule.setup;
  const sig = (i: number, long: boolean, stop: number) => { if (Number.isFinite(A[i]) && Number.isFinite(stop)) out.push({ index: i, long, entry: c[i].close, stop }); };
  const hi = highest(c.map((x) => x.high), 20), lo = lowest(c.map((x) => x.low), 20);
  if (s === 'donchian-breakout') {
    const N = atrCalc(c, 20); // the Turtles' N
    for (let i = 21; i < n; i++) {
      if (c[i].close > hi[i - 1] && c[i - 1].close <= hi[i - 2]) sig(i, true, c[i].close - 2 * N[i]);
      if (c[i].close < lo[i - 1] && c[i - 1].close >= lo[i - 2]) sig(i, false, c[i].close + 2 * N[i]);
    }
  } else if (s === 'donchian-pullback') {
    let side = 0, since = 0, low = Infinity, high = -Infinity, touched = false;
    for (let i = 21; i < n; i++) {
      if (c[i].close > hi[i - 1]) { side = 1; since = i; touched = false; low = Infinity; }
      else if (c[i].close < lo[i - 1]) { side = -1; since = i; touched = false; high = -Infinity; }
      else if (side && i - since <= 30) {
        const mid = (hi[i] + lo[i]) / 2;
        if (side === 1) { low = Math.min(low, c[i].low); if (c[i].low <= mid) touched = true; if (touched && c[i].close > mid && c[i].close > c[i].open) { sig(i, true, low - rule.stopPadAtr * A[i]); side = 0; } }
        else { high = Math.max(high, c[i].high); if (c[i].high >= mid) touched = true; if (touched && c[i].close < mid && c[i].close < c[i].open) { sig(i, false, high + rule.stopPadAtr * A[i]); side = 0; } }
      } else side = 0;
    }
  } else if (s === 'london-breakout' || s === 'ny-opening-range') {
    if (TF_SECONDS[tf] > (s === 'london-breakout' ? 3600 : 900)) return out;
    const lon = s === 'london-breakout', tz = lon ? 'Europe/London' : 'America/New_York';
    // the range window, then the window in which a break counts
    const days = sessionsBetween(c[0].time, c[n - 1].time, tz, lon ? '00:00' : '09:30', lon ? '08:00' : '10:00');
    const ends = sessionsBetween(c[0].time, c[n - 1].time, tz, lon ? '08:00' : '10:00', '12:00');
    let i = 0;
    for (const d of days) {
      const w = ends.find((e) => e.open === d.close); if (!w) continue;
      let top = -Infinity, bot = Infinity;
      while (i < n && c[i].time < d.open) i++;
      for (; i < n && c[i].time < d.close; i++) { top = Math.max(top, c[i].high); bot = Math.min(bot, c[i].low); }
      if (top === -Infinity) continue;
      for (let k = i; k < n && c[k].time < w.close; k++) {
        if (c[k].close > top) { sig(k, true, lon ? (top + bot) / 2 : bot); break; }
        if (c[k].close < bot) { sig(k, false, lon ? (top + bot) / 2 : top); break; }
      }
    }
  } else if (s === 'dual-thrust') {
    if (TF_SECONDS[tf] > 3600) return out;
    let day = NaN, high = -Infinity, low = Infinity, range = NaN, open = NaN, done = false;
    for (let i = 0; i < n; i++) {
      const d = tradingDay(c[i].time);
      if (d !== day) { range = Number.isNaN(day) ? NaN : Math.max(high - cl[i - 1], cl[i - 1] - low); day = d; high = -Infinity; low = Infinity; open = c[i].open; done = false; } // yesterday's high, low and last close
      if (!done && Number.isFinite(range)) {
        if (cl[i] > open + 0.5 * range) { sig(i, true, cl[i] - 2 * A[i]); done = true; }
        else if (cl[i] < open - 0.5 * range) { sig(i, false, cl[i] + 2 * A[i]); done = true; }
      }
      high = Math.max(high, c[i].high); low = Math.min(low, c[i].low);
    }
  } else if (s === 'connors-rsi2') {
    const avg = sma(cl, 200), r = rsi(cl, 2);
    for (let i = 200; i < n; i++) {
      if (cl[i] > avg[i] && r[i] < 10 && !(r[i - 1] < 10)) sig(i, true, cl[i] - 2 * A[i]);
      if (cl[i] < avg[i] && r[i] > 90 && !(r[i - 1] > 90)) sig(i, false, cl[i] + 2 * A[i]);
    }
  } else if (s === 'bb-rsi') {
    const mid = sma(cl, 20), r = rsi(cl, 14); let at = -1, up = false, far = 0; // outside the band, waiting for the turn
    for (let i = 20; i < n; i++) {
      let v = 0; for (let k = i - 19; k <= i; k++) v += (cl[k] - mid[i]) ** 2;
      const sd = Math.sqrt(v / 20), under = cl[i] < mid[i] - 2 * sd, over = cl[i] > mid[i] + 2 * sd;
      if ((under && r[i] < 30) || (over && r[i] > 70)) { if (at < 0 || up !== under) far = under ? c[i].low : c[i].high; else far = under ? Math.min(far, c[i].low) : Math.max(far, c[i].high); at = i; up = under; continue; }
      if (at < 0) continue;
      far = up ? Math.min(far, c[i].low) : Math.max(far, c[i].high);
      if (i - at > 5) at = -1; else if (up ? !under && r[i] >= 30 : !over && r[i] <= 70) { sig(i, up, up ? far - A[i] : far + A[i]); at = -1; }
    }
  } else if (s === 'supertrend-flip') {
    const st = supertrend(c, 10, 3);
    for (let i = 1; i < n; i++) if (Number.isFinite(st[i].value) && Number.isFinite(st[i - 1].value) && st[i].dir !== st[i - 1].dir) sig(i, st[i].dir === 1, st[i].value);
  } else if (s === 'macd-cross') {
    const f = ema(cl, 12), sl = ema(cl, 26), macd = cl.map((_, i) => f[i] - sl[i]), sg = emaFrom(macd, 9);
    for (let i = 1; i < n; i++) {
      if (!Number.isFinite(sg[i - 1])) continue;
      if (macd[i] > sg[i] && macd[i - 1] <= sg[i - 1] && macd[i] < 0) sig(i, true, cl[i] - 2 * A[i]);
      if (macd[i] < sg[i] && macd[i - 1] >= sg[i - 1] && macd[i] > 0) sig(i, false, cl[i] + 2 * A[i]);
    }
  } else if (s === 'ma-cross') {
    const a = ema(cl, 9), b = ema(cl, 21);
    for (let i = 1; i < n; i++) {
      if (!Number.isFinite(b[i - 1])) continue;
      if (a[i] > b[i] && a[i - 1] <= b[i - 1]) sig(i, true, cl[i] - 2 * A[i]);
      if (a[i] < b[i] && a[i - 1] >= b[i - 1]) sig(i, false, cl[i] + 2 * A[i]);
    }
  }
  return out;
}

export function backtest(c: Candle[], tf: Tf, ruleIn: Partial<BacktestRule> = {}, seed = 12345): BacktestResult | null {
  const rule: BacktestRule = { ...DEFAULT_RULE, ...ruleIn };
  rule.targetR = Math.max(0.25, Math.min(10, Number(rule.targetR) || 2)); rule.maxBars = Math.max(1, Math.min(500, Math.round(Number(rule.maxBars) || 40)));
  rule.stopPadAtr = Math.max(0, Math.min(3, Number(rule.stopPadAtr) || 0)); rule.cost = Math.max(0, Number(rule.cost) || 0);
  if (c.length < 200) return null;
  const A = atrCalc(c, 14), closes = c.map((x) => x.close), e50 = ema(closes, 50);
  const sigs = signals(c, tf, rule, A).filter((s) => (rule.direction === 'both' || (rule.direction === 'long') === s.long));
  const trendOk = (i: number, long: boolean) => !rule.withTrend || OWN_FILTER.has(rule.setup) || (Number.isFinite(e50[i]) && i >= 10 && (long ? closes[i] > e50[i] && e50[i] > e50[i - 10] : closes[i] < e50[i] && e50[i] < e50[i - 10]));
  const trades: BtTrade[] = [], risksAtr: number[] = [], longs: boolean[] = [];
  // Walk forward one candle at a time, so that what fills first is taken first. (Going signal by signal instead would skip an order that
  // filled early because another one filled later, and those are mostly the losers.)
  const sane = (s: Signal) => { const risk = Math.abs(s.entry - s.stop); return risk > 0.05 * A[s.index] && risk <= 6 * A[s.index]; }; // ignore absurdly tight or wide stops
  let free = 0, next = 0, waiting: Signal[] = []; // free = first candle a new trade may be entered on
  const take = (s: Signal, at: number): boolean => {
    const t = play(c, at, s.long, s.entry, s.stop, rule); if (!t) return false;
    if (!s.resting) t.entryTime = c[s.index].time;
    trades.push(t); risksAtr.push(Math.abs(s.entry - s.stop) / A[s.index]); longs.push(s.long);
    while (free < c.length && c[free].time <= t.exitTime) free++;
    return true;
  };
  for (let k = 1; k < c.length; k++) {
    const now: Signal[] = []; while (next < sigs.length && sigs[next].index < k) { const s = sigs[next++]; if (sane(s)) (s.resting ? waiting : now).push(s); }
    let busy = k < free;
    for (const s of now) if (!busy && s.index === k - 1 && trendOk(s.index, s.long)) busy = take(s, k); // decided at the close of the signal candle, so the trade lives from the next candle
    if (!waiting.length) continue;
    const touched = (s: Signal) => (s.long ? c[k].low <= s.entry : c[k].high >= s.entry), gone = new Set<Signal>();
    for (const s of waiting.filter(touched).sort((x, y) => Math.abs(c[k].open - x.entry) - Math.abs(c[k].open - y.entry))) { // the nearest to the open is reached first
      if (busy) break;
      gone.add(s); if ((s.long ? c[k].open > s.entry : c[k].open < s.entry) && trendOk(k - 1, s.long)) busy = take(s, k);
    }
    waiting = waiting.filter((s) => !gone.has(s) && k < (s.expires ?? c.length) && !(s.long ? c[k].close < s.stop : c[k].close > s.stop)); // a zone price has closed through is finished
  }
  const tfSec = c[1].time - c[0].time || 1;
  const st = stats(trades, tfSec);
  // ---- luck check: the same number of trades at random moments, same stop size (in ATRs), target and time limit
  let x = seed; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const RUNS = trades.length ? 200 : 0; let beat = 0, sumAvg = 0, sumWin = 0;
  for (let r = 0; r < RUNS; r++) {
    const rt: BtTrade[] = [];
    for (let j = 0; j < trades.length; j++) {
      const i = 60 + Math.floor(rnd() * (c.length - 60 - rule.maxBars - 2));
      if (!Number.isFinite(A[i])) continue;
      const long = longs[j], risk = risksAtr[j] * A[i], t = play(c, i + 1, long, c[i].close, long ? c[i].close - risk : c[i].close + risk, rule);
      if (t) rt.push(t);
    }
    const rs = stats(rt); sumAvg += rs.avgR; sumWin += rs.winRate; if (st.avgR > rs.avgR) beat++;
  }
  const random = { runs: RUNS, avgR: RUNS ? sumAvg / RUNS : 0, winRate: RUNS ? sumWin / RUNS : 0, beatPct: RUNS ? Math.round((beat / RUNS) * 100) : 0 };
  const half = Math.floor(trades.length / 2), halves: [BtStats, BtStats] = [stats(trades.slice(0, half), tfSec), stats(trades.slice(half), tfSec)];
  const warnings: string[] = [];
  if (st.trades < 30) warnings.push(`Only ${st.trades} trades. Fewer than 30 is too few to trust either way.`);
  if (rule.cost === 0) warnings.push('No trading cost was included. Real results would be a little worse; put your usual spread in "Cost per trade".');
  if (st.trades >= 20 && Math.sign(halves[0].avgR) !== Math.sign(halves[1].avgR)) warnings.push('The first half and the second half of the trades point in opposite directions, so the result is not stable over time.');
  const verdict = !st.trades ? 'No trades were found with these rules.'
    : st.trades < 30 ? 'Too few trades to say anything.'
      : st.avgR <= 0 ? 'Lost money over this period with these rules.'
        : random.beatPct >= 95 ? 'Made money and did better than nearly all random-entry runs. Worth a closer look, on more history and other markets.'
          : random.beatPct >= 80 ? 'Made money and did better than most random-entry runs, but not by enough to rule out luck.'
            : 'Made money, but random entries with the same stop and target did about as well. No evidence of an edge.';
  let eq = 0; const equity = trades.map((t) => (eq += t.r));
  return { tf, rule, from: c[0].time, to: c[c.length - 1].time, candles: c.length, stats: st, trades, equity, random, halves, verdict, warnings };
}
