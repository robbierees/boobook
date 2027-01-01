// Bringing in trades from a broker's file. The layouts are the ones published guides describe; every trade here is made up for the test.
import { describe, expect, it } from 'vitest';
import { codeOf, dayOf, findLayout, heldFrom, joinFiles, lacking, parseCsv, readFile } from '../shared/tradeimport';
import { mergeHoldings, type Holding } from '../shared/holdings';

const read = (text: string) => { const rows = parseCsv(text), l = findLayout(rows)!; return { l, r: readFile(rows, l) }; };
const LEDGER = 'Date,Reference,Details,Debit($),Credit($),Balance($)\r\n15/02/2025,C3,S 40 CBA @ 120.00,,4790.05,1.00\r\n03/02/2025,R1,Direct Transfer - Payee,,10000.00,2.00\r\n02/01/2025,C2,B 100 CBA @ 110.00,11019.95,,3.00\r\n01/01/2025,C1,"B 1,000 VAS @ 90.50",90519.95,,4.00\r\n';
const CONFIRM = 'Order Number,Trade Date,Buy/ Sell,Security,Units,Average Price ($),Brokerage (inc GST.),Net Proceeds ($),Settlement Date\nN1,10/03/2025,Buy,BHP,100,40.00,19.95,"4,019.95",12/03/2025\nN2,11/03/2025,Buy,BHP,300,44.00,29.95,"13,229.95",13/03/2025\nN3,20/04/2025,Sell,BHP,200,50.00,29.95,"9,970.05",22/04/2025\n';
const CMC = 'AsxCode,Confirmation Number,Order Type,Trade Date,Settlement Date,Price,Quantity,Brokerage,GST,Consideration\nWBC,1,Buy,01/07/2025,03/07/2025,30.5,50,11,1.1,1525\nWBC,2,Sell,02/07/2025,04/07/2025,31,50,11,1.1,1550\n';

