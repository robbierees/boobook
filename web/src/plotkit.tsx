// One look for every graph: hairline rules at round numbers, the scale down the right, a filled tag on the latest value, fine lines over a soft fill.
import { useId, useRef, useState, type ReactNode } from 'react';
import { tickDigits, ticks } from '../../shared/plotscale';
import { Plot } from './analyticsKit';

type Say = (v: number) => string;
export const AXIS = 58;
/** The rules and the scale. `skip` hides a label that would sit under the tag. */
export function Scale({ lo, hi, y, right, want = 4, say, skip }: { lo: number; hi: number; y: (v: number) => number; right: number; want?: number; say?: Say; skip?: number }) {
  const t = ticks(lo, hi, want), d = tickDigits(t);
  return <g>{t.map((v) => <g key={v}><line className={v === 0 && lo < 0 ? 'pk-zero' : 'pk-rule'} x1={0} x2={right} y1={Math.round(y(v)) + 0.5} y2={Math.round(y(v)) + 0.5} />{(skip === undefined || Math.abs(y(v) - skip) > 15) && <text className="pk-n" x={right + 8} y={y(v) + 4.5}>{say ? say(v) : v.toFixed(d)}</text>}</g>)}</g>;
}
/** The latest value, filled in, sitting on the scale. */
export function Tag({ y, right, text, cls = '' }: { y: number; right: number; text: string; cls?: string }) {
  return <g className={`pk-tag ${cls}`}><path d={`M${right + 1},${y}l5,-9h${AXIS - 7}v18h-${AXIS - 7}z`} /><text className="pk-n" x={right + 9} y={y + 4.5}>{text}</text></g>;
}
/** A line over time with its scale. `at` is a level to compare with, drawn dashed. `when` names each point for the pointer. */
export function Series({ v, at, label, say, height = 104, zero, when, ends, tone = '' }: { v: number[]; at?: number[]; label: string; say?: Say; height?: number; zero?: boolean; when?: (i: number) => string; ends?: [string, string]; tone?: '' | 'up' | 'down' }) {
  const [on, setOn] = useState<number | null>(null), id = useId().replace(/[^\w-]/g, ''), all = [...v, ...(at ?? []), ...(zero ? [0] : [])]; if (v.length < 2) return null;
  const a = Math.min(...all), b = Math.max(...all), pad = (b - a) * 0.08 || 1, lo = a - pad, hi = b + pad, H = height, foot = ends ? 20 : 0;
  return <Plot height={H + foot} label={label}>{(w) => {
    const right = w - AXIS, x = (i: number) => (i / (v.length - 1)) * right, y = (n: number) => 4 + ((hi - n) / (hi - lo)) * (H - 8), line = v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(''), floor = zero ? y(0) : H, i = on ?? v.length - 1, d = tickDigits(ticks(lo, hi, 3)), read = say ?? ((n: number) => n.toFixed(d + 1));
    return <g className={`pk ${tone}`} onPointerLeave={() => setOn(null)} onPointerMove={(e) => { const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); setOn(Math.max(0, Math.min(v.length - 1, Math.round(((e.clientX - r.left) / right) * (v.length - 1))))); }}>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopOpacity=".34" /><stop offset="1" stopOpacity=".02" /></linearGradient></defs>
      <rect width={w} height={H} fill="transparent" /><Scale lo={lo} hi={hi} y={y} right={right} want={3} say={say} skip={y(v[i])} />
      <path d={`${line}L${right},${floor}L0,${floor}Z`} fill={`url(#${id})`} />{at?.map((n, k) => <line key={k} className="pk-ref" x1={0} x2={right} y1={y(n)} y2={y(n)} />)}<path className="pk-line" d={line} />
      {on !== null && <line className="pk-cross" x1={x(i)} x2={x(i)} y1={0} y2={H} />}<circle className="pk-dot" cx={x(i)} cy={y(v[i])} r={3.5} /><Tag y={y(v[i])} right={right} text={read(v[i])} />
      {on !== null && when && <text className="pk-when" x={x(i) > right / 2 ? x(i) - 7 : x(i) + 7} y={14} textAnchor={x(i) > right / 2 ? 'end' : 'start'}>{when(i)}</text>}
      {ends && <><text x={0} y={H + 16}>{ends[0]}</text><text x={right} y={H + 16} textAnchor="end">{ends[1]}</text></>}
    </g>; }}</Plot>;
}
/** A live figure: it lights up for a moment each time it changes, green for up and red for down. */
export function Tick({ v, children }: { v?: number; children: ReactNode }) {
  const was = useRef(v), way = useRef(''), n = useRef(0); if (v !== undefined && was.current !== undefined && v !== was.current) { way.current = v > was.current ? 'rose' : 'fell'; n.current++; } was.current = v ?? was.current;
  return <span key={n.current} className={`pk-tick ${way.current}`}>{children}</span>;
}
/** Whether a 3D view was left on, remembered on this device. */
export function useSolid(name: string, first: boolean): [boolean, (on: boolean) => void] {
  const key = `boobook-3d-${name}`, [on, set] = useState(() => { try { const x = localStorage.getItem(key); return x === null ? first : x === '1'; } catch { return first; } });
  return [on, (x) => { set(x); try { localStorage.setItem(key, x ? '1' : '0'); } catch { /* private browsing */ } }];
}
