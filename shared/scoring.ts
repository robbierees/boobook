// Scorecard rules. These are FIXED IN ADVANCE and applied the same way to AI calls and to the
// random-level baseline:
//   1. A call has a level, a direction (up = expect price to rise from the level) and an
//      invalidation price. Risk "R" = distance between level and invalidation.
//   2. Only the next `horizonBars` closed candles after the call count.
//   3. The level must first be TESTED (a candle trades at the level). Never tested = "untested",
//      left out of the win rate.
//   4. From the test onward: if price reaches the invalidation first = LOSS; if it first moves
//      `targetR` x R in the call's direction = WIN. Both in one candle counts as a LOSS.
//   5. Tested but neither happened inside the horizon = "neither". Not enough candles yet = "pending".
import type { Candle } from './types';

export type Outcome = 'win' | 'loss' | 'neither' | 'untested' | 'pending' | 'unscored';

export function scoreCall(
  level: number, invalidation: number, direction: 'up' | 'down' | 'neutral' | undefined,
  after: Candle[], horizonBars: number, targetR: number,
): Outcome {
  if (direction !== 'up' && direction !== 'down') return 'unscored';
  const R = Math.abs(level - invalidation);
  if (!(R > 0)) return 'unscored';
  const up = direction === 'up';
  if (up ? invalidation >= level : invalidation <= level) return 'unscored';
  const target = up ? level + targetR * R : level - targetR * R;
  const bars = after.slice(0, horizonBars);
  let tested = false;
  for (const c of bars) {
    if (!tested && c.low <= level && c.high >= level) tested = true;
    if (!tested) continue;
    if (up ? c.low <= invalidation : c.high >= invalidation) return 'loss';
    if (up ? c.high >= target : c.low <= target) return 'win';
  }
  if (after.length < horizonBars) return 'pending';
  return tested ? 'neither' : 'untested';
}

/** Small deterministic random generator so the baseline is repeatable. */
export function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/**
 * Random-level baseline for one call: levels picked at random within +/-3 ATR of the price at the
 * time of the call, with the SAME risk distance as the call, scored with the same rules.
 * A random level below price is treated as support (up), above price as resistance (down).
 */
export function baselineFor(
  seed: string, priceAtCall: number, atr: number, riskR: number,
  after: Candle[], horizonBars: number, targetR: number, samples: number,
): Record<Outcome, number> {
  const tally: Record<Outcome, number> = { win: 0, loss: 0, neither: 0, untested: 0, pending: 0, unscored: 0 };
  const rand = rng(seed);
  for (let i = 0; i < samples; i++) {
    const level = priceAtCall + (rand() * 2 - 1) * 3 * atr;
    const up = level <= priceAtCall;
    tally[scoreCall(level, up ? level - riskR : level + riskR, up ? 'up' : 'down', after, horizonBars, targetR)]++;
  }
  return tally;
}

export function winRate(t: Record<string, number>): { n: number; rate: number | null } {
  const n = (t.win || 0) + (t.loss || 0);
  return { n, rate: n ? (t.win || 0) / n : null };
}

export type Tally = { n: number; rate: number | null; win: number; loss: number; neither: number; untested: number; pending: number };
export type ScoreGroup = { calls: number; ai: Tally; baseline: Tally };
/** One plain sentence on what a result means, strict about small samples. */
export function verdictFor(g: ScoreGroup): string {
  if (g.ai.n === 0) return 'No finished calls yet.';
  if (g.ai.n < 30) return `Only ${g.ai.n} finished calls. Under 30 is noise, so this says nothing yet.`;
  if (g.ai.rate === null || g.baseline.rate === null) return 'Not enough to compare with random levels yet.';
  const edge = Math.round((g.ai.rate - g.baseline.rate) * 100), se = Math.sqrt((g.ai.rate * (1 - g.ai.rate)) / g.ai.n) * 100;
  if (Math.abs(edge) < 2 * se) return `${edge >= 0 ? '+' : ''}${edge} points against random levels, which is inside the range luck alone would give with ${g.ai.n} calls. No proven edge yet.`;
  return edge > 0 ? `${edge} points better than random levels over ${g.ai.n} calls, more than luck alone would explain.` : `${-edge} points WORSE than random levels over ${g.ai.n} calls. The AI's levels are not helping on this evidence.`;
}
