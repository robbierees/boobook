import { beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Candle } from '../shared/types';
import { PAPER_BREAKEVEN, PAPER_RULES, openPaper, paperGroups, paperLessons, settlePaper, type PaperTrade } from '../shared/paper';

vi.hoisted(() => { process.env.MYCHARTS_DATA = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'paper-')); });

const bar = (time: number, o: number, h: number, l: number, c: number): Candle => ({ time, open: o, high: h, low: l, close: c, volume: 1 });
/** 1-hour candles that each span exactly 10 points, so ATR(14) is 10 and the stop is 15 away. */
const h1 = Array.from({ length: 40 }, (_, i) => bar(i * 3600, 100, 105, 95, 100));
const m15 = [bar(9000, 100, 101, 99, 100)];
const base = { symbol: 'TEST', section: 'Indices', grade: 'A' as const, met: 8, of: 8, missing: [] as string[], m15, h1, at: 9900 };
const after = (...rows: [number, number, number, number][]) => rows.map(([o, h, l, c], i) => bar(9900 + i * 900, o, h, l, c));

describe('paper trades: the fixed rules', () => {
  it('writes a buy down at the 15m close with the stop 1.5 ATR away and the target twice that', () => {
    const t = openPaper({ ...base, direction: 'long' })!;
    expect([t.entry, t.stop, t.target, t.risk, t.from, t.status]).toEqual([100, 85, 130, 15, 9900, 'open']);
  });
  it('mirrors it for a sell', () => {
    const t = openPaper({ ...base, direction: 'short' })!;
    expect([t.entry, t.stop, t.target]).toEqual([100, 115, 70]);
  });
  it('writes nothing down without enough history to size the stop', () => {
    expect(openPaper({ ...base, direction: 'long', h1: h1.slice(0, 10) })).toBeNull();
    expect(openPaper({ ...base, direction: 'long', m15: [] })).toBeNull();
    expect(openPaper({ ...base, direction: 'long', h1: h1.map((c) => ({ ...c, high: 100, low: 100 })) })).toBeNull();   // no movement, no ATR
  });
  it('break-even at a 2R target is one win in three', () => { expect(PAPER_BREAKEVEN).toBeCloseTo(1 / 3, 10); });
});

describe('paper trades: scoring from the candles that followed', () => {
  const long = openPaper({ ...base, direction: 'long' })!, short = openPaper({ ...base, direction: 'short' })!;
  it('a buy that reaches the target first is a win of +2R, and remembers how far it went against first', () => {
    const r = settlePaper(long, after([100, 104, 92.5, 103], [103, 131, 102, 130]), 1e6);
    expect([r.status, r.r, r.worst, r.bars, r.closedAt]).toEqual(['win', 2, 0.5, 2, 9900 + 2 * 900]);
  });
  it('a buy that touches the stop first is a loss of -1R', () => {
    const r = settlePaper(long, after([100, 101, 84.9, 90], [90, 140, 90, 135]), 1e6);
    expect([r.status, r.r, r.bars]).toEqual(['loss', -1, 1]);
  });
  it('one candle touching both stop and target counts as the stop', () => {
    expect(settlePaper(long, after([100, 131, 84, 120]), 1e6).status).toBe('loss');
    expect(settlePaper(short, after([100, 116, 69, 80]), 1e6).status).toBe('loss');
  });
  it('a sell wins when price falls to the target and loses when it rises to the stop', () => {
    expect(settlePaper(short, after([100, 105, 95, 96], [96, 97, 70, 72]), 1e6).status).toBe('win');
    expect(settlePaper(short, after([100, 115, 99, 114]), 1e6).status).toBe('loss');
  });
  it('touching the level exactly counts', () => {
    expect(settlePaper(long, after([100, 130, 99, 129]), 1e6).status).toBe('win');
    expect(settlePaper(long, after([100, 101, 85, 90]), 1e6).status).toBe('loss');
  });
  it('stays open while neither is touched, and ignores candles from before the entry', () => {
    const r = settlePaper(long, [bar(0, 100, 500, 1, 100), ...after([100, 110, 90, 105])], 1234);
    expect([r.status, r.checkedAt, r.r]).toEqual(['open', 1234, undefined]);
  });
  it('runs out of time after the fixed number of candles and is closed at that close', () => {
    const quiet = Array.from({ length: PAPER_RULES.expireBars + 5 }, (_, i) => bar(9900 + i * 900, 100, 110, 96, i === PAPER_RULES.expireBars - 1 ? 107.5 : 100));
    const r = settlePaper(long, quiet, 1e6);
    expect([r.status, r.r, r.bars]).toEqual(['expired', 0.5, PAPER_RULES.expireBars]);
    expect(settlePaper(long, quiet.slice(0, PAPER_RULES.expireBars - 1), 1e6).status).toBe('open');
    const s = settlePaper(short, quiet, 1e6);
    expect([s.status, s.r]).toEqual(['expired', -0.5]);
  });
  it('never uses a later candle once it has closed, and leaves a closed one alone', () => {
    const won = settlePaper(long, after([100, 131, 99, 130]), 1e6);
    expect(settlePaper(won, after([100, 131, 99, 130], [130, 131, 1, 2]), 2e6)).toBe(won);
  });
});

