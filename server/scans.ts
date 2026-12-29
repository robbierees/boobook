// Scheduled scans: saved screener set-ups that run by themselves and send new matches to the phone.
import { SCANS_MAX, cleanScan, narrow, scanDue, scanMessage, type SavedScan } from '../shared/scans';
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
  remove(id: string) { this.store(this.list().filter((s) => s.id !== id)); }
  /** Runs one scan now. `day` marks it as done for that day so the timer does not run it twice. */
  async run(id: string, day?: string): Promise<SavedScan> {
    const s = this.list().find((x) => x.id === id);
    if (!s) throw new Error('That scan no longer exists');
    if (this.busy.has(id)) return s;
    this.busy.add(id);
    const patch: Partial<SavedScan> = { lastRun: Math.floor(Date.now() / 1000), ...(day ? { lastDay: day } : {}) };
    try {
      const r = await this.screen(s.universe, s.tf), hits = screenFilter(narrow(r.rows, s), s.rules, s.match).map((x) => x.symbol).slice(0, 200);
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
