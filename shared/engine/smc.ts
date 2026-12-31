// Fair value gaps and order blocks ("smart-money concepts"). Plain arithmetic on the candles given,
// oldest first, all of them CLOSED. Nothing is reported before the candle that confirms it has closed,
// and nothing here looks past the last candle it is given.
//
// Rules follow the published references checked on 28/12/2026 (LuxAlgo's concept library and its Fair Value
// Gap script, the open "ICT Order Block" TradingView script, NinjaTrader's and TradeZella's guides, ATAS):
//  - FVG: candle 1 and candle 3 do not overlap AND the middle candle closes beyond candle 1 (LuxAlgo) AND the
//    middle candle is a real displacement candle (big body, not mostly wick). Box = candle 1 wick to candle 3 wick.
//    Its 50% line is the "consequent encroachment". Price trading into it = tested (faded). A CLOSE through the
//    far side ends it; it may then be re-read the other way round as an "inversion" gap.
//  - Order block: find the displacement first, then step back to the last opposite candle (a run of opposite
//    candles is boxed as one zone). Box = high to low. Its 50% line is the "mean threshold". Price trading back
//    into it = mitigated (faded). A CLOSE through the far side ends it; it may then be re-read as a "breaker".
//    A fair value gap in the move and a sweep of a nearby swing just before are grading factors, not requirements.
import type { Candle } from '../types';
import type { Swing } from './index';

export interface SmcZone {
  kind: 'fvg' | 'order-block';
  direction: 'up' | 'down'; // how it is read NOW: up = expected to act as support, down = resistance
  top: number;
  bottom: number;
  startIndex: number; // candle the box starts at
  confirmedIndex: number; // candle whose close made it known
  tested: boolean; // price has traded back into it since (gap "repriced" / block "mitigated")
  sizeAtr: number; // height (gap) or displacement (order block), in ATRs
  brokeStructure: boolean; // the move that made it also closed beyond a confirmed swing
  hasGap?: boolean; // order blocks: the move away left a fair value gap
  swept?: boolean; // order blocks: the block first ran a nearby swing (took liquidity) before the move
  inverted?: boolean; // it failed (price closed through it) and is now read the other way: inversion gap / breaker block
  invertedIndex?: number; // candle whose close flipped it
}

const body = (k: Candle) => Math.abs(k.close - k.open);

/** After a zone is known at `from`, walk forward: tested on entry, flipped on a close through, gone on a close back through. */
function lifecycle(c: Candle[], from: number, up: boolean, top: number, bottom: number) {
  let tested = false, inverted = false, invertedIndex: number | undefined, dead = false;
  for (let k = from + 1; k < c.length && !dead; k++) {
    if (!inverted) {
      if (up ? c[k].close < bottom : c[k].close > top) { inverted = true; invertedIndex = k; tested = false; }
      else if (up ? c[k].low <= top : c[k].high >= bottom) tested = true;
    } else {
      // now read the other way round: a failed bullish zone is resistance, a failed bearish zone is support
      if (up ? c[k].close > top : c[k].close < bottom) dead = true;
      else if (up ? c[k].high >= bottom : c[k].low <= top) tested = true;
    }
  }
  return { tested, inverted, invertedIndex, dead };
}

