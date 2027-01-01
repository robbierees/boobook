import { describe, expect, it } from 'vitest';
import { App } from '../server/app';
import { holidayOn } from '../shared/specialdays';
import { DEFAULT_SETTINGS } from '../shared/types';

describe('a brand new copy', () => {
  it('opens on real crypto prices, and gets the usual markets with its first broker', () => {
    const modes: string[] = [], me = Object.assign(Object.create(App.prototype), { settings: structuredClone(DEFAULT_SETTINGS), workspace: { panels: [{ symbol: 'BTCUSDT' }] }, useFeed: (m: string) => { modes.push(m); } });
    me.startOnRealPrices();
    expect(modes).toEqual(['crypto']);
    expect(me.settings.watchlist.every((s: string) => s.endsWith('USDT'))).toBe(true);
    expect(DEFAULT_SETTINGS.watchlist).toContain('AUS200'); // the defaults themselves are not touched
  });
});
describe('holidays', () => {
  it('knows a city is shut on its own date', () => {
    const t = Date.UTC(2027, 0, 1, 9) / 1000;
    expect(holidayOn('UK', t)).toBeTruthy(); expect(holidayOn('US', t)).toBeTruthy(); // 4am in New York is already New Year's Day
    expect(holidayOn('UK', Date.UTC(2027, 0, 6, 9) / 1000)).toBeUndefined();
  });
});
