// "Show on chart" for a checklist grade: draws the exact places the grade was worked out from, and says in plain words
// what happened, whether price has turned yet and what would make the idea wrong. Nothing here measures anything itself.
import { useEffect } from 'react';
import { kindName, playSteps, type Play } from '../../shared/playout';
import type { Tf } from '../../shared/types';
import { TF_NAME, type EntryTf, type GradeMark } from '../../shared/engine/grade';
import { get } from './api';
import { NO_CHECKLIST } from '../../shared/yourai';
import { joinLevels, marksFor, turnedYet } from './grademarks';
import type { View } from './draw';
import { lastAnswer } from './remember';
import { getState, set, setSymbol, setTf, useStore } from './store';

type Dir = 'long' | 'short';
interface Side { grade: 'A' | 'B' | 'C'; met: number; of: number; checks: { id?: string; met: boolean; detail: string }[]; play: Play | null; marks?: GradeMark[]; blockers: string[] }
export interface GradeShow { symbol: string; dir: Dir; /** the entry chart it was graded on */ tf: EntryTf; side: Side | null; /** how ones like it went over the past year */ past?: string; error?: string }

const shownPanels = () => { const w = getState().workspace; return w.panels.slice(0, w.layout); };
let timer = 0;
async function refresh() {
  const on = getState().gradeShow; if (!on) { window.clearInterval(timer); return; }
  if (!shownPanels().some((p) => p.symbol === on.symbol)) { hideGrade(); return; } // moved on to another market
  try {
    const g = await get<{ long: Side; short: Side; pastYear?: { long?: string; short?: string }; unset?: boolean; error?: string }>(gradePath(on.symbol, on.tf)), cur = getState().gradeShow;
    if (cur?.symbol === on.symbol && cur.dir === on.dir && cur.tf === on.tf) set({ gradeShow: { ...cur, side: g[on.dir] || null, past: g.pastYear?.[on.dir], error: g.unset ? NO_CHECKLIST : g.error } });
  } catch (e) { const cur = getState().gradeShow; if (cur?.symbol === on.symbol && cur.dir === on.dir && cur.tf === on.tf) set({ gradeShow: { ...cur, error: cur.side ? undefined : String((e as Error).message || e) } }); }
}
export const gradePath = (symbol: string, tf: EntryTf) => `/api/grade?symbol=${encodeURIComponent(symbol)}${tf === '15m' ? '' : `&tf=${tf}`}`;
export function hideGrade() { window.clearInterval(timer); set({ gradeShow: null }); }
/** Draws one side of a market's grade on its charts, and keeps it up to date. Asking for the one already showing takes it off, unless `keep`. */
export function showGrade(symbol: string, dir: Dir, keep = false, tf: EntryTf = '15m') {
  const on = getState().gradeShow;
  if (on?.symbol === symbol && on.dir === dir && on.tf === tf) { if (!keep) hideGrade(); return; }
  setSymbol(symbol);
  if (!shownPanels().some((p) => p.symbol === symbol && p.tf === tf)) setTf(tf); // the entry chart: the reasons are clearest there
  const had = lastAnswer<{ long: Side; short: Side }>(gradePath(symbol, tf)); // the checklist panel has usually just asked
  set({ gradeShow: { symbol, dir, tf, side: had?.[dir] || null }, pastTrade: null, fired: null, clean: false });
  window.dispatchEvent(new Event('boobook-charts'));
  window.clearInterval(timer); timer = window.setInterval(() => { void refresh(); }, 60000); void refresh();
}

/** The button that sits beside a grade. */
export function ShowGradeButton({ symbol, dir, tf = '15m' }: { symbol: string; dir: Dir; tf?: EntryTf }) {
  const on = useStore((s) => s.gradeShow?.symbol === symbol && s.gradeShow.dir === dir && s.gradeShow.tf === tf);
  return <button className={on ? 'on' : ''} title={on ? 'Take it off the chart' : 'Draw what this grade is based on, right on the chart'} onClick={(e) => { e.stopPropagation(); showGrade(symbol, dir, false, tf); }}>{on ? 'Hide from chart' : 'Show on chart'}</button>;
}

