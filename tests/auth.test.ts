import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Auth, authConfig, finishPage } from '../server/auth';

// Sign-in for the online copy: one email address only, a signed 30-day pass, nothing guessable.
const cfg = { host: 'charts.example.test', email: 'owner@example.test', apiKey: 'test-key' };
const secret = Buffer.from('a'.repeat(64));
function make(reply: (url: string, body: any) => any = () => ({})) {
  const calls: { url: string; body: any }[] = [];
  let now = 1_800_000_000_000;
  const auth = new Auth(cfg, async (url, init) => { const body = JSON.parse(init.body); calls.push({ url, body }); const r = reply(url, body); return { ok: !r?.fail, json: async () => r }; }, () => now, secret);
  return { auth, calls, tick: (ms: number) => { now += ms; } };
}
const cookieOf = (setCookie: string) => setCookie.split(';')[0];

describe('online sign-in', () => {
  it('is off on the home PC and insists on all three settings online', () => {
    expect(authConfig({})).toBeNull();
    expect(() => authConfig({ MYCHARTS_PUBLIC_HOST: 'x.test' })).toThrow();
    expect(authConfig({ MYCHARTS_PUBLIC_HOST: 'X.Test', MYCHARTS_ALLOWED_EMAIL: 'Me@Example.Test', MYCHARTS_FIREBASE_API_KEY: 'k' })).toEqual({ host: 'x.test', email: 'me@example.test', apiKey: 'k' });
  });

  it('accepts only a pass it signed itself, and only until it runs out', () => {
    const { auth, tick } = make();
    const set = auth.sessionCookie();
    expect(set).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    const c = cookieOf(set);
    expect(auth.signedIn(c)).toBe(true);
    expect(auth.signedIn(`other=1; ${c}`)).toBe(true);
    expect(auth.signedIn(undefined)).toBe(false);
    expect(auth.signedIn('mc_session=')).toBe(false);
    const [name, value] = c.split('='); const [exp, mac] = value.split('.');
    expect(auth.signedIn(`${name}=${Number(exp) + 99999}.${mac}`)).toBe(false); // stretched expiry
    expect(auth.signedIn(`${name}=${exp}.${mac.slice(0, -2)}xx`)).toBe(false); // forged signature
    expect(new Auth(cfg, undefined, undefined, Buffer.from('b'.repeat(64))).signedIn(c)).toBe(false); // another server's pass
    tick(31 * 86400 * 1000);
    expect(auth.signedIn(c)).toBe(false);
  });

  it('emails a link to the allowed address only, and never to an address a stranger types', async () => {
    const { auth, calls } = make();
    await auth.start('stranger@example.test');
    await auth.start('');
    expect(calls.length).toBe(0);
    await auth.start(' Owner@Example.Test ');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toContain('accounts:sendOobCode');
    expect(calls[0].body).toEqual({ requestType: 'EMAIL_SIGNIN', email: 'owner@example.test', continueUrl: 'https://charts.example.test/auth/finish', canHandleCodeInApp: true });
  });

  it('limits how many links can be requested in an hour', async () => {
    const { auth, calls, tick } = make();
    for (let i = 0; i < 20; i++) await auth.start('owner@example.test');
    expect(calls.length).toBe(6);
    tick(3600_001);
    await auth.start('owner@example.test');
    expect(calls.length).toBe(7);
  });

  it('signs in only when Google confirms the code belongs to the allowed address', async () => {
    const good = make(() => ({ idToken: 'tok', email: 'Owner@example.test' }));
    expect(await good.auth.finish('a-valid-looking-code')).toBe(true);
    expect(good.calls[0].body).toEqual({ oobCode: 'a-valid-looking-code', email: 'owner@example.test' });
    expect(await make(() => ({ idToken: 'tok', email: 'someone-else@example.test' })).auth.finish('a-valid-looking-code')).toBe(false);
    expect(await make(() => ({ fail: true, error: { message: 'INVALID_OOB_CODE' } })).auth.finish('a-valid-looking-code')).toBe(false);
    expect(await make(() => ({ email: 'owner@example.test' })).auth.finish('a-valid-looking-code')).toBe(false); // no token
    const short = make(() => ({ idToken: 'tok', email: 'owner@example.test' }));
    expect(await short.auth.finish('x')).toBe(false);
    expect(short.calls.length).toBe(0);
  });

  it('lets the private key in, refuses anything else, and limits guessing', () => {
    const key = 'k'.repeat(43);
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    const a = new Auth({ ...cfg, keyHash: hash }, undefined, undefined, secret);
    expect(a.keyOk(key)).toBe(true);
    expect(a.keyOk(key + 'x')).toBe(false);
    expect(a.keyOk('short')).toBe(false);
    expect(a.keyOk(undefined)).toBe(false);
    expect(new Auth(cfg, undefined, undefined, secret).keyOk(key)).toBe(false); // no key set up: this way in is closed
    for (let i = 0; i < 40; i++) a.keyOk('w'.repeat(43) + i);
    expect(a.keyOk(key)).toBe(false); // too many tries this hour, even the right key waits
  });

  it('cannot be tricked into putting script into the finish page', () => {
    expect(finishPage('"><script>alert(1)</script>')).not.toContain('<script>');
  });
});

describe('key-only online mode (a copy on a rented server)', () => {
  const key = 'k'.repeat(64), hash = require('node:crypto').createHash('sha256').update(key).digest('hex');
  it('needs only a web address and the key fingerprint, and has no email sign-in', async () => {
    const cfg = authConfig({ MYCHARTS_PUBLIC_HOST: 'charts.example.test', MYCHARTS_ACCESS_KEY_HASH: hash })!;
    expect(cfg).toEqual({ host: 'charts.example.test', email: '', apiKey: '', keyHash: hash });
    let called = 0;
    const auth = new Auth(cfg, (async () => { called++; return { ok: true, json: async () => ({ idToken: 'x', email: '' }) }; }) as any, Date.now, Buffer.alloc(48, 1));
    expect(auth.keyOk(key)).toBe(true); expect(auth.keyOk('wrong'.repeat(10))).toBe(false);
    await auth.start(''); expect(await auth.finish('a-long-enough-code')).toBe(false); expect(called).toBe(0);
    expect(() => authConfig({ MYCHARTS_PUBLIC_HOST: 'charts.example.test', MYCHARTS_ACCESS_KEY_HASH: 'short' })).toThrow();
  });
});
