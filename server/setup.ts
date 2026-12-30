// First-run set-up for a copy of Boobook that somebody runs for themselves.
// Their broker details and AI key go into ONE private file inside this copy's data folder (data/keys.env).
// Values are only ever written here and read by the server: they are never logged and never sent back to the browser.
// When the app is pointed at somebody else's key file (MYCHARTS_TOKEN_FILE, or a path in settings) this file is never written.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './store';

export const KEYS_FILE = path.join(DATA, 'keys.env');
const FIELDS = ['CTRADER_CLIENT_ID', 'CTRADER_CLIENT_SECRET', 'CTRADER_ACCESS_TOKEN', 'CTRADER_ACCOUNT_ID', 'CTRADER_ENV', 'ANTHROPIC_API_KEY', 'OANDA_ACCESS_TOKEN', 'OANDA_ACCOUNT_ID', 'OANDA_ENV', 'AI_OTHER_KEY', 'FINNHUB_KEY'] as const;
/** OANDA details are always kept in this copy's own keys file, even when the cTrader details are borrowed from another program's file. */
const OANDA_INPUTS = ['oandaToken', 'oandaAccount', 'oandaEnv', 'aiOtherKey', 'finnhubKey'];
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
  const own = ownsKeys(tokenFile), mine = read(file), k = own ? mine : {};
  return {
    oanda: { token: !!mine.OANDA_ACCESS_TOKEN, account: !!mine.OANDA_ACCOUNT_ID },
    oandaReady: !!(mine.OANDA_ACCESS_TOKEN && mine.OANDA_ACCOUNT_ID),
    oandaEnv: mine.OANDA_ENV === 'live' ? 'live' : 'practice',
    own,
    broker: { clientId: !!k.CTRADER_CLIENT_ID, clientSecret: !!k.CTRADER_CLIENT_SECRET, accessToken: !!k.CTRADER_ACCESS_TOKEN, account: !!k.CTRADER_ACCOUNT_ID },
    brokerReady: !!(k.CTRADER_CLIENT_ID && k.CTRADER_CLIENT_SECRET && k.CTRADER_ACCESS_TOKEN && k.CTRADER_ACCOUNT_ID),
    env: k.CTRADER_ENV === 'live' ? 'live' : 'demo',
    ai: !!k.ANTHROPIC_API_KEY,
    aiOther: !!mine.AI_OTHER_KEY,
    earnings: !!mine.FINNHUB_KEY,
  };
}

/** Saves the fields given (blank ones are left as they were). Returns an error message, or null when saved. */
export function saveKeys(tokenFile: string, body: Record<string, unknown>, file = KEYS_FILE): string | null {
  const own = ownsKeys(tokenFile), filled = (n: string) => body[n] !== undefined && body[n] !== null && String(body[n]).trim() !== '';
  if (!own && !OANDA_INPUTS.some(filled)) return 'This copy uses a key file that belongs to another program, so keys cannot be changed here';
  const map: Record<string, Field> = { clientId: 'CTRADER_CLIENT_ID', clientSecret: 'CTRADER_CLIENT_SECRET', accessToken: 'CTRADER_ACCESS_TOKEN', account: 'CTRADER_ACCOUNT_ID', env: 'CTRADER_ENV', aiKey: 'ANTHROPIC_API_KEY', aiOtherKey: 'AI_OTHER_KEY', finnhubKey: 'FINNHUB_KEY', oandaToken: 'OANDA_ACCESS_TOKEN', oandaAccount: 'OANDA_ACCOUNT_ID', oandaEnv: 'OANDA_ENV' };
  const next = read(file);
  for (const [name, field] of Object.entries(map)) {
    if (!own && !OANDA_INPUTS.includes(name)) continue; // a borrowed cTrader file is never written, and its values are never copied here
    const raw = body[name];
    if (raw === undefined || raw === null || raw === '') continue;
    const v = String(raw).trim();
    if (!v) continue;
    if (v.length > 2000 || !/^[\x21-\x7e]+$/.test(v)) return `"${name}" has spaces or characters that do not belong in a key`;
    if (field === 'CTRADER_ENV' && v !== 'demo' && v !== 'live') return 'env must be demo or live';
    if (field === 'CTRADER_ACCOUNT_ID' && !/^\d{3,12}$/.test(v)) return 'The account number should be digits only';
    if (field === 'OANDA_ENV' && v !== 'practice' && v !== 'live') return 'The OANDA account type must be practice or live';
    if (field === 'OANDA_ACCOUNT_ID' && !/^\d{3}-\d{3}-\d{1,12}-\d{3}$/.test(v)) return 'The OANDA account number looks like 101-011-1234567-001';
    next[field] = v;
  }
  const text = '# Boobook private keys. Never share or upload this file.\n' + FIELDS.filter((f) => next[f]).map((f) => `${f}=${next[f]}`).join('\n') + '\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o600 });
  return null;
}

/** The key for "another AI" (ChatGPT, Gemini and so on), read fresh from this copy's own keys file. Blank if none. Never logged. */
export function otherAiKey(file = KEYS_FILE): string {
  try { const m = fs.readFileSync(file, 'utf8').match(/^\s*AI_OTHER_KEY\s*=\s*["']?([^"'\r\n]+)["']?\s*$/m); return m ? m[1] : ''; } catch { return ''; }
}

/** The key for the earnings calendar (Finnhub), read fresh from this copy's own keys file. Blank if none. Never logged. */
export function earningsKey(file = KEYS_FILE): string {
  try { const m = fs.readFileSync(file, 'utf8').match(/^\s*FINNHUB_KEY\s*=\s*["']?([^"'\r\n]+)["']?\s*$/m); return m ? m[1] : ''; } catch { return ''; }
}
