// Your own trade journal: one entry per trade or idea, with a note, a tag and a picture of the chart.
export type JournalSide = 'long' | 'short' | 'none';
export type JournalResult = 'idea' | 'open' | 'win' | 'loss' | 'even';
export interface JournalEntry {
  id: string; time: number; symbol: string; tf: string; side: JournalSide; result: JournalResult;
  /** the result in multiples of what was risked (2 = made twice the risk, -1 = lost the risk); optional */
  r: number | null;
  /** your own name for the set-up, e.g. "trend line retest" */
  setup: string; note: string;
  /** true when a chart picture is stored for this entry */
  shot: boolean;
  /** only on the try-it site, where there is no server to hold the picture */
  image?: string;
}
export interface JournalBucket { name: string; trades: number; wins: number; losses: number; winPct: number | null; avgR: number | null; totalR: number | null }
export interface JournalStats { entries: number; overall: JournalBucket; bySetup: JournalBucket[]; bySymbol: JournalBucket[] }
export const JOURNAL_MAX = 500;

const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max);
/** Tidies whatever the screen sent into a safe entry. Throws on nonsense. */
export function cleanEntry(raw: any, now: number): JournalEntry {
  if (!raw || typeof raw !== 'object') throw new Error('Not a journal entry');
  const id = /^[a-z0-9-]{6,40}$/i.test(String(raw.id)) ? String(raw.id) : '';
  if (!id) throw new Error('The entry has no id');
  const symbol = text(raw.symbol, 40);
  if (!symbol) throw new Error('Pick a market for the entry');
  const side: JournalSide = raw.side === 'long' || raw.side === 'short' ? raw.side : 'none';
  const result: JournalResult = ['idea', 'open', 'win', 'loss', 'even'].includes(raw.result) ? raw.result : 'idea';
  const r = raw.r === null || raw.r === undefined || raw.r === '' || !Number.isFinite(Number(raw.r)) ? null : Math.max(-100, Math.min(100, +Number(raw.r).toFixed(2)));
  const time = Number.isFinite(Number(raw.time)) && Number(raw.time) > 0 ? Math.floor(Number(raw.time)) : Math.floor(now);
  return { id, time, symbol, tf: text(raw.tf, 4), side, result, r, setup: text(raw.setup, 60), note: text(raw.note, 2000), shot: !!raw.shot };
}

function bucket(name: string, list: JournalEntry[]): JournalBucket {
  const done = list.filter((e) => e.result === 'win' || e.result === 'loss' || e.result === 'even'), wins = done.filter((e) => e.result === 'win').length, losses = done.filter((e) => e.result === 'loss').length;
  const rs = done.map((e) => e.r).filter((v): v is number => v !== null), total = rs.reduce((a, b) => a + b, 0);
  return { name, trades: done.length, wins, losses, winPct: wins + losses ? Math.round((100 * wins) / (wins + losses)) : null, avgR: rs.length ? +(total / rs.length).toFixed(2) : null, totalR: rs.length ? +total.toFixed(2) : null };
}
/** Win rate and average result, overall and by set-up and market. Ideas and open trades are not counted. */
export function journalStats(entries: JournalEntry[]): JournalStats {
  const group = (key: (e: JournalEntry) => string) => {
    const m = new Map<string, JournalEntry[]>();
    for (const e of entries) { const k = key(e) || '(no tag)'; m.set(k, [...(m.get(k) || []), e]); }
    return [...m].map(([k, v]) => bucket(k, v)).filter((b) => b.trades > 0).sort((a, b) => b.trades - a.trades);
  };
  return { entries: entries.length, overall: bucket('All finished trades', entries), bySetup: group((e) => e.setup.toLowerCase()), bySymbol: group((e) => e.symbol) };
}
