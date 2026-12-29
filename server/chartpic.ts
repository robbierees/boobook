// Draws a chart as a picture (PNG) so the AI can SEE what the measured structures look like on the candles, the way a
// trader does: candles, trend lines, channels, support and resistance zones, ranges, fair value gaps, order blocks,
// swept liquidity, and the entry, stop and target. Our own small drawing code: no browser and no outside library.
import zlib from 'node:zlib';
import type { Candle, Tf } from '../shared/types';
import { atr } from '../shared/indicators/math';
import { analyse, findSwings, type EngineCfg, type Measure } from '../shared/engine';
import { findFvgs, findOrderBlocks } from '../shared/engine/smc';
import { findLiquidity } from '../shared/engine/structure';

type RGB = [number, number, number];
const BLACK: RGB = [0, 0, 0], WHITE: RGB = [255, 255, 255], BLUE: RGB = [41, 98, 255], GREEN: RGB = [0, 230, 118], RED: RGB = [255, 82, 82], ORANGE: RGB = [255, 145, 0], CYAN: RGB = [64, 224, 255], PINK: RGB = [244, 143, 177], YELLOW: RGB = [255, 235, 59];

// The classic 5x7 dot-matrix letters: five columns each, bit 0 is the top row.
const FONT: Record<string, number[]> = {
  ' ': [0, 0, 0, 0, 0], '%': [0x23, 0x13, 0x08, 0x64, 0x62], '(': [0, 0x1c, 0x22, 0x41, 0], ')': [0, 0x41, 0x22, 0x1c, 0], '+': [8, 8, 0x3e, 8, 8], ',': [0, 0x50, 0x30, 0, 0], '-': [8, 8, 8, 8, 8], '.': [0, 0x60, 0x60, 0, 0], '/': [0x20, 0x10, 8, 4, 2], ':': [0, 0x36, 0x36, 0, 0],
  '0': [0x3e, 0x51, 0x49, 0x45, 0x3e], '1': [0, 0x42, 0x7f, 0x40, 0], '2': [0x42, 0x61, 0x51, 0x49, 0x46], '3': [0x21, 0x41, 0x45, 0x4b, 0x31], '4': [0x18, 0x14, 0x12, 0x7f, 0x10], '5': [0x27, 0x45, 0x45, 0x45, 0x39], '6': [0x3c, 0x4a, 0x49, 0x49, 0x30], '7': [1, 0x71, 9, 5, 3], '8': [0x36, 0x49, 0x49, 0x49, 0x36], '9': [6, 0x49, 0x49, 0x29, 0x1e],
  A: [0x7e, 0x11, 0x11, 0x11, 0x7e], B: [0x7f, 0x49, 0x49, 0x49, 0x36], C: [0x3e, 0x41, 0x41, 0x41, 0x22], D: [0x7f, 0x41, 0x41, 0x22, 0x1c], E: [0x7f, 0x49, 0x49, 0x49, 0x41], F: [0x7f, 9, 9, 9, 1], G: [0x3e, 0x41, 0x49, 0x49, 0x7a], H: [0x7f, 8, 8, 8, 0x7f], I: [0, 0x41, 0x7f, 0x41, 0], J: [0x20, 0x40, 0x41, 0x3f, 1], K: [0x7f, 8, 0x14, 0x22, 0x41], L: [0x7f, 0x40, 0x40, 0x40, 0x40], M: [0x7f, 2, 0xc, 2, 0x7f],
  N: [0x7f, 4, 8, 0x10, 0x7f], O: [0x3e, 0x41, 0x41, 0x41, 0x3e], P: [0x7f, 9, 9, 9, 6], Q: [0x3e, 0x41, 0x51, 0x21, 0x5e], R: [0x7f, 9, 0x19, 0x29, 0x46], S: [0x46, 0x49, 0x49, 0x49, 0x31], T: [1, 1, 0x7f, 1, 1], U: [0x3f, 0x40, 0x40, 0x40, 0x3f], V: [0x1f, 0x20, 0x40, 0x20, 0x1f], W: [0x3f, 0x40, 0x38, 0x40, 0x3f], X: [0x63, 0x14, 8, 0x14, 0x63], Y: [7, 8, 0x70, 8, 7], Z: [0x61, 0x51, 0x49, 0x45, 0x43],
};

