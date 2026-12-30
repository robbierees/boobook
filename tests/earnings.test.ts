import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { earningsUrl, earningsView, money, parseEarnings } from '../shared/earnings';
import { Outside } from '../server/outside';
import { earningsKey, saveKeys, setupStatus } from '../server/setup';

const NOW = Date.UTC(2026, 11, 30, 2, 0, 0);   // 30/12/2026
// the sample answer from Finnhub's own documentation, plus rows to sort and rows that must be dropped
const BODY = { earningsCalendar: [
  { date: '2027-01-05', epsActual: null, epsEstimate: 1.1, hour: 'bmo', quarter: 4, revenueActual: null, revenueEstimate: 5000000000, symbol: 'SMALL', year: 2026 },
  { date: '2027-01-05', epsActual: null, epsEstimate: 4.5474, hour: 'amc', quarter: 1, revenueActual: null, revenueEstimate: 88496400810, symbol: 'AAPL', year: 2027 },
  { date: '2026-12-31', epsActual: null, epsEstimate: null, hour: '', quarter: 4, revenueActual: null, revenueEstimate: null, symbol: 'nke', year: 2026 },
  { date: '2026-12-29', epsActual: 3.03, epsEstimate: 2.8393, hour: 'amc', quarter: 4, revenueActual: 64040000000, revenueEstimate: 62985161760, symbol: 'OLD', year: 2026 },
  { date: 'soon', symbol: 'BAD' }, { date: '2027-01-02' }, { date: '2027-01-02', symbol: '<script>' }, null,
] };

describe('earnings calendar', () => {
  it('asks for today and the next two weeks, with no key in the address', () => {
    expect(earningsUrl(NOW)).toBe('https://finnhub.io/api/v1/calendar/earnings?from=2026-12-30&to=2027-01-13');
  });
  it('reads the documented fields and drops broken rows', () => {
    const rows = parseEarnings(BODY);
    expect(rows.map((r) => r.symbol)).toEqual(['SMALL', 'AAPL', 'NKE', 'OLD']);
    expect(rows[1]).toEqual({ symbol: 'AAPL', date: '2027-01-05', hour: 'amc', quarter: 1, year: 2027, epsEstimate: 4.5474, epsActual: null, revenueEstimate: 88496400810, revenueActual: null });
    expect(rows[2].hour).toBe(''); expect(parseEarnings({ error: 'x' })).toEqual([]); expect(parseEarnings(null)).toEqual([]);
  });
  it('shows what is ahead, soonest first and the biggest first within a day, with yours picked out', () => {
    const v = earningsView(parseEarnings(BODY), ['aapl', 'TSLA'], NOW);
    expect(v.coming.map((r) => r.symbol)).toEqual(['NKE', 'AAPL', 'SMALL']);   // OLD reported yesterday: gone
    expect(v.yours.map((r) => r.symbol)).toEqual(['AAPL']); expect(v.total).toBe(3); expect(v.from).toBe('2026-12-30'); expect(v.to).toBe('2027-01-13');
    expect(earningsView(parseEarnings(BODY), [], NOW, 2).coming).toHaveLength(2);
  });
  it('writes money short', () => { expect(money(91819000000)).toBe('91.8b'); expect(money(64000000)).toBe('64m'); expect(money(null)).toBe('–'); });

  it('sends the key only in the header to finnhub.io, keeps the list six hours, and never puts the key in a message', async () => {
    const KEY = 'test-key-not-real-123'; let calls = 0, clock = NOW; const seen: { url: string; headers: any }[] = [];
    const fake = (async (url: string, init: any) => { calls++; seen.push({ url: String(url), headers: init.headers }); return { ok: true, status: 200, json: async () => BODY } as any; }) as any;
    const o = new Outside(fake, () => clock);
    const v = await o.earnings(KEY, ['AAPL']);
    expect(v.ready).toBe(true); expect(v.yours[0].symbol).toBe('AAPL');
    expect(new URL(seen[0].url).host).toBe('finnhub.io'); expect(seen[0].url).not.toContain(KEY); expect(seen[0].headers['X-Finnhub-Token']).toBe(KEY);
    await o.earnings(KEY, []); expect(calls).toBe(1);
    clock += 7 * 3600 * 1000; await o.earnings(KEY, []); expect(calls).toBe(2);
    o.forgetEarnings(); await o.earnings(KEY, []); expect(calls).toBe(3);
    expect(JSON.stringify(v)).not.toContain(KEY);
    for (const [status, word] of [[401, /refused the key/], [429, /free limit/], [500, /answered 500/]] as const) {
      const r = await new Outside((async () => ({ ok: false, status })) as any).earnings(KEY, []);
      expect(r.ready).toBe(false); expect(r.note).toMatch(word); expect(JSON.stringify(r)).not.toContain(KEY);
    }
    const off = await new Outside((async () => { throw new Error(`boom ${KEY}`); }) as any).earnings(KEY, []);
    expect(off.note).toMatch(/did not answer/); expect(JSON.stringify(off)).not.toContain(KEY);
  });
  it('says it needs a key when none is saved, without calling out', async () => {
    let calls = 0; const o = new Outside((async () => { calls++; return {} as any; }) as any);
    expect(await o.earnings('', [])).toMatchObject({ ready: false, note: 'needs-key' }); expect(calls).toBe(0);
  });
  it('saves the key in this copy\'s own keys file, even when the broker keys are borrowed, and only reports yes or no', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'earn-')), file = path.join(dir, 'keys.env'), KEY = 'test-key-not-real-456';
    expect(setupStatus('/some/other/program.env', file).earnings).toBe(false); expect(earningsKey(file)).toBe('');
    expect(saveKeys('/some/other/program.env', { finnhubKey: KEY }, file)).toBeNull();
    expect(earningsKey(file)).toBe(KEY);
    const st = setupStatus('/some/other/program.env', file); expect(st.earnings).toBe(true); expect(JSON.stringify(st)).not.toContain(KEY);
    expect(saveKeys('/some/other/program.env', { finnhubKey: 'has a space' }, file)).toMatch(/do not belong in a key/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
