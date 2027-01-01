import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';

// Found by installing it as a customer would: on a PC whose Downloads folder is a link to another drive, starting Boobook did nothing at all.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boobook-link-')), real = path.join(dir, 'real'), link = path.join(dir, 'link');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
it('starts from a folder that is really a link to somewhere else', () => {
  fs.mkdirSync(real); fs.copyFileSync('start.mjs', path.join(real, 'start.mjs')); fs.symlinkSync(real, link, 'junction');
  for (const d of [real, link]) { const r = spawnSync(process.execPath, [path.join(d, 'start.mjs'), '--stop'], { encoding: 'utf8', env: { ...process.env, MYCHARTS_PORT: '47799' } }); expect(r.stdout, d).toMatch(/not running/); expect(r.status).toBe(0); }
});