export class Canvas {
  readonly px: Buffer;
  constructor(readonly w: number, readonly h: number) { this.px = Buffer.alloc(w * h * 3); }
  /** Drawing outside this box is ignored (the plot area, so lines do not run over the price scale). */
  clip: [number, number, number, number] | null = null;
  dot(x: number, y: number, c: RGB, a = 1) {
    x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    if (this.clip && (x < this.clip[0] || x > this.clip[2] || y < this.clip[1] || y > this.clip[3])) return;
    const i = (y * this.w + x) * 3; for (let k = 0; k < 3; k++) this.px[i + k] = Math.round(this.px[i + k] * (1 - a) + c[k] * a);
  }
  rect(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 1) {
    const xa = Math.max(0, Math.round(Math.min(x0, x1))), xb = Math.min(this.w - 1, Math.round(Math.max(x0, x1))), ya = Math.max(0, Math.round(Math.min(y0, y1))), yb = Math.min(this.h - 1, Math.round(Math.max(y0, y1)));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) this.dot(x, y, c, a);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB, thick = 1, dash = 0) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    if (n > 20000) return;
    for (let i = 0; i <= n; i++) {
      if (dash && Math.floor(i / dash) % 2) continue;
      const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
      for (let t = 0; t < thick; t++) this.dot(x, y + t - Math.floor(thick / 2), c);
    }
  }
  /** Text in capitals, each dot drawn `s` pixels wide, on a black backing so it stays readable over candles. */
  text(x: number, y: number, str: string, c: RGB = WHITE, s = 2): number {
    const t = str.toUpperCase(), width = t.length * 6 * s;
    this.rect(x - 2, y - 2, x + width, y + 7 * s + 1, BLACK, 0.85);
    for (let i = 0; i < t.length; i++) { const g = FONT[t[i]] || FONT['-']; for (let col = 0; col < 5; col++) for (let row = 0; row < 7; row++) if (g[col] & (1 << row)) this.rect(x + (i * 6 + col) * s, y + row * s, x + (i * 6 + col) * s + s - 1, y + row * s + s - 1, c); }
    return width;
  }
  png(): Buffer {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) this.px.copy(raw, y * (this.w * 3 + 1) + 1, y * this.w * 3, (y + 1) * this.w * 3);
    const chunk = (type: string, data: Buffer) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'ascii'); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0); return Buffer.concat([head, data, crc]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(this.w, 0); ihdr.writeUInt32BE(this.h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }
}

export interface PicAsk { candles: Candle[]; tf: Tf; title: string; engine?: Partial<EngineCfg>; entry?: number; invalidation?: number; target?: number; show?: number; width?: number; height?: number }
export interface Pic { png: Buffer; drawn: string[]; from: number; to: number }
const r = (v: number) => Number(v.toPrecision(7));

