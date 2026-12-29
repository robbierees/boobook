// Your own trade journal on disk: the entries in one file, each chart picture as its own JPEG beside it.
import fs from 'node:fs';
import path from 'node:path';
import { JOURNAL_MAX, cleanEntry, journalStats, type JournalEntry } from '../shared/myjournal';
import { DATA, load, save } from './store';

const DIR = path.join(DATA, 'journal-shots');
const file = (id: string) => path.join(DIR, `${id}.jpg`);
const JPEG = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/;

export class MyJournal {
  private entries: JournalEntry[] = load<JournalEntry[]>('myjournal', []);
  list() { return { entries: this.entries, stats: journalStats(this.entries) }; }
  /** Adds an entry or replaces the one with the same id. A picture, if sent, must be a JPEG no bigger than about 1.5 MB. */
  put(raw: unknown, image?: unknown) {
    const e = cleanEntry(raw, Date.now() / 1000), had = this.entries.find((x) => x.id === e.id);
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
    for (const old of this.entries.slice(JOURNAL_MAX)) this.dropShot(old.id);
    this.entries = this.entries.slice(0, JOURNAL_MAX);
    save('myjournal', this.entries);
    return e;
  }
  remove(id: string) {
    if (!this.entries.some((x) => x.id === id)) return false;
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
