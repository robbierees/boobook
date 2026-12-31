import { describe, expect, it } from 'vitest';
import { joinLevels, marksFor, turnedYet } from '../web/src/grademarks';
import type { GradeMark } from '../shared/engine/grade';

// AUDUSD, 31/12/2026: the sell that said grade A with nothing on the chart to show why
const zone: GradeMark = { kind: 'level', tf: '1h', words: '1-hour resistance zone (7 touches)', top: 0.64971, bottom: 0.64897, from: 100 };
const gap: GradeMark = { kind: 'level', tf: '15m', words: '15-minute fair value gap', top: 0.64967, bottom: 0.64949, from: 200 };
const against: GradeMark = { kind: 'break', tf: '15m', words: 'Last break: up, against this', top: 0.64804, bottom: 0.64804, from: 150, to: 300 };
const sweep: GradeMark = { kind: 'trigger', tf: '15m', words: 'Swept these equal highs', top: 0.6498, bottom: 0.6498, from: 150, to: 300 };

describe('showing a grade on the chart', () => {
  it('draws levels that overlap as one box covering both, and leaves separate ones apart', () => {
    const [box, ...rest] = joinLevels([zone, gap]); expect(rest).toHaveLength(0);
    expect(box).toMatchObject({ top: 0.64971, bottom: 0.64897, from: 100, words: '1h resistance zone (7 touches) + 15m fair value gap' });
    expect(joinLevels([zone, { ...gap, top: 0.66, bottom: 0.659 }])).toHaveLength(2);
    expect(zone.words).toBe('1-hour resistance zone (7 touches)'); // the answer it came from is left alone
  });
  it('always shows a break against the trade, and drops one that only repeats the trigger', () => {
    expect(joinLevels([zone, sweep, against]).map((m) => m.kind)).toEqual(['level', 'trigger', 'break']);
    expect(joinLevels([zone, sweep, { ...against, words: 'Last break: down' }]).map((m) => m.kind)).toEqual(['level', 'trigger']);
    expect(joinLevels([zone, { ...against, words: 'Last break: down' }]).map((m) => m.kind)).toEqual(['level', 'break']);
  });
  it('puts a mark on its own timeframe and faster ones only', () => {
    expect(marksFor([zone, gap], '1h')).toEqual([zone]); expect(marksFor([zone, gap], '15m')).toHaveLength(2); expect(marksFor([zone, gap], 'D')).toHaveLength(0); expect(marksFor(undefined, '15m')).toEqual([]);
  });
  it('says plainly whether price has turned', () => {
    const c = (met: boolean, detail: string) => ({ checks: [{ id: 'structure', met, detail }] });
    expect(turnedYet(c(false, 'Latest break was up through 0.64804'), 'short')).toEqual({ yes: false, text: 'Not yet. The last break on the 15-minute chart was up.' });
    expect(turnedYet(c(true, 'Latest break was down through 0.64804'), 'short')).toEqual({ yes: true, text: 'Yes. The last break on the 15-minute chart was down.' });
    expect(turnedYet(c(false, 'No structure break found'), 'long').text).toMatch(/^Not yet/); expect(turnedYet({ checks: [] }, 'long').text).toMatch(/switched off/);
  });
});
