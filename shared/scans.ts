// Scheduled scans: a screener set-up that runs by itself and sends the matches to your phone.
// Whole-market lists: every ASX share and every US share, scanned in the background.
import type { Tf } from './types';
import { SCREEN_RULES } from './screener';
import { SECTIONS } from './markets';
import { isShareList } from './sharelists';

export const BIG_LISTS: { id: string; name: string; about: string }[] = [
  { id: 'shares-asx-all', name: 'Every ASX share', about: 'Every company on the Australian share market that trades enough to matter.' },
  { id: 'shares-us-all', name: 'Every US share', about: 'Every company on the US share markets that trades enough to matter.' },
];
export const isBigList = (u: string): boolean => BIG_LISTS.some((l) => l.id === u);
export const knownUniverse = (u: string): boolean => u === 'favourites' || u === 'all' || (SECTIONS as readonly string[]).includes(u) || isShareList(u) || isBigList(u);

export interface SavedScan {
  id: string; name: string; universe: string; tf: Tf; rules: string[]; match: 'all' | 'any';
  /** daily = Monday to Friday, weekly = Saturday, at `time` (HH:MM in the display timezone) */
  when: 'daily' | 'weekly'; time: string; on: boolean;
  lastRun?: number; lastDay?: string; lastHits?: string[]; lastNew?: string[]; lastNote?: string;
}
export const SCANS_MAX = 12;
const TFS = ['15m', '1h', '4h', 'D', 'W'];
/** Checks a scan sent from the screen. Throws a plain-English reason if it cannot be used. */
export function cleanScan(raw: unknown, id: string): SavedScan {
  const r = (raw || {}) as any;
  const name = String(r.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 50);
  if (!name) throw new Error('Give the scan a name');
  if (!knownUniverse(String(r.universe))) throw new Error('That list of markets is not known');
  if (!TFS.includes(r.tf)) throw new Error('Pick a timeframe');
  if ((isShareList(r.universe) || isBigList(r.universe)) && r.tf !== 'D' && r.tf !== 'W') throw new Error('Share lists only have daily and weekly candles');
  const rules = (Array.isArray(r.rules) ? r.rules : []).map(String).filter((x: string) => SCREEN_RULES.some((q) => q.id === x)).slice(0, 8);
  if (!rules.length) throw new Error('Choose at least one rule, or the scan would match every market');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.time))) throw new Error('The time must look like 17:30');
  return { id, name, universe: r.universe, tf: r.tf, rules, match: r.match === 'any' ? 'any' : 'all', when: r.when === 'weekly' ? 'weekly' : 'daily', time: r.time, on: r.on !== false };
}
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
