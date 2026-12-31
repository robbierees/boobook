import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DRAW_TOOLS, ICONS, START_PINS, TOOL, readLevels, toolWord } from '../shared/drawtools';
import { lineValueAt, linesAt, touched, TOUCHABLE } from '../shared/lines';
import { anchoredVwap, between, regression, shapeOf, thin, type ShapeView } from '../shared/shapes';
import { profile } from '../shared/indicators/plugins/volume-profile';
import { hitTest, segments } from '../web/src/draw';
import type { Candle, Drawing, DrawingType } from '../shared/types';

// Screen positions here were read off TradingView's own chart on 31/12/2026: the same clicks, the same tool, the same place.
const V: ShapeView = { x: (t) => t, y: (p) => 1000 - p, w: 1180, h: 750, digits: 2, bars: (a, b) => b - a };
const at = (type: DrawingType, pts: number[][], more: Partial<Drawing> = {}): Drawing => ({ id: 'd', owner: 'user', symbol: 'X', type, createdTf: 'D', points: pts.map(([x, y]) => ({ time: x, price: 1000 - y })), ...more });
const shape = (type: DrawingType, pts: number[][], more: Partial<Drawing> = {}) => shapeOf(at(type, pts, more), V)!;
/** Where the lines of a shape cross a given x, top to bottom. */
const ys = (s: ReturnType<typeof shape>, x: number) => s.paths.filter((p) => !p.bare).map((p) => (p.close ? [...p.pts, p.pts[0]] : p.pts)).flatMap((q) => q.slice(1).flatMap((b, i) => { const a = q[i]; return (a.x - x) * (b.x - x) <= 0 && a.x !== b.x ? [a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)] : []; })).sort((a, b) => a - b);
const near = (got: number[], want: number[], slack = 3) => { for (const w of want) expect(got.some((g) => Math.abs(g - w) <= slack), `${w} in ${got.map((g) => g.toFixed(0))}`).toBe(true); };