/** One timeframe as a picture, with everything the measuring code found on it drawn where it sits. `drawn` lists the same things in words. */
export function drawChart(ask: PicAsk): Pic {
  const W = ask.width || 1200, H = ask.height || 680, all = ask.candles, show = Math.min(all.length, ask.show || 160), start = all.length - show, c = all.slice(start);
  const cv = new Canvas(W, H), drawn: string[] = [];
  if (c.length < 5) { cv.text(20, 20, 'NOT ENOUGH CANDLES'); return { png: cv.png(), drawn, from: 0, to: 0 }; }
  const L = 12, R = W - 118, T = 44, B = H - 16, step = (R - L) / (show + 6);
  const extra = [ask.entry, ask.invalidation, ask.target].filter((v): v is number => typeof v === 'number');
  let lo = Math.min(...c.map((k) => k.low), ...extra), hi = Math.max(...c.map((k) => k.high), ...extra); const padY = (hi - lo) * 0.06 || 1; lo -= padY; hi += padY;
  const X = (i: number) => L + (i - start + 0.5) * step, Y = (p: number) => T + ((hi - p) / (hi - lo)) * (B - T);
  const inView = (p: number) => p >= lo && p <= hi;
  // price scale
  for (let i = 0; i <= 6; i++) { const p = lo + ((hi - lo) * i) / 6; cv.line(L, Y(p), R, Y(p), [38, 38, 38]); cv.text(R + 8, Y(p) - 7, String(r(Number(p.toPrecision(6)))), WHITE, 2); }

  const an = analyse(all, ask.tf, ask.engine || {}), // the same measuring the checklist and the AI's other tools use, so the picture shows exactly what they found
    at = atr(all, 14), sw = findSwings(all, ask.tf, ask.engine?.swingStrength || 3);
  const idx = (time: number) => { let a = 0, b = all.length - 1; while (a < b) { const m = (a + b) >> 1; if (all[m].time < time) a = m + 1; else b = m; } return all[a].time === time ? a : -1; };
  // labels never sit on top of each other: one that would is moved down a line until it is clear
  const used: [number, number, number][] = [];
  const tag = (x: number, y: number, s: string, col: RGB) => {
    const w = s.length * 12 + 4, x0 = Math.max(L + 2, Math.min(R - w, x)); let y0 = Math.max(T, Math.min(B - 16, y));
    const clash = () => used.some(([ux, uy, uw]) => Math.abs(uy - y0) < 18 && x0 < ux + uw && ux < x0 + w);
    for (let tries = 0; tries < 3 && clash(); tries++) y0 += 18;
    if (clash() || y0 > B - 16) return; // no room near where it belongs: left off the picture (it is still in the list in words)
    used.push([x0, y0, w]); cv.text(x0, y0, s, col, 2);
  };
  // the entry, stop and target labels sit on their own lines whatever else is drawn, so their room is kept first
  const idea = ([[ask.target, 'TARGET', GREEN], [ask.entry, 'ENTRY', WHITE], [ask.invalidation, 'STOP', RED]] as [number | undefined, string, RGB][]).filter((x): x is [number, string, RGB] => typeof x[0] === 'number');
  for (const [p, name] of idea) { const t = `${name} ${r(p)}`; used.push([R - 200, Y(p) - 18, t.length * 12 + 4]); }
  const px = all[all.length - 1].close;
  const zones = an.measures.filter((m) => m.type === 'zone' && m.top !== undefined && m.bottom !== undefined && (inView(m.top) || inView(m.bottom))).sort((a, z) => Math.abs(a.level - px) - Math.abs(z.level - px)).slice(0, 5);
  cv.clip = [L, T, R, B];
  // zones and ranges first (behind the candles)
  for (const m of an.measures) {
    if (m.type === 'zone' && m.top !== undefined && m.bottom !== undefined && zones.includes(m)) {
      const col = m.subtype === 'support' ? GREEN : RED;
      cv.rect(L, Y(m.top), R, Y(m.bottom), col, 0.16); cv.line(L, Y(m.top), R, Y(m.top), col); cv.line(L, Y(m.bottom), R, Y(m.bottom), col);
      tag(L + 6, Y(m.top) + 3, `${m.subtype} zone ${m.touches} touches`, col); drawn.push(`${m.subtype} zone ${r(m.bottom)} to ${r(m.top)}, ${m.touches} touches (shaded band)`);
    }
    if (m.type === 'range' && m.top !== undefined && m.bottom !== undefined) { for (const p of [m.top, m.bottom]) if (inView(p)) cv.line(L, Y(p), R, Y(p), YELLOW, 1, 8); tag(L + 6, Y(m.top) - 18, 'range', YELLOW); drawn.push(`range ${r(m.bottom)} to ${r(m.top)} (yellow dashed lines)`); }
  }
  const smc = ask.tf === 'W' || ask.tf === 'D' ? [] : [...findFvgs(all, at, sw), ...findOrderBlocks(all, at, sw)].filter((z) => inView(z.top) || inView(z.bottom)).sort((a, z) => Math.abs((a.top + a.bottom) / 2 - px) - Math.abs((z.top + z.bottom) / 2 - px)).slice(0, 5);
  for (const z of smc) {
    const col = z.kind === 'fvg' ? CYAN : ORANGE, name = z.kind === 'fvg' ? (z.inverted ? 'IFVG' : 'FVG') : z.inverted ? 'breaker' : 'OB', x0 = Math.max(L, X(z.startIndex));
    cv.rect(x0, Y(z.top), R, Y(z.bottom), col, 0.22); cv.line(x0, Y(z.top), R, Y(z.top), col); cv.line(x0, Y(z.bottom), R, Y(z.bottom), col);
    tag(R - 150, Y(z.top) + 3, `${name} ${z.direction}`, col); drawn.push(`${z.kind === 'fvg' ? (z.inverted ? 'inversion gap' : 'fair value gap') : z.inverted ? 'breaker block' : 'order block'} ${r(z.bottom)} to ${r(z.top)}, acts as ${z.direction === 'up' ? 'support' : 'resistance'} (${z.kind === 'fvg' ? 'light blue' : 'orange'} box)`);
  }
  // candles
  const bw = Math.max(1, Math.floor(step * 0.7));
  for (let i = start; i < all.length; i++) { const k = all[i], col = k.close >= k.open ? BLUE : WHITE, x = X(i); cv.line(x, Y(k.high), x, Y(k.low), col); cv.rect(x - bw / 2, Y(k.open), x + bw / 2, Y(k.close), col); }
  // trend lines and channels, through their own anchor points and on to the right edge
  for (const m of an.measures) {
    if (m.type !== 'trendline' && m.type !== 'channel') continue;
    const a = idx(m.anchors[0].time), b = idx(m.anchors[1].time); if (a < 0 || b < 0 || a === b) continue;
    const slope = (m.anchors[1].price - m.anchors[0].price) / (b - a), at0 = (i: number) => m.anchors[0].price + slope * (i - a), col = m.subtype === 'support' || m.subtype === 'rising' ? GREEN : PINK;
    const i0 = Math.max(a, start), i1 = all.length + 4;
    const off = m.type === 'channel' && m.top !== undefined && m.bottom !== undefined ? m.top - m.bottom : 0;
    let at = -1; for (let i = all.length - 1; i >= i0; i -= 3) if (inView(at0(i))) { at = i; break; }
    if (at < 0) continue; // the line is off this picture
    cv.line(X(i0), Y(at0(i0)), X(i1), Y(at0(i1)), col, 2);
    if (off) { const sign = m.subtype === 'rising' ? 1 : -1; cv.line(X(i0), Y(at0(i0) + sign * off), X(i1), Y(at0(i1) + sign * off), col, 1, 6); }
    for (const p of m.anchors.slice(0, 2)) { const i = idx(p.time); if (i >= start) cv.rect(X(i) - 4, Y(p.price) - 4, X(i) + 4, Y(p.price) + 4, col); }
    if (m.type === 'trendline') { tag(X(Math.min(at, all.length - 20)) - 200, Y(at0(Math.min(at, all.length - 20))) + (col === GREEN ? 6 : -20), `${col === GREEN ? 'rising' : 'falling'} trend line ${m.touches} touches`, col); drawn.push(`${col === GREEN ? 'rising (support)' : 'falling (resistance)'} trend line, ${m.touches} touches, now at ${r(m.level)} (${col === GREEN ? 'green' : 'pink'} line; squares mark its anchor points)`); }
    else drawn.push(`${m.subtype} channel, ${r(m.bottom!)} to ${r(m.top!)} now (dashed parallel line)`);
  }
  // swings (small ticks), swept liquidity, breakouts, retests and patterns
  for (const s of sw.filter((x) => x.index >= start)) cv.rect(X(s.index) - 2, Y(s.price) + (s.kind === 'high' ? -7 : 5), X(s.index) + 2, Y(s.price) + (s.kind === 'high' ? -5 : 7), YELLOW);
  for (const p of findLiquidity(all, sw, at).filter((x) => x.swept && x.takenIndex !== undefined && x.takenIndex >= start && inView(x.price)).slice(-3)) {
    cv.line(X(Math.max(start, p.members[0].index)), Y(p.price), X(p.takenIndex!), Y(p.price), YELLOW, 1, 4); tag(X(p.takenIndex!) - 60, Y(p.price) + (p.kind === 'low' ? 6 : -20), `swept ${p.kind}s`, YELLOW);
    drawn.push(`equal ${p.kind}s at ${r(p.price)} swept ${all.length - 1 - p.takenIndex!} candles ago (yellow dotted line)`);
  }
  for (const m of an.measures.filter((x) => ['breakout', 'retest', 'double-top', 'double-bottom', 'triangle', 'wedge', 'flag', 'head-shoulders', 'inverse-head-shoulders'].includes(x.type)).sort((a, z) => a.confirmedAt - z.confirmedAt).slice(-3)) {
    const last = m.anchors[m.anchors.length - 1], i = last ? idx(last.time) : -1; if (i < start || !inView(m.level)) continue;
    const name = m.type === 'retest' ? 'breakout + retest' : m.type.replace(/-/g, ' ');
    tag(X(i) - 40, Y(m.level) + (m.direction === 'up' ? 8 : -22), `${name} ${m.direction}`, m.direction === 'up' ? GREEN : RED); drawn.push(`${name} ${m.direction} at ${r(m.level)} (label on the chart)`);
  }
  // the idea itself
  for (const [p, name, col] of idea) {
    cv.line(L, Y(p), R, Y(p), col, 2, 10); cv.text(R - 200, Y(p) - 18, `${name} ${r(p)}`, col, 2); drawn.push(`${name.toLowerCase()} ${r(p)} (${name === 'ENTRY' ? 'white' : name === 'STOP' ? 'red' : 'green'} dashed line)`);
  }
  cv.clip = null; cv.rect(0, 0, W, 36, BLACK); cv.text(12, 10, ask.title, WHITE, 2);
  return { png: cv.png(), drawn, from: c[0].time, to: c[c.length - 1].time };
}
