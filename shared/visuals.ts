// The picture library. Each entry is ONE description used twice: the app draws it as a small candle diagram in
// the Playbook, and the AI reads `looks` (the same thing in words, candle by candle) so that what the AI
// explains is exactly what the picture shows. Prices here are made-up round numbers for teaching only.
export type Bar = [open: number, high: number, low: number, close: number];
export type Mark =
  | { type: 'box'; from: number; to?: number; top: number; bottom: number; color: string; label?: string }
  | { type: 'line'; from?: number; to?: number; price: number; label?: string; dashed?: boolean; color?: string }
  | { type: 'path'; points: [index: number, price: number][]; label?: string; color?: string }
  | { type: 'label'; at: number; price: number; text: string; below?: boolean };
export interface Visual { title: string; bars: Bar[]; marks: Mark[]; looks: string }

const GREEN = '#00e676', RED = '#ff5252', BLUE = '#448aff', ORANGE = '#ff9100', WHITE = '#ffffff', PINK = '#f48fb1';

export const VISUALS: Record<string, Visual> = {
  'fair-value-gap': {
    title: 'Bullish fair value gap',
    bars: [[100, 101, 99, 100.5], [100.5, 101.5, 100, 101], [101.2, 107, 101, 106.5], [106.5, 108, 104, 107.5], [107.5, 108, 105.5, 106], [106, 106.5, 103, 105.5], [105.5, 109, 105, 108.5]],
    marks: [
      { type: 'box', from: 1, top: 104, bottom: 101.5, color: GREEN, label: 'FVG' },
      { type: 'line', from: 1, price: 102.75, dashed: true, color: GREEN, label: '50%' },
      { type: 'label', at: 2, price: 107, text: 'big candle' }, { type: 'label', at: 5, price: 103, text: 'comes back, holds', below: true },
    ],
    looks: 'Three candles. Candle 1 is ordinary. Candle 2 is a big one-way candle with a large body that closes well beyond candle 1. Candle 3 opens and stays beyond it, so the wick of candle 1 and the wick of candle 3 never overlap. The empty strip between candle 1\'s high and candle 3\'s low (bullish) is the gap; mirror it for bearish. The box runs from candle 1 to the right, with a dashed line at its halfway point. Later, price often dips back into the box; if it holds and closes back out, the gap was respected. If a candle CLOSES right through the far side, the gap has failed.',
  },
  'order-block': {
    title: 'Bullish order block',
    bars: [[100, 103, 99.5, 102.5], [102.5, 105, 102, 104], [104, 104.2, 101, 101.5], [101.5, 102, 100, 100.5], [100.5, 101, 98.8, 99.2], [99.2, 103, 99.1, 102.8], [102.8, 109, 102.6, 108.5], [108.5, 109.5, 106, 107], [107, 107.5, 100.5, 103], [103, 110, 102.5, 109.5]],
    marks: [
      { type: 'line', from: 1, to: 6, price: 105, dashed: true, label: 'swing high' },
      { type: 'box', from: 4, top: 101, bottom: 98.8, color: BLUE, label: 'OB' },
      { type: 'label', at: 6, price: 109, text: 'closes above = break' }, { type: 'label', at: 8, price: 100.5, text: 'returns to the block', below: true },
    ],
    looks: 'Price makes a swing high, drifts down, then prints one last down candle. Straight after it, price turns and drives up hard, with at least one big-bodied candle, and CLOSES above the earlier swing high (a break of structure). That last down candle before the drive is the order block: box it from its high to its low and extend the box to the right, with a dashed line at its halfway point. Later, price often comes back down into the box; that return is the area of interest. If a candle closes below the bottom of the box, the block has failed. Mirror all of this for a bearish block (last up candle before a drive down through a swing low).',
  },
  'liquidity-sweep': {
    title: 'Liquidity sweep of equal lows',
    bars: [[103, 104, 100, 101], [101, 103.5, 100.8, 103], [103, 104, 100.1, 100.8], [100.8, 102, 100.3, 101.5], [101.5, 102, 98, 100.9], [100.9, 104, 100.7, 103.8], [103.8, 106, 103.5, 105.5]],
    marks: [
      { type: 'line', price: 100, dashed: true, label: 'equal lows (stops rest below)' },
      { type: 'label', at: 4, price: 98, text: 'wick through, close back above', below: true },
    ],
    looks: 'Two or more lows sit at almost the same price, so stop orders collect just below them. One candle spikes below that level with a long wick, but CLOSES back above it. The next candles move away upward. The picture is a long lower wick poking through a flat line of earlier lows. If instead a candle closes below the level and the next ones stay below, it was a real breakdown, not a sweep. Mirror for equal highs.',
  },
  'market-structure': {
    title: 'Uptrend, then a break of structure',
    bars: [[100, 104, 99, 103], [103, 106, 102, 105.5], [105.5, 106, 102.5, 103], [103, 108, 102.8, 107.5], [107.5, 109, 107, 108.5], [108.5, 108.8, 105, 105.5], [105.5, 106, 104.5, 105], [105, 107, 104.8, 106.5], [106.5, 106.8, 102, 102.5]],
    marks: [
      { type: 'label', at: 1, price: 106, text: 'high' }, { type: 'label', at: 2, price: 102.5, text: 'higher low', below: true },
      { type: 'label', at: 4, price: 109, text: 'higher high' }, { type: 'line', from: 6, price: 104.5, dashed: true, label: 'last higher low' },
      { type: 'label', at: 7, price: 107, text: 'lower high' }, { type: 'label', at: 8, price: 102, text: 'close below = break', below: true },
    ],
    looks: 'An uptrend is a staircase: each swing high is above the last and each swing low is above the last. The trend is intact while the most recent higher low holds. The warning sign is a high that fails to beat the previous high. The break is a candle that CLOSES below the most recent higher low; from then the staircase is no longer rising. A wick below that low without a close below it does not count. Mirror for a downtrend.',
  },
  'support-resistance': {
    title: 'Support zone',
    bars: [[104, 105, 100.5, 101.5], [101.5, 104, 101, 103.5], [103.5, 104.5, 103, 104], [104, 104.2, 100.2, 101], [101, 103.8, 100.6, 103.5], [103.5, 105, 103, 104.5], [104.5, 104.8, 100.4, 101.2], [101.2, 104, 100.9, 103.8]],
    marks: [{ type: 'box', from: 0, top: 101, bottom: 100, color: WHITE, label: 'support zone: 3 touches' }],
    looks: 'Price falls to roughly the same area several times and turns back up each time. The turns do not land on one exact price, so it is drawn as a band (a zone), not a single line. More separate touches and cleaner turns make it stronger. It is broken when a candle closes clearly beyond the far side of the band; old support then often acts as resistance.',
  },
  'breakout-retest': {
    title: 'Breakout and retest',
    bars: [[102, 105, 101.5, 104], [104, 105.1, 103, 103.5], [103.5, 105, 103, 104.5], [104.5, 108, 104.3, 107.5], [107.5, 108.5, 106.5, 107], [107, 107.2, 104.9, 105.6], [105.6, 109, 105.4, 108.7], [108.7, 110.5, 108.3, 110]],
    marks: [
      { type: 'line', price: 105, dashed: true, label: 'old resistance, now support' },
      { type: 'label', at: 3, price: 108, text: 'breakout' }, { type: 'label', at: 5, price: 104.9, text: 'retest holds', below: true },
    ],
    looks: 'Price is turned back from the same level two or three times. Then one candle CLOSES clearly beyond it (the breakout). Price drifts back to the level from the other side, touches it, and closes back away from it (the retest). The level has swapped roles. If price closes back through the level instead, it was a false breakout.',
  },
  'trend-pullback': {
    title: 'Pullback in an uptrend',
    bars: [[100, 102, 99.5, 101.8], [101.8, 104, 101.5, 103.7], [103.7, 106, 103.5, 105.6], [105.6, 106, 103.8, 104.2], [104.2, 104.6, 102.9, 103.4], [103.4, 105.5, 103.2, 105.3], [105.3, 107.8, 105, 107.5], [107.5, 109.5, 107.2, 109.2]],
    marks: [
      { type: 'path', points: [[0, 99.6], [2, 101.6], [4, 103], [5, 103.6], [7, 105.6]], color: PINK, label: '20 EMA' },
      { type: 'label', at: 4, price: 102.9, text: 'pullback to the average', below: true },
    ],
    looks: 'Price is stepping up with the moving average rising beneath it. It then gives back part of the move over a few smaller candles, coming down to the rising average or the last broken level, without closing below the last higher low. A candle then closes back up in the direction of the trend. A pullback is smaller and slower than the move before it; if it is as big and fast as the advance, it is not a pullback.',
  },
  'range-trading': {
    title: 'A range',
    bars: [[101, 103, 100.2, 102.8], [102.8, 105.8, 102.5, 105.5], [105.5, 106, 103, 103.4], [103.4, 104, 100.3, 100.8], [100.8, 103.5, 100.5, 103.2], [103.2, 105.9, 103, 105.4], [105.4, 105.7, 102, 102.4], [102.4, 103, 100.4, 101]],
    marks: [
      { type: 'line', price: 106, label: 'range top' }, { type: 'line', price: 100.2, label: 'range bottom' }, { type: 'line', price: 103.1, dashed: true, label: 'middle' },
    ],
    looks: 'Price bounces between a flat ceiling and a flat floor, turning at each at least twice, with no higher highs or lower lows. The middle of the range is where direction is least clear. The range ends when a candle closes clearly outside it.',
  },
  'premium-discount': {
    title: 'Premium and discount',
    bars: [[100.5, 102, 100, 101.8], [101.8, 105, 101.5, 104.6], [104.6, 108, 104.2, 107.7], [107.7, 110, 107.3, 109.2], [109.2, 109.5, 106.5, 107], [107, 107.3, 104, 104.5], [104.5, 105, 103, 103.6]],
    marks: [
      { type: 'box', from: 0, top: 110, bottom: 105, color: RED, label: 'premium (upper half)' }, { type: 'box', from: 0, top: 105, bottom: 100, color: GREEN, label: 'discount (lower half)' },
      { type: 'line', price: 105, dashed: true, label: '50%' },
    ],
    looks: 'Take the most recent clear swing, from its low to its high, and split it in half. The upper half is "premium" and the lower half is "discount". In an up-move, the idea is that pullbacks into the lower half are better value than chasing in the upper half. It needs a clear swing to measure; in a messy range it means little.',
  },
  'opening-range': {
    title: 'First-hour range and a break',
    bars: [[100, 102, 99.5, 101.5], [101.5, 102.3, 100.4, 100.9], [100.9, 102.1, 100.2, 101.8], [101.8, 102.2, 101, 101.4], [101.4, 104.5, 101.3, 104.2], [104.2, 105.5, 103.6, 105.2], [105.2, 106.8, 104.9, 106.5]],
    marks: [
      { type: 'box', from: 0, to: 2, top: 102.3, bottom: 99.5, color: ORANGE, label: 'first hour' },
      { type: 'line', from: 2, price: 102.3, dashed: true }, { type: 'line', from: 2, price: 99.5, dashed: true }, { type: 'label', at: 4, price: 104.5, text: 'closes outside the range' },
    ],
    looks: 'Mark the highest and lowest price of the first hour after the cash session opens and extend both lines across the day. For a while price stays inside. A candle that CLOSES outside one of the lines is the break; a wick outside that closes back inside is not. After a break, the broken line often gets tested from the other side.',
  },
  patterns: {
    title: 'Double top',
    bars: [[100, 103, 99.5, 102.8], [102.8, 106, 102.5, 105.5], [105.5, 106.2, 103.5, 104], [104, 104.5, 102, 102.5], [102.5, 105.8, 102.3, 105.4], [105.4, 106.1, 103.8, 104.2], [104.2, 104.5, 101, 101.3], [101.3, 102, 99, 99.5]],
    marks: [
      { type: 'line', from: 1, to: 6, price: 106.15, dashed: true, label: 'two tops' }, { type: 'line', from: 3, price: 102, label: 'neckline' },
      { type: 'label', at: 6, price: 101, text: 'close below = confirmed', below: true },
    ],
    looks: 'Price rises to a high, pulls back, rises again to about the same high and fails there. The low between the two highs is the neckline. The pattern is only confirmed when a candle CLOSES below the neckline; before that it is just two highs. A double bottom is the mirror image.',
  },
};