describe('against TradingView, same clicks', () => {
  it('Schiff pitchfork: five prongs at the right edge', () => near(ys(shape('schiff', [[118, 500], [219, 300], [301, 460]]), 1179), [167, 211, 254, 297, 340], 5));
  it('inside pitchfork: five prongs at the right edge', () => near(ys(shape('inpitch', [[518, 500], [619, 300], [700, 460]]), 1179), [556, 587, 617, 648, 679], 6));
  it('disjoint channel mirrors its first side', () => near(ys(shape('disjoint', [[850, 500], [1000, 450], [1000, 620]]), 851), [500, 570], 1));
  it('fib circles: half the distance each way', () => { const s = shape('fibcircle', [[248, 300], [329, 360]]); near(ys(s, 288.5), [330 - 30, 330 + 30, 330 + 30 * 1.618, 330 + 30 * 4.618], 1); const wide = Math.max(...s.paths.flatMap((p) => p.pts.map((q) => q.x))); expect(Math.abs(wide - 478)).toBeLessThan(3); });
  it('fib arcs: the whole distance, on the side of the second point', () => { const s = shape('fibarc', [[851, 300], [900, 360]]); near(ys(s, 851), [377, 425, 503, 580, 628, 657], 4); expect(Math.min(...s.paths.flatMap((p) => p.pts.map((q) => q.y)))).toBeCloseTo(300, 6); });
  it('fib spiral: 1.618 times further each quarter turn, clockwise', () => { const s = shape('fibspiral', [[249, 350], [291, 350]]), r = s.paths[0].pts.map((q) => q.x); expect(r.some((x) => Math.abs(x - 131) < 4)).toBe(true); near(ys(s, 249), [170, 419], 4); near(ys(s, 540), [350], 14); });
  it('fib wedge arcs stop at the length of the first side', () => { const s = shape('fibwedge', [[98, 700], [301, 640], [280, 760]]); expect(Math.max(...s.paths.flatMap((p) => p.pts.map((q) => q.x)))).toBeCloseTo(98 + Math.hypot(203, 60), 0); near(ys(s, 295), [642, 762], 4); });
  it('fib fan: rays at the right edge', () => near(ys(shape('fibfan', [[600, 300], [701, 400]]), 1228), [300, 455, 537, 610, 683, 764], 5));
  it('fib channel: 0 on the first line, 1 through the third point', () => near(ys(shape('fibchan', [[152, 700], [349, 650], [152, 600]]), 153), [700, 676, 662, 650, 638, 622, 600, 538, 438, 338, 277], 2));
  it('trend-based fib time', () => { const x = shape('fibtimeext', [[152, 200], [248, 150], [301, 180]]).paths.filter((p) => p.pts.length === 2 && p.pts[0].x === p.pts[1].x).map((p) => p.pts[0].x); for (const w of [301, 338, 360, 397, 434, 456, 493, 530, 552, 590]) expect(x.some((q) => Math.abs(q - w) < 2.5), String(w)).toBe(true); });
  it('sine: low, next high, and the same again', () => near([...ys(shape('sine', [[152, 250], [248, 150]]), 440)], [150], 1));
  it('time cycles: half as high as they are wide', () => { const s = shape('cycles', [[152, 730], [229, 730]]); expect(Math.min(...s.paths.flatMap((p) => p.pts.map((q) => q.y)))).toBeCloseTo(691.5, 0); });
  it('sector reaches the second point all the way round', () => expect(Math.max(...shape('sector', [[899, 200], [1000, 120], [1060, 240]]).paths[0].pts.map((q) => q.x))).toBeCloseTo(1028, 0));
  it('head and shoulders: the neckline is cut off at the first and last legs', () => { const l = shape('hs', [[830, 700], [870, 600], [908, 660], [951, 520], [990, 650], [1028, 590], [1080, 720]]).paths.find((p) => p.dash)!.pts; expect(l[0].x).toBeCloseTo(843, -0.5); expect(l[1].x).toBeCloseTo(1050, -1); });
  const box = (s: ReturnType<typeof shape>, i = 0) => { const q = s.paths[i].pts; return [Math.min(...q.map((p) => p.x)), Math.min(...q.map((p) => p.y)), Math.max(...q.map((p) => p.x)), Math.max(...q.map((p) => p.y))]; };
  const close = (got: number[], want: number[], slack = 2.5) => got.forEach((g, i) => expect(Math.abs(g - want[i]), `${got.map(Math.round)} and ${want}`).toBeLessThanOrEqual(slack));
  it('ellipse: two ends and a width, at an angle', () => close(box(shape('ellipse', [[691, 440], [860, 400], [768, 360]])), [690, 358, 861, 481]));
  it('arc: one bend, as high as the third click', () => { const s = shape('arc', [[691, 240], [860, 200], [749, 130]]); close(box(s), [691, 127, 860, 240]); near(ys(s, 800), [140], 3); });
  it('turned box: corners', () => close(box(shape('rotrect', [[412, 150], [561, 210], [489, 130]])), [394, 105, 579, 253]));
  it('Gann square is as high as it is wide', () => { close(box(shape('gannsq', [[701, 720], [899, 680]])), [701, 522, 899, 719]); close(box(shape('gannsq', [[990, 580], [1028, 720]])), [990, 579, 1028, 618]); });
  it('fixed Gann square: the clicks are one fifth', () => { close(box(shape('gannfix', [[118, 719], [142, 699]])), [118, 563, 273, 719], 3); close(box(shape('gannfix', [[412, 609], [441, 619]])), [412, 609, 566, 763], 3); close(box(shape('gannfix', [[412, 719], [552, 579]])), [412, -271, 1402, 719], 6); });
  it('triangle pattern: closing in meets ahead, opening out meets behind', () => { close(box(shape('tripat', [[971, 569], [1000, 699], [1038, 599], [1082, 669]])), [971, 569, 1147, 711], 5); close(box(shape('tripat', [[681.7, 109.2], [720.2, 239.8], [758.7, 99.8], [797.3, 259.4]])), [361, 95, 797, 259], 5); });
  it('pitchfork, pitchfan and Gann fan at the right edge', () => { near(ys(shape('pitchfan', [[99, 719], [200, 619], [238, 699]]), 1227), [560, 159, 374], 6); near(ys(shape('gannfan', [[682, 269], [740, 229]]), 1227), [81, 143, 175, 222], 5); near(ys(shape('mschiff', [[682, 699], [759, 609], [797, 689]]), 1227), [567, 588, 609, 630, 651], 5); });
  it('ABCD and XABCD ratios', () => { const t = (s: ReturnType<typeof shape>) => s.tags.map((q) => q.text); expect(t(shape('abcd', [[380, 240], [440, 130], [490, 200], [560, 100]]))).toEqual(expect.arrayContaining(['0.636', '1.429'])); expect(t(shape('xabcd', [[90, 260], [140, 130], [180, 210], [240, 110], [290, 240]]))).toEqual(expect.arrayContaining(['0.615', '1.250', '1.300', '0.846'])); });
  it('cypher and three drives ratios', () => { const t = (s: ReturnType<typeof shape>) => s.tags.map((q) => q.text); expect(t(shape('cypher', [[498, 700], [560, 560], [618, 630], [700, 500], [758, 660]]))).toEqual(expect.arrayContaining(['0.500', '1.429', '1.231', '0.800'])); expect(t(shape('drives', [[830, 280], [870, 200], [908, 240], [951, 150], [990, 200], [1028, 100], [1080, 220]]))).toEqual(expect.arrayContaining(['2.250', '2.000'])); });
});

