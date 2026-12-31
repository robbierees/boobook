import { DrawListPanel } from './DrawList';
// The drawing tools: the picture of each one, the "All tools" window, and the bar that says what to click next.
import { useState } from 'react';
import { DRAW_GROUPS, DRAW_TOOLS, ICONS, START_PINS, TOOL, toolMatches, type DrawTool } from '../../shared/drawtools';
import { shapeOf, tagBox, type P } from '../../shared/shapes';
import type { Candle, DrawingType } from '../../shared/types';
import { segments, type View } from './draw';
import { clearMine, getState, set, setWorkspace, toast, useStore } from './store';

// ---- pictures, made from the very shapes the tools draw
const W = 88, H = 64;
const DEMO: Candle[] = Array.from({ length: 15 }, (_, i) => { const y = 32 + 16 * Math.sin(i / 2.2) + i * 0.6, o = 32 + 16 * Math.sin((i - 1) / 2.2) + i * 0.6; return { time: 4 + i * 5.8, open: o, close: y, high: Math.max(o, y) + 4, low: Math.min(o, y) - 4, volume: 5 + ((i * 7) % 11) }; });
const VIEW: View = { x: (t) => t, y: (p) => H - p, w: W, h: H, digits: 0, candles: DEMO, bars: (a, b) => (b - a) / 6 };
const usual: Record<number, number[][]> = { 1: [[44, 32]], 2: [[14, 14], [74, 50]], 3: [[8, 16], [34, 52], [60, 22]], 4: [[8, 14], [32, 50], [52, 24], [78, 56]], 5: [[6, 10], [24, 50], [42, 26], [62, 56], [82, 18]], 6: [[6, 12], [20, 32], [34, 20], [52, 50], [66, 36], [82, 58]], 7: [[4, 10], [18, 36], [30, 22], [44, 56], [58, 22], [70, 38], [84, 8]] };
const AT: Partial<Record<DrawingType, number[][]>> = {
  channel: [[10, 10], [74, 34], [10, 30]], flat: [[10, 16], [78, 34], [40, 52]], disjoint: [[10, 24], [78, 10], [78, 54]], hray: [[14, 32]], ray: [[16, 14], [48, 34]], extended: [[30, 24], [58, 40]],
  pitch: [[8, 32], [28, 50], [36, 18]], schiff: [[8, 12], [28, 52], [38, 20]], mschiff: [[8, 12], [28, 52], [38, 20]], inpitch: [[8, 12], [24, 54], [34, 34]], pitchfan: [[8, 30], [44, 50], [50, 18]],
  fibext: [[8, 10], [30, 40], [44, 22]], fibchan: [[14, 8], [74, 22], [14, 20]], fibtime: [[8, 20], [17, 40]], fibtimeext: [[6, 20], [22, 44], [32, 26]], fibfan: [[8, 56], [44, 26]], fibarc: [[44, 60], [52, 48]], fibcircle: [[38, 38], [50, 26]], fibspiral: [[44, 30], [48, 30]], fibwedge: [[12, 32], [72, 54], [72, 12]],
  gannbox: [[14, 8], [76, 56]], gannsq: [[16, 6], [70, 58]], gannfix: [[18, 6], [25, 13]], ellipse: [[10, 22], [78, 42], [38, 48]], gannfan: [[8, 8], [34, 30]], tripat: [[8, 8], [22, 56], [38, 20], [52, 46]], cyclic: [[12, 32], [28, 32]], cycles: [[4, 22], [24, 22]], sine: [[12, 14], [30, 50]],
  forecast: [[14, 14], [70, 44]], barspat: [[4, 32], [46, 32], [44, 34]], ghost: [[8, 14], [36, 50], [56, 28], [80, 54]], sector: [[14, 16], [56, 54], [70, 14]], avwap: [[10, 40]], rangevp: [[4, 32], [82, 32]], anchvp: [[4, 32]], regress: [[4, 32], [82, 32]],
  arc: [[12, 18], [76, 18], [44, 52]], curve: [[12, 14], [76, 22], [40, 54]], dcurve: [[8, 32], [80, 32], [32, 58], [56, 6]], circle: [[44, 32], [66, 42]], rotrect: [[16, 18], [70, 44], [38, 46]], tri: [[14, 12], [44, 54], [76, 12]], path: [[10, 14], [34, 48], [52, 24], [76, 52]], poly: [[12, 16], [30, 54], [64, 50], [76, 16], [12, 16]],
  brush: [[8, 20], [20, 42], [32, 22], [44, 44], [56, 26], [68, 48], [80, 34]], marker: [[14, 26], [40, 36], [74, 32]], arrowup: [[44, 46]], arrowdown: [[44, 18]], pin: [[44, 16]], flag: [[36, 16]], signpost: [[44, 6]], callout: [[16, 14], [42, 42]], pricenote: [[16, 14], [42, 42]], note: [[20, 32]], comment: [[18, 14]], pricelabel: [[22, 32]], table: [[14, 52]], angle: [[14, 14], [70, 48]], info: [[10, 12], [48, 34]],
};
const WORDS: Partial<Record<DrawingType, string>> = { text: 'T', icon: '☺', long: '▲', short: '▼' };
export function ToolPic({ id }: { id: DrawingType }) {
  if (WORDS[id]) return <span className="tool-pic word" aria-hidden="true">{WORDS[id]}</span>;
  const points = (AT[id] ?? usual[TOOL[id].n] ?? usual[4]).map(([time, price]) => ({ time, price })), d = { id, owner: 'user' as const, symbol: '', type: id, points, createdTf: 'D' as const, text: id === 'table' ? 'Buy|10;Stop|20' : 'Words' };
  const shape = shapeOf(d, VIEW), D = (p: P[], close?: boolean) => `M${p.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L')}${close ? 'Z' : ''}`;
  return (
    <svg className="tool-pic" viewBox={`0 0 ${W} ${H}`} width="40" height="29" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      {shape ? shape.paths.map((p, i) => <path key={i} d={D(p.pts, p.close)} fill={p.fill ? p.color ?? 'currentColor' : 'none'} fillOpacity={p.fill} stroke={p.bare ? 'none' : p.color ?? 'currentColor'} strokeOpacity={p.alpha} strokeWidth={3 * Math.min(4, p.thick ?? 1)} strokeDasharray={p.dash ? '4 6' : undefined} />)
        : segments(d, VIEW).map((s, i) => <path key={i} d={`M${s.x1} ${s.y1}L${s.x2} ${s.y2}`} />)}
      {shape?.tags.filter((t) => !t.plain && (id === 'note' || t.solid)).map((t, i) => { const b = tagBox({ ...t, size: 13 }); return <rect key={i} x={b.x1} y={b.y1 - 2} width={Math.min(b.x2, W - 4) - b.x1} height={b.y2 - b.y1 + 2} rx="4" fill="currentColor" fillOpacity="0.45" />; })}
    </svg>
  );
}

