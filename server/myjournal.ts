// Your own trade journal on disk: the entries in one file, each chart picture as its own JPEG beside it.
import fs from 'node:fs';
import path from 'node:path';
import { JOURNAL_MAX, cleanEntry, fillJournal, journalStats, patchEntry, trimJournal, type JournalEntry } from '../shared/myjournal';
import type { BotTrades } from '../shared/types';
import { DATA, load, save } from './store';

const DIR = path.join(DATA, 'journal-shots');
const file = (id: string) => path.join(DIR, `${id}.jpg`);
const JPEG = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/;

export class MyJournal {
  private entries: JournalEntry[] = load<JournalEntry[]>('myjournal', []);
  private auto = load<{ since: number; skip: string[] }>('myjournal-auto', { since: 0, skip: [] });
  /** Adds and finishes entries from the account's own trades. Runs once a minute; writes only when something changed. */
  fill(t: BotTrades): number {
    if (t.accountKind === 'pretend') return 0; // practice trades on fake prices never go in the real journal
    if (!this.auto.since) { this.auto.since = Math.floor(Date.now() / 1000); save('myjournal-auto', this.auto); }
    const changed = fillJournal(this.entries, t, this.auto.since, new Set(this.auto.skip));
    for (const e of changed) this.put(e, undefined, true);
    return changed.length;
  }
  /** Finished trades whose best and worst price still have to be looked up, newest first. */
  toMeasure() { return this.entries.filter((e) => e.auto?.done && !e.auto.unseen && !e.auto.stopLate && e.auto.best === undefined && e.auto.stop !== undefined && e.side !== 'none' && Object.values(e.auto.exits).some((x) => x.time)); }
  measured(id: string, v: { best: number; worst: number } | null) {
    const e = this.entries.find((x) => x.id === id); if (!e?.auto) return;
    this.put({ ...e, auto: { ...e.auto, ...(v ? v : { unseen: true }) } }, undefined, true);
  }
  list() { return { entries: this.entries, stats: journalStats(this.entries) }; }
  /** Adds an entry or replaces the one with the same id. A picture, if sent, must be a JPEG no bigger than about 1.5 MB. */
  put(raw: unknown, image?: unknown, fromAccount = false) {
    const e = cleanEntry(raw, Date.now() / 1000), had = this.entries.find((x) => x.id === e.id);
    if (!had && !fromAccount && this.entries.length >= JOURNAL_MAX && !trimJournal(this.entries, JOURNAL_MAX - 1).gone.length) throw new Error(`The journal is full (${JOURNAL_MAX} entries of your own). Save it as a spreadsheet, then delete some old ones.`);
    if (had?.auto && !fromAccount) e.auto = had.auto; // the account's figures are never changed from the screen
    if (typeof image === 'string' && image) {
      const m = JPEG.exec(image);
      if (!m || m[1].length > 2_000_000) throw new Error('The chart picture is not a JPEG or is too big');
      const bytes = Buffer.from(m[1], 'base64');
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('The chart picture is not a JPEG');
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(file(e.id), bytes);
      e.shot = true;
    } else e.shot = !!had?.shot && fs.existsSync(file(e.id));
    this.entries = [e, ...this.entries.filter((x) => x.id !== e.id)].sort((a, b) => b.time - a.time);
    this.entries = trimJournal(this.entries).keep;
    save('myjournal', this.entries);
    return e;
  }
  /** Changes only the fields given, on the entry as it is now. */
  change(id: unknown, change: unknown) {
    const had = this.entries.find((x) => x.id === id); if (!had) throw new Error('That entry is not there any more');
    return this.put(patchEntry(had, change));
  }
  remove(id: string) {
    if (!this.entries.some((x) => x.id === id)) return false;
    if (this.entries.some((x) => x.id === id && x.auto)) { this.auto.skip = [...this.auto.skip, id].slice(-300); save('myjournal-auto', this.auto); }
    this.entries = this.entries.filter((x) => x.id !== id);
    this.dropShot(id);
    save('myjournal', this.entries);
    return true;
  }
  /** The picture's bytes, only for an entry that exists (so the id can never point anywhere else on disk). */
  shot(id: string): Buffer | null {
    if (!this.entries.some((x) => x.id === id && x.shot)) return null;
    try { return fs.readFileSync(file(id)); } catch { return null; }
  }
  private dropShot(id: string) { if (/^[a-z0-9-]{6,40}$/i.test(id)) { try { fs.unlinkSync(file(id)); } catch { /* none stored */ } } }
}