/** Fair value gaps. Known at the close of the 3rd candle. */
export function findFvgs(c: Candle[], atrs: number[], swings: Swing[], minAtr = 0.3, minBodyAtr = 0.5, keepDead = false): SmcZone[] {
  const out: SmcZone[] = [];
  for (let i = 2; i < c.length; i++) {
    const A = atrs[i]; if (!Number.isFinite(A) || A <= 0) continue;
    const m = c[i - 1];
    const up = c[i].low > c[i - 2].high && m.close > c[i - 2].high, down = c[i].high < c[i - 2].low && m.close < c[i - 2].low;
    if (!up && !down) continue;
    const top = up ? c[i].low : c[i - 2].low, bottom = up ? c[i - 2].high : c[i].high;
    if (top - bottom < minAtr * A) continue;
    // the middle candle must be a displacement candle: a body of real size that is most of its range, in the gap's direction
    if ((up ? m.close <= m.open : m.close >= m.open) || body(m) < minBodyAtr * A || body(m) < 0.5 * (m.high - m.low)) continue;
    const life = lifecycle(c, i, up, top, bottom);
    if (life.dead && !keepDead) continue; // keepDead: every zone as it formed, whatever happened later (for back-testing)
    const brokeStructure = swings.some((s) => s.kind === (up ? 'high' : 'low') && s.confirmedIndex <= i && s.index < i - 2
      && (up ? c[i].close > s.price && c[i - 2].close <= s.price : c[i].close < s.price && c[i - 2].close >= s.price));
    out.push({ kind: 'fvg', direction: (up !== life.inverted) ? 'up' : 'down', top, bottom, startIndex: i - 2, confirmedIndex: i, tested: life.tested, sizeAtr: (top - bottom) / A, brokeStructure, inverted: life.inverted, invertedIndex: life.invertedIndex });
  }
  return out;
}

/**
 * Order blocks, as the published guides mark them: price closes beyond the last confirmed swing, and the block is the last
 * opposite candle at the START of that move (not the last small pullback on the way, which is the usual mistake). One candle,
 * its high to its low. The move, from the block's far edge to the breaking close, is at least 1 ATR. Known at the close of the breaking candle.
 */
export function findOrderBlocks(c: Candle[], atrs: number[], swings: Swing[], minDisplacementAtr = 1, keepDead = false): SmcZone[] {
  const out: SmcZone[] = [];
  const used = new Set<number>();
  for (let j = 1; j < c.length; j++) {
    const A = atrs[j]; if (!Number.isFinite(A) || A <= 0) continue;
    for (const up of [true, false]) {
      let sw: Swing | undefined; // the most recent swing of the right kind that was already confirmed before candle j
      for (const s of swings) if (s.kind === (up ? 'high' : 'low') && s.confirmedIndex < j && (!sw || s.index > sw.index)) sw = s;
      if (!sw) continue;
      const breaks = up ? c[j].close > sw.price && c[j - 1].close <= sw.price : c[j].close < sw.price && c[j - 1].close >= sw.price;
      if (!breaks) continue;
      const opposite = (k: number) => (up ? c[k].close < c[k].open : c[k].close > c[k].open);
      let turn = sw.index + 1; // where the move began: the lowest low (highest high) between the swing and the break
      for (let k = sw.index + 1; k < j; k++) if (up ? c[k].low <= c[turn].low : c[k].high >= c[turn].high) turn = k;
      let b = -1;
      for (let k = turn; k > sw.index && k >= turn - 5; k--) { if (opposite(k)) { b = k; break; } }
      if (b < 0 || used.has(b)) continue;
      const first = b, top = c[b].high, bottom = c[b].low;
      const displacement = up ? c[j].close - top : bottom - c[j].close, leg = up ? c[j].close - bottom : top - c[j].close;
      if (displacement <= 0 || leg < minDisplacementAtr * A) continue; // the move has to leave the block behind, and be worth calling a move
      let hasGap = false;
      for (let k = b + 1; k <= j; k++) {
        if (k >= b + 2 && (up ? c[k].low > c[k - 2].high : c[k].high < c[k - 2].low)) hasGap = true;
      }
      // did the block first run a nearby swing (take the stops resting there) before the move?
      const swept = swings.some((s) => s.kind === (up ? 'low' : 'high') && s.confirmedIndex <= b && s.index < first && first - s.index <= 40
        && (up ? bottom < s.price && c[b].close > bottom : top > s.price && c[b].close < top));
      const life = lifecycle(c, j, up, top, bottom);
      if (life.dead && !keepDead) continue;
      used.add(b);
      out.push({ kind: 'order-block', direction: (up !== life.inverted) ? 'up' : 'down', top, bottom, startIndex: first, confirmedIndex: j, tested: life.tested, sizeAtr: displacement / A, brokeStructure: true, hasGap, swept, inverted: life.inverted, invertedIndex: life.invertedIndex });
    }
  }
  return out;
}