const xrp: Candle[] = (JSON.parse(gunzipSync(readFileSync('tests/chart-types-xrp.json.gz')).toString()) as number[][]).map(([d, high, low, close]) => ({ time: d * 86400, open: close, high, low, close, volume: 1 })), day = (s: string) => Date.parse(`${s}T00:00:00Z`) / 1000;
describe('tools worked out from candles', () => {
  it('regression trend: TradingView shows R 0.5757763839571304 for these days', () => { const g = regression(between(xrp, day('2026-08-25'), day('2026-10-05')).map((k) => k.close))!; expect(g.r).toBeCloseTo(0.5757763839571304, 12); expect(2 * g.dev).toBeCloseTo(0.1235, 3); expect(g.start).toBeCloseTo(1.35735, 4); });
  it('anchored VWAP, by hand', () => { const k = (time: number, p: number, volume: number): Candle => ({ time, open: p, high: p + 1, low: p - 1, close: p, volume }); expect(anchoredVwap([k(1, 10, 1), k(2, 20, 3), k(3, 40, 0)]).map((x) => x.value)).toEqual([10, 17.5, 17.5]); });
  it('the forecast says whether price got there in time', () => { const c = xrp.slice(-100), v = { ...V, y: (p: number) => 500 - p * 100, candles: c }, say = (price: number, to: number) => shapeOf({ type: 'forecast', points: [{ time: c[0].time, price: c[0].close }, { time: to, price }] }, v)!.tags[0].text; expect(say(0.7, c[90].time)).toBe('Got there in time'); expect(say(99, c[50].time)).toBe('Did not get there in time'); expect(say(99, c[99].time + 86400 * 9)).toBe('Still to come'); });
  it('the profile covers only the marked candles', () => { const s = shapeOf({ type: 'rangevp', points: [{ time: xrp[10].time, price: 1 }, { time: xrp[60].time, price: 1 }] }, { ...V, candles: xrp })!, f = profile(xrp.slice(10, 61), 24)!; expect(s.tags[0].text).toBe(`Busiest ${f.pocPrice.toFixed(2)}`); });
});

