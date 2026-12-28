// Sign-in for the ONLINE copy of the app. Not used on the home PC (there the server is unreachable from outside).
//
// How it works: you type your email, Google's Firebase service emails you a one-time link, you open it, and this
// server gives your browser a 30-day pass (a signed cookie). Only ONE email address is ever let in. There is no
// password to steal, and nothing here can create a second user.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './store';

export interface AuthConfig { host: string; email: string; apiKey: string; keyHash?: string }

/** Online mode is on only when all three settings are present. */
export function authConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig | null {
  const host = (env.MYCHARTS_PUBLIC_HOST || '').trim().toLowerCase();
  const email = (env.MYCHARTS_ALLOWED_EMAIL || '').trim().toLowerCase();
  const apiKey = (env.MYCHARTS_FIREBASE_API_KEY || '').trim();
  if (!host && !email && !apiKey) return null;
  const hash = (env.MYCHARTS_ACCESS_KEY_HASH || '').trim().toLowerCase();
  // Key-only online mode (a copy on somebody's own rented server): a web address plus the fingerprint of one long private key. No email sign-in.
  if (/^[a-z0-9.-]+$/.test(host) && !email && !apiKey && /^[0-9a-f]{64}$/.test(hash)) return { host, email: '', apiKey: '', keyHash: hash };
  if (!/^[a-z0-9.-]+$/.test(host) || !/^[^@\s]+@[^@\s]+$/.test(email) || !apiKey) throw new Error('Online mode needs MYCHARTS_PUBLIC_HOST, MYCHARTS_ALLOWED_EMAIL and MYCHARTS_FIREBASE_API_KEY');
  const keyHash = (env.MYCHARTS_ACCESS_KEY_HASH || '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(keyHash) ? { host, email, apiKey, keyHash } : { host, email, apiKey };
}

const COOKIE = 'mc_session';
const SESSION_SECONDS = 30 * 86400;
const sameText = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; json(): Promise<any> }>;

export class Auth {
  private secret: Buffer;
  private starts: number[] = [];
  private finishes: number[] = [];
  private keyTries: number[] = [];

  constructor(readonly cfg: AuthConfig, private fetcher: Fetcher = fetch as unknown as Fetcher, private clock: () => number = Date.now, secret?: Buffer) {
    if (secret) { this.secret = secret; return; }
    const f = path.join(DATA, 'session-secret');
    if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
    this.secret = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex');
  }

  private sign(exp: number) { return crypto.createHmac('sha256', this.secret).update(`v1.${exp}`).digest('base64url'); }

  /** The Set-Cookie value that signs the browser in for 30 days. */
  sessionCookie(): string {
    const exp = Math.floor(this.clock() / 1000) + SESSION_SECONDS;
    return `${COOKIE}=${exp}.${this.sign(exp)}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
  }
  clearCookie(): string { return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`; }

  /** True when the request carries a pass this server signed and that has not run out. */
  signedIn(cookieHeader: unknown): boolean {
    if (typeof cookieHeader !== 'string') return false;
    for (const part of cookieHeader.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k !== COOKIE) continue;
      const [expText, mac] = rest.join('=').split('.');
      const exp = Number(expText);
      if (!Number.isInteger(exp) || !mac || exp * 1000 < this.clock()) return false;
      return sameText(mac, this.sign(exp));
    }
    return false;
  }

  private allow(list: number[], max: number): boolean {
    const now = this.clock();
    while (list.length && now - list[0] > 3600_000) list.shift();
    if (list.length >= max) return false;
    list.push(now);
    return true;
  }

  /** The simple way in: a long private key (kept in the owner's Desktop shortcut). Only its fingerprint is stored here. */
  keyOk(key: unknown): boolean {
    if (!this.cfg.keyHash || typeof key !== 'string' || key.length < 32 || key.length > 200) return false;
    if (!this.allow(this.keyTries, 30)) return false;
    return sameText(crypto.createHash('sha256').update(key).digest('hex'), this.cfg.keyHash);
  }

  /** Emails a sign-in link, but only to the one allowed address. Says nothing about whether the address was right. */
  async start(email: string): Promise<void> {
    if (!this.cfg.apiKey || !this.cfg.email) return; // key-only mode: no email sign-in
    if (!this.allow(this.starts, 6)) return;
    if (!sameText(String(email || '').trim().toLowerCase(), this.cfg.email)) return;
    await this.fetcher(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(this.cfg.apiKey)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requestType: 'EMAIL_SIGNIN', email: this.cfg.email, continueUrl: `https://${this.cfg.host}/auth/finish`, canHandleCodeInApp: true }),
    }).catch(() => undefined);
  }

  /** Swaps the one-time code from the emailed link for a sign-in. True only if Google confirms it belongs to the allowed address. */
  async finish(code: string): Promise<boolean> {
    if (!this.cfg.apiKey || !this.cfg.email) return false;
    if (!this.allow(this.finishes, 30)) return false;
    if (typeof code !== 'string' || code.length < 10 || code.length > 2000) return false;
    try {
      const r = await this.fetcher(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithEmailLink?key=${encodeURIComponent(this.cfg.apiKey)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ oobCode: code, email: this.cfg.email }),
      });
      if (!r.ok) return false;
      const j = await r.json();
      return typeof j?.idToken === 'string' && typeof j?.email === 'string' && sameText(j.email.toLowerCase(), this.cfg.email);
    } catch { return false; }
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A plain page (no scripts) in the app's colours. `body` is trusted HTML written in this file only. */
export function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{background:#0a0a0a;color:#fff;font:17px/1.5 Inter,Segoe UI,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}main{width:min(92vw,420px)}h1{font-size:24px;margin:0 0 12px}input,button{font:inherit;width:100%;box-sizing:border-box;padding:12px;border-radius:8px;border:1px solid #fff;background:#111;color:#fff;margin-top:10px}button{background:#fff;color:#000;font-weight:600;cursor:pointer}p{margin:10px 0}</style></head><body><main>${body}</main></body></html>`;
}
export const LOGIN_PAGE = page('Boobook - sign in', '<h1>Boobook</h1><p>Private. Open your own sign-in link (or Desktop shortcut) to sign in, or paste your access key here.</p><form method="post" action="/auth/key"><input type="password" name="key" placeholder="Access key" autocomplete="current-password" required><button type="submit">Sign in</button></form><p style="margin-top:28px">Or have a sign-in link emailed to you:</p><form method="post" action="/auth/start"><input type="email" name="email" placeholder="Your email" autocomplete="email" required><button type="submit">Email me a sign-in link</button></form>');
export const SENT_PAGE = page('Boobook - check your email', '<h1>Check your email</h1><p>If that address is the one allowed here, a sign-in link is on its way (it can take a minute, and may land in spam).</p><p>Open the link on the device you want to use.</p><p><a href="/login" style="color:#fff">Back</a></p>');
export const FAILED_PAGE = page('Boobook - link did not work', '<h1>That did not work</h1><p>The key or link was not accepted. Try the Desktop shortcut again.</p><form method="get" action="/login"><button type="submit">Back to sign in</button></form>');
export const finishPage = (code: string) => page('Boobook - finish signing in', `<h1>Almost there</h1><p>Press the button to finish signing in on this device.</p><form method="post" action="/auth/finish"><input type="hidden" name="oobCode" value="${esc(code)}"><button type="submit" autofocus>Finish signing in</button></form>`);
