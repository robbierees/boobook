// The journal must never lose a result, invent one, or push out the owner's own words.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fillJournal, patchEntry, trimJournal, type JournalEntry } from '../shared/myjournal';
import type { BotTrades } from '../shared/types';

const P = (o = {}): any => ({ id: 'p1', kind: 'position', symbol: 'AUS200', side: 'buy', volume: 2, price: 100, stopLoss: 95, openedAt: 1000, ...o });
const D = (o = {}): any => ({ id: 'd1', positionId: 'p1', symbol: 'AUS200', side: 'sell', volume: 2, price: 110, time: 2000, closing: true, entryPrice: 100, profit: 20, ...o });
const T = (positions: any[], deals: any[], o: Partial<BotTrades> = {}): BotTrades => ({ at: 1010, positions, deals, currency: 'AUD', accountKind: 'demo', ...o });
const step = (have: JournalEntry[], t: BotTrades) => { const ch = fillJournal(have, t, 500); return [...ch, ...have.filter((e) => !ch.some((x) => x.id === e.id))]; };

describe('filling in', () => {
  it('is not finished until every part of the trade is accounted for', () => {
    let j = step([], T([P()], [])); j = step(j, T([], [D({ volume: 1 })])); expect(j[0]).toMatchObject({ result: 'open', auto: { gone: true } }); expect(j[0].auto!.done).toBeUndefined();
    j = step(j, T([], [D({ volume: 1 }), D({ id: 'd2', volume: 1, price: 90, profit: -10 })])); expect(j[0]).toMatchObject({ result: 'even', auto: { done: true, exit: 100, profit: 10 } });
  });
  it('never says a trade has gone when the list of fills could not be read', () => { const j = step([], T([P()], [])); expect(fillJournal(j, T([], [], { dealsMissing: true }), 500)).toHaveLength(0); });
  it('gives no R when the stop was first seen long after the trade began', () => {
    let j = step([], T([P({ stopLoss: 99 })], [], { at: 90000 })); j = step(j, T([], [D()], { at: 90100 })); expect(j[0]).toMatchObject({ result: 'win', r: null, auto: { stopLate: true, profit: 20 } });
  });
  it('keeps two accounts apart, and leaves old entries where they are', () => {
    let j = step([], T([P()], [])); j = step(j, T([P()], [], { account: 'oanda-demo' })); expect(j.map((e) => e.auto!.account).sort()).toEqual(['demo', 'oanda-demo']); expect(fillJournal(j, T([P()], [], { account: 'demo' }), 500)).toHaveLength(0);
  });
});
describe('your own words', () => {
  it('a note saved from an old screen does not undo the result that was filled in meanwhile', async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-jf-')); const { MyJournal } = await import('../server/myjournal'), m = new MyJournal(), now = Math.floor(Date.now() / 1000);
    m.fill(T([P({ openedAt: now })], [], { at: now })); const old = m.list().entries[0]; m.fill(T([], [D({ time: now + 9 })], { at: now + 9 })); m.change(old.id, { note: 'why' });
    expect(m.list().entries[0]).toMatchObject({ note: 'why', result: 'win', r: 2, auto: { done: true } }); expect(() => m.change('j-nothere', {})).toThrow(/not there/);
    expect(m.fill(T([P({ id: 'p2' })], [], { accountKind: 'pretend' }))).toBe(0);
  });
  it('only the named fields change', () => { const e = step([], T([P()], []))[0]; expect(patchEntry(e, { note: 'x', symbol: 'HACK', auto: null })).toMatchObject({ note: 'x', symbol: 'AUS200', auto: { pos: 'p1' } }); });
  it('entries the app wrote make room, yours never do', () => {
    const e = (i: number, o = {}): any => ({ id: `e${i}`, time: i, symbol: 'X', tf: '', side: 'long', result: 'win', r: 1, setup: '', note: '', shot: false, ...o }), auto = { auto: { done: true } };
    const r = trimJournal([e(1), e(2, auto), e(3, { ...auto, note: 'mine' }), e(4, auto)], 2); expect(r.gone.map((x) => x.id)).toEqual(['e2', 'e4']); expect(r.keep.map((x) => x.id)).toEqual(['e1', 'e3']);
  });
});
