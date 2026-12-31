// The shape of every drawing tool, as plain lines and labels in screen pixels. Nothing here paints: the chart paints what
// comes back, the mouse is tested against it, and the pictures in the tools window are made from it. Written from the
// standard published definitions and checked against the same tools on another charting site (tests/shapes.test.ts).
import { runsOn } from './lines';
import { TOOL } from './drawtools';
import { profile } from './indicators/plugins/volume-profile';
import type { Candle, Drawing, DrawingType } from './types';

export interface P { x: number; y: number }
export interface Path {
  pts: P[]; close?: boolean; /** how solid the inside is, 0 to 1 */ fill?: number; /** no outline */ bare?: boolean;
  dash?: number[]; color?: string; /** times the drawing's own width */ thick?: number; alpha?: number;
  /** cannot be picked up by it (faint helper lines and shading) */ ghost?: boolean;
}
export interface Tag { x: number; y: number; text: string; at?: 'mid' | 'left' | 'right'; /** no box behind it */ plain?: boolean; size?: number; /** a box in the drawing's colour */ solid?: boolean }
export interface Shape { paths: Path[]; tags: Tag[] }
export interface ShapeView {
  x: (time: number) => number | null; y: (price: number) => number | null; w: number; h: number;
  bars?: (from: number, to: number) => number | null; digits?: number; /** what is drawn on this chart */ candles?: Candle[];
}

