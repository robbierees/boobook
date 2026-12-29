// Scheduled scans: saved screener set-ups that run by themselves and send new matches to the phone.
import { HITS_KEPT, RUNS_KEPT, SCANS_MAX, cleanScan, narrow, runResults, scanDue, scanMessage, type RunResult, type SavedScan, type ScanRun } from '../shared/scans';
import { screenFilter, type ScreenResult } from '../shared/screener';
import type { Tf } from '../shared/types';
import { load, save } from './store';

export class Scans {
  private busy = new Set<string>();
  /** `screen` runs one list on one timeframe; `push` sends a phone alert (it does nothing when alerts are off). */
  constructor(private screen: (universe: string, tf: Tf) => Promise<ScreenResult>, private push: (title: string, body: string, key: string) => void, private keep: { load: typeof load; save: typeof save } = { load, save }) {}
  list(): SavedScan[] { return this.keep.load<SavedScan[]>('scans', []); }
  private store(l: SavedScan[]) { this.keep.save('scans', l); }
  put(raw: unknown): SavedScan {
    const all = this.list(), id = typeof (raw as any)?.id === 'string' && all.some((s) => s.id === (raw as any).id) ? (raw as any).id : `scan-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const old = all.find((s) => s.id === id), next = { ...(old ? { lastRun: old.lastRun, lastDay: old.lastDay, lastHits: old.lastHits, lastNew: old.lastNew, lastNote: old.lastNote } : {}), ...cleanScan(raw, id) };
    if (!old && all.length >= SCANS_MAX) throw new Error(`You can keep up to ${SCANS_MAX} scheduled scans. Delete one first.`);
    this.store(old ? all.map((s) => (s.id === id ? next : s)) : [...all, next]);
    return next;
  }
  remove(id: string) { this.store(this.list().filter((s) => s.id !== id)); this.keep.save('scan-history', this.runs().filter((r) => r.id !== id)); }
  runs(id?: string): ScanRun[] { const all = this.keep.load<ScanRun[]>('scan-history', []); return id ? all.filter((r) => r.id === id) : all; }
  /** Writes down what a run matched and at what price, once per day per scan, so it can be scored later. */
  private record(s: SavedScan, at: number, hits: [string, number][]) {
    const day = new Date(at * 1000).toISOString().slice(0, 10);
    const rest = this.runs().filter((r) => !(r.id === s.id && r.day === day));
    this.keep.save('scan-history', [...rest, { id: s.id, at, day, tf: s.tf, universe: s.universe, hits: hits.slice(0, HITS_KEPT) }].slice(-RUNS_KEPT));
  }
  /** Past runs of one scan against the latest closes. `peek` reads a list without starting a new whole-market scan. */
  async history(id: string, peek: (universe: string, tf: Tf) => Promise<ScreenResult>): Promise<{ scan: SavedScan; results: RunResult[] }> {
    const scan = this.list().find((x) => x.id === id);
    if (!scan) throw new Error('That scan no longer exists');
    const runs = this.runs(id), latest: Record<string, number> = {};
    if (runs.length) for (const r of (await peek(scan.universe, scan.tf)).rows) latest[r.symbol] = r.close;
    return { scan, results: runResults(runs, latest) };
  }
  /** Runs one scan now. `day` marks it as done for that day so the timer does not run it twice. */
  async run(id: string, day?: string): Promise<SavedScan> {
    const s = this.list().find((x) => x.id === id);
    if (!s) throw new Error('That scan no longer exists');
    if (this.busy.has(id)) return s;
    this.busy.add(id);
    const patch: Partial<SavedScan> = { lastRun: Math.floor(Date.now() / 1000), ...(day ? { lastDay: day } : {}) };
    try {
      const r = await this.screen(s.universe, s.tf), matched = screenFilter(narrow(r.rows, s), s.rules, s.match).slice(0, 200), hits = matched.map((x) => x.symbol);
      if (r.scanned) this.record(s, patch.lastRun!, matched.map((x) => [x.symbol, x.close]));
      const before = new Set(s.lastHits || []), fresh = s.lastHits ? hits.filter((h) => !before.has(h)) : hits; // the first run counts every match as new
      Object.assign(patch, { lastHits: hits, lastNew: fresh, lastNote: r.scanned ? `${hits.length} of ${r.rows.length} matched, ${fresh.length} new` : r.note || 'Nothing was scanned' });
      const msg = scanMessage(s, hits.map((h) => (r.names?.[h] ? `${h} ${r.names[h]}` : h)), fresh.map((h) => (r.names?.[h] ? `${h} ${r.names[h]}` : h)));
      if (msg) this.push(msg.title, msg.body, `scan:${id}:${patch.lastRun}`);
    } catch (e) { patch.lastNote = `Could not run: ${(e as Error).message.slice(0, 120)}`; }
    finally { this.busy.delete(id); }
    const all = this.list(), now = all.find((x) => x.id === id);
    if (!now) return { ...s, ...patch };
    const done = { ...now, ...patch }; this.store(all.map((x) => (x.id === id ? done : x)));
    return done;
  }
  /** Called by the clock twice a minute. `d` is the time in the display timezone. */
  tick(d: { weekday: string; h: number; min: number; day: string }) { for (const s of this.list()) if (scanDue(s, d) && !this.busy.has(s.id)) void this.run(s.id, d.day); }
}
