// Every strategy and every model names the page it came from, and the models give the published answers.
import { readFileSync, readdirSync } from 'node:fs'; import { describe, expect, it } from 'vitest';
import { SETUPS, registerStrategy } from '../shared/engine/backtest'; import { armsOf, badAverage, growthAt, kelly } from '../shared/models'; import { MODEL_REFS, STRATEGY_REFS } from '../shared/references';
for (const f of readdirSync('shared/strategies/plugins')) if (f.endsWith('.ts')) registerStrategy((await import(`../shared/strategies/plugins/${f}`)).default);
describe('references', () => {
  it('every strategy has one', () => { expect(SETUPS.map((s) => s.id).filter((id) => !STRATEGY_REFS[id])).toEqual([]); expect(Object.keys(STRATEGY_REFS).filter((id) => !SETUPS.some((s) => s.id === id))).toEqual([]); });
  it('every model card has one, except the two that are not built', () => { const used = [...readFileSync('web/src/Tips.tsx', 'utf8').matchAll(/ model="([^"]+)"/g)].map((m) => m[1]); expect(used.filter((m) => !MODEL_REFS[m])).toEqual(['Kyle’s lambda', 'Avellaneda-Stoikov']); expect(Object.keys(MODEL_REFS).filter((m) => !used.includes(m))).toEqual([]); });
  it('every link is a full address', () => { for (const r of [...Object.values(STRATEGY_REFS), ...Object.values(MODEL_REFS)]) { expect(r.url).toMatch(/^https:\/\/[^/]+\/.+/); expect(r.checked.length).toBeGreaterThan(20); } });
  it('Kelly: 60% at even money is a 20% stake', () => { expect(kelly(0.6, 1)).toBeCloseTo(0.2, 9); expect(growthAt(0.6, 1, 0.2)).toBeCloseTo(2.034, 2); });
  it('CVaR: the worked example', () => { const l = [...Array(10).fill(-100), ...Array(30).fill(-20), ...Array(40).fill(0), ...Array(20).fill(50)]; expect([0.05, 0.1, 0.2, 0.4].map((q) => badAverage(l, q))).toEqual([100, 100, 60, 40]); });
  it('Thompson sampling: 82%, 0% and 18%', () => { const a = armsOf([{ name: '1', won: 600, n: 1000 }, { name: '2', won: 400, n: 1000 }, { name: '3', won: 1, n: 3 }], 40000); const by = (n: string) => a.find((x) => x.name === n) as any; const share = (n: string) => Number(by(n).share); expect(share('1')).toBeGreaterThan(79); expect(share('2')).toBeLessThan(2); expect(share('3')).toBeLessThan(21); });
});
