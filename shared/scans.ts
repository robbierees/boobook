// Scheduled scans: a screener set-up that runs by itself and sends the matches to your phone.
// Whole-market lists: every ASX share and every US share, scanned in the background.
import type { Tf } from './types';
import { SCREEN_RULES, cleanRanges, inRanges, screenFilter, type Ranges, type ScreenRow } from './screener';
import { SECTIONS, isExchangeList } from './markets';
import { isShareList } from './sharelists';

export const BIG_LISTS: { id: string; name: string; about: string }[] = [
  { id: 'shares-asx-all', name: 'Every ASX share and ETF', about: 'Every company and ETF on the Australian share market that trades enough to matter.' },
  { id: 'shares-us-all', name: 'Every US share', about: 'Every company on the US share markets that trades enough to matter.' },
];
export const isBigList = (u: string): boolean => BIG_LISTS.some((l) => l.id === u);
export const knownUniverse = (u: string): boolean => u === 'favourites' || u === 'all' || (SECTIONS as readonly string[]).includes(u) || isShareList(u) || isBigList(u) || isExchangeList(u);

export interface SavedScan {
  id: string; name: string; universe: string; tf: Tf; rules: string[]; match: 'all' | 'any';
  /** daily = Monday to Friday, weekly = Saturday, at `time` (HH:MM in the display timezone) */
  when: 'daily' | 'weekly'; time: string; on: boolean;
  /** whole-market lists only: one industry, a minimum turnover, the largest N */
  sector?: string; minTurnover?: number; top?: number;
  /** ranges on numbers: price, gains, size and so on */ f?: Ranges;
  lastRun?: number; lastDay?: string; lastHits?: string[]; lastNew?: string[]; lastNote?: string;
}
export const SCANS_MAX = 12;
const TFS = ['15m', '30m', '1h', '2h', '4h', 'D', 'W', 'M'];
/** Checks a scan sent from the screen. Throws a plain-English reason if it cannot be used. */
export function cleanScan(raw: unknown, id: string): SavedScan {
  const r = (raw || {}) as any;
  const name = String(r.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 50);
  if (!name) throw new Error('Give the scan a name');
  if (!knownUniverse(String(r.universe))) throw new Error('That list of markets is not known');
  if (!TFS.includes(r.tf)) throw new Error('Pick a timeframe');
  if ((isShareList(r.universe) || isBigList(r.universe)) && r.tf !== 'D' && r.tf !== 'W') throw new Error('Share lists only have daily and weekly candles');
  const rules = (Array.isArray(r.rules) ? r.rules : []).map(String).filter((x: string) => SCREEN_RULES.some((q) => q.id === x)).slice(0, 8);
  const f = cleanRanges(r.f);
  if (!rules.length && !Object.keys(f).length) throw new Error('Choose at least one filter or rule, or the scan would match every market');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.time))) throw new Error('The time must look like 17:30');
  const big = isBigList(r.universe), sector = big ? String(r.sector || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60) : '', minTurnover = big ? Math.max(0, Number(r.minTurnover) || 0) : 0, top = big ? Math.max(0, Math.min(2000, Math.floor(Number(r.top) || 0))) : 0;
  return { id, name, universe: r.universe, tf: r.tf, rules, match: r.match === 'any' ? 'any' : 'all', when: r.when === 'weekly' ? 'weekly' : 'daily', time: r.time, on: r.on !== false, ...(sector ? { sector } : {}), ...(minTurnover ? { minTurnover } : {}), ...(top ? { top } : {}), ...(Object.keys(f).length ? { f } : {}) };
}
/** A screen: a list of markets, filters and rules, with a name. Kept with the workspace, and the one the AI Watcher works from is kept in Settings. */
export interface Screen { id: string; name: string; universe: string; tf: Tf; rules: string[]; match: 'all' | 'any'; limit?: number; sector?: string; minTurnover?: number; top?: number; f?: Ranges }
export const SCREENS_MAX = 30;
/** The rows a screen matches. */
export const applyScreen = (rows: ScreenRow[], s: Pick<Screen, 'rules' | 'match' | 'sector' | 'minTurnover' | 'top' | 'f'>): ScreenRow[] => screenFilter(narrow(rows, s), s.rules, s.match);
/** Is it time? `d` is the clock in the display timezone. A scan runs once on its day, in the minute it is set for or up to 10 minutes late. */
export function scanDue(s: SavedScan, d: { weekday: string; h: number; min: number; day: string }): boolean {
  if (!s.on || s.lastDay === d.day) return false;
  if (s.when === 'weekly' ? d.weekday !== 'Sat' : d.weekday === 'Sat' || d.weekday === 'Sun') return false;
  const [h, m] = s.time.split(':').map(Number), late = d.h * 60 + d.min - (h * 60 + m);
  return late >= 0 && late <= 10;
}
/** The phone message for a finished scan, or null when there is nothing new to say. */
export function scanMessage(s: SavedScan, hits: string[], fresh: string[]): { title: string; body: string } | null {
  if (!fresh.length) return null;
  const rest = hits.filter((h) => !fresh.includes(h)), show = (l: string[]) => l.slice(0, 12).join(', ') + (l.length > 12 ? ` and ${l.length - 12} more` : '');
  return { title: `${s.name}: ${fresh.length} new match${fresh.length > 1 ? 'es' : ''}`, body: `New: ${show(fresh)}.${rest.length ? ` Still matching: ${show(rest)}.` : ''} ${s.tf} candles. Information only, not advice.`.slice(0, 600) };
}

