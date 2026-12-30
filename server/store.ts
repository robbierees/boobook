// Local storage: plain JSON files in ./data with automatic timestamped backups.
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA = process.env.MYCHARTS_DATA || path.join(ROOT, 'data');
const BACKUPS = path.join(DATA, 'backups');
const BACKUP_EVERY_MS = 10 * 60 * 1000;
const KEEP_BACKUPS = 60;

fs.mkdirSync(BACKUPS, { recursive: true });

const cache = new Map<string, unknown>();
const lastBackup = new Map<string, number>();

function file(key: string) { return path.join(DATA, `${key}.json`); }

export function load<T>(key: string, fallback: T): T {
  if (cache.has(key)) return cache.get(key) as T;
  let v = fallback;
  try { v = JSON.parse(fs.readFileSync(file(key), 'utf8')) as T; } catch { /* first run or unreadable: use default */ }
  cache.set(key, v);
  return v;
}

export function save<T>(key: string, value: T): void {
  cache.set(key, value);
  const f = file(key);
  const now = Date.now();
  // keep a copy of the previous version before overwriting, at most every 10 minutes per file
  if (fs.existsSync(f) && now - (lastBackup.get(key) || 0) > BACKUP_EVERY_MS) {
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    try {
      fs.copyFileSync(f, path.join(BACKUPS, `${key}.${stamp}.json`));
      lastBackup.set(key, now);
      const mine = fs.readdirSync(BACKUPS).filter((n) => n.startsWith(`${key}.`)).sort();
      for (const old of mine.slice(0, Math.max(0, mine.length - KEEP_BACKUPS))) fs.unlinkSync(path.join(BACKUPS, old));
    } catch { /* a failed backup must never block saving */ }
  }
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1));
  fs.renameSync(tmp, f); // write-then-rename so a crash can't leave a half-written file
}

/** For things the app can work out again (the market book): small on disk, and no backup copies. */
export function saveCache<T>(key: string, value: T): void { cache.set(key, value); const f = file(key), tmp = `${f}.tmp`; fs.writeFileSync(tmp, JSON.stringify(value)); fs.renameSync(tmp, f); }

export function appendLine(name: string, obj: unknown): void {
  fs.appendFileSync(path.join(DATA, name), JSON.stringify(obj) + '\n');
}

export function appendText(name: string, text: string): void { fs.appendFileSync(path.join(DATA, name), text); }

export function readLines<T>(name: string): T[] {
  try {
    return fs.readFileSync(path.join(DATA, name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
  } catch { return []; }
}

export function rewriteLines(name: string, rows: unknown[]): void {
  fs.writeFileSync(path.join(DATA, name), rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
}

/** App log. Never pass keys or tokens in here. */
export function log(msg: string): void {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  try {
    const f = path.join(DATA, 'app.log');
    if (fs.existsSync(f) && fs.statSync(f).size > 5_000_000) fs.renameSync(f, path.join(DATA, 'app.old.log'));
    fs.appendFileSync(f, line + '\n');
  } catch { /* ignore */ }
}
