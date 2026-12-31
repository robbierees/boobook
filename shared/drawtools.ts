// Every drawing tool, in one list: the toolbar, the "All tools" window, the clicks each one needs and what they are for
// all come from here. To add a tool, add a line here and its shape in shared/shapes.ts.
import type { DrawingType } from './types';

export interface DrawTool {
  id: DrawingType; name: string; group: string; tip: string;
  /** Clicks it takes. 0 = as many as you like, then Finish. -1 = drawn freehand by dragging. */ n: number;
  /** What each click is for, when it is not plain. */ steps?: string[];
  /** Asks for words when it is placed. */ words?: string;
  /** Level lines that can be changed. */ levels?: number[];
  /** Goes exactly where you click, without the magnet. */ free?: true;
}
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1], FAR = [1.618, 2.618, 3.618, 4.236], GRID = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
const wave = (s: string) => ['the start', ...s.split(' ').map((x) => `wave ${x}`)];
const T = (group: string, rows: Omit<DrawTool, 'group'>[]): DrawTool[] => rows.map((r) => ({ group, ...r }));

export const DRAW_TOOLS: DrawTool[] = [
  ...T('Lines', [
    { id: 'trend', name: 'Trend line', n: 2, tip: 'A straight line between two points' },
    { id: 'ray', name: 'Ray', n: 2, tip: 'Starts at the first point and carries on past the second' },
    { id: 'extended', name: 'Extended line', n: 2, tip: 'Carries on in both directions' },
    { id: 'info', name: 'Info line', n: 2, tip: 'A trend line with the price change, candles, time and angle written on it' },
    { id: 'angle', name: 'Trend angle', n: 2, tip: 'A trend line showing its angle on the screen in degrees' },
    { id: 'hline', name: 'Horizontal line', n: 1, tip: 'One price, right across the chart' },
    { id: 'hray', name: 'Horizontal ray', n: 1, tip: 'One price, from where you click onwards' },
    { id: 'vline', name: 'Vertical line', n: 1, tip: 'One moment in time' },
    { id: 'cross', name: 'Cross line', n: 1, tip: 'A horizontal and a vertical line through one point' },
  ]),
  ...T('Channels', [
    { id: 'channel', name: 'Parallel channel', n: 3, steps: ['the start of the line', 'the end of the line', 'how wide it is'], tip: 'Two parallel lines' },
    { id: 'regress', name: 'Regression trend', n: 2, free: true, steps: ['the first candle', 'the last candle'], tip: 'The line of best fit through the closes, with a band two standard deviations each side. R shows how well it fits: 1 is a perfect line' },
    { id: 'flat', name: 'Flat top or bottom', n: 3, steps: ['the start of the sloping side', 'its end', 'the flat side'], tip: 'One sloping side and one flat side' },
    { id: 'disjoint', name: 'Disjoint channel', n: 3, steps: ['the start of the first side', 'its end', 'the end of the other side'], tip: 'Two sides that mirror each other, coming together or moving apart' },
  ]),
  ...T('Pitchforks', [
    { id: 'pitch', name: 'Pitchfork', n: 3, levels: [0.5, 1], steps: ['the start', 'the first swing', 'the second swing'], tip: 'Andrews pitchfork: a middle line from the start through halfway between two swings, with parallels' },
    { id: 'schiff', name: 'Schiff pitchfork', n: 3, levels: [0.5, 1], steps: ['the start', 'the first swing', 'the second swing'], tip: 'Starts halfway between the first two prices, so it is less steep' },
    { id: 'mschiff', name: 'Modified Schiff pitchfork', n: 3, levels: [0.5, 1], steps: ['the start', 'the first swing', 'the second swing'], tip: 'Starts at the middle of the first leg, in both price and time' },
    { id: 'inpitch', name: 'Inside pitchfork', n: 3, levels: [0.5, 1], steps: ['the start', 'the first swing', 'the second swing'], tip: 'Follows the line from the middle of the first leg to the second swing' },
  ]),
  ...T('Fibonacci', [
    { id: 'fib', name: 'Fib retracement', n: 2, levels: FIB, steps: ['the start of the move', 'the end of the move'], tip: 'How far price has come back' },
    { id: 'fibext', name: 'Trend-based extension', n: 3, levels: [...FIB, ...FAR], steps: ['the start of the move', 'the end of the move', 'where it came back to'], tip: 'Where the next move could reach, measured from the last one' },
    { id: 'fibchan', name: 'Fib channel', n: 3, levels: [...FIB, ...FAR], steps: ['the start of the line', 'the end of the line', 'the other side'], tip: 'Fib levels on a slope' },
    { id: 'fibtime', name: 'Fib time zones', n: 2, levels: [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89], tip: 'Vertical lines at Fibonacci numbers of the first gap' },
    { id: 'fibtimeext', name: 'Trend-based fib time', n: 3, levels: [0, 0.382, 0.618, 1, 1.382, 1.618, 2, 2.382, 2.618, 3], steps: ['the start of the move', 'the end of the move', 'where to count from'], tip: 'How long the next move could take, measured from the last one' },
    { id: 'fibfan', name: 'Fib speed fan', n: 2, levels: GRID, tip: 'Lines fanning out through fib steps of price and time' },
    { id: 'fibarc', name: 'Fib speed arcs', n: 2, levels: [...FIB.slice(1), ...FAR, 4.618], tip: 'Half circles at fib steps of the distance between two points' },
    { id: 'fibcircle', name: 'Fib circles', n: 2, levels: [...FIB.slice(1), ...FAR, 4.618], tip: 'Rings around the middle of a move' },
    { id: 'fibspiral', name: 'Fib spiral', n: 2, tip: 'A golden spiral: it grows 1.618 times each quarter turn' },
    { id: 'fibwedge', name: 'Fib wedge', n: 3, levels: FIB.slice(1), steps: ['the point', 'the first side', 'the second side'], tip: 'Arcs between two sides' },
    { id: 'pitchfan', name: 'Pitchfan', n: 3, levels: [0.5, 1], steps: ['the start', 'the first swing', 'the second swing'], tip: 'Pitchfork lines that all start from one point' },
  ]),
  ...T('Gann', [
    { id: 'gannbox', name: 'Gann box', n: 2, levels: GRID, tip: 'A box split at the same steps of price and time' },
    { id: 'gannsq', name: 'Gann square', n: 2, tip: 'A square in fifths, with its fan and arcs. The second click sets its width' },
    { id: 'gannfix', name: 'Gann square, fixed', n: 2, tip: 'The two clicks set the size of one fifth, and the square is five of them' },
    { id: 'gannfan', name: 'Gann fan', n: 2, steps: ['the start', 'a point on the 1 by 1 line'], tip: 'Nine lines from one point: the 1 by 1 and lines twice, three, four and eight times as steep or as flat' },
  ]),
  ...T('Patterns', [
    { id: 'xabcd', name: 'XABCD', n: 5, steps: ['X', 'A', 'B', 'C', 'D'], tip: 'Harmonic pattern with its ratios worked out' },
    { id: 'cypher', name: 'Cypher', n: 5, steps: ['X', 'A', 'B', 'C', 'D'], tip: 'Cypher pattern with its ratios worked out' },
    { id: 'abcd', name: 'ABCD', n: 4, steps: ['A', 'B', 'C', 'D'], tip: 'Two legs and the ratios between them' },
    { id: 'hs', name: 'Head and shoulders', n: 7, steps: ['the start', 'the left shoulder', 'the first neckline point', 'the head', 'the second neckline point', 'the right shoulder', 'the end'], tip: 'Works upside down too' },
    { id: 'tripat', name: 'Triangle pattern', n: 4, steps: ['A', 'B', 'C', 'D'], tip: 'Two sides carried on to where they meet' },
    { id: 'drives', name: 'Three drives', n: 7, steps: ['the start', 'drive 1', 'the first pull back', 'drive 2', 'the second pull back', 'drive 3', 'the end'], tip: 'Three pushes, with how each compares to the pull back before it' },
  ]),
  ...T('Elliott waves', [
    { id: 'ell5', name: 'Impulse 1 2 3 4 5', n: 6, steps: wave('1 2 3 4 5'), tip: 'Five waves with the trend' },
    { id: 'ellabc', name: 'Correction A B C', n: 4, steps: wave('A B C'), tip: 'Three waves against the trend' },
    { id: 'elltri', name: 'Triangle A B C D E', n: 6, steps: wave('A B C D E'), tip: 'Five overlapping waves' },
    { id: 'ellwxy', name: 'Double W X Y', n: 4, steps: wave('W X Y'), tip: 'Two corrections joined together' },
    { id: 'ellwxyxz', name: 'Triple W X Y X Z', n: 6, steps: wave('W X Y X Z'), tip: 'Three corrections joined together' },
  ]),
  ...T('Cycles', [
    { id: 'cyclic', name: 'Cyclic lines', n: 2, tip: 'Vertical lines repeating at the same gap' },
    { id: 'cycles', name: 'Time cycles', n: 2, tip: 'Half circles repeating at the same gap' },
    { id: 'sine', name: 'Sine line', n: 2, steps: ['a low (or high)', 'the next high (or low)'], tip: 'A smooth wave through a low and the next high' },
  ]),
  ...T('Plan and forecast', [
    { id: 'long', name: 'Plan a buy', n: 1, tip: 'Click where you would enter. The stop and target open out and can be dragged' },
    { id: 'short', name: 'Plan a sell', n: 1, tip: 'Click where you would enter. The stop and target open out and can be dragged' },
    { id: 'forecast', name: 'Price forecast', n: 2, steps: ['where price is', 'where you think it goes'], tip: 'Your call: it says later whether price got there in time' },
    { id: 'barspat', name: 'Bars pattern', n: 3, steps: ['the first candle to copy', 'the last candle to copy', 'where to put the copy'], tip: 'Copies a stretch of candles somewhere else, to compare' },
    { id: 'ghost', name: 'Ghost feed', n: 0, tip: 'Made-up candles along the path you click, to picture what could happen' },
    { id: 'sector', name: 'Sector', n: 3, steps: ['the point', 'the first side', 'the second side'], tip: 'A slice between two directions' },
  ]),
  ...T('Volume and measuring', [
    { id: 'avwap', name: 'Anchored VWAP', n: 1, free: true, tip: 'The average price paid since the candle you click, weighted by volume' },
    { id: 'rangevp', name: 'Fixed range volume profile', n: 2, free: true, steps: ['the first candle', 'the last candle'], tip: 'Where the volume was between two candles. Brighter rows hold 70% of it' },
    { id: 'anchvp', name: 'Anchored volume profile', n: 1, free: true, tip: 'Where the volume has been since the candle you click' },
    { id: 'measure', name: 'Ruler', n: 2, tip: 'Price change, per cent, candles and time between two points' },
    { id: 'pricerange', name: 'Price range', n: 2, tip: 'The change and per cent between two prices' },
    { id: 'daterange', name: 'Date range', n: 2, tip: 'Candles, time and volume between two moments' },
  ]),
  ...T('Shapes', [
    { id: 'rect', name: 'Box', n: 2, tip: 'Two opposite corners' },
    { id: 'rotrect', name: 'Turned box', n: 3, steps: ['the start of its middle line', 'the end of its middle line', 'how wide it is'], tip: 'A box at an angle' },
    { id: 'circle', name: 'Circle', n: 2, steps: ['the middle', 'the edge'], tip: 'A circle around a point' },
    { id: 'ellipse', name: 'Ellipse', n: 3, steps: ['one end', 'the other end', 'how wide it is'], tip: 'An oval at any angle' },
    { id: 'tri', name: 'Triangle', n: 3, tip: 'Three corners' },
    { id: 'path', name: 'Path', n: 0, tip: 'Joined lines ending in an arrow' },
    { id: 'poly', name: 'Polyline', n: 0, tip: 'Joined lines. Click the first point again to close the shape' },
    { id: 'arc', name: 'Arc', n: 3, steps: ['one end', 'the other end', 'how high it is'], tip: 'A bow between two points' },
    { id: 'curve', name: 'Curve', n: 3, steps: ['the start', 'the end', 'where it bends'], tip: 'One bend' },
    { id: 'dcurve', name: 'Double curve', n: 4, steps: ['the start', 'the end', 'the first bend', 'the second bend'], tip: 'Two bends' },
    { id: 'brush', name: 'Brush', n: -1, free: true, tip: 'Hold and draw freehand' },
    { id: 'marker', name: 'Highlighter', n: -1, free: true, tip: 'A wide see-through brush' },
  ]),
  ...T('Arrows', [
    { id: 'arrow', name: 'Arrow', n: 2, tip: 'Points from the first click to the second' },
    { id: 'bigarrow', name: 'Block arrow', n: 2, tip: 'A solid arrow' },
    { id: 'arrowup', name: 'Arrow up', n: 1, tip: 'Under a candle, pointing up' },
    { id: 'arrowdown', name: 'Arrow down', n: 1, tip: 'Above a candle, pointing down' },
  ]),
  ...T('Words and marks', [
    { id: 'text', name: 'Text', n: 1, free: true, words: 'Text to show on the chart', tip: 'Words on the chart' },
    { id: 'note', name: 'Note', n: 1, words: 'Your note', tip: 'Words in a box with a dot on the price' },
    { id: 'pricenote', name: 'Price note', n: 2, steps: ['the price', 'where the label goes'], tip: 'A label that always says the price it points at' },
    { id: 'pricelabel', name: 'Price label', n: 1, tip: 'The price, in a tag' },
    { id: 'callout', name: 'Callout', n: 2, words: 'What the callout says', steps: ['what it points at', 'where the words go'], tip: 'Words with a pointer' },
    { id: 'comment', name: 'Comment', n: 1, words: 'Your comment', tip: 'A speech bubble' },
    { id: 'pin', name: 'Pin', n: 1, tip: 'A map pin' },
    { id: 'flag', name: 'Flag', n: 1, tip: 'A small flag' },
    { id: 'signpost', name: 'Signpost', n: 1, words: 'What the signpost says', tip: 'Words on a post standing on the candle' },
    { id: 'table', name: 'Table', n: 1, free: true, words: 'Rows of your table. Put | between columns and ; between rows', tip: 'A small table, such as your plan for the day' },
    { id: 'icon', name: 'Icon', n: 1, free: true, tip: 'A picture from the list' },
  ]),
];
export const TOOL = Object.fromEntries(DRAW_TOOLS.map((t) => [t.id, t])) as Record<DrawingType, DrawTool>;
export const DRAW_GROUPS = [...new Set(DRAW_TOOLS.map((t) => t.group))];
/** On the bar beside the chart until you pin or unpin. */
export const START_PINS: DrawingType[] = ['hline', 'trend', 'ray', 'channel', 'rect', 'fib', 'measure', 'text', 'long', 'short'];
export const ICONS = ['⭐', '🔥', '🚀', '🎯', '⚠️', '✅', '❌', '❓', '💡', '💰', '📈', '📉', '🐂', '🐻', '🦉', '🐋', '👀', '👍', '👎', '⏰', '📰', '🏦', '🔒', '🧨'];
/** Words the tools window can be searched by, besides the name. */
export const toolMatches = (t: DrawTool, q: string) => { const s = `${t.name} ${t.group} ${t.tip}`.toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => s.includes(w)); };
/** Levels as typed by a person: "0, 0.5, 1.618" or "50%". Null when none of it is a number. */
export function readLevels(text: string): number[] | null {
  const out = text.split(/[,;\s]+/).filter(Boolean).map((x) => (x.endsWith('%') ? Number(x.slice(0, -1)) / 100 : Number(x)));
  return out.length && out.length <= 30 && out.every((x) => Number.isFinite(x) && Math.abs(x) <= 1000) ? [...new Set(out)].sort((a, b) => a - b) : null;
}
/** A tool's name inside a sentence: "trend line", but XABCD and Gann keep their capitals. */
export const toolWord = (id: DrawingType) => { const n = TOOL[id].name; return /^[A-Z][a-z]/.test(n) && !/^(Gann|Schiff|Cypher)/.test(n) ? n[0].toLowerCase() + n.slice(1) : n; };