export const pinsOf = (w: { pins?: DrawingType[] }) => (w.pins ?? START_PINS).filter((id) => TOOL[id]);

export function DrawToolsModal({ onClose }: { onClose: () => void }) {
  const ws = useStore((s) => s.workspace), symbol = useStore((s) => s.workspace.panels[s.active].symbol), icon = useStore((s) => s.icon);
  const mine = useStore((s) => s.drawings.filter((d) => d.owner === 'user' && d.symbol === s.workspace.panels[s.active].symbol && !d.locked && d.type !== 'long' && d.type !== 'short').length);
  const [find, setFind] = useState(''), pins = pinsOf(ws), hits = DRAW_TOOLS.filter((t) => !find.trim() || toolMatches(t, find.trim()));
  const take = (tool: DrawingType | 'erase' | 'zoom') => { set({ tool, selected: null }); onClose(); };
  const pin = (id: DrawingType) => setWorkspace((w) => { const now = pinsOf(w); w.pins = now.includes(id) ? now.filter((x) => x !== id) : [...now, id]; });
  const row = (t: DrawTool) => (
    <div key={t.id} className="dt-item">
      <button className="dt-go" title={t.tip} onClick={() => take(t.id)}><ToolPic id={t.id} /><span><b>{t.name}</b><span>{t.tip}</span></span></button>
      <button className={`dt-pin${pins.includes(t.id) ? ' on' : ''}`} aria-pressed={pins.includes(t.id)} aria-label={`${pins.includes(t.id) ? 'Take' : 'Put'} ${t.name} ${pins.includes(t.id) ? 'off' : 'on'} the bar`} title={pins.includes(t.id) ? 'On the bar beside the chart. Press to take it off' : 'Put it on the bar beside the chart'} onClick={() => pin(t.id)}>{pins.includes(t.id) ? '★' : '☆'}</button>
    </div>
  );
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal dt-modal" role="dialog" aria-modal="true" aria-label="Drawing tools" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Drawing tools <button onClick={onClose}>Close</button></h2>
        <div className="dt-acts">
          <button onClick={() => take('erase')} title="Click a drawing, or hold and rub across several">⌫ Eraser</button>
          <button onClick={() => take('zoom')} title="Mark a stretch of the chart to close in on it">⤢ Zoom to an area</button>
          <button className={ws.hideDrawings ? 'on' : ''} aria-pressed={!!ws.hideDrawings} onClick={() => setWorkspace((w) => { w.hideDrawings = !w.hideDrawings; })}>{ws.hideDrawings ? 'Show my drawings' : 'Hide my drawings'}</button>
          <button disabled={!mine} onClick={() => { const n = clearMine(symbol); toast(`${n} drawing${n === 1 ? '' : 's'} removed from ${symbol}. Undo brings ${n === 1 ? 'it' : 'them'} back`); }} title="Locked drawings and buy and sell plans stay">Remove all mine on {symbol}{mine ? ` (${mine})` : ''}</button>
          <button className={ws.keepTool ? 'on' : ''} aria-pressed={!!ws.keepTool} title="Draw several in a row without picking the tool again" onClick={() => setWorkspace((w) => { w.keepTool = !w.keepTool; })}>Keep the tool in hand</button>
          {ws.pins && <button onClick={() => setWorkspace((w) => { delete w.pins; })} title="Put the first ten tools back on the bar">Reset the bar</button>}
        </div>
        <input className="ind-find" autoFocus={!matchMedia('(pointer: coarse)').matches} placeholder="Search tools, such as fib or arrow" aria-label="Search drawing tools" value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="note">The star puts a tool on the bar beside the chart.</div>
        {DRAW_GROUPS.map((g) => { const items = hits.filter((t) => t.group === g); return items.length ? <div key={g} className="dt-group"><h3>{g}</h3><div className="dt-grid">{items.map(row)}</div>
          {g === 'Words and marks' && !find && <div className="dt-icons" role="group" aria-label="Pictures for the Icon tool">{ICONS.map((x) => <button key={x} className={x === icon ? 'on' : ''} aria-label={`Icon ${x}`} onClick={() => { set({ icon: x }); take('icon'); }}>{x}</button>)}</div>}</div> : null; })}
        {!hits.length && <div className="note">No tool matches that. Try a shorter word.</div>}
        <h3>Already drawn</h3>
        <DrawListPanel onPick={onClose} />
      </div>
    </div>
  );
}