describe('every tool', () => {
  const pts = (n: number) => Array.from({ length: n > 0 ? n : 4 }, (_, i) => [200 + i * 90, 300 + (i % 2 ? -80 : 60) + i * 7]), own = new Set(START_PINS), v = { ...V, candles: Array.from({ length: 1000 }, (_, i) => ({ time: i, open: 600, high: 660 + (i % 9), low: 560, close: 640, volume: 3 })) };
  it('is named properly inside a sentence', () => expect([toolWord('trend'), toolWord('xabcd'), toolWord('gannbox'), toolWord('avwap'), toolWord('ell5')]).toEqual(['trend line', 'XABCD', 'Gann box', 'anchored VWAP', 'impulse 1 2 3 4 5']));
  it('has its own name, a tip and the right number of steps', () => { expect(new Set(DRAW_TOOLS.map((t) => t.name)).size).toBe(DRAW_TOOLS.length); for (const t of DRAW_TOOLS) { expect(t.tip.length, t.id).toBeGreaterThan(5); if (t.steps) expect(t.steps.length, t.id).toBe(t.n); } expect(ICONS.length).toBe(new Set(ICONS).size); });
  it('draws something real, can be picked up, and has no broken numbers', () => {
    for (const t of DRAW_TOOLS) {
      const d = at(t.id, pts(t.n), { text: 'Hello | there; two | three' }); if (t.id === 'long' || t.id === 'short') continue;
      const s = shapeOf(d, v); if (own.has(t.id)) { expect(s, t.id).toBeNull(); if (t.id !== 'text') expect(segments(d, v).length, t.id).toBeGreaterThan(0); continue; }
      expect(s, t.id).not.toBeNull(); expect(s!.paths.length + s!.tags.length, t.id).toBeGreaterThan(0);
      for (const p of s!.paths) for (const q of p.pts) expect(Number.isFinite(q.x) && Number.isFinite(q.y), t.id).toBe(true);
      for (const g of s!.tags) expect(/NaN|Infinity|undefined/.test(g.text), `${t.id}: ${g.text}`).toBe(false);
      const edge = s!.paths.find((p) => !p.ghost && !p.bare && p.pts.some((q) => q.x > 0 && q.x < V.w)), q = edge?.pts.find((z) => z.x > 0 && z.x < V.w); if (q) expect(hitTest([d], v, q.x, q.y)?.id, t.id).toBe('d');
    }
  });
  it('level numbers never sit on top of each other', () => { const s = shape('gannbox', [[300, 300], [360, 340]]); expect(s.tags.length).toBeGreaterThan(1); s.tags.forEach((a, i) => s.tags.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) > 15 || Math.abs(a.y - b.y) > 10).toBe(true))); expect(shape('gannbox', [[300, 100], [900, 700]]).tags.length).toBeGreaterThanOrEqual(2 * TOOL.gannbox.levels!.length - 1); });
  it('copes with every click in one spot, backwards, and with points missing', () => {
    for (const t of DRAW_TOOLS) { if (own.has(t.id)) continue; const n = Math.max(2, t.n);
      for (const p of [Array(n).fill([300, 300]), pts(n).reverse()]) { const s = shapeOf(at(t.id, p, { text: 'x' }), v); for (const q of s?.paths.flatMap((k) => k.pts) ?? []) expect(Number.isFinite(q.x + q.y), t.id).toBe(true); for (const g of s?.tags ?? []) expect(/NaN|Infinity/.test(g.text), `${t.id} ${g.text}`).toBe(false); }
      if (t.n > 1) expect(shapeOf(at(t.id, pts(t.n - 1 || 1)), v), t.id).toBeNull(); expect(() => shapeOf(at(t.id, pts(t.n)), V), t.id).not.toThrow(); }
  });
  it('an empty middle can be clicked through; a filled one picks the shape up', () => { expect(hitTest([at('circle', [[400, 400], [460, 400]])], V, 400, 385)?.id).toBe('d'); expect(hitTest([at('fibcircle', [[300, 300], [900, 700]], { levels: [1] })], V, 380, 330)).toBeNull(); });
});

describe('alerts, levels and freehand', () => {
  const p = (type: DrawingType) => ({ ...at(type, []), points: [{ time: 100, price: 10 }, { time: 200, price: 20 }] });
  it('each touchable line gives a price only where it is drawn', () => {
    for (const t of TOUCHABLE) if (!t.startsWith('fib')) expect(lineValueAt(p(t), 150), t).toBe(['hline', 'hray', 'cross'].includes(t) ? 10 : 15);
    for (const t of ['trend', 'info', 'angle', 'arrow'] as const) expect(lineValueAt(p(t), 250), t).toBeNull();
    expect(lineValueAt(p('extended'), 0)).toBe(0); expect(lineValueAt(p('extended'), 250)).toBe(25); expect(lineValueAt(p('ray'), 250)).toBe(25); expect(lineValueAt(p('hray'), 50)).toBeNull(); expect(lineValueAt(p('rect'), 150)).toBeNull();
  });
  it('fib levels sit at their price on the per-cent scale', () => { const log = { ...V, y: (q: number) => 1000 - Math.log(q) * 100 }, s = segments({ ...at('fib', []), points: [{ time: 1, price: 100 }, { time: 9, price: 200 }] }, log); expect(s[3].y1).toBeCloseTo(log.y(150), 9); });
  it('reads levels the way people type them', () => { expect(readLevels('0, 61.8%, 1.618')).toEqual([0, 0.618, 1.618]); expect(readLevels('1 0 1')).toEqual([0, 1]); expect(readLevels('abc')).toBeNull(); expect(readLevels('')).toBeNull(); });
  it('thins a freehand line without losing its corner', () => { const line = [...Array.from({ length: 50 }, (_, i) => ({ x: i, y: 0 })), ...Array.from({ length: 50 }, (_, i) => ({ x: 49, y: i + 1 }))]; expect(thin(line)).toEqual([0, 49, 99]); });
  it('every tool is on the list for the magnet or free of it', () => expect(TOOL.brush.free && TOOL.avwap.free && !TOOL.arrow.free).toBe(true));
});

