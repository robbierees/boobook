// Keeps a dated copy of things that cannot be fetched again later: the week's economic calendar and the ASX announcement headlines.
// One line is written when something is new or has changed. Nothing on screen uses these yet: they are being collected so past days can be looked at.
import { appendLine, readLines } from './store';

export class Keepsake {
  private last = new Map<string, string>();
  constructor(private file: string, private keyOf: (x: any) => string) { for (const l of readLines<any>(file)) this.last.set(keyOf(l), JSON.stringify({ ...l, seen: undefined })); }
  /** Writes down what is new or different, and says how many that was. */
  add(rows: object[], now = Math.floor(Date.now() / 1000)): number {
    let n = 0; for (const r of rows) { const k = this.keyOf(r), v = JSON.stringify({ ...r, seen: undefined }); if (this.last.get(k) === v) continue; this.last.set(k, v); appendLine(this.file, { ...r, seen: now }); n++; } return n;
  }
}
