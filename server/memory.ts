// The app's memory: a small database of every graded moment of the past year and how it ended, topped up once a day. When a set-up
// turns up, this says how the ones like it went, on this market and on this kind of market, against entering at random.
// Uses the database built into Node, so there is nothing to install. On a Node too old to have it, the memory stays off and all else works.
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import type { Moment } from './learn';
import { DATA, log } from './store';

type Db = import('node:sqlite').DatabaseSync;
export interface Tally { n: number; won: number; /** average result as a share of the amount risked */ avg: number; weeks: number }
export interface Recall { like: Tally; here: Tally; chance: Tally; /** better or worse than entering at random, only when the gap is bigger than luck explains */ verdict: 'better' | 'worse' | 'same' | 'few'; text: string }
const WEEK = 'CAST((at / 86400 + 3) / 7 AS INTEGER)';
/** Raise this when the pattern or grading rules change: every market's year is then worked out again, one market at a time. 2 and 3 = patterns made strict, 4 = Ichimoku cloud drawn as TradingView does, 31/12/2026. */
export const MEMORY_RULES = 4;
interface Part { w: number; n: number; won: number; r: number }

export class MemoryDb {
  private constructor(private db: Db) {}
  static async open(readOnly: boolean, file = path.join(DATA, 'memory.sqlite')): Promise<MemoryDb | null> {
    try {
      const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(file);
      db.exec('PRAGMA journal_mode = WAL'); db.exec('PRAGMA busy_timeout = 3000'); db.exec('PRAGMA synchronous = NORMAL');
      db.exec('CREATE TABLE IF NOT EXISTS past (symbol TEXT, at INTEGER, dir INTEGER, section TEXT, grade TEXT, met INTEGER, of INTEGER, kind TEXT, flow TEXT, checks TEXT, r REAL, bars INTEGER, PRIMARY KEY (symbol, at, dir)) WITHOUT ROWID');
      db.exec('CREATE INDEX IF NOT EXISTS past_like ON past (section, dir, kind, at, r)');
      db.exec('CREATE TABLE IF NOT EXISTS rules (symbol TEXT PRIMARY KEY, v INTEGER) WITHOUT ROWID');
      void readOnly; return new MemoryDb(db);
    } catch (e) { log(`memory: off (${(e as Error).message})`); return null; }
  }
  private current(symbol: string): boolean { return Number((this.db.prepare('SELECT v FROM rules WHERE symbol = ?').get(symbol) as { v: number } | undefined)?.v ?? 1) === MEMORY_RULES; }
  /** A market is done: anything left from older rules goes, and it counts as up to date. `first` = its earliest moment this time. */
  finish(symbol: string, first: number | undefined) {
    if (this.current(symbol)) return; if (first === undefined) return;
    this.db.prepare('DELETE FROM past WHERE symbol = ? AND at < ?').run(symbol, first); this.db.prepare('INSERT OR REPLACE INTO rules VALUES (?, ?)').run(symbol, MEMORY_RULES);
  }
  /** The latest moment kept for a market; 0 when it has to be worked out again from the start. */
  newest(symbol: string): number { if (!this.current(symbol)) return 0; return Number((this.db.prepare('SELECT MAX(at) AS t FROM past WHERE symbol = ?').get(symbol) as { t: number | null }).t ?? 0); }
  add(list: Moment[]) {
    if (!list.length) return; const q = this.db.prepare('INSERT OR REPLACE INTO past VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
    this.db.exec('BEGIN'); try { for (const m of list) q.run(m.symbol, m.at, m.dir, m.section, m.grade, m.met, m.of, m.kind, m.flow, m.on.join(','), m.r, m.bars); this.db.exec('COMMIT'); } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  parts(where: string, args: (string | number)[]): Part[] { return this.db.prepare(`SELECT ${WEEK} AS w, COUNT(*) AS n, SUM(r > 0) AS won, SUM(r) AS r FROM past WHERE ${where} GROUP BY w`).all(...args) as unknown as Part[]; }
  size(): { n: number; markets: number; from: number; to: number } { return this.db.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT symbol) AS markets, MIN(at) AS "from", MAX(at) AS "to" FROM past').get() as never; }
  grades(): { grade: string; n: number; won: number; avg: number }[] { return this.db.prepare('SELECT grade, COUNT(*) AS n, SUM(r > 0) AS won, AVG(r) AS avg FROM past GROUP BY grade ORDER BY grade').all() as never; }
  close() { this.db.close(); }
}

export const tally = (p: Part[]): Tally => { const n = p.reduce((s, x) => s + x.n, 0); return { n, won: n ? p.reduce((s, x) => s + x.won, 0) / n : 0, avg: n ? p.reduce((s, x) => s + x.r, 0) / n : 0, weeks: p.length }; };
/** How far `a` is above `b`, in multiples of what luck would give, counting each week as one event because markets move together. */
export function above(a: Part[], b: Part[]): number {
  const A = tally(a), B = tally(b), w = new Map<number, number>(); for (const x of a) w.set(x.w, (x.r - x.n * A.avg) / A.n); for (const x of b) w.set(x.w, (w.get(x.w) ?? 0) - (x.r - x.n * B.avg) / B.n);
  const se = Math.sqrt([...w.values()].reduce((s, x) => s + x * x, 0) * (w.size / Math.max(1, w.size - 1))); return se > 0 ? (A.avg - B.avg) / se : 0;
}

export class Memory {
  private db: MemoryDb | null = null; private busy = false; private cache = new Map<string, Recall | null>();
  learning = () => this.busy;
  constructor(private file?: string) {}
  async start() { this.db ??= await MemoryDb.open(true, this.file); }
  /** Bring it up to date in a process of its own at the lowest priority, so charts and prices are never slowed. */
  learn() {
    if (this.busy || !this.db) return; this.busy = true;
    const p = spawn(process.execPath, [...process.execArgv, path.join(import.meta.dirname, 'learn.ts'), 'go'], { cwd: path.join(import.meta.dirname, '..'), stdio: 'ignore', windowsHide: true, env: { ...process.env, MYCHARTS_DATA: DATA, NODE_NO_WARNINGS: '1' } });
    try { if (p.pid) os.setPriority(p.pid, 19); } catch { /* runs at the usual priority */ }
    const end = (why: string) => { if (!this.busy) return; this.busy = false; this.cache.clear(); const s = this.db?.size(); log(`memory: ${why}, ${s?.n ?? 0} moments on ${s?.markets ?? 0} markets`); };
    p.on('error', (e) => end(`could not start (${e.message})`)); p.on('exit', (code) => end(code ? `stopped early (${code})` : 'up to date')); process.once('exit', () => p.kill());
  }
  /** How set-ups like this one went over the past year. Null while there is nothing to go on. */
  recall(symbol: string, section: string, direction: 'long' | 'short', kind: string): Recall | null {
    if (!this.db || !kind) return null; const key = `${symbol}|${direction}|${kind}`; if (this.cache.has(key)) return this.cache.get(key)!;
    const d = direction === 'long' ? 1 : -1, like = this.db.parts('section = ? AND dir = ? AND kind = ?', [section, d, kind]), all = this.db.parts('section = ? AND dir = ?', [section, d]), out = recallOf(like, this.db.parts('symbol = ? AND dir = ? AND kind = ?', [symbol, d, kind]), all, section, direction);
    if (this.cache.size > 3000) this.cache.clear(); this.cache.set(key, out); return out;
  }
  view() { return this.db ? { on: true, learning: this.busy, ...this.db.size(), grades: this.db.grades() } : { on: false, learning: false }; }
  close() { this.db?.close(); this.db = null; }
}

export function recallOf(likeParts: Part[], hereParts: Part[], allParts: Part[], section: string, direction: 'long' | 'short'): Recall | null {
  const like = tally(likeParts), here = tally(hereParts), chance = tally(allParts); if (!like.n) return null;
  const z = above(likeParts, allParts), few = like.n < 100 || like.weeks < 12, verdict = few ? 'few' : z >= 2.5 ? 'better' : z <= -2.5 ? 'worse' : 'same', pc = (t: Tally) => `${Math.round(100 * t.won)}%`;
  const kind = section === 'Forex' ? 'forex' : section === 'Shares and other' ? 'shares' : section.toLowerCase(), end = { few: 'Too few to go on.', better: 'Better than entering at random.', worse: 'Worse than entering at random.', same: 'No better than entering at random.' }[verdict];
  return { like, here, chance, verdict, text: `Over the past year, ${pc(like)} of ${like.n.toLocaleString('en-AU')} ${direction === 'long' ? 'buys' : 'sells'} like this in ${kind} made money; at random it was ${pc(chance)}. ${end}${here.n >= 30 ? ` On this market: ${pc(here)} of ${here.n}.` : ''}` };
}
