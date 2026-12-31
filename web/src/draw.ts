// Drawing shapes on the transparent layer above a chart, and working out what the mouse is over.
import { runsOn } from '../../shared/lines';
import type { Drawing } from '../../shared/types';
import { sizeFor } from '../../shared/money';
import { sizeWords } from '../../shared/tradeplan';
import { TOOL } from '../../shared/drawtools';
import { distTo, inside, shapeOf, spanWords, tagBox, words, type Shape } from '../../shared/shapes';
import type { Candle } from '../../shared/types';

export interface View {
  x: (time: number) => number | null;
  y: (price: number) => number | null;
  w: number;
  h: number;
  /** The timeframe of this chart: a plan is written out in full only on the one it was made on. */
  tf?: string;
  /** How many candles lie between two times on this chart (for the measuring ruler). */
  bars?: (from: number, to: number) => number | null;
  digits?: number;
  /** What is drawn on this chart, for the tools that are worked out from candles. */
  candles?: Candle[];
}

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

type Seg = { x1: number; y1: number; x2: number; y2: number };

/** Screen-space line segments that make up a drawing (used for both painting and hit-testing). */
export function segments(d: Drawing, v: View): Seg[] {
  const P = d.points.map((p) => ({ x: v.x(p.time), y: v.y(p.price) }));
  if (P.some((p) => p.x === null || p.y === null)) {
    if (d.type !== 'hline' || P[0].y === null) return [];
  }
  const p = P as { x: number; y: number }[];
  const extend = (a: { x: number; y: number }, b: { x: number; y: number }): Seg => {
    if (b.x === a.x) return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    const slope = (b.y - a.y) / (b.x - a.x);
    const far = b.x > a.x ? v.w + 50 : -50;
    return { x1: a.x, y1: a.y, x2: far, y2: a.y + slope * (far - a.x) };
  };
  switch (d.type) {
    case 'hline': return [{ x1: 0, y1: p[0].y, x2: v.w, y2: p[0].y }];
    case 'trend': return p.length < 2 ? [] : [{ x1: p[0].x, y1: p[0].y, x2: p[1].x, y2: p[1].y }];
    case 'ray': return p.length < 2 ? [] : [extend(p[0], p[1])];
    case 'channel': {
      if (p.length < 2) return [];
      const base = extend(p[0], p[1]);
      if (p.length < 3) return [base];
      if (!runsOn(d)) { base.x2 = p[1].x; base.y2 = p[1].y; }
      const slope = p[1].x === p[0].x ? 0 : (p[1].y - p[0].y) / (p[1].x - p[0].x);
      const off = p[2].y - (p[0].y + slope * (p[2].x - p[0].x));
      return [base, { x1: base.x1, y1: base.y1 + off, x2: base.x2, y2: base.y2 + off }];
    }
    case 'rect': case 'measure': {
      if (p.length < 2) return [];
      const [a, b] = p;
      return [{ x1: a.x, y1: a.y, x2: b.x, y2: a.y }, { x1: b.x, y1: a.y, x2: b.x, y2: b.y }, { x1: b.x, y1: b.y, x2: a.x, y2: b.y }, { x1: a.x, y1: b.y, x2: a.x, y2: a.y }];
    }
    case 'fib': {
      if (p.length < 2) return [];
      const x0 = Math.min(p[0].x, p[1].x), x1 = runsOn(d) ? v.w : Math.max(p[0].x, p[1].x);
      return (d.levels ?? FIB_LEVELS).map((f) => { const y = v.y(d.points[1].price + (d.points[0].price - d.points[1].price) * f) ?? -100; return { x1: x0, y1: y, x2: x1, y2: y }; }); // through the price, so it is right on the per-cent scale too
    }
    case 'long': case 'short': {
      if (p.length < 3) return [];
      const xl = p[0].x, xr = Math.max(p[1].x, p[2].x, xl + 150); // wide enough to read and to take hold of on any timeframe
      return [{ x1: xl, y1: p[0].y, x2: xr, y2: p[0].y }, { x1: xl, y1: p[1].y, x2: xr, y2: p[1].y }, { x1: xl, y1: p[2].y, x2: xr, y2: p[2].y }];
    }
    default: return [];
  }
}