/** What to click next, while a tool is in hand. */
export function DraftBar() {
  const tool = useStore((s) => s.tool), n = useStore((s) => s.drafted), keep = useStore((s) => s.workspace.keepTool);
  if (tool === 'cursor') return null;
  const say = (what: string) => window.dispatchEvent(new CustomEvent('boobook-draft', { detail: what })), touch = matchMedia('(pointer: coarse)').matches, press = touch ? 'Tap' : 'Click';
  const t = tool === 'erase' || tool === 'zoom' ? null : TOOL[tool];
  const text = tool === 'erase' ? `${press} a drawing to rub it out` : tool === 'zoom' ? (n ? `${press} the other side of the area` : `${press} one side of the area to zoom to`)
    : t!.n === -1 ? 'Hold and draw' : t!.n === 0 ? (n ? `${press} the next point${n > 1 ? ', or Finish' : ''}` : `${press} the first point`)
    : t!.steps ? `${press} ${t!.steps[n] ?? ''}` : t!.n === 1 ? `${press} where it goes` : n ? `${press} the ${n + 1 === t!.n ? 'last' : 'next'} point` : `${press} the first point`;
  return (
    <div className="selbar draftbar" role="status">
      <b>{t?.name ?? (tool === 'erase' ? 'Eraser' : 'Zoom')}</b><span>{text}{t && t.n > 2 ? ` (${n + 1} of ${t.n})` : ''}</span>
      {t?.n === 0 && n > 1 && <button className="primary" onClick={() => say('finish')}>Finish</button>}
      <button onClick={() => { say('drop'); if (!n || !keep) set({ tool: 'cursor' }); }}>{n ? 'Cancel' : getState().tool === 'erase' || t?.n === -1 || keep ? 'Done' : 'Cancel'}</button>
    </div>
  );
}