describe('reading a broker\'s file', () => {
  it('reads CommSec account transactions, newest first, and leaves the cash rows out', () => {
    const { l, r } = read(LEDGER); expect(l.from).toBe('CommSec account transactions'); expect(r.trades.length).toBe(3); expect(r.other).toBe(1); expect(r.unread).toEqual([]);
    expect(heldFrom(r.trades, [], 'asx').held).toMatchObject([{ ticker: 'CBA.AX', qty: 60, cost: 110, bought: '2025-01-02', incomplete: false }, { ticker: 'VAS.AX', qty: 1000, cost: 90.5, bought: '2025-01-01' }]);
  });
  it('reads CommSec confirmations and keeps the average paid after a part sale', () => {
    const { l, r } = read(CONFIRM); expect(l.from).toBe('CommSec confirmations'); expect(heldFrom(r.trades, [], 'asx').held).toMatchObject([{ ticker: 'BHP.AX', qty: 200, cost: 43, buys: 2, sells: 1 }]); // (100 x 40 + 300 x 44) / 400
  });
  it('reads CMC Invest and says what was sold completely', () => { const { l, r } = read(CMC); expect(l.from).toBe('CMC Invest confirmations'); expect(heldFrom(r.trades, [], 'asx')).toEqual({ held: [], gone: ['WBC.AX'] }); });
  it('sees that a nabtrade file has no number of shares, and never makes one up', () => {
    const { l } = read('Confirmations report\nCode,Date,Movement Type,Confirmation Number,Transaction Price,Settlement Amount (AUD)\nBHP,01/07/2025,Buy,9,40,4019.95\n'); expect(l).toMatchObject({ from: 'nabtrade confirmations', header: 1 }); expect(lacking(l)).toEqual(['units']);
  });
  it('reads a plain list of holdings, and a file it has never seen once the columns are chosen', () => {
    const a = read('Code;Units;Average Price\nBHP;10;40\nBHP;30;44\nTotal;40;\n'); expect(a.l.kind).toBe('holdings'); expect(heldFrom([], a.r.held, 'asx').held).toMatchObject([{ ticker: 'BHP.AX', qty: 40, cost: 43 }]);
    const rows = parseCsv('When\tWhat\tWay\tHow many\tEach\n1 Mar 2025\tAAPL\tBought\t3\t$200.10\n'); const l = { from: 'x', header: 0, kind: 'trades' as const, cols: { date: 0, code: 1, side: 2, units: 3, price: 4 } };
    expect(heldFrom(readFile(rows, l).trades, [], 'us').held).toMatchObject([{ ticker: 'AAPL', qty: 3, cost: 200.1, bought: '2025-03-01' }]);
  });
  it('marks a share as incomplete when more was sold than bought, and never shows a minus holding', () => {
    const { r } = read(CONFIRM.replace('N3,20/04/2025,Sell,BHP,200', 'N3,20/04/2025,Sell,BHP,900')); expect(heldFrom(r.trades, [], 'asx').held).toMatchObject([{ ticker: 'BHP.AX', qty: 0, incomplete: true }]);
  });
  it('lists rows it cannot read instead of skipping them quietly', () => { const { r } = read(CONFIRM + 'N4,31/02/2025,Buy,BHP,5,40,,,\nN5,01/05/2025,Buy,SANTOS LIMITED,5,7,,,\nN6,01/05/2025,Buy,BHP,,7,,,\n'); expect(r.unread.length).toBe(3); expect(r.trades.length).toBe(3); });
  it('counts a trade once when two files overlap, but twice when one file has it twice', () => {
    const a = read(CONFIRM).r, same = read(CONFIRM.replace('N2,11/03/2025,Buy,BHP,300,44.00', 'N1,10/03/2025,Buy,BHP,100,40.00')).r; expect(joinFiles([a, a]).length).toBe(3); expect(joinFiles([same]).length).toBe(3); expect(joinFiles([a, same]).length).toBe(4);
  });
  it('reads dates day first, unless the file shows it is month first', () => {
    expect([dayOf('03/04/2025'), dayOf('3/4/25'), dayOf('2025-04-03'), dayOf('3-Apr-2025'), dayOf('31/02/2025'), dayOf('13/13/2025')]).toEqual(['2025-04-03', '2025-04-03', '2025-04-03', '2025-04-03', '', '']);
    const r = read('Date,Code,Type,Quantity,Price\n04/03/2025,AAPL,Buy,1,1\n04/25/2025,AAPL,Buy,1,1\n').r; expect(r.trades.map((t) => t.day)).toEqual(['2025-04-03', '2025-04-25']);
  });
  it('takes a share code but never half a company name', () => { expect(['BHP', 'bhp.asx', 'ASX:BHP', 'BHP Group (BHP)', 'BHP - BHP Group', 'SANTOS LTD', 'BHP GROUP', '123'].map(codeOf)).toEqual(['BHP', 'BHP', 'BHP', 'BHP', 'BHP', '', '', '']); });
});
describe('adding them to Holdings', () => {
  const mine: Holding[] = [{ id: 'a', ticker: 'BHP.AX', qty: 1, cost: 2, note: 'keep me', rule: 'ma', ruleValue: 200 }, { id: 'b', ticker: 'BHP.AX', qty: 5, cost: 9 }, { id: 'c', ticker: 'CSL.AX', qty: 7, cost: 300 }]; let n = 0; const id = () => `n${n++}`;
  it('replaces a share already listed, keeps its note and exit rule, and leaves the others alone', () => {
    const r = mergeHoldings(mine, [{ ticker: 'BHP.AX', qty: '200', cost: '43' }, { ticker: 'VAS.AX', qty: 10, cost: 90, bought: '2025-01-01' }], id);
    expect(r).toMatchObject([{ id: 'a', ticker: 'BHP.AX', qty: 200, cost: 43, note: 'keep me', rule: 'ma', ruleValue: 200 }, { id: 'c', qty: 7 }, { ticker: 'VAS.AX', qty: 10, bought: '2025-01-01' }]); expect(r.length).toBe(3); expect(mine.length).toBe(3);
    expect(mergeHoldings(r, [{ ticker: 'BHP.AX', qty: '200', cost: '43' }], id)).toEqual(r); // the same file again changes nothing
  });
  it('changes nothing when one row is wrong', () => { expect(() => mergeHoldings(mine, [{ ticker: 'VAS.AX', qty: 10, cost: 90 }, { ticker: 'CBA.AX', qty: '', cost: 1 }], id)).toThrow(/CBA\.AX.*Nothing was added/s); expect(() => mergeHoldings(mine, [], id)).toThrow(/Tick at least one/); });
});
