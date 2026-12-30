import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dayChange, sparkPath, spreadWords } from '../shared/homerow';

describe("a row on the phone's markets page", () => {
  it('works out the change from the last close, and says nothing without one', () => {
    expect(dayChange(99, 100)).toBeCloseTo(-1); expect(dayChange(undefined, 100)).toBeNull(); expect(dayChange(99, 0)).toBeNull(); expect(dayChange(99)).toBeNull();
  });
  it('shows the gap in price, never below nothing', () => { expect(spreadWords({ bid: 0.64795, ask: 0.64796 }, 5)).toBe('0.00001'); expect(spreadWords({ bid: 2, ask: 1 }, 1)).toBe('0.0'); });
  it('draws the highest price at the top, a flat line in the middle and nothing from one price', () => {
    expect(sparkPath([1, 3, 2])).toBe('M0.0 28.0L50.0 2.0L100.0 15.0'); expect(sparkPath([5, 5])).toBe('M0.0 15.0L100.0 15.0'); expect(sparkPath([5])).toBe(''); expect(sparkPath([NaN, 1])).toBe('');
  });
});

describe('sell and buy prices for the page', () => {
  let app: any, C: any;
  beforeAll(async () => { process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-phone-')); const { App } = await import('../server/app'); C = (await import('../server/feed/ctrader')).CTraderFeed; app = new App(); app.feed.stop(); });
  it('gives sell below buy, and leaves out a market that is not there', () => {
    const q = app.latestQuotes(['AUS200', 'NOPE']); expect(Object.keys(q)).toEqual(['AUS200']); expect(q.AUS200.bid).toBeLessThan(q.AUS200.ask);
  });
  it('never asks the broker, and gives nothing while the feed is down or the market is not streaming', () => {
    const f = Object.create(C.prototype); let asked = 0; f.request = () => { asked++; };
    Object.assign(f, { state: 'live', symbolsByName: new Map([['X', { id: 1 }], ['Y', { id: 2 }]]), spotSubs: new Set([1]), bids: new Map([[1, 100000], [2, 1]]), asks: new Map([[1, 100010], [2, 2]]) });
    expect(f.latest('X')).toEqual({ bid: 1, ask: 1.0001 }); expect(f.latest('Y')).toBeUndefined(); expect(f.latest('Z')).toBeUndefined();
    f.state = 'down'; expect(f.latest('X')).toBeUndefined(); expect(asked).toBe(0);
  });
});
