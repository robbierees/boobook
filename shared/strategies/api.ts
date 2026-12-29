// The contract every strategy add-on file follows. To add a strategy, drop a new file in ./plugins that
// default-exports a StrategyPlugin. Nothing else needs to change: it shows up in the Backtest window, in the
// library the AI reads, and the AI can test it with run_backtest.
//
// A strategy only says WHEN to get in and WHERE the stop goes. The back-tester does the rest the same way for
// every strategy (target as a multiple of the risk, time limit, cost, one trade at a time, the luck check).
//
// The one rule that matters: a signal at candle i may use candles 0..i only. Never look ahead.
import type { Candle, Tf } from '../types';

export interface StrategySignal {
  /** The candle whose close decides the trade. */
  index: number;
  long: boolean;
  /** For an ordinary signal: that candle's close. For a resting one: the price the order waits at. */
  entry: number;
  stop: number;
  /** A resting order: wait for price to come back to `entry` after candle `index`, until candle `expires`. */
  resting?: boolean;
  expires?: number;
}

export interface StrategyCtx {
  candles: Candle[]; // closed candles, oldest first
  tf: Tf;
  /** 14-candle average true range, one value per candle (NaN until it has enough candles). */
  atr: number[];
}

export interface StrategyPlugin {
  id: string;
  name: string;
  /** Trend following, Breakout, Reversal, Mean reversion, Session ... (a heading in the library). */
  group: string;
  /** The exact rule in plain English: what must be true, where the entry is, where the stop is. */
  rule: string;
  /** One or two lines on when traders use it and what it is weak at. */
  about: string;
  /** True when the rule has its own trend test or trades against the last move, so the with-trend switch is ignored. */
  ownTrend?: boolean;
  signals: (ctx: StrategyCtx) => StrategySignal[];
}
