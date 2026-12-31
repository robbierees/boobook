import { describe, expect, it } from 'vitest';
import { headOf, type Happened, type Step } from '../shared/happened';
const step = (x: Partial<Step>): Step => ({ n: 40, up: 26, apart: 40, mid: 0, q1: 0, q3: 0, best: 0, worst: 0, hi: 0, lo: 0, top: 0, bottom: 0, odds: {} as never, usual: { n: 900, pct: 52, mid: 0 }, verdict: 'usual', recent: { n: 0, up: 0 }, ...x });
const of = (s: Step | null, k = 2) => { const steps: (Step | null)[] = Array(12).fill(null); steps[k] = s; return headOf({ steps } as Happened, k); };
describe('the one-line answer', () => {
  it('gives the count and what is usual, and never calls an ordinary result a signal', () => {
    expect(of(step({}))).toBe('It has happened 40 times. By the next close price was higher 26 of 40 times (65%). Usual is 52%, so this is not clearly different.');
    expect(of(step({ verdict: 'more' }), 0)).toContain('1 hour later price was higher 26 of 40 times (65%). That is more often than usual (52%).');
    expect(of(step({ verdict: 'less', up: 10 }), 6)).toContain('5 closes later price was higher 10 of 40 times (25%). That is less often than usual (52%).');
  });
  it('says plainly when there are too few, or none', () => {
    expect(of(step({ n: 6, up: 5, verdict: 'few' }))).toMatch(/6 times.*Too few to lean on\.$/); expect(of(step({ n: 1, up: 1, verdict: 'few' }))).toContain('far too few'); expect(of(null)).toContain('has not happened');
  });
});
