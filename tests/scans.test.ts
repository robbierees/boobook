import { describe, expect, it } from 'vitest';
import { cleanScan, isBigList, knownUniverse, scanDue, scanMessage, type SavedScan } from '../shared/scans';
import { BigScan, parseAsxList, parseUsList, turnover } from '../server/bigscan';
import { Scans } from '../server/scans';
import type { ScreenResult, ScreenRow } from '../shared/screener';

const memory = () => { const m = new Map<string, unknown>(); return { load: ((k: string, f: unknown) => (m.has(k) ? m.get(k) : f)) as any, save: ((k: string, v: unknown) => { m.set(k, v); }) as any }; };
const row = (symbol: string, hits: string[]): ScreenRow => ({ symbol, hits } as ScreenRow);
const good = { name: 'ASX buys', universe: 'shares-asx', tf: 'W', rules: ['high-20', 'above-200'], match: 'all', when: 'weekly', time: '09:30' };

describe('scheduled scans', () => {
  it('checks a scan and refuses bad ones in plain words', () => {
    expect(cleanScan(good, 'a')).toMatchObject({ id: 'a', name: 'ASX buys', when: 'weekly', time: '09:30', on: true });
    expect(() => cleanScan({ ...good, name: ' ' }, 'a')).toThrow(/name/);
    expect(() => cleanScan({ ...good, rules: ['made-up'] }, 'a')).toThrow(/at least one filter or rule/);
    expect(() => cleanScan({ ...good, time: '25:00' }, 'a')).toThrow(/17:30/);
    expect(() => cleanScan({ ...good, tf: '1h' }, 'a')).toThrow(/daily and weekly/);
    expect(() => cleanScan({ ...good, universe: '../etc' }, 'a')).toThrow(/not known/);
    expect(cleanScan({ ...good, name: '<b>x</b>' }, 'a').name).toBe('bx/b');
    expect(knownUniverse('shares-asx-all')).toBe(true); expect(isBigList('shares-asx')).toBe(false);
  });
  it('runs on its day at its time, once, and up to ten minutes late', () => {
    const s = cleanScan({ ...good, when: 'daily', time: '17:00' }, 'a'), at = (weekday: string, h: number, min: number, day = '2026-12-29') => ({ weekday, h, min, day });
    expect(scanDue(s, at('Tue', 16, 59))).toBe(false); expect(scanDue(s, at('Tue', 17, 0))).toBe(true); expect(scanDue(s, at('Tue', 17, 10))).toBe(true); expect(scanDue(s, at('Tue', 17, 11))).toBe(false);
    expect(scanDue(s, at('Sat', 17, 0))).toBe(false); expect(scanDue({ ...s, lastDay: '2026-12-29' }, at('Tue', 17, 0))).toBe(false); expect(scanDue({ ...s, on: false }, at('Tue', 17, 0))).toBe(false);
    const w = { ...s, when: 'weekly' as const }; expect(scanDue(w, at('Sat', 17, 3))).toBe(true); expect(scanDue(w, at('Fri', 17, 3))).toBe(false);
  });
  it('messages only about new matches', async () => {
    const sent: string[] = []; let rows = [row('BHP.AX', ['high-20', 'above-200']), row('CBA.AX', ['above-200'])];
    const scans = new Scans(async (u, tf) => ({ at: 1, tf, universe: u, scanned: rows.length, available: rows.length, rows, problems: [], names: { 'BHP.AX': 'BHP', 'RIO.AX': 'Rio Tinto' } } as ScreenResult), (t, b) => sent.push(`${t} | ${b}`), memory());
    const s = scans.put(good);
    let r = await scans.run(s.id, '2026-12-26');
    expect(r.lastHits).toEqual(['BHP.AX']); expect(r.lastNew).toEqual(['BHP.AX']); expect(r.lastDay).toBe('2026-12-26'); expect(sent).toHaveLength(1); expect(sent[0]).toMatch(/ASX buys: 1 new match \| New: BHP.AX BHP\./);
    r = await scans.run(s.id); expect(sent).toHaveLength(1); expect(r.lastNote).toMatch(/1 of 2 matched, 0 new/); // nothing new: no message
    rows = [...rows, row('RIO.AX', ['high-20', 'above-200'])];
    r = await scans.run(s.id); expect(r.lastNew).toEqual(['RIO.AX']); expect(sent[1]).toMatch(/New: RIO.AX Rio Tinto\. Still matching: BHP.AX BHP\./);
    expect(scanMessage(s as SavedScan, ['A'], [])).toBeNull();
    scans.put({ ...good, id: s.id, name: 'Renamed' }); expect(scans.list()).toHaveLength(1); expect(scans.list()[0]).toMatchObject({ name: 'Renamed', lastHits: ['BHP.AX', 'RIO.AX'] });
    scans.remove(s.id); expect(scans.list()).toHaveLength(0); await expect(scans.run(s.id)).rejects.toThrow(/no longer exists/);
  });
  it('a failed run is recorded, not thrown', async () => {
    const scans = new Scans(async () => { throw new Error('the price service is busy'); }, () => { throw new Error('must not message'); }, memory());
    expect((await scans.run(scans.put(good).id)).lastNote).toMatch(/Could not run: the price service is busy/);
  });
});

