import { describe, expect, it } from 'vitest';
import { nextAlertLook } from '../server/watch';

const a = (symbol: string, triggeredAt: number, owner = 'ai') => ({ symbol, owner, active: false, triggeredAt });
describe('AI looks started by its own alerts', () => {
  it('looks once a market each 15 minutes, keeps a later alert waiting, and does not hold up other markets', () => {
    const looked = new Map<string, number>();
    expect(nextAlertLook([a('DIS', 1010)], looked, 1000, 1020)?.symbol).toBe('DIS');
    looked.set('DIS', 1020);
    expect(nextAlertLook([a('DIS', 1010), a('DIS', 1200)], looked, 1000, 1210)).toBeUndefined();
    expect(nextAlertLook([a('DIS', 1200), a('AUS200', 1205)], looked, 1000, 1210)?.symbol).toBe('AUS200');
    expect(nextAlertLook([a('DIS', 1200)], looked, 1000, 1920)?.symbol).toBe('DIS');
  });
  it("ignores the user's own alerts, waiting ones and those from before the server started", () => {
    expect(nextAlertLook([a('DIS', 1010, 'user'), { ...a('DIS', 1010), active: true }, a('DIS', 900)], new Map(), 1000, 5000)).toBeUndefined();
  });
});
