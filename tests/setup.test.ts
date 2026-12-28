import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KEYS_FILE, ownsKeys, saveKeys, setupStatus } from '../server/setup';
import { readCreds } from '../server/feed/token';

describe('own keys set-up', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cv-keys-')), 'keys.env');
  it('never touches a key file that belongs to another program', () => {
    expect(ownsKeys('', {})).toBe(true);
    expect(ownsKeys(KEYS_FILE, {})).toBe(true);
    expect(ownsKeys('C:/somewhere/else/.env', {})).toBe(false);
    expect(ownsKeys('', { MYCHARTS_TOKEN_FILE: '/x/.env' })).toBe(false);
    expect(saveKeys('C:/somewhere/else/.env', { clientId: 'abc' }, file)).toMatch(/another program/);
    expect(fs.existsSync(file)).toBe(false);
  });
  it('saves keys, reports only yes/no, and the broker reader can use the file', () => {
    expect(saveKeys('', { clientId: '123_abc', clientSecret: 'sEcReT', accessToken: 'tok-1', account: '5012345', env: 'demo' }, file)).toBeNull();
    const st = setupStatus('', file);
    expect(st.brokerReady).toBe(true); expect(st.ai).toBe(false);
    expect(JSON.stringify(st)).not.toMatch(/sEcReT|tok-1|123_abc/);
    expect(readCreds(file).accountLogin).toBe('5012345');
    expect(saveKeys('', { accessToken: 'tok-2', aiKey: 'k-ai' }, file)).toBeNull(); // blank fields keep what was saved
    expect(readCreds(file).accessToken).toBe('tok-2'); expect(readCreds(file).clientSecret).toBe('sEcReT');
    expect(setupStatus('', file).ai).toBe(true);
  });
  it('refuses values that could break the file', () => {
    expect(saveKeys('', { clientId: 'a\nCTRADER_ENV=live' }, file)).toMatch(/characters/);
    expect(saveKeys('', { account: '12ab' }, file)).toMatch(/digits/);
    expect(saveKeys('', { env: 'prod' }, file)).toMatch(/demo or live/);
  });
});