describe('channels and fibs', () => {
  const mk = (type: DrawingType, pts: number[][], o: Partial<Drawing> = {}) => ({ id: 'x', owner: 'user', symbol: '', createdTf: 'D', type, points: pts.map(([time, price]) => ({ time, price })), ...o }) as Drawing;
  const V = { x: (t: number) => t, y: (p: number) => 1000 - p, w: 1000, h: 800, digits: 2 } as any;
  it('the prices TradingView prints for a retracement and an extension', () => {
    const got = linesAt(mk('fib', [[0, 1.68368], [10, 1.44444]]), 20).map((l) => l.price);
    [1.44444, 1.5009, 1.53583, 1.56406, 1.59229, 1.63248, 1.68368].forEach((w, i) => expect(Math.abs(got[i] - w)).toBeLessThan(0.00002));
    const x = linesAt(mk('fibext', [[0, 0.64], [10, 0.72606], [20, 0.69172]], { run: true }), 30).map((l) => l.price);
    [[4, 0.74491], [6, 0.77778], [7, 0.83097], [8, 0.91704], [9, 1.00311], [10, 1.0563]].forEach(([i, w]) => expect(Math.abs(x[i] - w)).toBeLessThan(0.00006));
  });
  it('a channel is watched on both sides, on either scale, and drawn where it is watched', () => {
    const d = mk('channel', [[0, 100], [100, 200], [50, 100]]); expect(linesAt(d, 200).map((l) => l.price)).toEqual([300, 250]);
    const s = segments(d, V); expect(s).toHaveLength(2); for (const [i, l] of linesAt(d, 1050).entries()) expect(1000 - s[i].y2).toBeCloseTo(l.price);
    const g = linesAt(mk('channel', [[0, 100], [100, 400], [0, 50]]), 200, { log: true }).map((l) => l.price); expect(g[0]).toBeCloseTo(1600); expect(g[1]).toBeCloseTo(800);
  });
  it('carry on right: on for channels and retracements, off for the other two, and either can be changed', () => {
    const p = [[100, 100], [200, 200], [250, 100]];
    for (const t of ['channel', 'fib', 'fibext', 'fibchan'] as const) for (const run of [undefined, true, false]) {
      const d = mk(t, t === 'fib' ? p.slice(0, 2) : p, { run }), on = run ?? (t === 'channel' || t === 'fib'), far = OLD.has(t) ? Math.max(...segments(d, V).map((s) => s.x2)) : Math.max(...shapeOf(d, V)!.paths.filter((q) => !q.dash).flatMap((q) => q.pts.map((z) => z.x)));
      expect(far >= 990, `${t} ${run}`).toBe(on); expect(linesAt(d, 900).length > 0, `${t} ${run} alert`).toBe(on);
    }
  });
  it('the first line in the way is the one that counts', () => {
    const L = [{ price: 10 }, { price: 12 }, { price: 15 }]; expect(touched(L, 9, 13)?.price).toBe(10); expect(touched(L, 16, 11)?.price).toBe(15); expect(touched(L, 10.5, 11.5)).toBeUndefined(); expect(touched(L, 11, 12)?.price).toBe(12);
  });
});
const OLD = new Set<DrawingType>(['channel', 'fib']);
