import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brokerShare, companyAhead, companyUrl, earningsUrl, earningsView, money, parseCompany, parseEarnings } from '../shared/earnings';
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

// real answers from the company calendar, trimmed: BHP.AX (confirmed) and AAPL (estimated, with forecasts)
const BHP = { quoteSummary: { result: [{ calendarEvents: { maxAge: 1, earnings: { earningsDate: [{ raw: 1802685600, fmt: '2027-02-15' }], isEarningsDateEstimate: false, earningsAverage: {}, revenueAverage: {} }, exDividendDate: { raw: 1788393600, fmt: '2026-09-03' } } }], error: null } };
const AAPL = { quoteSummary: { result: [{ calendarEvents: { earnings: { earningsDate: [{ raw: 1801130400, fmt: '2027-01-28' }], isEarningsDateEstimate: true, earningsAverage: { raw: 2.91638, fmt: '2.92' }, revenueAverage: { raw: 156576228620, fmt: '156.58B' } } } }], error: null } };
const NONE = { quoteSummary: { result: null, error: { code: 'Not Found', description: 'Quote not found for symbol: ZZZZ.AX' } } };

describe('reporting dates, one company at a time (ASX and US, no key)', () => {
  it('reads a real answer, and says nothing for a company with no date', () => {
    expect(parseCompany('BHP.AX', BHP, 'BHP')).toEqual({ symbol: 'BHP.AX', name: 'BHP', date: '2027-02-15', hour: '', estimated: false, quarter: null, year: null, epsEstimate: null, epsActual: null, revenueEstimate: null, revenueActual: null });
    expect(parseCompany('AAPL', AAPL)).toMatchObject({ date: '2027-01-28', estimated: true, epsEstimate: 2.91638, revenueEstimate: 156576228620 });
    expect(parseCompany('ZZZZ.AX', NONE)).toBeNull(); expect(parseCompany('X', null)).toBeNull(); expect(parseCompany('X', { quoteSummary: { result: [{ calendarEvents: { earnings: { earningsDate: [] } } }] } })).toBeNull();
    expect(parseCompany('X', { quoteSummary: { result: [{ calendarEvents: { earnings: { earningsDate: [{ raw: 1802685600 }] } } }] } })!.date).toBe('2027-02-15');   // no text date: worked out from the seconds
  });
  it('keeps what is ahead within three months, soonest first', () => {
    const rows = [parseCompany('BHP.AX', BHP), null, parseCompany('AAPL', AAPL), { ...parseCompany('AAPL', AAPL)!, symbol: 'LATE', date: '2027-06-01' }, { ...parseCompany('AAPL', AAPL)!, symbol: 'GONE', date: '2026-12-01' }];
    expect(companyAhead(rows, NOW).map((r) => r.symbol)).toEqual(['AAPL', 'BHP.AX']);
  });
  it('recognises a broker share and writes it the source\'s way', () => {
    expect(brokerShare('TWE.AU')).toBe('TWE.AX'); expect(brokerShare('a2m.au')).toBe('A2M.AX'); expect(brokerShare('AAPL.US')).toBe('AAPL');
    for (const x of ['AUS200', 'EURUSD', 'XAUUSD', 'US500', '$BHP.AX', '', 'TOOLONGNAME.AU']) expect(brokerShare(x)).toBeNull();
  });
  it('writes the address with the ticker and crumb made safe', () => {
    expect(companyUrl('BHP.AX', 'a/b c')).toBe('https://query2.finance.yahoo.com/v10/finance/quoteSummary/BHP.AX?modules=calendarEvents&crumb=a%2Fb%20c');
  });
  it('fills in behind, asks each company once, and merges yours with the big list', async () => {
    const calls: string[] = [];
    const fake = (async (url: string, init: any) => {
      const u = String(url); calls.push(u);
      if (u.startsWith('https://fc.yahoo.com')) return { status: 404, ok: false, headers: { getSetCookie: () => ['A3=abc; Path=/; Secure'] } } as any;
      if (u.includes('getcrumb')) { expect(init.headers.cookie).toBe('A3=abc'); return { ok: true, status: 200, text: async () => 'CRUMB1' } as any; }
      expect(u).toContain('crumb=CRUMB1'); expect(init.headers.cookie).toBe('A3=abc');
      const body = u.includes('/BHP.AX') ? BHP : u.includes('/AAPL') ? AAPL : NONE;
      return { ok: body !== NONE, status: body === NONE ? 404 : 200, json: async () => body } as any;
    }) as any;
    const o = new Outside(fake, () => NOW); o.pause = 0; const mine: [string, string][] = [['AAPL', 'Apple'], ['ZZZZ.AX', '']], asx: [string, string][] = [['BHP.AX', 'BHP'], ['AAPL', 'Apple']];
    const first = await o.earningsAll('', mine, asx);
    expect(first.ready).toBe(true); expect(first.loading).toEqual({ done: 0, of: 3 }); expect(first.usNote).toBe('needs-key');
    let v = first; for (let i = 0; i < 50 && v.loading; i++) { await new Promise((r) => setTimeout(r, 20)); v = await o.earningsAll('', mine, asx); }
    expect(v.loading).toBeUndefined();
    expect(v.yours.map((r) => r.symbol)).toEqual(['AAPL']); expect(v.asx!.map((r) => `${r.symbol} ${r.date}`)).toEqual(['AAPL 2027-01-28', 'BHP.AX 2027-02-15']); expect(v.asx![1].name).toBe('BHP');
    const n = calls.length; await o.earningsAll('', mine, asx); expect(calls.length).toBe(n);          // all kept, the missing company included
    expect(calls.filter((c) => c.includes('quoteSummary')).length).toBe(3); expect(calls.filter((c) => c.includes('getcrumb')).length).toBe(1);
  });
  it('gives up quietly when the source will not let it in', async () => {
    const o = new Outside((async () => ({ status: 500, ok: false, headers: { getSetCookie: () => [] } })) as any, () => NOW);
    await o.earningsAll('', [['AAPL', '']], []); await new Promise((r) => setTimeout(r, 30));
    const v = await o.earningsAll('', [['AAPL', '']], []); expect(v.ready).toBe(true); expect(v.yours).toEqual([]); expect(v.loading).toEqual({ done: 0, of: 1 });
  });
});
