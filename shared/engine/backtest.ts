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
import { atr as atrCalc, ema } from '../indicators/math';
import { findSwings } from './index';
import { findFvgs, findOrderBlocks } from './smc';

export type Setup = 'order-block' | 'fvg' | 'sweep' | 'break' | 'ema-pullback';
export const SETUPS: { id: Setup; name: string; rule: string }[] = [
  { id: 'order-block', name: 'Order block retest', rule: 'After an order block forms, wait for price to come back to it. Enter at the near edge. Stop beyond the far edge.' },
  { id: 'fvg', name: 'Fair value gap retest', rule: 'After a fair value gap forms, wait for price to come back into it. Enter at the near edge. Stop beyond the far edge.' },
  { id: 'sweep', name: 'Liquidity sweep', rule: 'A candle spikes through a confirmed swing low (high) and closes back inside. Enter at that close. Stop beyond the spike.' },
  { id: 'break', name: 'Break of structure', rule: 'A candle closes beyond a confirmed swing high (low). Enter at that close, in the direction of the break. Stop beyond the last opposite swing.' },
  { id: 'ema-pullback', name: 'Pullback to the 20 EMA', rule: 'In a trend (20 EMA beyond the 50 EMA), a candle dips to the 20 EMA and closes back on the trend side. Enter at that close. Stop beyond the dip.' },
];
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
function play(c: Candle[], at: number, long: boolean, entry: number, stop: number, rule: BacktestRule): BtTrade | null {
  const risk = Math.abs(entry - stop);
  if (!(risk > 0)) return null;
  const target = long ? entry + rule.targetR * risk : entry - rule.targetR * risk;
  const done = (k: number, exit: number, how: BtTrade['how']): BtTrade => ({ entryTime: c[at].time, exitTime: c[k].time, long, entry, stop, target, exit, r: ((long ? exit - entry : entry - exit) - rule.cost) / risk, how });
  for (let k = at; k < c.length; k++) {
    const hitStop = long ? c[k].low <= stop : c[k].high >= stop;
    if (hitStop) return done(k, stop, 'stop'); // stop first whenever both are possible
    if (k > at && (long ? c[k].high >= target : c[k].low <= target)) return done(k, target, 'target');
    if (k - at >= rule.maxBars) return done(k, c[k].close, 'time');
  }
  return null; // still open at the end of the data: not counted
}