/** Moves labels apart so none covers another: each keeps its order and as much of its own height as it can. */
export function spread(ys: number[], gap: number, max = Infinity): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b]), out = [...ys];
  for (let k = 1; k < order.length; k++) out[order[k]] = Math.max(out[order[k]], out[order[k - 1]] + gap);
  let top = max;
  for (let k = order.length - 1; k >= 0; k--) { if (out[order[k]] > top) out[order[k]] = top; top = out[order[k]] - gap; }
  return out;
}

/** The numbers of a trade plan drawing. `rr` is reward divided by risk. */
export function planOf(d: Drawing): { entry: number; stop: number; target: number; risk: number; reward: number; rr: number; valid: boolean } | null {
  if ((d.type !== 'long' && d.type !== 'short') || d.points.length < 3) return null;
  const [entry, stop, target] = d.points.map((x) => x.price), dir = d.type === 'long' ? 1 : -1;
  const risk = (entry - stop) * dir, reward = (target - entry) * dir;
  return { entry, stop, target, risk, reward, rr: risk > 0 ? reward / risk : 0, valid: risk > 0 && reward > 0 };
}

function distToSeg(px: number, py: number, s: Seg): number {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const len = dx * dx + dy * dy;
  let t = len ? ((px - s.x1) * dx + (py - s.y1) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
}

/** Width of the tab at the right end of each line of a plan. */
const TAB = 22;
/** Which drawing (and which of its handle points, if any) is under the mouse. `reach` widens the grab area for fingers. */
export function hitTest(list: Drawing[], v: View, px: number, py: number, reach = 1): { id: string; point: number | null } | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    if (d.type === 'long' || d.type === 'short') { // a whole line can be picked up, and the tab at its right end
      let best = -1, gap = 9 * reach;
      segments(d, v).forEach((s, k) => { const g = Math.abs(py - s.y1); if (px >= s.x1 - 6 * reach && px <= s.x2 + TAB + 6 * reach && g < gap) { gap = g; best = k; } });
      if (best >= 0) return { id: d.id, point: best };
      continue;
    }
    for (let k = 0; k < d.points.length && TOOL[d.type]?.n !== -1; k++) { // a freehand line moves as a whole
      const x = d.type === 'hline' ? px : v.x(d.points[k].time), y = v.y(d.points[k].price);
      if (x !== null && y !== null && Math.hypot(px - x, py - y) < 8 * reach) return { id: d.id, point: d.type === 'hline' ? null : k };
    }
    if (d.type === 'text') {
      const x = v.x(d.points[0].time), y = v.y(d.points[0].price);
      if (x !== null && y !== null && px >= x - 4 && px <= x + (d.text || '').length * 8 + 8 && py >= y - 16 && py <= y + 6) return { id: d.id, point: null };
      continue;
    }
    const shape = shapeOf(d, v);
    if (shape) {
      const at = { x: px, y: py };
      if (shape.paths.some((q) => !q.ghost && !(q.bare && q.fill) && q.pts.some((b, k) => (k || q.close) && distTo(at, q.pts[(k || q.pts.length) - 1], b) < 6 * reach + ((q.thick ?? 1) > 4 ? 6 : 0)))) return { id: d.id, point: null };
      if (shape.tags.some((t) => { const b = tagBox(t); return px >= b.x1 && px <= b.x2 && py >= b.y1 && py <= b.y2; })) return { id: d.id, point: null };
      continue;
    }
    for (const s of segments(d, v)) if (distToSeg(px, py, s) < 6 * reach) return { id: d.id, point: null };
  }
  // nothing was hit on an edge: a click inside a box grabs the box
  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i], shape = shapeOf(d, v);
    if (shape?.paths.some((q) => q.fill && !q.ghost && inside({ x: px, y: py }, q.pts))) return { id: d.id, point: null };
    const plan = d.type === 'long' || d.type === 'short';
    if ((d.type !== 'rect' && d.type !== 'measure' && !plan) || d.points.length < 2) continue;
    if (plan) { const s = segments(d, v); if (s.length === 3 && px >= s[0].x1 && px <= s[0].x2 && py >= Math.min(s[1].y1, s[2].y1) && py <= Math.max(s[1].y1, s[2].y1)) return { id: d.id, point: null }; continue; }
    const x1 = v.x(d.points[0].time), x2 = v.x(d.points[1].time), y1 = v.y(d.points[0].price), y2 = v.y(d.points[1].price);
    if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
    if (px >= Math.min(x1, x2) && px <= Math.max(x1, x2) && py >= Math.min(y1, y2) && py <= Math.max(y1, y2)) return { id: d.id, point: null };
  }
  return null;
}