const mid = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), add = (a: P, d: P, k = 1): P => ({ x: a.x + d.x * k, y: a.y + d.y * k }), sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y }), len = (d: P) => Math.hypot(d.x, d.y);
const DOTS = [2, 4], DASH = [6, 5];
/** From a, in the direction of d, to well past the edge of the chart. */
const beyond = (a: P, d: P, v: ShapeView): P => { const n = len(d); return n < 1e-9 ? a : add(a, d, (v.w + v.h + Math.abs(a.x) + Math.abs(a.y)) / n); };
const cross = (a: P, b: P, c: P, d: P): P | null => { const r = sub(b, a), s = sub(d, c), k = r.x * s.y - r.y * s.x; if (Math.abs(k) < 1e-9) return null; return add(a, r, ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / k); };
const oval = (c: P, rx: number, ry: number, from = 0, to = Math.PI * 2, n = 72): P[] => Array.from({ length: n + 1 }, (_, i) => { const t = from + ((to - from) * i) / n; return { x: c.x + rx * Math.cos(t), y: c.y + ry * Math.sin(t) }; });
const bez = (p: P[], n = 48): P[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; let q = p; while (q.length > 1) q = q.slice(1).map((b, k) => add(q[k], sub(b, q[k]), t)); return q[0]; });
const head = (a: P, b: P, size = 11): Path => { const n = len(sub(b, a)) || 1, u = { x: (b.x - a.x) / n, y: (b.y - a.y) / n }; return { pts: [{ x: b.x - u.x * size - u.y * size * 0.55, y: b.y - u.y * size + u.x * size * 0.55 }, b, { x: b.x - u.x * size + u.y * size * 0.55, y: b.y - u.y * size - u.x * size * 0.55 }] }; };
const lv = (f: number) => String(Math.round(f * 1000) / 1000), signed = (x: number, d: number) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`;
export function spanWords(seconds: number): string {
  const s = Math.abs(Math.round(seconds)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d >= 7 ? `${Math.floor(d / 7)}w ${d % 7}d` : d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

const NAMES: Partial<Record<DrawingType, string[]>> = {
  xabcd: ['X', 'A', 'B', 'C', 'D'], cypher: ['X', 'A', 'B', 'C', 'D'], abcd: ['A', 'B', 'C', 'D'], tripat: ['A', 'B', 'C', 'D'],
  hs: ['', 'Left shoulder', '', 'Head', '', 'Right shoulder', ''], drives: ['', '1', '', '2', '', '3', ''],
  ell5: ['', '(1)', '(2)', '(3)', '(4)', '(5)'], ellabc: ['', '(A)', '(B)', '(C)'], elltri: ['', '(A)', '(B)', '(C)', '(D)', '(E)'], ellwxy: ['', '(W)', '(X)', '(Y)'], ellwxyxz: ['', '(W)', '(X)', '(Y)', '(X)', '(Z)'],
};
/** The candles from one moment to another. */
export const between = (c: Candle[], from: number, to = Infinity) => { let a = 0, b = c.length; while (a < b) { const m = (a + b) >> 1; if (c[m].time < from) a = m + 1; else b = m; } let e = a; if (to === Infinity) e = c.length; else while (e < c.length && c[e].time <= to) e++; return c.slice(a, e); };

/** Line of best fit through closes: where it starts and ends, how far the closes stray from it (n - 1), and R. */
export function regression(y: number[]): { start: number; end: number; dev: number; r: number } | null {
  const n = y.length; if (n < 3) return null;
  const mx = (n - 1) / 2, my = y.reduce((a, b) => a + b, 0) / n; let xy = 0, xx = 0, yy = 0;
  y.forEach((v, i) => { xy += (i - mx) * (v - my); xx += (i - mx) ** 2; yy += (v - my) ** 2; });
  const k = xy / xx, dev = Math.sqrt(y.reduce((s, v, i) => s + (v - my - k * (i - mx)) ** 2, 0) / (n - 1));
  return { start: my - k * mx, end: my + k * mx, dev, r: yy > 0 ? xy / Math.sqrt(xx * yy) : 0 };
}
/** The volume-weighted average price since a candle, one value for each. */
export function anchoredVwap(c: Candle[]): { time: number; value: number }[] {
  let pv = 0, vol = 0; return c.map((k) => { const n = k.volume || 0; pv += ((k.high + k.low + k.close) / 3) * n; vol += n; return { time: k.time, value: vol ? pv / vol : (k.high + k.low + k.close) / 3 }; });
}

function gann(a: P, b: P): Shape {
  const d = sub(b, a), paths: Path[] = [], at = (i: number, j: number): P => ({ x: a.x + (d.x * i) / 5, y: a.y + (d.y * j) / 5 });
  paths.push({ pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], close: true, fill: 0.07 });
  for (let i = 1; i < 5; i++) paths.push({ pts: [at(i, 0), at(i, 5)], alpha: 0.45, ghost: true }, { pts: [at(0, i), at(5, i)], alpha: 0.45, ghost: true });
  for (const [i, j] of [[1, 2], [1, 1], [2, 1]]) { const k = 5 / Math.max(i, j); paths.push({ pts: [a, at(i * k, j * k)] }); }
  for (const [i, j] of [[1, 0], [1, 1], [1.5, 0], [2, 0], [2, 1], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1]]) { // quarter circles, kept inside the box
    const r = Math.hypot(i, j), pts = oval({ x: 0, y: 0 }, r, r, 0, Math.PI / 2, 40).filter((p) => p.x <= 5.0001 && p.y <= 5.0001).map((p) => at(p.x, p.y));
    if (pts.length > 1) paths.push({ pts, alpha: 0.7, ghost: true });
  }
  return { paths, tags: [] };
}
const fork = (from: P, dir: P, b: P, c: P, levels: number[], v: ShapeView, legs: P[][]): Shape => {
  const m = mid(b, c), half = sub(b, m), most = Math.max(...levels, 0), paths: Path[] = legs.map((pts) => ({ pts }));
  if (most > 0) { const p = add(m, half, most), q = add(m, half, -most); paths.push({ pts: [p, beyond(p, dir, v), beyond(q, dir, v), q], close: true, fill: 0.07, bare: true, ghost: true }); }
  paths.push({ pts: [from, beyond(from, dir, v)] });
  for (const f of levels) for (const s of f ? [1, -1] : []) { const p = add(m, half, f * s); paths.push({ pts: [p, beyond(p, dir, v)] }); }
  return { paths, tags: [] };
};

/** The shape of a drawing on this chart, or null when the older painter in web/src/draw.ts handles it or points are missing. */
export function shapeOf(d: Pick<Drawing, 'type' | 'points' | 'text' | 'levels' | 'width' | 'run'>, v: ShapeView): Shape | null {
  const tool = TOOL[d.type], digits = v.digits ?? 2; if (!tool) return null;
  if (d.points.length < (tool.n > 0 ? tool.n : 2)) return null;
  const p: P[] = []; for (const q of d.points) { const x = v.x(q.time), y = v.y(q.price); if (x === null || y === null) return null; p.push({ x, y }); }
  const [a, b, c, e] = p, [A, B, C] = d.points, L = d.levels ?? tool.levels ?? [], paths: Path[] = [], tags: Tag[] = [], out: Shape = { paths, tags };
  const line = (...pts: P[]) => paths.push({ pts }), tag = (x: number, y: number, text: string, o: Partial<Tag> = {}) => tags.push({ x, y, text, ...o });
  const vert = (x: number, o: Partial<Path> = {}) => { if (x > -5 && x < v.w + 5) paths.push({ pts: [{ x, y: 0 }, { x, y: v.h }], ...o }); };
  const n = b ? v.bars?.(A.time, B.time) ?? null : null, candles = n === null ? '' : `${Math.abs(n)} candle${Math.abs(n) === 1 ? '' : 's'}`;
  const move = () => `${signed(B.price - A.price, digits)}  (${signed(A.price ? ((B.price - A.price) / A.price) * 100 : 0, 2)}%)`, deg = () => (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;
  const ratio = (i: number, j: number, k: number, l: number) => { const x = Math.abs(d.points[k].price - d.points[l].price); return x ? (Math.abs(d.points[i].price - d.points[j].price) / x).toFixed(3) : ''; };
  const link = (i: number, j: number, text: string) => { paths.push({ pts: [p[i], p[j]], dash: DOTS, ghost: true }); const m = mid(p[i], p[j]); if (text) tag(m.x, m.y + 4, text, { at: 'mid' }); };
  const corners = (words: string[]) => words.forEach((w, i) => { if (!w) return; const near = [p[i - 1], p[i + 1]].filter(Boolean), top = p[i].y <= near.reduce((s, q) => s + q.y, 0) / near.length; tag(p[i].x, p[i].y + (top ? -9 : 20), w, { at: 'mid' }); });
  const wide = (q: P, r: P, s: P) => { const u = sub(r, q), k = len(u) || 1, nx = -u.y / k, ny = u.x / k, w = (s.x - q.x) * nx + (s.y - q.y) * ny; return { x: nx * w, y: ny * w }; };

  switch (d.type) {
    // ---- lines
    case 'extended': line(beyond(b, sub(a, b), v), beyond(a, sub(b, a), v)); break;
    case 'info': line(a, b); tag(b.x + 8, b.y - 26, move(), { at: 'left' }); tag(b.x + 8, b.y - 6, `${[candles, spanWords(B.time - A.time), `${deg().toFixed(1)}°`].filter(Boolean).join('  ·  ')}`, { at: 'left' }); break;
    case 'angle': { const t = Math.atan2(b.y - a.y, b.x - a.x), r = Math.min(40, len(sub(b, a)) * 0.6); line(a, b); paths.push({ pts: [a, { x: a.x + Math.max(50, r + 12), y: a.y }], dash: DASH, ghost: true }, { pts: oval(a, r, r, 0, t, 24), ghost: true }); tag(a.x + r + 8, a.y + (t < 0 ? 16 : -7), `${deg().toFixed(1)}°`, { at: 'left' }); break; }
    case 'hray': line(a, { x: v.w + 50, y: a.y }); tag(a.x + 2, a.y - 5, A.price.toFixed(digits), { at: 'left' }); break;
    case 'vline': vert(a.x); break;
    case 'cross': vert(a.x); line({ x: 0, y: a.y }, { x: v.w, y: a.y }); tag(6, a.y - 5, A.price.toFixed(digits), { at: 'left' }); break;
    // ---- channels
    case 'regress': {
      const win = between(v.candles ?? [], Math.min(A.time, B.time), Math.max(A.time, B.time)), g = regression(win.map((k) => k.close)); if (!g) { line(a, b); break; }
      const x1 = v.x(win[0].time)!, x2 = v.x(win[win.length - 1].time)!, at = (k: number): P[] => [{ x: x1, y: v.y(g.start + k * g.dev) ?? 0 }, { x: x2, y: v.y(g.end + k * g.dev) ?? 0 }], hi = at(2), lo = at(-2);
      paths.push({ pts: [...hi, lo[1], lo[0]], close: true, fill: 0.1, bare: true }, { pts: hi }, { pts: lo }, { pts: at(0), dash: DASH }); tag(x1 + 2, lo[0].y + 16, `R ${g.r.toFixed(2)}`, { at: 'left' }); break;
    }
    case 'flat': paths.push({ pts: [a, b, { x: b.x, y: c.y }, { x: a.x, y: c.y }], close: true, fill: 0.1, bare: true }); line(a, b); line({ x: a.x, y: c.y }, { x: b.x, y: c.y }); break;
    case 'disjoint': { const q = { x: b.x, y: c.y }, r = { x: a.x, y: c.y + b.y - a.y }; paths.push({ pts: [a, b, q, r], close: true, fill: 0.1, bare: true }); line(a, b); line(r, q); break; }
    // ---- pitchforks
    case 'pitch': return fork(a, sub(mid(b, c), a), b, c, L, v, [[b, c]]);
    case 'schiff': { const s = { x: a.x, y: (a.y + b.y) / 2 }; return fork(s, sub(mid(b, c), s), b, c, L, v, [[a, b], [b, c]]); }
    case 'mschiff': { const s = mid(a, b); return fork(s, sub(mid(b, c), s), b, c, L, v, [[a, b], [b, c]]); }
    case 'inpitch': { const s = mid(a, b); return fork(mid(b, c), sub(c, s), b, c, L, v, [[a, b], [b, c], [s, c]]); }
    case 'pitchfan': { const m = mid(b, c), h = sub(b, m), most = Math.max(...L, 0), far = (f: number) => beyond(a, sub(add(m, h, f), a), v); if (most) paths.push({ pts: [a, far(most), far(-most)], close: true, fill: 0.07, bare: true, ghost: true }); line(b, c); line(a, far(0)); for (const f of L) for (const s of f ? [1, -1] : []) line(a, far(f * s)); break; }
    // ---- fibonacci
    case 'fibext': { // price arithmetic, so it is right on the per-cent scale too
      paths.push({ pts: [a, b, c], dash: DASH }); const x1 = Math.min(b.x, c.x), x2 = runsOn(d) ? v.w : Math.max(b.x, c.x, x1 + 60) + 60;
      for (const f of L) { const price = C.price + (B.price - A.price) * f, y = v.y(price); if (y === null) continue; line({ x: x1, y }, { x: x2, y }); tag(x1 + 4, y - 3, `${lv(f)}  ${price.toFixed(digits)}`, { at: 'left', plain: true }); } break;
    }
    case 'fibchan': {
      const slope = b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x), off = c.y - (a.y + slope * (c.x - a.x)), of = L.length ? [Math.min(...L), Math.max(...L)] : [0, 1], far = runsOn(d) && b.x !== a.x ? beyond(b, sub(b, a), v) : b, at = (f: number): P[] => [{ x: a.x, y: a.y + off * f }, { x: far.x, y: far.y + off * f }];
      paths.push({ pts: [...at(of[0]), ...at(of[1]).reverse()], close: true, fill: 0.06, bare: true, ghost: true }); for (const f of L) { const g = at(f); line(...g); const s = g[0].x < g[1].x ? g[0] : g[1]; tag(s.x + 4, s.y - 3, lv(f), { at: 'left', plain: true }); } break;
    }
    case 'fibtime': case 'fibtimeext': { const from = d.type === 'fibtime' ? a : c, gap = b.x - a.x; paths.push({ pts: d.type === 'fibtime' ? [a, b] : [a, b, c], dash: DASH }); for (const f of L) { const x = from.x + gap * f; vert(x); if (x > 0 && x < v.w) tag(x + 4, v.h - 8, lv(f), { at: 'left', plain: true }); } break; }
    case 'fibfan': {
      paths.push({ pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], close: true, alpha: 0.5, ghost: true });
      for (const f of L) { const y = b.y + (a.y - b.y) * f, x = b.x + (a.x - b.x) * f; line(a, beyond(a, { x: b.x - a.x, y: y - a.y }, v)); if (f) line(a, beyond(a, { x: x - a.x, y: b.y - a.y }, v)); tag(b.x + (b.x > a.x ? 5 : -5), y + 4, lv(f), { at: b.x > a.x ? 'left' : 'right', plain: true }); } break;
    }
    case 'fibarc': { const r = len(sub(b, a)), s = b.y >= a.y ? 1 : -1; paths.push({ pts: [a, b], dash: DASH }); for (const f of L) { line(...oval(a, r * f, r * f, 0, Math.PI * s)); tag(a.x, a.y + r * f * s - 3, lv(f), { at: 'mid', plain: true }); } break; }
    case 'fibcircle': { const m = mid(a, b), rx = Math.abs(b.x - a.x) / 2, ry = Math.abs(b.y - a.y) / 2; paths.push({ pts: [a, b], dash: DASH }); for (const f of L) { line(...oval(m, rx * f, ry * f)); tag(m.x, m.y + ry * f - 3, lv(f), { at: 'mid', plain: true }); } break; }
    case 'fibspiral': { // clockwise from the second point outwards, and wound in towards the first
      const r = len(sub(b, a)), t0 = Math.atan2(b.y - a.y, b.x - a.x), G = (1 + Math.sqrt(5)) / 2, pts: P[] = [];
      for (let q = -5; q <= 9; q += 0.05) { const R = r * G ** q, t = t0 + (q * Math.PI) / 2; pts.push({ x: a.x + R * Math.cos(t), y: a.y + R * Math.sin(t) }); if (R > (v.w + v.h) * 1.5) break; } line(...pts); line(a, beyond(a, sub(b, a), v)); break;
    }
    case 'fibwedge': {
      const r = len(sub(b, a)), t1 = Math.atan2(b.y - a.y, b.x - a.x), t2 = Math.atan2(c.y - a.y, c.x - a.x), turn = ((t2 - t1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, big = Math.max(...L, 1), at = (t: number, k: number): P => ({ x: a.x + r * k * Math.cos(t), y: a.y + r * k * Math.sin(t) });
      paths.push({ pts: [a, ...oval(a, r * big, r * big, t1, t1 + turn, 40)], close: true, fill: 0.08 }); for (const f of L) { line(...oval(a, r * f, r * f, t1, t1 + turn, 40)); const q = at(t1 + turn / 2, f); tag(q.x - 4, q.y + 4, lv(f), { at: 'right', plain: true }); } break;
    }
    // ---- gann
    case 'gannbox': {
      paths.push({ pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], close: true, fill: 0.07 });
      for (const f of L) { const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f; line({ x, y: a.y }, { x, y: b.y }); line({ x: a.x, y }, { x: b.x, y }); tag(Math.min(a.x, b.x) - 4, y + 4, lv(f), { at: 'right', plain: true }); tag(x, Math.max(a.y, b.y) + 15, lv(f), { at: 'mid', plain: true }); } break;
    }
    case 'gannsq': return gann(a, { x: b.x, y: a.y + Math.abs(b.x - a.x) * (b.y >= a.y ? 1 : -1) }); // as high as it is wide
    case 'gannfix': { const r = len(sub(b, a)) * 5; return gann(a, { x: a.x + r * (b.x >= a.x ? 1 : -1), y: a.y + r * (b.y >= a.y ? 1 : -1) }); } // the two clicks set the size of one fifth
    case 'gannfan': for (const [i, j] of [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]]) { // i in time to j in price, measured by the 1 by 1 line
      const dir = { x: (b.x - a.x) * i, y: (b.y - a.y) * j }, k = 1 / Math.max(i, j), q = add(a, dir, k); paths.push({ pts: [a, beyond(a, dir, v)], thick: i === j ? 1.5 : 1 }); tag(q.x + 3, q.y - 3, `${i}/${j}`, { at: 'left', plain: true }); } break;
    // ---- patterns
    case 'xabcd': case 'cypher': {
      paths.push({ pts: [a, b, c], close: true, fill: 0.12, bare: true }, { pts: [c, e, p[4]], close: true, fill: 0.12, bare: true }); line(...p); corners(NAMES[d.type]!);
      link(0, 2, ratio(1, 2, 0, 1)); link(2, 4, ratio(3, 4, 2, 3)); if (d.type === 'xabcd') { link(1, 3, ratio(2, 3, 1, 2)); link(0, 4, ratio(1, 4, 0, 1)); } else { link(1, 3, ratio(0, 3, 0, 1)); link(0, 4, ratio(3, 4, 0, 3)); } break;
    }
    case 'abcd': line(...p); corners(NAMES.abcd!); link(0, 2, ratio(1, 2, 0, 1)); link(1, 3, ratio(2, 3, 1, 2)); break;
    case 'drives': line(...p); corners(NAMES.drives!); link(1, 3, ratio(2, 3, 1, 2)); link(3, 5, ratio(4, 5, 3, 4)); break;
    case 'hs': { // the neckline runs through the two pull backs and is cut off where the first and last legs cross it
      const l = cross(p[2], p[4], p[0], p[1]) ?? p[2], r = cross(p[2], p[4], p[5], p[6]) ?? p[4], fill = (...pts: P[]) => paths.push({ pts, close: true, fill: 0.14, bare: true });
      fill(l, p[1], p[2]); fill(p[2], p[3], p[4]); fill(p[4], p[5], r); line(...p); paths.push({ pts: [l, r], dash: DASH }); corners(NAMES.hs!); break;
    }
    case 'tripat': { // A to C and B to D, from the first point to where they meet; from where they meet when they are opening out
      const x = cross(a, c, b, e), on = (p1: P, p2: P, at: number) => (p1.x === p2.x ? p1.y : p1.y + ((p2.y - p1.y) * (at - p1.x)) / (p2.x - p1.x)), right = Math.max(c.x, e.x), left = Math.min(a.x, b.x);
      const from = x && x.x < left ? x.x : left, to = x && x.x > right ? x.x : right, top: P[] = [{ x: from, y: on(a, c, from) }, { x: to, y: on(a, c, to) }], low: P[] = [{ x: from, y: on(b, e, from) }, { x: to, y: on(b, e, to) }];
      paths.push({ pts: [...top, low[1], low[0]], close: true, fill: 0.1, bare: true }); line(...p); paths.push({ pts: top, dash: DOTS }, { pts: low, dash: DOTS }); corners(NAMES.tripat!); break;
    }
    case 'ell5': case 'ellabc': case 'elltri': case 'ellwxy': case 'ellwxyxz': line(...p); corners(NAMES[d.type]!); break;
    // ---- cycles
    case 'cyclic': { const gap = b.x - a.x; if (Math.abs(gap) < 3) { vert(a.x); break; } for (let i = gap > 0 ? Math.max(0, Math.floor(-a.x / gap)) : 0, k = 0; k < 2000; i++, k++) { const x = a.x + i * gap; if (gap > 0 ? x > v.w : x < 0) break; vert(x); } break; }
    case 'cycles': case 'sine': {
      const gap = Math.abs(b.x - a.x); if (gap < 3) { line(a, b); break; }
      if (d.type === 'sine') { const m = (a.y + b.y) / 2, h = (a.y - b.y) / 2, pts: P[] = []; for (let x = 0; x <= v.w; x += Math.max(1, Math.min(4, gap / 12))) pts.push({ x, y: m + h * Math.cos(((x - a.x) / gap) * Math.PI) }); line(...pts); }
      else for (let i = Math.floor((0 - Math.min(a.x, b.x)) / gap), k = 0; k < 2000; i++, k++) { const x = Math.min(a.x, b.x) + i * gap; if (x > v.w) break; paths.push({ pts: oval({ x: x + gap / 2, y: a.y }, gap / 2, gap / 2, Math.PI, 2 * Math.PI, 24), fill: 0.12 }); } break;
    }
    // ---- forecast
    case 'forecast': {
      line(a, b); paths.push(head(a, b)); const seen = between(v.candles ?? [], Math.min(A.time, B.time), Math.max(A.time, B.time)).slice(1), up = B.price >= A.price, hit = seen.some((k) => (up ? k.high >= B.price : k.low <= B.price)), last = v.candles?.[v.candles.length - 1]?.time ?? 0;
      tag(b.x, b.y + (up ? -26 : 38), hit ? 'Got there in time' : last >= B.time && seen.length ? 'Did not get there in time' : 'Still to come', { at: 'mid' }); tag(b.x, b.y + (up ? -8 : 20), [move(), candles].filter(Boolean).join('  ·  '), { at: 'mid' }); break;
    }
    case 'barspat': case 'ghost': {
      const bodies: { x: number; o: number; h: number; l: number; c: number }[] = [];
      let step = 6;
      if (d.type === 'barspat') {
        const win = between(v.candles ?? [], Math.min(A.time, B.time), Math.max(A.time, B.time)).slice(0, 500); if (!win.length) { line(a, b); break; }
        step = win.length > 1 ? (v.x(win[win.length - 1].time)! - v.x(win[0].time)!) / (win.length - 1) : 6; const off = C.price - win[0].open; win.forEach((k, i) => bodies.push({ x: c.x + i * step, o: k.open + off, h: k.high + off, l: k.low + off, c: k.close + off }));
        paths.push({ pts: [{ x: v.x(win[0].time)!, y: v.h - 6 }, { x: v.x(win[win.length - 1].time)!, y: v.h - 6 }], thick: 2, ghost: true });
      } else {
        paths.push({ pts: p, dash: DOTS }); let last = A.price; // each step wobbles by a fixed recipe, so the picture is the same every time
        for (let s = 1; s < p.length; s++) { const from = d.points[s - 1], to = d.points[s], k = Math.max(1, Math.min(200, Math.abs(Math.round(v.bars?.(from.time, to.time) ?? 6)))), size = Math.abs(to.price - from.price) / k || Math.abs(from.price) * 0.0005; step = Math.abs(p[s].x - p[s - 1].x) / k || 6;
          for (let i = 1; i <= k; i++) { const w = (j: number) => Math.abs((Math.sin((s * 57 + i) * 12.9898 + j * 78.233) * 43758.5453) % 1), t = i / k, close = i === k ? to.price : from.price + (to.price - from.price) * t + (w(1) - 0.5) * size * 1.6; bodies.push({ x: p[s - 1].x + (p[s].x - p[s - 1].x) * t, o: last, c: close, h: Math.max(last, close) + w(2) * size, l: Math.min(last, close) - w(3) * size }); last = close; } }
      }
      const w = Math.max(1, Math.abs(step) * 0.35);
      for (const k of bodies) { if (k.x < -20 || k.x > v.w + 20) continue; const [o, h, l, q] = [k.o, k.h, k.l, k.c].map((z) => v.y(z) ?? 0); paths.push({ pts: [{ x: k.x, y: h }, { x: k.x, y: l }], alpha: 0.8 }, { pts: [{ x: k.x - w, y: o }, { x: k.x + w, y: o }, { x: k.x + w, y: q }, { x: k.x - w, y: q }], close: true, fill: k.c >= k.o ? 0.55 : 0.12, alpha: 0.8 }); } break;
    }
    case 'sector': { const r = len(sub(b, a)), t1 = Math.atan2(b.y - a.y, b.x - a.x), t2 = Math.atan2(c.y - a.y, c.x - a.x), turn = ((t2 - t1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; paths.push({ pts: [a, ...oval(a, r, r, t1, t1 + turn, 40)], close: true, fill: 0.15 }); break; }
    // ---- volume and measuring
    case 'avwap': {
      const w = anchoredVwap(between(v.candles ?? [], A.time)); if (!w.length) { vert(a.x, { dash: DASH }); break; }
      const pts = w.map((k) => ({ x: v.x(k.time) ?? -1, y: v.y(k.value) ?? 0 })); line(...pts); const z = pts[pts.length - 1]; tag(z.x + 6, z.y + 4, `VWAP ${w[w.length - 1].value.toFixed(digits)}`, { at: 'left' }); paths.push({ pts: [{ x: pts[0].x, y: pts[0].y - 7 }, { x: pts[0].x, y: pts[0].y + 7 }], thick: 2 }); break;
    }
    case 'rangevp': case 'anchvp': {
      const win = between(v.candles ?? [], b ? Math.min(A.time, B.time) : A.time, b ? Math.max(A.time, B.time) : Infinity), f = profile(win, 24); if (!f) { b ? line(a, b) : vert(a.x, { dash: DASH }); break; }
      const x1 = v.x(win[0].time)!, x2 = v.x(win[win.length - 1].time)!, w = Math.max(30, (x2 - x1) * 0.3), Y = (z: number) => v.y(z) ?? 0, box = (l: number, r: number, lo: number, hi: number) => [{ x: l, y: Y(lo) }, { x: r, y: Y(lo) }, { x: r, y: Y(hi) }, { x: l, y: Y(hi) }];
      paths.push({ pts: box(x1, x2, f.lo, f.lo + 24 * f.step), close: true, fill: 0.05, bare: true });
      f.bins.forEach((q, i) => { if (q > 0) paths.push({ pts: box(x1, x1 + (q / f.max) * w, f.lo + (i + 0.08) * f.step, f.lo + (i + 0.92) * f.step), close: true, bare: true, fill: i >= f.vaFrom && i <= f.vaTo ? 0.65 : 0.28 }); });
      paths.push({ pts: [{ x: x1, y: Y(f.pocPrice) }, { x: x2, y: Y(f.pocPrice) }], color: '#ffffff' }); tag(x2 + 4, Y(f.pocPrice) + 4, `Busiest ${f.pocPrice.toFixed(digits)}`, { at: 'left' }); break;
    }
    case 'pricerange': { paths.push({ pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], close: true, fill: 0.13, bare: true }); line(a, { x: b.x, y: a.y }); line({ x: a.x, y: b.y }, b); const m = (a.x + b.x) / 2; line({ x: m, y: a.y }, { x: m, y: b.y }); if (Math.abs(b.y - a.y) > 12) paths.push(head({ x: m, y: a.y }, { x: m, y: b.y }, 8)); tag(m, b.y + (b.y <= a.y ? -8 : 20), move(), { at: 'mid' }); break; }
    case 'daterange': {
      const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), m = (a.y + b.y) / 2; paths.push({ pts: [{ x: x1, y: 0 }, { x: x2, y: 0 }, { x: x2, y: v.h }, { x: x1, y: v.h }], close: true, fill: 0.1, bare: true, ghost: true }); vert(x1); vert(x2); line({ x: a.x, y: m }, { x: b.x, y: m }); if (x2 - x1 > 12) paths.push(head({ x: a.x, y: m }, { x: b.x, y: m }, 8));
      const vol = between(v.candles ?? [], Math.min(A.time, B.time), Math.max(A.time, B.time)).reduce((s, k) => s + (k.volume || 0), 0); tag((x1 + x2) / 2, m - 9, [candles, spanWords(B.time - A.time), vol ? `volume ${Math.round(vol).toLocaleString('en-AU')}` : ''].filter(Boolean).join('  ·  '), { at: 'mid' }); break;
    }
    // ---- shapes
    case 'rotrect': { const o = wide(a, b, c); paths.push({ pts: [add(a, o), add(b, o), add(b, o, -1), add(a, o, -1)], close: true, fill: 0.13 }); break; }
    case 'circle': { const r = len(sub(b, a)); paths.push({ pts: oval(a, r, r), close: true, fill: 0.13 }); break; }
    case 'ellipse': { const m = mid(a, b), o = wide(a, b, c), h = sub(b, m); paths.push({ pts: Array.from({ length: 73 }, (_, i) => { const t = (Math.PI * i) / 36; return add(add(m, h, Math.cos(t)), o, Math.sin(t)); }), close: true, fill: 0.13 }); break; }
    case 'tri': paths.push({ pts: [a, b, c], close: true, fill: 0.13 }); break;
    case 'path': line(...p); paths.push(head(p[p.length - 2], p[p.length - 1])); break;
    case 'poly': { const z = d.points[d.points.length - 1], shut = p.length > 2 && z.time === A.time && z.price === A.price; paths.push({ pts: p, ...(shut ? { close: true, fill: 0.13 } : {}) }); break; }
    case 'arc': { const m = mid(a, b), o = wide(a, b, c); paths.push({ pts: bez([a, add(m, o, 2), b]), fill: 0.1 }); break; } // the third click sets how high the bend is
    case 'curve': line(...bez([a, sub(add(c, c), mid(a, b)), b])); break; // the bend is where the curve is halfway
    case 'dcurve': { const q = (i: 'x' | 'y') => [(-5 * a[i] + 18 * c[i] - 9 * e[i] + 2 * b[i]) / 6, (2 * a[i] - 9 * c[i] + 18 * e[i] - 5 * b[i]) / 6], X = q('x'), Y = q('y'); line(...bez([a, { x: X[0], y: Y[0] }, { x: X[1], y: Y[1] }, b])); break; } // through both bends, a third and two thirds of the way
    case 'brush': case 'marker': { const s: P[] = [p[0]]; for (let i = 1; i < p.length - 1; i++) s.push(...bez([i === 1 ? p[0] : mid(p[i - 1], p[i]), p[i], mid(p[i], p[i + 1])], 4).slice(1)); s.push(p[p.length - 1]); paths.push({ pts: s, ...(d.type === 'marker' ? { thick: 9, alpha: 0.35 } : {}) }); break; }
    // ---- arrows
    case 'arrow': line(a, b); paths.push(head(a, b)); break;
    case 'bigarrow': { const u = sub(b, a), n2 = len(u) || 1, t = Math.min(16, n2 * 0.35), k = { x: u.x / n2, y: u.y / n2 }, s = { x: -k.y, y: k.x }, neck = add(b, k, -t * 1.5); paths.push({ pts: [add(a, s, t * 0.25), add(neck, s, t * 0.5), add(neck, s, t), b, add(neck, s, -t), add(neck, s, -t * 0.5), add(a, s, -t * 0.25)], close: true, fill: 0.85 }); break; }
    case 'arrowup': case 'arrowdown': { const k = d.type === 'arrowup' ? 1 : -1, q = (x: number, y: number) => ({ x: a.x + x, y: a.y + y * k }); paths.push({ pts: [q(0, 2), q(9, 13), q(4, 13), q(4, 24), q(-4, 24), q(-4, 13), q(-9, 13)], close: true, fill: 0.9 }); break; }
    // ---- words and marks. Their size follows the width setting
    case 'note': paths.push({ pts: oval(a, 4, 4, 0, Math.PI * 2, 16), close: true, fill: 1 }); tag(a.x + 11, a.y + 5, d.text || '', { at: 'left', size: words(d.width) }); break;
    case 'comment': { const s = words(d.width), w = Math.max(30, (d.text || '').length * s * 0.56 + 18), h = s + 14; paths.push({ pts: [a, { x: a.x + 6, y: a.y - 9 }, { x: a.x + w, y: a.y - 9 }, { x: a.x + w, y: a.y - 9 - h }, { x: a.x, y: a.y - 9 - h }], close: true, fill: 0.35 }); tag(a.x + 9, a.y - 17, d.text || '', { at: 'left', plain: true, size: s }); break; }
    case 'callout': paths.push({ pts: [b, a] }, { pts: oval(a, 3, 3, 0, Math.PI * 2, 12), close: true, fill: 1 }); tag(b.x, b.y + 5, d.text || '', { at: b.x >= a.x ? 'left' : 'right', solid: true, size: words(d.width) }); break;
    case 'pricenote': paths.push({ pts: [a, b] }, { pts: oval(a, 3, 3, 0, Math.PI * 2, 12), close: true, fill: 1 }); tag(b.x, b.y + 5, A.price.toFixed(digits), { at: b.x >= a.x ? 'left' : 'right', solid: true, size: words(d.width) }); break;
    case 'pricelabel': tag(a.x + 9, a.y + 5, A.price.toFixed(digits), { at: 'left', solid: true, size: words(d.width) }); paths.push({ pts: [a, { x: a.x + 6, y: a.y - 5 }, { x: a.x + 6, y: a.y + 5 }], close: true, fill: 1 }); break;
    case 'signpost': paths.push({ pts: [a, { x: a.x, y: a.y - 46 }] }); tag(a.x, a.y - 50, d.text || '', { at: 'mid', solid: true, size: words(d.width) }); break;
    case 'pin': paths.push({ pts: [a, ...oval({ x: a.x, y: a.y - 20 }, 9, 9, Math.PI * 0.8, Math.PI * 2.2, 24)], close: true, fill: 0.85 }, { pts: oval({ x: a.x, y: a.y - 20 }, 3, 3, 0, Math.PI * 2, 12), close: true, fill: 1, color: '#000000' }); break;
    case 'flag': paths.push({ pts: [a, { x: a.x, y: a.y - 30 }] }, { pts: [{ x: a.x, y: a.y - 30 }, { x: a.x + 20, y: a.y - 24 }, { x: a.x, y: a.y - 16 }], close: true, fill: 0.85 }); break;
    case 'icon': tag(a.x, a.y + 8, d.text || '⭐', { at: 'mid', plain: true, size: words(d.width) + 10 }); break;
    case 'table': {
      const s = words(d.width), rows = (d.text || '').split(';').map((r) => r.split('|').map((x) => x.trim())), cols = Math.max(...rows.map((r) => r.length)), w = Array.from({ length: cols }, (_, i) => Math.max(...rows.map((r) => (r[i] ?? '').length)) * s * 0.58 + 16), h = s + 12, W = w.reduce((x, y) => x + y, 0), H = rows.length * h;
      paths.push({ pts: [a, { x: a.x + W, y: a.y }, { x: a.x + W, y: a.y + H }, { x: a.x, y: a.y + H }], close: true, fill: 0.92, color: '#0b0e14', ghost: false }, { pts: [a, { x: a.x + W, y: a.y }, { x: a.x + W, y: a.y + H }, { x: a.x, y: a.y + H }], close: true });
      rows.forEach((r, i) => { if (i) line({ x: a.x, y: a.y + i * h }, { x: a.x + W, y: a.y + i * h }); let x = a.x; r.forEach((t, k) => { tag(x + 8, a.y + (i + 1) * h - 8, t, { at: 'left', plain: true, size: s }); x += w[k]; if (!i && k < cols - 1) line({ x, y: a.y }, { x, y: a.y + H }); }); }); break;
    }
    default: return null; // the first ten tools keep their own painter
  }
  if (tool.levels || d.type === 'gannfan') { // level numbers that would sit on top of each other: the first one stays
    const kept: Tag[] = []; for (const t of tags) { const q = tagBox(t); if (kept.every((k) => { const o = tagBox(k); return q.x1 >= o.x2 || q.x2 <= o.x1 || q.y1 >= o.y2 - 4 || q.y2 - 4 <= o.y1; })) kept.push(t); } out.tags = kept;
  }
  return out;
}
/** Words grow with the width setting: 1 to 4. */
export const words = (width?: number) => 11 + 3 * Math.max(1, Math.min(6, Math.round(width ?? 1)));
/** About how much room a label takes, for clicking on it. */
export const tagBox = (t: Tag) => { const s = t.size ?? 13, w = t.text.length * s * 0.58 + 8, x = t.at === 'mid' ? t.x - w / 2 : t.at === 'right' ? t.x - w : t.x - 4; return { x1: x, x2: x + w, y1: t.y - s, y2: t.y + 5 }; };

/** Freehand points thinned to what the eye needs: any point closer than `slack` pixels to the line through its neighbours goes. */
export function thin(p: P[], slack = 1.2): number[] {
  const keep = new Set([0, p.length - 1]), jobs: [number, number][] = [[0, p.length - 1]];
  while (jobs.length) { const [i, j] = jobs.pop()!; let far = slack, at = -1; for (let k = i + 1; k < j; k++) { const g = distTo(p[k], p[i], p[j]); if (g > far) { far = g; at = k; } } if (at > 0) { keep.add(at); jobs.push([i, at], [at, j]); } }
  return [...keep].filter((i) => i >= 0).sort((x, y) => x - y);
}
export function distTo(q: P, a: P, b: P): number { const d = sub(b, a), n = d.x * d.x + d.y * d.y, t = n ? Math.max(0, Math.min(1, ((q.x - a.x) * d.x + (q.y - a.y) * d.y) / n)) : 0; return Math.hypot(q.x - a.x - t * d.x, q.y - a.y - t * d.y); }
export function inside(q: P, pts: P[]): boolean { let hit = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) hit = !hit; } return hit; }
