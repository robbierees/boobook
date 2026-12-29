// My trade journal: entries are tidied, pictures must be real JPEGs, and the sums are right.
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanEntry, journalStats, type JournalEntry } from '../shared/myjournal';

const e = (over: Partial<JournalEntry>): JournalEntry => ({ id: 'j-abc123', time: 1000, symbol: 'AUS200', tf: '15m', side: 'long', result: 'win', r: 2, setup: 'retest', note: '', shot: false, ...over });

describe('journal entries', () => {
  it('tidies what the screen sends', () => {
    const c = cleanEntry({ id: 'j-abc123', symbol: ' AUS200 ', tf: '15m', side: 'sideways', result: 'jackpot', r: '2.456', setup: 'x'.repeat(100), note: 'a\u0000b', time: 'soon' }, 5000);
    expect(c).toMatchObject({ symbol: 'AUS200', side: 'none', result: 'idea', r: 2.46, time: 5000, note: 'ab', shot: false }); expect(c.setup).toHaveLength(60);
    expect(cleanEntry({ id: 'j-abc123', symbol: 'X', r: '' }, 1).r).toBeNull(); expect(cleanEntry({ id: 'j-abc123', symbol: 'X', r: 9999 }, 1).r).toBe(100);
    expect(() => cleanEntry({ id: '../../etc', symbol: 'X' }, 1)).toThrow(); expect(() => cleanEntry({ id: 'j-abc123', symbol: '' }, 1)).toThrow(); expect(() => cleanEntry(null, 1)).toThrow();
  });
  it('counts finished trades only, overall and by set-up and market', () => {
    const s = journalStats([e({ id: 'a-11111', r: 2 }), e({ id: 'b-11111', result: 'loss', r: -1 }), e({ id: 'c-11111', result: 'loss', r: -1, setup: 'Breakout', symbol: 'US500' }), e({ id: 'd-11111', result: 'even', r: 0 }), e({ id: 'e-11111', result: 'idea', r: null }), e({ id: 'f-11111', result: 'open', r: null }), e({ id: 'g-11111', result: 'win', r: null, setup: 'RETEST' })]);
    expect(s.entries).toBe(7); expect(s.overall).toMatchObject({ trades: 5, wins: 2, losses: 2, winPct: 50, avgR: 0, totalR: 0 });
    expect(s.bySetup.find((b) => b.name === 'retest')).toMatchObject({ trades: 4, wins: 2, losses: 1, winPct: 67, avgR: 0.33, totalR: 1 }); // tags match whatever the capitals
    expect(s.bySymbol.find((b) => b.name === 'US500')).toMatchObject({ trades: 1, winPct: 0, avgR: -1 });
    expect(journalStats([e({ result: 'idea' })]).overall).toMatchObject({ trades: 0, winPct: null, avgR: null });
  });
});

describe('the journal on disk', () => {
  let j: any, dir: string;
  const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')}`;
  beforeAll(async () => {
    dir = process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-journal-'));
    const { MyJournal } = await import('../server/myjournal');
    j = new MyJournal();
  });
  it('saves an entry with its picture and gives the picture back', () => {
    const saved = j.put({ id: 'j-one111', symbol: 'AUS200', tf: '1h', result: 'open', note: 'first' }, jpeg);
    expect(saved.shot).toBe(true); expect(fs.existsSync(path.join(dir, 'journal-shots', 'j-one111.jpg'))).toBe(true);
    expect([...j.shot('j-one111')]).toEqual([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    expect(j.shot('j-nothere')).toBeNull(); expect(j.shot('../settings')).toBeNull();
  });
  it('editing the result keeps the picture; a new entry without one has none', () => {
    expect(j.put({ id: 'j-one111', symbol: 'AUS200', tf: '1h', result: 'win', r: 1.5, note: 'first' }).shot).toBe(true);
    expect(j.put({ id: 'j-two222', symbol: 'US500', shot: true }).shot).toBe(false); // saying there is a picture does not make one
    expect(j.list().entries).toHaveLength(2); expect(j.list().stats.overall).toMatchObject({ trades: 1, wins: 1, avgR: 1.5 });
  });
  it('refuses a picture that is not a JPEG', () => {
    expect(() => j.put({ id: 'j-bad3333', symbol: 'X' }, 'data:text/html;base64,PGI+')).toThrow();
    expect(() => j.put({ id: 'j-bad3333', symbol: 'X' }, `data:image/jpeg;base64,${Buffer.from('<script>').toString('base64')}`)).toThrow();
    expect(j.list().entries).toHaveLength(2);
  });
  it('deleting an entry deletes its picture, and it all survives a restart', async () => {
    const { MyJournal } = await import('../server/myjournal');
    expect(new MyJournal().list().entries.map((x: JournalEntry) => x.id).sort()).toEqual(['j-one111', 'j-two222']);
    expect(j.remove('j-one111')).toBe(true); expect(j.remove('j-one111')).toBe(false);
    expect(fs.existsSync(path.join(dir, 'journal-shots', 'j-one111.jpg'))).toBe(false); expect(j.list().entries).toHaveLength(1);
  });
});