// ---- narrowing a whole-market scan by industry and size
export interface Narrow { sector?: string; minTurnover?: number; top?: number; f?: Ranges }
export const TURNOVER_STEPS: [number, string][] = [[0, 'Any'], [1e6, '$1m a day or more'], [5e6, '$5m a day or more'], [20e6, '$20m a day or more'], [100e6, '$100m a day or more']];
export const TOP_STEPS: [number, string][] = [[0, 'Any size'], [50, 'Largest 50'], [100, 'Largest 100'], [200, 'Largest 200'], [300, 'Largest 300'], [500, 'Largest 500']];
/** The industry groups present in a result, most common first. */
export function sectorsIn(rows: ScreenRow[]): string[] {
  const n = new Map<string, number>();
  for (const r of rows) if (r.sector) n.set(r.sector, (n.get(r.sector) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
}
/** Keeps the rows in one industry, above a turnover, and among the largest N by company value (by turnover where the value is unknown). */
export function narrow(rows: ScreenRow[], f: Narrow): ScreenRow[] {
  let out = rows;
  const sector = (f.sector || '').trim().toLowerCase();
  if (sector) out = out.filter((r) => (r.sector || '').toLowerCase().includes(sector));
  if (f.minTurnover) out = out.filter((r) => (r.turnover ?? 0) >= f.minTurnover!);
  if (f.top) { const size = (r: ScreenRow) => r.cap ?? 0, known = rows.some((r) => r.cap); const big = new Set([...rows].sort((a, b) => (known ? size(b) - size(a) : (b.turnover ?? 0) - (a.turnover ?? 0))).slice(0, f.top).map((r) => r.symbol)); out = out.filter((r) => big.has(r.symbol)); }
  return inRanges(out, f.f);
}

// ---- how past runs of a scheduled scan went afterwards
export interface ScanRun { id: string; at: number; day: string; tf: Tf; universe: string; hits: [symbol: string, close: number][] }
export const RUNS_KEPT = 400, HITS_KEPT = 60;
export interface RunResult { at: number; matches: number; measured: number; avgPct: number | null; winnersPct: number | null; best?: { symbol: string; pct: number }; worst?: { symbol: string; pct: number }; rows: { symbol: string; then: number; now: number | null; pct: number | null }[] }
/** Each past run against the latest closes: the average change of its matches since, and how many are higher. */
export function runResults(runs: ScanRun[], latest: Record<string, number>): RunResult[] {
  return [...runs].sort((a, b) => b.at - a.at).map((r) => {
    const rows = r.hits.map(([symbol, then]) => { const now = latest[symbol] ?? null; return { symbol, then, now, pct: now !== null && then > 0 ? Number((((now - then) / then) * 100).toFixed(2)) : null }; });
    const m = rows.filter((x) => x.pct !== null).sort((a, b) => b.pct! - a.pct!);
    return { at: r.at, matches: r.hits.length, measured: m.length, avgPct: m.length ? Number((m.reduce((a, x) => a + x.pct!, 0) / m.length).toFixed(2)) : null, winnersPct: m.length ? Math.round((m.filter((x) => x.pct! > 0).length / m.length) * 100) : null,
      best: m[0] && { symbol: m[0].symbol, pct: m[0].pct! }, worst: m.length ? { symbol: m[m.length - 1].symbol, pct: m[m.length - 1].pct! } : undefined, rows };
  });
}
