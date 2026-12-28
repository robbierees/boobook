// Reads the bot's cTrader login details from its key file. READ ONLY.
// This file never writes, never refreshes a token and never runs the authorisation flow.
// Values are returned to the caller in memory only: they are never logged, saved or sent to the browser.
import fs from 'node:fs';

export interface Creds {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  accountLogin: string; // the account number shown in cTrader
  env: 'demo' | 'live';
  expiresAt: number | null; // Unix seconds, if the file records it
}

export function readCreds(tokenFile: string): Creds {
  let text: string;
  try { text = fs.readFileSync(tokenFile, 'utf8'); } catch { throw new Error('KEY_FILE_NOT_READABLE'); }
  const kv: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) kv[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  const need = ['CTRADER_CLIENT_ID', 'CTRADER_CLIENT_SECRET', 'CTRADER_ACCESS_TOKEN', 'CTRADER_ACCOUNT_ID'];
  for (const k of need) if (!kv[k]) throw new Error('KEY_FILE_INCOMPLETE');
  const exp = Number(kv.CTRADER_ACCESS_TOKEN_EXPIRES_AT);
  return {
    clientId: kv.CTRADER_CLIENT_ID,
    clientSecret: kv.CTRADER_CLIENT_SECRET,
    accessToken: kv.CTRADER_ACCESS_TOKEN,
    accountLogin: kv.CTRADER_ACCOUNT_ID,
    env: kv.CTRADER_ENV === 'live' ? 'live' : 'demo',
    expiresAt: Number.isFinite(exp) && exp > 0 ? exp : null,
  };
}
