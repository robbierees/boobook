// The whole ASX in one look: how many shares rose, which industries led, new 52-week highs and lows, and the biggest moves.
import { sydneyDay } from './beforeopen';
import { ETFS, type AsxRow } from './cheap';

/** Shares that changed hands for less than this on the day are left out of the industries and the movers: one small trade can move their price a long way. */
export const DAY_LEAST = 100_000;
export interface DayMover { symbol: string; name: string; price: number; pct: number; /** dollars traded that day */ value: number }
export interface DaySector { name: string; /** the middle share's change, % */ typical: number; up: number; down: number; n: number }
export interface AsxDay { day: string; up: number; down: number; same: number; idle: number; highs: DayMover[]; lows: DayMover[]; sectors: DaySector[]; rows: DayMover[] }
/** Listed funds that hold shares or loans, and bank hybrids: they barely move, so counting them as banks hides what the banks did. */
export const FUNDS_GROUP = 'Listed funds';
export const isHybrid = (ticker: string) => /^[A-Z0-9]{3}P[A-Z]\.AX$/.test(ticker);
const FUND = /\b(trust|fund|income|credit|debt|yield|invest(ment)?s?( company| co\.?)?( limited| ltd)?$|foundation|leaders|opportunities|equit(y|ies)|alpha|global value|microcap|small cap|growth limited)\b/i, FIRM = /\b(management|managers?|group|partners|bank|insurance|holdings|super|services|finance)\b/i;
export const groupOf = (r: AsxRow): string | undefined => (r[2] && /^(banks|financ)/i.test(r[2]) && FUND.test(r[1].replace(/\s+(limited|ltd)\.?$/i, '')) && !FIRM.test(r[1]) ? FUNDS_GROUP : r[2]);
const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mover = (r: AsxRow): DayMover => ({ symbol: `$${r[0]}`, name: r[1], price: r[4], pct: r[5], value: r[7]?.[0] ?? 0 });
/** Null until the list carries the day's own trading. Funds are left out: they only repeat what they hold. */
export function asxDay(all: AsxRow[]): AsxDay | null {
  const rows = all.filter((r) => r[2] !== ETFS && r[7] && !isHybrid(r[0])); if (!rows.length) return null;
  // the latest day that plenty of shares traded on, so one odd stamp cannot make the whole market look idle
  const count = new Map<string, number>(); for (const r of rows) if (r[7]![0] > 0) { const d = sydneyDay(r[7]![1]); count.set(d, (count.get(d) ?? 0) + 1); }
  const day = [...count].filter(([, n]) => n >= Math.min(50, rows.length / 4)).map(([d]) => d).sort().pop(); if (!day) return null;
  const on = rows.filter((r) => r[7]![0] > 0 && sydneyDay(r[7]![1]) === day), real = on.filter((r) => r[7]![0] >= DAY_LEAST), by = new Map<string, number[]>();
  for (const r of real) { const g = groupOf(r); if (g) by.set(g, [...(by.get(g) ?? []), r[5]]); }
  const edge = (side: 1 | -1) => on.filter((r) => r[7]![2] === side).map(mover).sort((a, b) => b.value - a.value);
  return {
    day, up: on.filter((r) => r[5] > 0).length, down: on.filter((r) => r[5] < 0).length, same: on.filter((r) => r[5] === 0).length, idle: rows.length - on.length, highs: edge(1), lows: edge(-1),
    sectors: [...by].map(([name, v]) => ({ name, typical: +middle(v).toFixed(2), up: v.filter((x) => x > 0).length, down: v.filter((x) => x < 0).length, n: v.length })).filter((s) => s.n >= 3).sort((a, b) => b.typical - a.typical || b.up / b.n - a.up / a.n),
    rows: real.map(mover),
  };
}
/** The biggest rises and falls, from shares at `least` dollars or more. */
export const dayMovers = (d: AsxDay, least: number, n: number): { up: DayMover[]; down: DayMover[] } => {
  const r = d.rows.filter((x) => x.price >= least).sort((a, b) => b.pct - a.pct); return { up: r.filter((x) => x.pct > 0).slice(0, n), down: r.filter((x) => x.pct < 0).reverse().slice(0, n) };
};
/** The day in a sentence. */
export function dayWords(d: Pick<AsxDay, 'up' | 'down' | 'sectors'>): string {
  d = { ...d, sectors: d.sectors.filter((s) => s.name !== FUNDS_GROUP) }; const moved = d.up + d.down; if (!moved) return 'Nothing moved.';
  const share = d.up / moved, top = d.sectors[0], low = d.sectors[d.sectors.length - 1], mood = share >= 0.6 ? 'Most shares rose.' : share <= 0.4 ? 'Most shares fell.' : 'The market was split.';
  return `${mood}${top && top.typical > 0 ? ` ${top.name} did best.` : top ? ' No industry had a good day.' : ''}${low && low !== top && low.typical < 0 ? ` ${low.name} did worst.` : ''}`;
}
type Sides = { up: DayMover[]; down: DayMover[] };
/** What the screen needs, small enough to send often. */
export interface AsxDayView { at: number; note?: string; /** the S&P/ASX 200 itself, when it could be read for the same day */ index?: { level: number; pct: number; day: string }; /** the market is open and these prices are about 20 minutes old */ open?: boolean; view?: Omit<AsxDay, 'rows' | 'highs' | 'lows'> & { highN: number; lowN: number; highs: DayMover[]; lows: DayMover[]; any: Sides; dollar: Sides } }
export function asxDayView(all: AsxRow[]): AsxDayView['view'] {
  const d = asxDay(all); if (!d) return undefined; const { rows: _, highs, lows, ...rest } = d;
  return { ...rest, highN: highs.length, lowN: lows.length, highs: highs.slice(0, 12), lows: lows.slice(0, 12), any: dayMovers(d, 0, 10), dollar: dayMovers(d, 1, 10) };
}