/** The words above the chart. */
export function GradeBar({ digits }: { digits: number }) {
  const s = useStore((z) => z.gradeShow);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') hideGrade(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  if (!s) return null;
  const g = s.side, p = g?.play, said = p ? playSteps(p, s.dir, {}, (n) => n.toFixed(digits)) : null, turn = g ? turnedYet(g, s.dir, TF_NAME[s.tf]) : null;
  return (
    <div className="gradebar">
      <div className="row wrap"><span className={`dirpill ${s.dir === 'long' ? 'buy' : 'sell'}`}>{s.dir.toUpperCase()}</span><b>{g ? (p ? kindName(p.kind, s.dir) : 'No clear trade here') : s.error ? 'Could not grade it' : 'Working it out…'}</b>{g && <><span className="mono">{s.tf} entry · {g.met} of {g.of}</span><span className={`gradepill g${g.grade}`}>Grade {g.grade}</span></>}<span className="spacer" /><button aria-label="Take the set-up off the chart" title="Take it off the chart" onClick={hideGrade}>✕</button></div>
      {s.error && !g && <div>{s.error}</div>}
      {g && !p && <div>{g.marks?.some((m) => m.kind === 'level') ? 'Price has already gone through the level this was about, so there is nothing to trade from here.' : `Price is not at any level measured for a ${s.dir === 'long' ? 'buy' : 'sell'}.`}</div>}
      {said && <div><b>Happened:</b> {said.steps[0].text}</div>}
      {p && turn && <div><b>Turned {s.dir === 'long' ? 'up' : 'down'} yet?</b> {turn.text}</div>}
      {said && <div><b>Wrong if:</b> {said.fail.replace(/\. .*$/, '.')}</div>}
      {p && s.past && <div><b>Past year:</b> {s.past}</div>}
      {g && g.blockers.length > 0 && <div><b>Blocked:</b> {g.blockers.join('; ')}</div>}
    </div>
  );
}

const GREEN = '#4ade80', RED = '#ff7b7b';
/** Paints the marks: the level as a box, what triggered it and the last break as dotted lines, and where the idea is wrong. */
export function paintGrade(ctx: CanvasRenderingContext2D, s: GradeShow, v: View, now: number, digits: number) {
  const g = s.side; if (!g) return;
  const tint = s.dir === 'long' ? GREEN : RED, tags: { x: number; y: number; w: number; text: string }[] = [];
  ctx.save(); ctx.font = '500 13px Boobook Sans, Segoe UI, sans-serif';
  const tag = (x: number, y: number, text: string) => { const w = ctx.measureText(text).width; tags.push({ x: Math.max(5, Math.min(x, v.w - w - 8)), y, w, text }); };
  const xn = Math.min(v.x(now) ?? v.w, v.w);
  for (const m of joinLevels(marksFor(g.marks, v.tf as Tf))) {
    const x0 = Math.max(0, v.x(m.from) ?? 0), y = v.y(m.top); if (y === null) continue;
    if (m.kind === 'level' && m.slope !== undefined) {
      const xs = v.x(m.from), ys = v.y(m.slope); if (xs === null || ys === null) continue;
      ctx.strokeStyle = tint; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xs, ys); ctx.lineTo(xn, y); ctx.stroke(); tag(xn - 190, y - 8, m.words);
    } else if (m.kind === 'level') {
      const h = Math.max(3, (v.y(m.bottom) ?? y) - y);
      ctx.globalAlpha = 0.24; ctx.fillStyle = tint; ctx.fillRect(x0, y, v.w - x0, h); ctx.globalAlpha = 1; ctx.strokeStyle = tint; ctx.lineWidth = 1.5; ctx.strokeRect(x0, y, v.w - x0 + 4, h); tag(x0 + 5, s.dir === 'long' ? y + h + 16 : y - 7, m.words);
    } else if (m.kind === 'wrong') {
      ctx.strokeStyle = RED; ctx.lineWidth = 1.75; ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.moveTo(Math.max(0, xn - 90), y); ctx.lineTo(v.w, y); ctx.stroke(); ctx.setLineDash([]);
      const words = `Wrong ${s.dir === 'long' ? 'below' : 'above'} ${m.top.toFixed(digits)}`; tag(v.w, s.dir === 'long' ? y + 16 : y - 7, words);
    } else {
      const x1 = m.to === undefined ? v.w : v.x(m.to); if (x1 === null || x1 < 0) continue;
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x1, y, 4, 0, Math.PI * 2); ctx.fill(); tag(x1 - ctx.measureText(m.words).width - 12, y + (s.dir === 'long' ? 17 : -8), m.words);
    }
  }
  // words that would sit on each other are moved apart; ones side by side stay on their own line
  // where it is wrong matters most, so those words get their place first, right beside their line
  const put: typeof tags = [];
  for (const t of [...tags].sort((a, b) => Number(b.text.startsWith('Wrong')) - Number(a.text.startsWith('Wrong')))) { for (let k = 0; k < 12 && put.some((q) => Math.abs(q.y - t.y) < 19 && t.x < q.x + q.w + 10 && t.x + t.w + 10 > q.x); k++) t.y += s.dir === 'long' ? 19 : -19; t.y = Math.max(15, Math.min(t.y, v.h - 6)); put.push(t); }
  for (const t of put) { ctx.fillStyle = 'rgba(0,0,0,0.88)'; ctx.fillRect(t.x - 4, t.y - 13, t.w + 8, 18); ctx.fillStyle = '#ffffff'; ctx.fillText(t.text, t.x, t.y); }
  ctx.restore();
}
