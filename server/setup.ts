// First-run set-up for a copy of Boobook that somebody runs for themselves.
// Their broker details and AI key go into ONE private file inside this copy's data folder (data/keys.env).
// Values are only ever written here and read by the server: they are never logged and never sent back to the browser.
// When the app is pointed at somebody else's key file (MYCHARTS_TOKEN_FILE, or a path in settings) this file is never written.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './store';

export const KEYS_FILE = path.join(DATA, 'keys.env');
const FIELDS = ['CTRADER_CLIENT_ID', 'CTRADER_CLIENT_SECRET', 'CTRADER_ACCESS_TOKEN', 'CTRADER_ACCOUNT_ID', 'CTRADER_ENV', 'ANTHROPIC_API_KEY'] as const;
type Field = (typeof FIELDS)[number];

/** Does this copy keep its own keys? False when it borrows another program's key file. */
export function ownsKeys(tokenFile: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.MYCHARTS_TOKEN_FILE) return false;
  return !tokenFile || path.resolve(tokenFile) === path.resolve(KEYS_FILE);
}

function read(file = KEYS_FILE): Partial<Record<Field, string>> {
  const out: Partial<Record<Field, string>> = {};
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return out; }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && (FIELDS as readonly string[]).includes(m[1])) out[m[1] as Field] = m[2];
  }
  return out;
}

/** What is filled in, as yes/no only. Never the values. */
export function setupStatus(tokenFile: string, file = KEYS_FILE) {
  const own = ownsKeys(tokenFile), k = own ? read(file) : {};
  return {
    own,
    broker: { clientId: !!k.CTRADER_CLIENT_ID, clientSecret: !!k.CTRADER_CLIENT_SECRET, accessToken: !!k.CTRADER_ACCESS_TOKEN, account: !!k.CTRADER_ACCOUNT_ID },
    brokerReady: !!(k.CTRADER_CLIENT_ID && k.CTRADER_CLIENT_SECRET && k.CTRADER_ACCESS_TOKEN && k.CTRADER_ACCOUNT_ID),
    env: k.CTRADER_ENV === 'live' ? 'live' : 'demo',
    ai: !!k.ANTHROPIC_API_KEY,
  };
}

/** Saves the fields given (blank ones are left as they were). Returns an error message, or null when saved. */
export function saveKeys(tokenFile: string, body: Record<string, unknown>, file = KEYS_FILE): string | null {
  if (!ownsKeys(tokenFile)) return 'This copy uses a key file that belongs to another program, so keys cannot be changed here';
  const map: Record<string, Field> = { clientId: 'CTRADER_CLIENT_ID', clientSecret: 'CTRADER_CLIENT_SECRET', accessToken: 'CTRADER_ACCESS_TOKEN', account: 'CTRADER_ACCOUNT_ID', env: 'CTRADER_ENV', aiKey: 'ANTHROPIC_API_KEY' };
  const next = read(file);
  for (const [name, field] of Object.entries(map)) {
    const raw = body[name];
    if (raw === undefined || raw === null || raw === '') continue;
    const v = String(raw).trim();
    if (!v) continue;
    if (v.length > 2000 || !/^[\x21-\x7e]+$/.test(v)) return `"${name}" has spaces or characters that do not belong in a key`;
    if (field === 'CTRADER_ENV' && v !== 'demo' && v !== 'live') return 'env must be demo or live';
    if (field === 'CTRADER_ACCOUNT_ID' && !/^\d{3,12}$/.test(v)) return 'The account number should be digits only';
    next[field] = v;
  }
  const text = '# Boobook private keys. Never share or upload this file.\n' + FIELDS.filter((f) => next[f]).map((f) => `${f}=${next[f]}`).join('\n') + '\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o600 });
  return null;
}
