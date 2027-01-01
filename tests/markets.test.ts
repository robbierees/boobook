import { describe, expect, it } from 'vitest';
import { sectionOf } from '../shared/markets';

describe('favourites sections', () => {
  it('sorts common symbols into the right market section', () => {
    for (const n of ['AUS200', 'US500', 'JPN225', 'HK50', 'NAS100', 'US30', 'GER40', 'UK100']) expect(sectionOf(n), n).toBe('Indices');
    for (const n of ['EURUSD', 'AUDUSD', 'USDJPY', 'GBPAUD']) expect(sectionOf(n), n).toBe('Forex');
    for (const n of ['AAPL.US-24', 'ABT.US-24', 'TSLA.US', 'BHP.AX']) expect(sectionOf(n), n).toBe('Shares and other');
    for (const n of ['XAUUSD', 'XAGUSD', 'Gold']) expect(sectionOf(n), n).toBe('Metals');
    for (const n of ['SpotCrude', 'SpotBrent', 'XTIUSD', 'NatGas']) expect(sectionOf(n), n).toBe('Energy');
    for (const n of ['BTCUSD', 'ETHUSD']) expect(sectionOf(n), n).toBe('Crypto');
    expect(sectionOf('BHP.AX')).toBe('Shares and other');
    expect(sectionOf('STOXX', 'Euro Stoxx Index')).toBe('Indices');
    // a miner's share is a share, whatever metal is in the company's name
    expect(sectionOf('AG.US', 'First Majestic Silver Corp')).toBe('Shares and other');
    expect(sectionOf('NEM.AU', 'Newmont Corporation gold miner')).toBe('Shares and other');
    expect(sectionOf('XOM.US-24', 'Exxon Mobil crude oil and natural gas')).toBe('Shares and other');
    expect(sectionOf('XAUUSD', 'Gold vs US Dollar')).toBe('Metals');
  });
});

import { exchangeOf, exchangeList, exchangeListName, exchangesIn, isExchangeList } from '../shared/markets';
import { knownUniverse } from '../shared/scans';
import { MARKET_TEMPLATES } from '../shared/desktemplates';
describe('broker shares by exchange', () => {
  it('reads the exchange after the dot, with or without a contract number', () => {
    expect(exchangeOf('TWE.AU')).toBe('AU'); expect(exchangeOf('AAPL.US-24')).toBe('US'); expect(exchangeOf('0700.HK')).toBe('HK'); expect(exchangeOf('bhp.au')).toBe('AU');
    expect(exchangeOf('AUS200')).toBeNull(); expect(exchangeOf('EURUSD')).toBeNull(); expect(exchangeOf('')).toBeNull();
  });
  it('names a list per exchange and counts which ones a broker has', () => {
    expect(exchangeList('au')).toBe('ex:AU'); expect(isExchangeList('ex:AU')).toBe(true); expect(isExchangeList('ex:')).toBe(false); expect(isExchangeList('Shares and other')).toBe(false);
    expect(exchangeListName('ex:AU')).toBe('Australian shares at your broker'); expect(exchangeListName('ex:ZZ')).toBe('ZZ shares at your broker');
    expect(exchangesIn(['1347.HK', '0700.HK', 'TWE.AU', 'AUS200', 'AAPL.US', 'BHP.AU', 'CBA.AU'])).toEqual(['AU', 'HK', 'US']);
    expect(knownUniverse('ex:AU')).toBe(true);
  });
  it('the ASX workspace template asks for Australian shares, not every share', () => {
    const boxes = MARKET_TEMPLATES.find((t) => t.id === 'm-asx')!.boxes, movers = boxes.filter((b) => b[0] === 'movers');
    expect(boxes.some((b) => b[0] === 'asxday')).toBe(true); for (const b of movers) expect(b[5]).toEqual({ list: 'ex:AU' }); // the summary reads the ASX only
  });
});