function signals(c: Candle[], tf: Tf, rule: BacktestRule, A: number[]): Signal[] {
  const out: Signal[] = [];
  const swings = findSwings(c, tf, 3);
  const pad = (i: number) => rule.stopPadAtr * A[i];
  if (rule.setup === 'order-block' || rule.setup === 'fvg') {
    const zones = rule.setup === 'fvg' ? findFvgs(c, A, swings, 0.3, 0.5, true) : findOrderBlocks(c, A, swings, 1, true);
    for (const z of zones) {
      const long = !z.inverted ? z.direction === 'up' : z.direction === 'down'; // the direction it had when it FORMED
      const i = z.confirmedIndex; if (!Number.isFinite(A[i])) continue;
      out.push({ index: i, long, entry: long ? z.top : z.bottom, stop: long ? z.bottom - pad(i) : z.top + pad(i), resting: true, expires: i + 60 });
    }
  } else if (rule.setup === 'sweep' || rule.setup === 'break') {
    for (let i = 20; i < c.length; i++) {
      if (!Number.isFinite(A[i])) continue;
      let hi: typeof swings[number] | undefined, lo: typeof swings[number] | undefined; // latest swings already confirmed before candle i
      for (const s of swings) { if (s.confirmedIndex >= i) continue; if (s.kind === 'high' && (!hi || s.index > hi.index)) hi = s; if (s.kind === 'low' && (!lo || s.index > lo.index)) lo = s; }
      if (rule.setup === 'sweep') {
        if (lo && c[i].low < lo.price && c[i].close > lo.price && c[i - 1].low >= lo.price) out.push({ index: i, long: true, entry: c[i].close, stop: c[i].low - pad(i) });
        if (hi && c[i].high > hi.price && c[i].close < hi.price && c[i - 1].high <= hi.price) out.push({ index: i, long: false, entry: c[i].close, stop: c[i].high + pad(i) });
      } else {
        if (hi && lo && c[i].close > hi.price && c[i - 1].close <= hi.price && lo.price < c[i].close) out.push({ index: i, long: true, entry: c[i].close, stop: lo.price - pad(i) });
        if (hi && lo && c[i].close < lo.price && c[i - 1].close >= lo.price && hi.price > c[i].close) out.push({ index: i, long: false, entry: c[i].close, stop: hi.price + pad(i) });
      }
    }
  } else {
    const closes = c.map((x) => x.close), e20 = ema(closes, 20), e50 = ema(closes, 50);
    for (let i = 55; i < c.length; i++) {
      if (!Number.isFinite(A[i]) || !Number.isFinite(e50[i])) continue;
      if (e20[i] > e50[i] && c[i].low <= e20[i] && c[i].close > e20[i] && c[i - 1].low > e20[i - 1]) out.push({ index: i, long: true, entry: c[i].close, stop: c[i].low - pad(i) });
      if (e20[i] < e50[i] && c[i].high >= e20[i] && c[i].close < e20[i] && c[i - 1].high < e20[i - 1]) out.push({ index: i, long: false, entry: c[i].close, stop: c[i].high + pad(i) });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

export function backtest(c: Candle[], tf: Tf, ruleIn: Partial<BacktestRule> = {}, seed = 12345): BacktestResult | null {
  const rule: BacktestRule = { ...DEFAULT_RULE, ...ruleIn };
  rule.targetR = Math.max(0.25, Math.min(10, Number(rule.targetR) || 2)); rule.maxBars = Math.max(1, Math.min(500, Math.round(Number(rule.maxBars) || 40)));
  rule.stopPadAtr = Math.max(0, Math.min(3, Number(rule.stopPadAtr) || 0)); rule.cost = Math.max(0, Number(rule.cost) || 0);
  if (c.length < 200) return null;
  const A = atrCalc(c, 14), closes = c.map((x) => x.close), e50 = ema(closes, 50);
  const sigs = signals(c, tf, rule, A).filter((s) => (rule.direction === 'both' || (rule.direction === 'long') === s.long));
  const trendOk = (i: number, long: boolean) => !rule.withTrend || (Number.isFinite(e50[i]) && i >= 10 && (long ? closes[i] > e50[i] && e50[i] > e50[i - 10] : closes[i] < e50[i] && e50[i] < e50[i - 10]));
  const trades: BtTrade[] = [], risksAtr: number[] = [], longs: boolean[] = [];
  let free = 0; // first candle a new trade may be entered on
  for (const s of sigs) {
    let at = -1;
    if (s.resting) { // wait for price to come back to the entry price, after the zone is known
      for (let k = Math.max(s.index + 1, free); k <= Math.min(c.length - 1, s.expires ?? c.length); k++) {
        if (s.long ? c[k].close < s.stop : c[k].close > s.stop) break; // zone already failed before we got in
        if (s.long ? c[k].low <= s.entry : c[k].high >= s.entry) { if (k >= free && (s.long ? c[k].open > s.entry : c[k].open < s.entry) && trendOk(k - 1, s.long)) at = k; break; }
      }
    } else if (s.index + 1 < c.length && s.index + 1 >= free && trendOk(s.index, s.long)) at = s.index + 1; // decided at the close of the signal candle, so the trade lives from the next candle
    if (at < 0) continue;
    const risk = Math.abs(s.entry - s.stop);
    if (!(risk > 0.05 * A[s.index]) || risk > 6 * A[s.index]) continue; // ignore absurdly tight or wide stops
    const t = play(c, at, s.long, s.entry, s.stop, rule);
    if (!t) continue;
    if (!s.resting) t.entryTime = c[s.index].time;
    trades.push(t); risksAtr.push(risk / A[s.index]); longs.push(s.long);
    free = c.findIndex((x) => x.time === t.exitTime) + 1;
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
