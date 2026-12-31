// One file holding everything you have set up, to move to another computer or keep safe.
// It never holds keys, the broker login, or the private phone-alert channel.
export const BACKUP_PARTS = [
  ['settings', 'Settings and theme'], ['workspace', 'Workspaces and chart layout'], ['drawings', 'Drawings'], ['alerts', 'Alerts'], ['templates', 'Saved templates'],
  ['plan', 'Trading plan'], ['playbook', 'Playbook'], ['aiNotes', 'What the AI remembers about you'], ['myjournal', 'Trade journal (words only, not the chart pictures)'], ['scans', 'Scheduled scans'], ['holdings', 'Holdings'], ['drilltrack', 'Results tracker (words only, not the PDFs)'], ['paper', 'Paper trade record'], ['aijournal', 'The AI’s own journal'], ['marketNotes', 'Notes on markets'],
] as const;
export type BackupPart = (typeof BACKUP_PARTS)[number][0];
export interface Backup { boobook_backup: 1; madeAt: number; parts: Partial<Record<BackupPart, unknown>> }
const LISTS: BackupPart[] = ['drawings', 'alerts', 'playbook', 'aiNotes', 'myjournal', 'scans', 'holdings', 'drilltrack', 'paper', 'aijournal'];
/** Checks a file is a Boobook backup and returns only the parts this version knows. Throws a plain-English reason. */
export function readBackup(raw: unknown): Backup {
  const r = raw as any;
  if (!r || typeof r !== 'object' || r.boobook_backup !== 1 || !r.parts || typeof r.parts !== 'object') throw new Error('That is not a Boobook backup file.');
  const parts: Backup['parts'] = {};
  for (const [k] of BACKUP_PARTS) {
    const v = r.parts[k];
    if (v === undefined || v === null) continue;
    if (LISTS.includes(k) ? !Array.isArray(v) : typeof v !== 'object' || Array.isArray(v)) throw new Error(`The "${k}" part of the file is damaged.`);
    parts[k] = v;
  }
  if (!Object.keys(parts).length) throw new Error('The backup file is empty.');
  return { boobook_backup: 1, madeAt: Number(r.madeAt) || 0, parts };
}
/** Settings as they go into a backup: no private phone channel, and order placing always off. */
export function settingsForBackup(s: any): any {
  const c = structuredClone(s); delete c.tokenFile;
  if (c.push) c.push = { ...c.push, topic: '', backupUrl: '' };
  if (c.trading) c.trading = { ...c.trading, enabled: false, ...(c.trading.others !== undefined ? { others: false } : {}) };
  return c;
}
/** Settings from a backup laid over the ones here: this computer keeps its own price feed, phone channel and order switch. */
export function settingsFromBackup(saved: any, here: any): any {
  const c = structuredClone(saved); delete c.tokenFile;
  c.feedMode = here.feedMode; c.push = here.push; c.trading = { ...(c.trading || {}), enabled: false }; // order placing is never switched on by a file
  return c;
}
