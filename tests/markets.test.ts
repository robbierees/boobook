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