/** Where to draw a level line so its top edge falls exactly on a row of the screen: sharp, and no thicker than asked. For drawing only, never for reading a price. */
export const crisp = (y: number, width: number): number => { const r = (typeof window !== 'undefined' && window.devicePixelRatio) || 1; return Math.round((y - width / 2) * r) / r + width / 2; };

export function paintDrawing(ctx: CanvasRenderingContext2D, d: Drawing, v: View, color: string, selected: boolean, digits: number, riskMoney?: number, money: { rate?: number; step?: number; to?: string; lot?: number; balance?: number } = {}) {
  ctx.save();
  const plan = planOf(d);
  if (plan) {
    const s = segments(d, v);
    if (s.length === 3) {
      const [e, st, tg] = s, w = e.x2 - e.x1, GREEN = '#4ade80', RED = '#ff7b7b';
      ctx.font = '700 15px Inter, Segoe UI, Boobook Sans, sans-serif';
      ctx.globalAlpha = 0.2; ctx.fillStyle = GREEN; ctx.fillRect(e.x1, Math.min(e.y1, tg.y1), w, Math.abs(tg.y1 - e.y1));
      ctx.fillStyle = RED; ctx.fillRect(e.x1, Math.min(e.y1, st.y1), w, Math.abs(st.y1 - e.y1)); ctx.globalAlpha = 1;
      ctx.lineWidth = selected ? 2 : 1.5;
      for (const [g, c] of [[tg, GREEN], [st, RED], [e, '#ffffff']] as const) { const y = crisp(g.y1, ctx.lineWidth); ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(g.x1, y); ctx.lineTo(g.x2, y); ctx.stroke(); }
      const tags: { text: string; y: number; c: string }[] = [], tag = (text: string, y: number, above: boolean, c: string) => { tags.push({ text, c, y: above ? y - 9 : y + 20 }); };
      const paintTag = (text: string, ty: number, c: string) => {
        const tw = ctx.measureText(text).width, x = Math.max(12, Math.min(e.x1 + 12, v.w - tw - TAB - 10));
        ctx.fillStyle = '#000000'; ctx.fillRect(x - 10, ty - 16, tw + 17, 22); ctx.fillStyle = c; ctx.fillRect(x - 10, ty - 16, 4, 22); ctx.fillStyle = '#ffffff'; ctx.fillText(text, x, ty);
      };
      const up = d.type === 'long', size = sizeFor(riskMoney, plan.risk, money.rate, money.step);
      const share = (gap: number) => (money.balance ? `${((size! * gap * money.rate!) / money.balance * 100).toFixed(2)}%${v.w > 420 ? `  (${cash(gap)})` : ''}` : cash(gap));
      const n = (x: number) => x.toFixed(digits), cash = (x: number) => `${(size! * x * money.rate!).toLocaleString('en-AU', { maximumFractionDigits: 0 })}${money.to ? ` ${money.to}` : ''}`;
      if (v.tf && v.tf !== d.createdTf) tag(`${up ? 'Buy' : 'Sell'} ${n(plan.entry)}`, e.y1, !up, '#ffffff'); // the other timeframes only say where it is
      else {
        tag(`Target ${n(plan.target)}${size ? `   make ${share(plan.reward)}` : `   ${plan.rr.toFixed(1)}× the risk`}`, tg.y1, up, GREEN);
        tag(`Stop ${n(plan.stop)}${size ? `   lose ${share(plan.risk)}` : ''}`, st.y1, !up, RED);
        tag(`${up ? 'Buy' : 'Sell'} ${n(plan.entry)}${size ? `   ${sizeWords(size, money.lot).replace(/ \(.*/, '')}` : ''}${plan.valid ? '' : '   (stop or target is on the wrong side)'}`, e.y1, !up, '#ffffff');
      }
      spread(tags.map((t) => t.y), 24).forEach((y, i) => paintTag(tags[i].text, y, tags[i].c));
      for (const [g, c] of [[tg, GREEN], [st, RED], [e, '#ffffff']] as const) { // a tab to take hold of, with two grip lines
        const h = selected ? 22 : 12, x = Math.min(g.x2, v.w - TAB), y = g.y1 - h / 2;
        ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(x, y, TAB, h, 5); ctx.fill();
        ctx.fillStyle = '#000000'; ctx.fillRect(x + 6, g.y1 - 3, TAB - 12, 2); ctx.fillRect(x + 6, g.y1 + 2, TAB - 12, 2);
      }
    }
    ctx.restore(); return;
  }
  if (d.type === 'measure' && d.points.length >= 2) { paintMeasure(ctx, d, v, selected, digits); ctx.restore(); return; }
  ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineWidth = (d.width || 1.25) + (selected ? 0.5 : 0);
  ctx.font = '12px Inter, Segoe UI, Boobook Sans, sans-serif';
  const dash = d.owner === 'ai' ? [6, 4] : d.dash === 'dash' ? [8, 5] : d.dash === 'dot' ? [2, 4] : [];
  const shape = shapeOf(d, v), started = !shape && TOOL[d.type] && !OWN.has(d.type) && d.points.length > 1; // still being drawn: join up the points so far
  if (started) d = { ...d, type: 'path' };
  if (shape || started) { paintShape(ctx, shape ?? shapeOf(d, v), color, d.width || 1.25, dash, selected, v); if (selected && !d.locked) paintHandles(ctx, d, v, color); ctx.restore(); return; }
  ctx.setLineDash(dash);
  const segs = segments(d, v);
  if (d.type === 'rect' && segs.length === 4) {
    ctx.globalAlpha = 0.13;
    ctx.fillRect(Math.min(segs[0].x1, segs[0].x2), Math.min(segs[0].y1, segs[2].y1), Math.abs(segs[0].x2 - segs[0].x1), Math.abs(segs[2].y1 - segs[0].y1));
    ctx.globalAlpha = 1;
  }
  if (d.type === 'channel' && segs.length === 2) {
    ctx.globalAlpha = 0.08; ctx.beginPath();
    ctx.moveTo(segs[0].x1, segs[0].y1); ctx.lineTo(segs[0].x2, segs[0].y2); ctx.lineTo(segs[1].x2, segs[1].y2); ctx.lineTo(segs[1].x1, segs[1].y1); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    const [s, t] = segs; ctx.save(); ctx.setLineDash([5, 5]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(s.x1, (s.y1 + t.y1) / 2); ctx.lineTo(s.x2, (s.y2 + t.y2) / 2); ctx.stroke(); ctx.restore(); // the middle of the channel
  }
  if (d.type === 'fib' && d.points.length === 2) { // the move it was measured from
    const [xa, ya, xb, yb] = [v.x(d.points[0].time), v.y(d.points[0].price), v.x(d.points[1].time), v.y(d.points[1].price)];
    if (xa !== null && ya !== null && xb !== null && yb !== null) { ctx.save(); ctx.setLineDash([6, 5]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xb, yb); ctx.stroke(); ctx.restore(); }
  }
  for (const s of segs) { const flat = s.y1 === s.y2 ? crisp(s.y1, ctx.lineWidth) : null; ctx.beginPath(); ctx.moveTo(s.x1, flat ?? s.y1); ctx.lineTo(s.x2, flat ?? s.y2); ctx.stroke(); }
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffffff';
  if (d.type === 'fib' && d.points.length === 2) {
    let wrote = NaN; // where levels are squashed together, only the ones with room get their words
    segs.forEach((s, i) => {
      if (Math.abs(s.y1 - wrote) < 13) return; wrote = s.y1;
      const price = d.points[1].price + (d.points[0].price - d.points[1].price) * (d.levels ?? FIB_LEVELS)[i];
      ctx.fillText(`${((d.levels ?? FIB_LEVELS)[i] * 100).toFixed(1)}%  ${price.toFixed(digits)}`, s.x1 + 4, s.y1 - 3);
    });
  }
  const p0x = d.type === 'hline' ? 6 : v.x(d.points[0].time), p0y = v.y(d.points[0].price);
  if (p0x !== null && p0y !== null) {
    if (d.type === 'text') { ctx.font = `${d.width ? words(d.width) : 13}px Inter, Segoe UI, Boobook Sans, sans-serif`; ctx.fillStyle = color; ctx.fillText(d.text || '', p0x, p0y); }
    const label = d.label ? `${d.owner === 'ai' ? 'AI: ' : ''}${d.label}${d.score !== undefined ? ` (${d.score})` : ''}` : d.type === 'hline' ? d.points[0].price.toFixed(digits) : '';
    if (label && d.type !== 'text') {
      const lx = Math.max(4, Math.min(p0x, v.w - ctx.measureText(label).width - 6)), ly = d.type === 'hline' && !d.label && p0y < v.h - 20 ? p0y + 15 : Math.max(14, p0y - 5); // a bare price goes under its line: level names sit above theirs
      ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(lx - 2, ly - 12, ctx.measureText(label).width + 4, 15);
      ctx.fillStyle = '#ffffff'; ctx.fillText(label, lx, ly);
    }
  }
  if (selected && !d.locked) paintHandles(ctx, d, v, color);
  ctx.restore();
}

/** The ten tools painted by hand above; every other one comes from shared/shapes.ts. */
const OWN = new Set<Drawing['type']>(['hline', 'trend', 'ray', 'channel', 'rect', 'fib', 'measure', 'text', 'long', 'short']);
function paintHandles(ctx: CanvasRenderingContext2D, d: Drawing, v: View, color: string) {
  if (TOOL[d.type]?.n === -1) return;
  ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.lineWidth = 1.5; ctx.strokeStyle = color; ctx.fillStyle = '#ffffff';
  for (const pt of d.points) {
    const x = d.type === 'hline' ? v.w / 2 : v.x(pt.time), y = v.y(pt.price);
    if (x !== null && y !== null) { ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  }
}
function paintShape(ctx: CanvasRenderingContext2D, shape: Shape | null, color: string, width: number, dash: number[], selected: boolean, v: View) {
  if (!shape) return;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const p of shape.paths) {
    ctx.beginPath(); p.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); if (p.close) ctx.closePath();
    const col = p.color ?? color;
    if (p.fill) { ctx.globalAlpha = p.fill; ctx.fillStyle = col; ctx.fill(); }
    if (p.bare) continue;
    ctx.globalAlpha = p.alpha ?? 1; ctx.strokeStyle = col; ctx.lineWidth = width * (p.thick ?? 1) + (selected ? 0.5 : 0); ctx.setLineDash(p.dash ?? dash); ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.setLineDash([]);
  for (const t of shape.tags) {
    if (!t.text) continue;
    const s = t.size ?? 13; ctx.font = `600 ${s}px Inter, Segoe UI, Boobook Sans, sans-serif`;
    const w = ctx.measureText(t.text).width; let x = t.at === 'mid' ? t.x - w / 2 : t.at === 'right' ? t.x - w : t.x;
    if (!t.plain && x < v.w && x + w > 0) x = Math.max(6, Math.min(x, v.w - w - 6)); // a label in a box is pulled back on to the chart
    if (!t.plain) { ctx.fillStyle = 'rgba(0,0,0,0.82)'; ctx.beginPath(); ctx.roundRect(x - 5, t.y - s - 1, w + 10, s + 7, 4); ctx.fill(); if (t.solid) { ctx.globalAlpha = 0.45; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke(); } }
    ctx.fillStyle = '#ffffff'; ctx.fillText(t.text, x, t.y);
  }
}

/** How long a stretch of time is, in plain words: "3d 4h", "45m". */
export const spanText = spanWords;

/** The numbers a measuring ruler shows between its two points. */
export function measureOf(d: Drawing): { change: number; pct: number; seconds: number; up: boolean } | null {
  if (d.type !== 'measure' || d.points.length < 2) return null;
  const [a, b] = d.points, change = b.price - a.price;
  return { change, pct: a.price ? (change / a.price) * 100 : 0, seconds: b.time - a.time, up: change >= 0 };
}

// The measuring ruler: a shaded box from the first click to the second, an arrow in the direction measured, and a
// label with the price change, the percentage, the number of candles and the time between the two points.
// (The idea is the "delta tooltip" from TradingView's lightweight-charts plugin examples; the code is our own.)
function paintMeasure(ctx: CanvasRenderingContext2D, d: Drawing, v: View, selected: boolean, digits: number) {
  const m = measureOf(d)!, [a, b] = d.points;
  const x1 = v.x(a.time), y1 = v.y(a.price), x2 = v.x(b.time), y2 = v.y(b.price);
  if (x1 === null || y1 === null || x2 === null || y2 === null) return;
  const col = m.up ? '#4ade80' : '#ff7b7b';
  ctx.fillStyle = col; ctx.globalAlpha = 0.14; ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); ctx.globalAlpha = 1;
  ctx.strokeStyle = col; ctx.lineWidth = selected ? 2.5 : 1.5;
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, head = (x: number, y: number, dx: number, dy: number) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * 7 - dy * 5, y - dy * 7 - dx * 5); ctx.moveTo(x, y); ctx.lineTo(x - dx * 7 + dy * 5, y - dy * 7 + dx * 5); ctx.stroke(); };
  ctx.beginPath(); ctx.moveTo(mx, y1); ctx.lineTo(mx, y2); ctx.moveTo(x1, my); ctx.lineTo(x2, my); ctx.stroke();
  if (Math.abs(y2 - y1) > 10) head(mx, y2, 0, Math.sign(y2 - y1));
  if (Math.abs(x2 - x1) > 10) head(x2, my, Math.sign(x2 - x1), 0);
  const bars = v.bars?.(a.time, b.time);
  const text = `${m.change >= 0 ? '+' : ''}${m.change.toFixed(digits)}  (${m.pct >= 0 ? '+' : ''}${m.pct.toFixed(2)}%)${bars !== null && bars !== undefined ? `  ·  ${Math.abs(bars)} candle${Math.abs(bars) === 1 ? '' : 's'}` : ''}  ·  ${spanText(m.seconds)}`;
  ctx.font = '600 13px Inter, Segoe UI, Boobook Sans, sans-serif';
  const tw = ctx.measureText(text).width, lx = Math.max(4, Math.min(mx - tw / 2, v.w - tw - 8)), top = Math.min(y1, y2), bottom = Math.max(y1, y2);
  const ly = m.up ? (top - 10 > 16 ? top - 10 : bottom + 20) : (bottom + 20 < v.h - 4 ? bottom + 20 : top - 10);
  ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.fillRect(lx - 5, ly - 14, tw + 10, 20); ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(lx - 5, ly - 14, tw + 10, 20);
  ctx.fillStyle = '#ffffff'; ctx.fillText(text, lx, ly);
  if (selected) for (const [x, y] of [[x1, y1], [x2, y2]]) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = col; ctx.stroke(); }
}