describe('whole-market share scan', () => {
  const ASX = 'ASX listed companies as at Tue Dec 29 12:33:35 AEDT 2026\n\nCompany name,ASX code,GICS industry group\n"BHP GROUP LIMITED","BHP","Materials"\n"TINY EXPLORER LIMITED","TNY","Materials"\n"360 CAPITAL REIT","TOT","Equity Real Estate Investment Trusts (REITs)"\n';
  const US = 'Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares\nAAPL|Apple Inc. - Common Stock|Q|N|N|100|N|N\nAACIW|Armada Acquisition Corp. III - Warrant|G|N|N|100|N|N\nAAAP|Pacer Barings CLO Market Flex ETF|G|N|N|100|Y|N\nZVZZT|NASDAQ TEST STOCK|G|Y|N|100|N|N\nFile Creation Time: 1229202612:00|||||||\n';
  it('reads the exchange lists and leaves out funds, warrants and test issues', () => {
    expect(parseAsxList(ASX)).toEqual([['BHP.AX', 'Bhp Group', 'Materials'], ['TNY.AX', 'Tiny Explorer', 'Materials'], ['TOT.AX', '360 Capital REIT', 'Equity Real Estate Investment Trusts (REITs)']]);
    expect(parseUsList(US)).toEqual([['AAPL', 'Apple Inc']]);
    expect(parseUsList('nonsense')).toEqual([]);
  });
  it('keeps shares that trade enough, drops the rest, and survives failures', async () => {
    const day0 = Math.floor(Date.now() / 1000 / 86400) * 86400 - 400 * 86400;
    const chart = (vol: number) => { const t: number[] = [], c: number[] = []; for (let i = 0; i < 400; i++) { t.push(day0 + i * 86400); c.push(20 + i * 0.05); } return { chart: { result: [{ timestamp: t, indicators: { quote: [{ open: c, high: c.map((x) => x + 0.2), low: c.map((x) => x - 0.2), close: c, volume: c.map(() => vol) }], adjclose: [{ adjclose: c }] } }] } }; };
    const fake = (async (url: string) => {
      const u = String(url);
      if (u.includes('asx.com.au')) return new Response(ASX + Array.from({ length: 60 }, (_, i) => `"FILLER ${i} LIMITED","F${String(i).padStart(2, '0')}","Materials"`).join('\n'));
      if (u.includes('BHP.AX')) return new Response(JSON.stringify(chart(1_000_000)));
      if (u.includes('TNY.AX')) return new Response(JSON.stringify(chart(100)));
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const big = new BigScan(fake, 0, memory());
    expect(big.result('shares-asx-all', 'D').note).toMatch(/not been scanned yet/);
    const st = await big.start('shares-asx-all');
    expect(st).toMatchObject({ running: false, total: 63, done: 63, kept: 1 });
    const d = big.result('shares-asx-all', 'D'), w = big.result('shares-asx-all', 'W');
    expect(d.rows.map((r) => r.symbol)).toEqual(['BHP.AX']); expect(d.names).toEqual({ 'BHP.AX': 'Bhp Group' }); expect(d.shares).toBe(true); expect(w.rows).toHaveLength(1);
    expect(d.note).toMatch(/1 shares kept out of 63: 1 trade too little to matter and 61 had no prices/);
    await expect(big.start('shares-asx')).rejects.toThrow(/not a whole-market list/);
    expect(turnover([{ time: 1, open: 1, high: 1, low: 1, close: 2, volume: 100 }])).toBe(200);
  });
});