describe('paper trades: the record', () => {
  const mk = (i: number, over: Partial<PaperTrade>): PaperTrade => ({ id: `p${i}`, symbol: `S${i}`, section: 'Forex', direction: 'long', grade: 'A', met: 8, of: 8, missing: [], at: i, from: i, entry: 1, stop: 0.9, target: 1.2, risk: 0.1, status: 'win', r: 2, ...over });
  const list = [
    ...Array.from({ length: 6 }, (_, i) => mk(i, {})),
    ...Array.from({ length: 4 }, (_, i) => mk(10 + i, { status: 'loss', r: -1 })),
    ...Array.from({ length: 5 }, (_, i) => mk(20 + i, { grade: 'B', met: 6, missing: ['zone'], status: 'loss', r: -1, section: 'Indices', direction: 'short' })),
    mk(30, { grade: 'B', missing: ['zone', 'trigger'], status: 'expired', r: 0.5, section: 'Indices' }),
    mk(40, { status: 'open', r: undefined }),
  ];
  const g = paperGroups(list, { zone: 'Kill zone' }), by = (k: string) => g.find((x) => x.key === k)!;
  it('counts closed set-ups only, by grade, direction, market kind and missing condition', () => {
    expect([by('all').n, by('all').win, by('all').loss, by('all').expired]).toEqual([16, 6, 9, 1]);
    expect([by('grade:A').n, by('grade:A').rate]).toEqual([10, 0.6]);
    expect([by('grade:B').n, by('grade:B').win, by('grade:B').rate]).toEqual([6, 0, 0]);
    expect(by('dir:short').n).toBe(5); expect(by('section:Indices').n).toBe(6); expect(by('section:Forex').n).toBe(10);
    expect([by('missing:none').n, by('missing:zone').n, by('missing:trigger').n]).toEqual([10, 6, 1]);
    expect(by('missing:zone').label).toBe('Without: Kill zone');
  });
  it('works the average result out in R across every closed one', () => {
    expect(by('grade:A').avgR).toBe(0.8);                 // (6 x 2 - 4) / 10
    expect(by('all').avgR).toBe(Number(((12 - 9 + 0.5) / 16).toFixed(2)));
  });
  it('gives the AI plain lines, leaves tiny groups out and marks small ones', () => {
    const lines = paperLessons(g);
    expect(lines.some((l) => l.startsWith('Grade A: 10 closed, 6 reached target and 4 hit the stop (60% of the decided ones won), average +0.8R'))).toBe(true);
    expect(lines.every((l) => l.includes('[small sample: do not lean on it]'))).toBe(true);     // nothing here has 20 yet
    expect(lines.some((l) => l.startsWith('Grade B'))).toBe(false);                             // 6 is under the bar of 8
    expect(paperLessons(paperGroups([], {}))).toEqual([]);
    const big = paperGroups(Array.from({ length: 25 }, (_, i) => mk(i, {})), {});
    expect(paperLessons(big)[0]).toBe('Every set-up: 25 closed, 25 reached target and 0 hit the stop (100% of the decided ones won), average +2R');
  });
});

