// The results tracker on disk: the entries in one file, each uploaded PDF as its own file beside it.
import fs from 'node:fs';
import path from 'node:path';
import { TRACK_FILE_MAX, TRACK_MAX, cleanTrack, type TrackEntry } from '../shared/drilltrack';
import { DATA, load, save } from './store';

const PDF = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/;
export class DrillTrack {
  private entries: TrackEntry[];
  constructor(private dir = path.join(DATA, 'tracker-files'), private key = 'drilltrack') { this.entries = load<TrackEntry[]>(key, []); }
  private file(id: string) { return path.join(this.dir, `${id}.pdf`); }
  list() { return this.entries; }
  /** Adds an entry or replaces the one with the same id. A document, if sent, must be a PDF of at most 8 MB. */
  put(raw: unknown, pdf?: unknown, pdfName?: unknown) {
    const e = cleanTrack(raw, Date.now() / 1000), had = this.entries.find((x) => x.id === e.id);
    if (typeof pdf === 'string' && pdf) {
      const m = PDF.exec(pdf);
      if (!m) throw new Error('Only PDF documents can be uploaded');
      const bytes = Buffer.from(m[1], 'base64');
      if (bytes.length > TRACK_FILE_MAX) throw new Error('That PDF is bigger than 8 MB');
      if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('That file is not a PDF');
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.file(e.id), bytes);
      e.file = { name: String(typeof pdfName === 'string' ? pdfName : 'document.pdf').replace(/[^\w .()-]/g, '').slice(0, 120) || 'document.pdf', size: bytes.length };
    } else e.file = had?.file && fs.existsSync(this.file(e.id)) ? had.file : undefined;
    this.entries = [e, ...this.entries.filter((x) => x.id !== e.id)].sort((a, b) => b.time - a.time);
    for (const old of this.entries.slice(TRACK_MAX)) this.drop(old.id);
    this.entries = this.entries.slice(0, TRACK_MAX);
    save(this.key, this.entries);
    return e;
  }
  remove(id: string) {
    if (!this.entries.some((x) => x.id === id)) return false;
    this.entries = this.entries.filter((x) => x.id !== id);
    this.drop(id);
    save(this.key, this.entries);
    return true;
  }
  /** The document's bytes, only for an entry that exists (so the id can never point anywhere else on disk). */
  doc(id: string): { bytes: Buffer; name: string } | null {
    const e = this.entries.find((x) => x.id === id);
    if (!e?.file) return null;
    try { return { bytes: fs.readFileSync(this.file(e.id)), name: e.file.name }; } catch { return null; }
  }
  private drop(id: string) { try { fs.unlinkSync(this.file(id)); } catch { /* there was none */ } }
}
