// Which parts of a checklist grade are drawn on a chart, and how they are worded. No screen code here, so it can be tested by itself.
import { TF_SECONDS } from '../../shared/timeframes';
import type { Tf } from '../../shared/types';
import type { GradeMark } from '../../shared/engine/grade';

/** A mark belongs on its own timeframe and the faster ones, never on a slower chart where it would be a speck. */
export const marksFor = (marks: GradeMark[] | undefined, tf: Tf) => (marks || []).filter((m) => TF_SECONDS[tf] <= TF_SECONDS[m.tf]);

/** Whether price has started going the trade's way: the latest break on the entry chart. */
export function turnedYet(side: { checks: { id?: string; met: boolean; detail: string }[] }, dir: 'long' | 'short', chart = '15-minute'): { yes: boolean; text: string } {
  const c = side.checks.find((x) => x.id === 'structure'), way = dir === 'long' ? 'up' : 'down', other = dir === 'long' ? 'down' : 'up';
  if (!c) return { yes: false, text: 'Not checked. That condition is switched off in Settings.' };
  if (c.met) return { yes: true, text: `Yes. The last break on the ${chart} chart was ${way}.` };
  return { yes: false, text: /^No structure/.test(c.detail) ? 'Not yet. Nothing has broken either way.' : `Not yet. The last break on the ${chart} chart was ${other}.` };
}

/** Levels that overlap are one place on the chart, so they are drawn as one box with both names. */
export function joinLevels(marks: GradeMark[]): GradeMark[] {
  const out: GradeMark[] = [];
  for (const m of marks.map((x) => ({ ...x, words: x.words.replace(/^(\d+)-(h|m)(our|inute)/, '$1$2') }))) {
    const on = m.kind === 'level' && m.slope === undefined ? out.find((x) => x.kind === 'level' && x.slope === undefined && m.top >= x.bottom && m.bottom <= x.top) : undefined;
    if (on) { on.words += ` + ${m.words}`; on.top = Math.max(on.top, m.top); on.bottom = Math.min(on.bottom, m.bottom); on.from = Math.min(on.from, m.from); } else out.push(m);
  }
  // a break your way right beside its trigger says the same thing twice; one against you always shows
  return out.filter((m) => m.kind !== 'break' || / against /.test(`${m.words} `) || !out.some((x) => x.kind === 'trigger'));
}