describe('the paper book on the server', () => {
  let PaperBook: any, App: any, app: any, clock = 9900;
  beforeAll(async () => { ({ App } = await import('../server/app')); ({ PaperBook } = await import('../server/paper')); app = new App(); app.feed.stop(); });
  const grade = (g: string, met: number, miss: string[] = []) => ({ direction: 'long', grade: g, met, of: 8, missing: [], blockers: [], checks: ['a', 'b', 'zone'].map((id) => ({ id, name: id, met: !miss.includes(id), detail: '' })) });
  const row = (symbol: string, long: any, short: any, quiet = false) => ({ symbol, at: clock, quiet, long, short });

  it('writes down A and B set-ups, one at a time per market and direction, and not C', () => {
    const book = new PaperBook(app, () => clock, 'paper-t1');
    book.names([{ name: 'AG.US', description: 'First Majestic Silver Corp' }]);
    book.see(row('EURUSD', grade('A', 8), grade('C', 3)), m15, h1);
    book.see(row('EURUSD', grade('A', 8), grade('C', 3)), m15, h1);                 // again: nothing new
    book.see(row('AG.US', grade('B', 6, ['zone']), grade('C', 2)), m15, h1);
    book.see(row('XAUUSD', grade('A', 8), grade('A', 8), true), m15, h1);            // market shut: nothing
    const all = book.all();
    expect(all.map((t: PaperTrade) => `${t.symbol} ${t.direction} ${t.grade} ${t.section}`)).toEqual(['EURUSD long A Forex', 'AG.US long B Shares and other']);
    expect(all[1].missing).toEqual(['zone']);
  });
  it('scores an open one when later candles arrive, keeps it on disk, and waits before writing the same one again', () => {
    const book = new PaperBook(app, () => clock, 'paper-t2');
    book.see(row('EURUSD', grade('A', 8), grade('C', 3)), m15, h1);
    clock = 9900 + 1800;
    book.see(row('EURUSD', grade('A', 8), grade('C', 3)), [...m15, ...after([100, 131, 99, 130])], h1);
    expect(book.all().map((t: PaperTrade) => [t.status, t.r])).toEqual([['win', 2]]);   // closed, and not re-opened inside the wait
    expect(new PaperBook(app, () => clock, 'paper-t2').all()).toHaveLength(1);
    clock += PAPER_RULES.cooldownSeconds + 60;
    book.see(row('EURUSD', grade('A', 8), grade('C', 3)), [bar(clock - 900, 100, 101, 99, 100)], h1);
    expect(book.all()).toHaveLength(2);
    const v = book.view();
    expect([v.open, v.closed, v.groups[0].win]).toEqual([1, 1, 1]);
    expect(book.view('Crypto').closed).toBe(0);
  });
  it('does not score from candles that do not reach back to the entry', () => {
    const book = new PaperBook(app, () => clock, 'paper-t3');
    book.see(row('GBPUSD', grade('A', 8), grade('C', 3)), [bar(50000, 100, 101, 99, 100)], h1);
    book.settle('GBPUSD', [bar(90000, 100, 200, 1, 100)]);                              // a window that starts long after the entry
    expect(book.all()[0].status).toBe('open');
  });
  it('the sweep scores markets the scan has stopped asking about', async () => {
    const book = new PaperBook(app, () => clock, 'paper-t4');
    book.see(row('USDJPY', grade('A', 8), grade('C', 3)), m15, h1);
    const asked: string[] = [];
    app.closedCandles = async (s: string, tf: string, n: number) => { asked.push(`${s}|${tf}|${n}`); return [...m15, ...after([100, 101, 80, 82])]; };
    clock += 2 * 3600;
    await book.sweep();
    expect(asked).toEqual([`USDJPY|15m|${PAPER_RULES.expireBars + 40}`]);
    expect(book.all()[0].status).toBe('loss');
    await book.sweep(); expect(asked).toHaveLength(1);                                   // nothing open, nothing asked
  });
  it('tells the AI nothing until there is enough, then gives the record with the rules', () => {
    const book = new PaperBook(app, () => clock, 'paper-t5');
    expect(book.forAi()).toBeNull();
    for (let i = 0; i < 9; i++) { book.see(row(`M${i}`, grade('A', 8), grade('C', 3)), m15, h1); book.settle(`M${i}`, [...m15, ...after([100, 131, 99, 130])]); }
    const ai = book.forAi();
    expect(ai.record[0]).toContain('Every set-up: 9 closed, 9 reached target');
    expect(ai.what_this_is).toContain('No real orders');
  });
  it('each kind of market has its own room, with some kept for grade A', () => {
    const book = new PaperBook(app, () => clock, 'paper-t8');
    for (let i = 0; i < 60; i++) book.see(row(`SH${i}.US`, grade('B', 6, ['zone']), grade('C', 3)), m15, h1);
    const count = () => { const o = book.all().filter((t: PaperTrade) => t.status === 'open'); return [o.filter((t: PaperTrade) => t.section === 'Shares and other' && t.grade === 'B').length, o.filter((t: PaperTrade) => t.section === 'Shares and other' && t.grade === 'A').length, o.filter((t: PaperTrade) => t.section === 'Forex').length]; };
    expect(count()).toEqual([PAPER_RULES.perSectionB, 0, 0]);                       // grade B stops early
    for (let i = 0; i < 60; i++) book.see(row(`SA${i}.US`, grade('A', 8), grade('C', 3)), m15, h1);
    expect(count()).toEqual([PAPER_RULES.perSectionB, PAPER_RULES.perSection - PAPER_RULES.perSectionB, 0]);   // grade A fills the rest
    book.see(row('EURUSD', grade('B', 6, ['zone']), grade('C', 3)), m15, h1);
    expect(count()[2]).toBe(1);                                                     // a full shares book does not stop forex
  });
  it('a backup brings the record back and drops anything malformed', () => {
    const a = new PaperBook(app, () => clock, 'paper-t6');
    a.see(row('NZDUSD', grade('A', 8), grade('C', 3)), [bar(clock - 900, 100, 101, 99, 100)], h1);
    const b = new PaperBook(app, () => clock, 'paper-t7');
    b.restore([...a.all(), { id: 'x', symbol: 'BAD' }, null, { ...a.all()[0], id: 'neg', risk: -1 }]);
    expect(b.all().map((t: PaperTrade) => t.symbol)).toEqual(['NZDUSD']);
    expect(new PaperBook(app, () => clock, 'paper-t7').all()).toHaveLength(1);
  });
});
