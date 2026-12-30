// Thirteen of the models trading firms use, worked out from finished candles and finished trades only.
// Each is the published method, cut down to what candles can support, and each one says how it did on days it had not seen
// wherever that can be checked. Two well-known ones are left out on purpose: Kyle's lambda needs every trade in the market with
// its size and side, and Avellaneda-Stoikov is for a firm that quotes both a buying and a selling price.
// Tests: tests/models.test.ts makes data with a known answer and checks that the answer comes back.
import type { Candle } from './types';

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0), mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);
const variance = (a: number[]) => { const m = mean(a); return a.length > 1 ? sum(a.map((x) => (x - m) ** 2)) / (a.length - 1) : 0; };
const middle = (a: number[]) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
/** Seeded, so the same figures always give the same answer. */
export function seeded(seed = 20261230): () => number { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const gaussian = (rnd: () => number) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
/** Share of a bell curve below z (Abramowitz and Stegun 26.2.17, good to 7 places). */
export function bell(z: number): number { const t = 1 / (1 + 0.2316419 * Math.abs(z)), p = 0.3989422804014327 * Math.exp((-z * z) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return z >= 0 ? 1 - p : p; }
/** Daily changes in per cent, as logs so they add up. */
export const changes = (d: Candle[]): number[] => d.slice(1).map((c, i) => 100 * Math.log(c.close / d[i].close));

// ---------------- 1. Hawkes: does one big candle bring more? ----------------
export interface Burst { /** chance of at least one big candle in the next four, now and usually, per cent */ now: number; usual: number; /** extra big candles each one brings */ brings: number; /** the last two days of the reading */ line: number[]; /** it beat a plain average on the newest 30% of candles, which it was not fitted on */ better: boolean; n: number }
/** The likelihood of a run of yes/no events under a rate that jumps after each one and fades. The average rate is held at what was seen. */
function hawkesFit(e: number[]): { rate: number; branch: number; fade: number } {
  const rate = mean(e); let best = { rate, branch: 0, fade: 0.5 }, top = -Infinity;
  for (let branch = 0; branch < 0.96; branch += 0.05) for (const fade of [0.3, 0.5, 0.65, 0.75, 0.85, 0.9, 0.95, 0.97]) { const l = hawkesScore(e, { rate, branch, fade }); if (l > top) { top = l; best = { rate, branch: +branch.toFixed(2), fade }; } }
  return best;
}
const hawkesRates = (e: number[], f: { rate: number; branch: number; fade: number }): number[] => { let s = f.rate / (1 - f.fade); const mu = f.rate * (1 - f.branch), a = f.branch * (1 - f.fade), out: number[] = []; for (const x of e) { out.push(mu + a * s); s = f.fade * s + x; } out.push(mu + a * s); return out; };
const hawkesScore = (e: number[], f: { rate: number; branch: number; fade: number }) => { const l = hawkesRates(e, f); let s = 0; e.forEach((x, i) => { s += x ? Math.log(1 - Math.exp(-l[i]) + 1e-12) : -l[i]; }); return s; };
export function burstOf(events: number[]): Burst | null {
  const n = events.length; if (n < 500 || sum(events) < 40) return null;
  const f = hawkesFit(events), l = hawkesRates(events, f), cut = Math.floor(n * 0.7), early = hawkesFit(events.slice(0, cut)), late = events.slice(cut);
  const ahead = (from: number) => { let gap = from - f.rate, total = 0; const keep = f.fade + f.branch * (1 - f.fade); for (let k = 0; k < 4; k++) { total += f.rate + gap; gap *= keep; } return 100 * (1 - Math.exp(-total)); };
  const whole = hawkesRates(events, early).slice(cut, n), flat = sum(late.map((x) => (x ? Math.log(1 - Math.exp(-early.rate)) : -early.rate))), mine = sum(late.map((x, i) => (x ? Math.log(1 - Math.exp(-whole[i]) + 1e-12) : -whole[i])));
  return { now: Math.round(ahead(l[n])), usual: Math.round(ahead(f.rate)), brings: f.branch, line: l.slice(-192).map((x) => +(100 * (1 - Math.exp(-4 * x))).toFixed(1)), better: mine > flat + 2, n };
}
/** A candle is big when it is more than one and a half times the middle candle for that clock time, so a busy open does not count as a burst. */
export function bigCandles(c: Candle[], step = 900): number[] {
  const slot = (t: number) => Math.floor((t % 86400) / step), by = new Map<number, number[]>(); for (const x of c) (by.get(slot(x.time)) ?? by.set(slot(x.time), []).get(slot(x.time))!).push(x.high - x.low);
  const usual = new Map([...by].map(([k, v]) => [k, middle(v)])); return c.map((x) => ((x.high - x.low) > 1.5 * usual.get(slot(x.time))! ? 1 : 0));
}

// ---------------- 2. Hayashi-Yoshida: which of two markets moves first? ----------------
export interface Lead { other: string; /** minutes this market is ahead (minus: behind), 0 when no lead can be seen */ minutes: number; corr: number; n: number }
/** Correlation of two markets whose prices arrive at different times: every pair of moves that overlap in time counts, after b is shifted. */
export function overlapCorr(a: [number, number][], b: [number, number][], shift = 0): number {
  const step = (x: [number, number][]) => x.slice(1).map((p, i) => ({ from: x[i][0], to: p[0], r: Math.log(p[1] / x[i][1]) })), A = step(a), B = step(b).map((x) => ({ ...x, from: x.from - shift, to: x.to - shift }));
  let s = 0, j0 = 0; for (const p of A) { while (j0 < B.length && B[j0].to <= p.from) j0++; for (let j = j0; j < B.length && B[j].from < p.to; j++) s += p.r * B[j].r; }
  const size = Math.sqrt(sum(A.map((x) => x.r ** 2)) * sum(B.map((x) => x.r ** 2))); return size > 0 ? s / size : 0;
}
export function leadOf(other: string, a: Candle[], b: Candle[], step = 60): Lead | null {
  const lo = Math.max(a[0]?.time ?? 0, b[0]?.time ?? 0), hi = Math.min(a[a.length - 1]?.time ?? 0, b[b.length - 1]?.time ?? 0), cut = (c: Candle[]) => c.filter((x) => x.time >= lo && x.time <= hi).map((x): [number, number] => [x.time, x.close]), A = cut(a), B = cut(b), n = Math.min(A.length, B.length); if (n < 300) return null;
  const at = Array.from({ length: 21 }, (_, i) => ({ k: i - 10, c: overlapCorr(A, B, (i - 10) * step) })), zero = at[10], best = at.reduce((x, y) => (Math.abs(y.c) > Math.abs(x.c) ? y : x));
  const clear = best.k !== 0 && Math.abs(best.c) > 4 / Math.sqrt(n) && Math.abs(best.c) - Math.abs(zero.c) > 3 / Math.sqrt(n); // a shift must win by more than luck does
  return { other, minutes: clear ? best.k : 0, corr: +(clear ? best.c : zero.c).toFixed(2), n };
}

// ---------------- 4. VPIN: how one-sided has trading been? ----------------
export interface OneSided { /** 0 = even, 100 = all one way */ value: number; /** more one-sided than on this share of the past */ rank: number; side: 'buying' | 'selling' | 'even'; line: number[]; n: number }
/** Volume clock, with buying and selling split by how far price moved (Easley, Lopez de Prado and O'Hara, 2012). The volume here is the broker's count of price updates. */
export function oneSided(c: Candle[], perDay = 24, window = 24): OneSided | null {
  if (c.length < 1000) return null; const move = c.slice(1).map((x, i) => x.close - c[i].close), size = Math.sqrt(variance(move)), vol = c.slice(1).map((x) => x.volume), days = (c[c.length - 1].time - c[0].time) / 86400 * (5 / 7), bucket = sum(vol) / Math.max(1, days * perDay); if (!(size > 0) || !(bucket > 0)) return null;
  const tilt: number[] = []; let have = 0, buy = 0;
  vol.forEach((v, i) => { const share = bell(move[i] / size); while (v > 0) { const take = Math.min(v, bucket - have); buy += take * share; have += take; v -= take; if (have >= bucket * (1 - 1e-9)) { tilt.push((2 * buy - have) / have); have = 0; buy = 0; } } });
  if (tilt.length < window * 5) return null; const at = (i: number) => mean(tilt.slice(i - window, i).map(Math.abs)), all = Array.from({ length: tilt.length - window + 1 }, (_, i) => at(i + window)), last = all[all.length - 1], net = mean(tilt.slice(-window));
  return { value: Math.round(100 * last), rank: Math.round((100 * all.filter((x) => x < last).length) / all.length), side: net > 0.05 ? 'buying' : net < -0.05 ? 'selling' : 'even', line: all.slice(-150).map((x) => +(100 * x).toFixed(1)), n: all.length };
}

// ---------------- 6. Heston's idea: wild spells fade back to normal ----------------
export interface Calm { /** size of a usual daily change now, normally, and expected in 5 and 20 days, per cent */ now: number; normal: number; in5: number; in20: number; /** days until half the difference is gone */ half: number; line: number[]; a: number; b: number; n: number }
/** `cap`: a shock counts as no more than this many times the size expected that day, so one jump cannot make the days after it look wild. */
const sigmas = (r: number[], v: { a: number; b: number; base: number }, cap = Infinity): number[] => { let s = v.base; const out: number[] = []; for (const x of r) { out.push(s); s = v.base * (1 - v.a - v.b) + v.a * Math.min(x * x, cap * s) + v.b * s; } out.push(s); return out; };
/** The best fit of a size that jumps after big days and drifts back to its average (GARCH(1,1), whose limit is a model of Heston's kind). */
export function wildFit(r: number[], cap = Infinity): { a: number; b: number; base: number } {
  const all = mean(r.map((x) => x * x)), base = cap === Infinity ? all : mean(r.map((x) => Math.min(x * x, cap * all))); let best = { a: 0.05, b: 0.9, base }, top = -Infinity;
  for (let a = 0.01; a <= 0.25; a += 0.02) for (const keep of [0.5, 0.7, 0.8, 0.85, 0.9, 0.92, 0.94, 0.95, 0.96, 0.97, 0.98, 0.985, 0.99, 0.995]) { if (keep <= a) continue; const s = sigmas(r, { a, b: keep - a, base }, cap); let l = 0; r.forEach((x, i) => { l -= Math.log(s[i]) + Math.min(x * x, cap * s[i]) / s[i]; }); if (l > top) { top = l; best = { a: +a.toFixed(2), b: +(keep - a).toFixed(4), base }; } }
  return best;
}
export function calmOf(r: number[]): Calm | null {
  if (r.length < 300) return null; const v = wildFit(r), s = sigmas(r, v), next = s[s.length - 1], keep = v.a + v.b, at = (k: number) => Math.sqrt(v.base + (next - v.base) * keep ** k);
  return { now: at(0), normal: Math.sqrt(v.base), in5: at(5), in20: at(20), half: Math.round(Math.log(0.5) / Math.log(keep)), line: s.slice(-250).map((x) => +Math.sqrt(x).toFixed(3)), a: v.a, b: v.b, n: r.length };
}

// ---------------- 5. Yes or no: will it finish above a price? ----------------
export interface Finish { /** expected size of the change over 1, 5 and 20 days, per cent */ size: Record<1 | 5 | 20, number>; /** on days it had not seen: what it said and what happened */ said: number; happened: number; n: number }
/** The fair price of a share that pays 1 if price finishes above `level` (the N(d2) of an option, with no drift). */
export const chanceAbove = (price: number, level: number, size: number): number => { const s = size / 100; return s > 0 ? bell((Math.log(price / level) - (s * s) / 2) / s) : price > level ? 1 : 0; };
export function finishOf(r: number[]): Finish | null {
  if (r.length < 400) return null; const v = wildFit(r), s = sigmas(r, v), next = s[s.length - 1], keep = v.a + v.b, over = (k: number) => Math.sqrt(sum(Array.from({ length: k }, (_, i) => v.base + (next - v.base) * keep ** i)));
  const cut = Math.floor(r.length * 0.6), early = wildFit(r.slice(0, cut)), past = sigmas(r, early); let hit = 0, n = 0, said = 0; // half a usual day up, and half a day down, asked on every later day
  for (let i = cut; i < r.length; i++) { const size = Math.sqrt(past[i]); said += chanceAbove(100, 100 * Math.exp((0.5 * size) / 100), size) + (1 - chanceAbove(100, 100 * Math.exp((-0.5 * size) / 100), size)); hit += (r[i] > 0.5 * size ? 1 : 0) + (r[i] < -0.5 * size ? 1 : 0); n += 2; }
  return { size: { 1: over(1), 5: over(5), 20: over(20) }, said: Math.round((100 * said) / n), happened: Math.round((100 * hit) / n), n: r.length - cut };
}

// ---------------- 7. Merton: ordinary days plus sudden jumps ----------------
export interface Jumps { /** jump days a year, and how big one usually is at today's size, per cent */ perYear: number; size: number; /** the worst day in 100 from today: with jumps, and if days followed a bell curve */ worst: number; plain: number; /** how many days fell past the bell curve's one-in-100, and how many it promised */ past: number; promised: number; n: number }
/** Calm and wild spells are taken out first (each day is divided by the size expected that morning), so a jump is a real surprise and not just a busy month. */
export function jumpsOf(r: number[]): Jumps | null {
  if (r.length < 400) return null; const s = sigmas(r, wildFit(r, 9), 9), z = r.map((x, i) => x / Math.sqrt(s[i])), half = middle(z), today = Math.sqrt(s[s.length - 1]), pdf = (x: number, m: number, v: number) => Math.exp((-((x - m) ** 2)) / (2 * v)) / Math.sqrt(2 * Math.PI * v);
  let w = 0.04, m = mean(z), v = (1.4826 * middle(z.map((x) => Math.abs(x - half)))) ** 2, mj = m, vj = 9 * v;
  for (let k = 0; k < 300; k++) { const g = z.map((x) => { const j = w * pdf(x, mj, vj), o = (1 - w) * pdf(x, m, v); return j / (j + o + 1e-300); }), G = sum(g), O = z.length - G; if (G < 1) break; w = G / z.length; m = sum(z.map((x, i) => (1 - g[i]) * x)) / O; v = sum(z.map((x, i) => (1 - g[i]) * (x - m) ** 2)) / O; mj = sum(z.map((x, i) => g[i] * x)) / G; vj = Math.max(1.5 * v, sum(z.map((x, i) => g[i] * (x - mj) ** 2)) / G); }
  // days that were more likely a jump than not: days that can be pointed at, not shares of ordinary ones, and at least three times the size expected that morning
  const seen = z.filter((x) => Math.abs(x) >= 3 && w * pdf(x, mj, vj) > (1 - w) * pdf(x, m, v));
  const below = (x: number) => (1 - w) * bell((x - m) / Math.sqrt(v)) + w * bell((x - mj) / Math.sqrt(vj)); let lo = -40, hi = 0; for (let k = 0; k < 60; k++) { const c = (lo + hi) / 2; if (below(c) < 0.01) lo = c; else hi = c; }
  return { perYear: +((252 * seen.length) / z.length).toFixed(1), size: middle(seen.map(Math.abs)) * today, worst: -hi * today, plain: 2.3263 * today, past: z.filter((x) => x < -2.3263).length, promised: Math.round(z.length / 100), n: z.length };
}

// ---------------- 8. Gaussian process: a forecast that says how unsure it is ----------------
export interface Forecast { /** change over the next 5 days, per cent: the middle, and the band 8 in 10 should land in */ mid: number; band: number; /** the trend is bigger than its own doubt */ sure: boolean; /** past forecasts that landed in their band, and how many there were */ inside: number; tests: number; path: { mid: number; lo: number; hi: number }[] }
/** Lower triangle L with L L' = K. */
function root(K: number[][]): number[][] { const n = K.length, L = K.map((r) => r.map(() => 0)); for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = K[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j]; } return L; }
const fwd = (L: number[][], b: number[]) => { const x = [...b]; for (let i = 0; i < x.length; i++) { for (let k = 0; k < i; k++) x[i] -= L[i][k] * x[k]; x[i] /= L[i][i]; } return x; };
/** Daily changes are a slow drift (a smooth curve of unknown shape) plus noise. How slow, and how much of it is drift, is whatever explains the days best. */
export function drift(r: number[], days = 5): { mid: number; sd: number; own: number }[] {
  const n = r.length, v = variance(r) || 1e-9; let best: { L: number[][]; a: number[]; len: number; share: number } | null = null, top = -Infinity;
  for (const share of [0, 0.03, 0.1, 0.25]) for (const len of share ? [5, 12, 30] : [10]) { const L = root(r.map((_, i) => r.map((_, j) => v * (share * Math.exp(-((i - j) ** 2) / (2 * len * len)) + (i === j ? 1 - share : 0))))), a = fwd(L, r), l = -0.5 * sum(a.map((x) => x * x)) - sum(L.map((row, i) => Math.log(row[i]))); if (l > top) { top = l; best = { L, a, len, share }; } }
  const { L, a, len, share } = best!, k = (d: number) => v * share * Math.exp(-(d ** 2) / (2 * len * len)), solved: number[][] = [], out: { mid: number; sd: number; own: number }[] = []; let mid = 0;
  for (let h = 0; h < days; h++) { const w = fwd(L, r.map((_, i) => k(n + h - i))); solved.push(w); mid += sum(w.map((x, i) => x * a[i])); let own = 0; for (let p = 0; p <= h; p++) for (let q = 0; q <= h; q++) own += k(p - q) - sum(solved[p].map((x, i) => x * solved[q][i])); own = Math.max(0, own); out.push({ mid, own: Math.sqrt(own), sd: Math.sqrt(own + v * (1 - share) * (h + 1)) }); }
  return out;
}
export function forecastOf(r: number[], look = 80): Forecast | null {
  if (r.length < look + 200) return null; const f = drift(r.slice(-look)), end = f[4]; let inside = 0, tests = 0;
  for (let e = r.length - 5; e >= look && tests < 60; e -= 5, tests++) { const p = drift(r.slice(e - look, e))[4], got = sum(r.slice(e, e + 5)); if (Math.abs(got - p.mid) <= 1.2816 * p.sd) inside++; }
  return { mid: end.mid, band: 1.2816 * end.sd, sure: end.own > 0 && Math.abs(end.mid) > 1.2816 * end.own, inside, tests, path: f.map((x) => ({ mid: x.mid, lo: x.mid - 1.2816 * x.sd, hi: x.mid + 1.2816 * x.sd })) };
}

// ---------------- 9. Marchenko-Pastur: how many real themes are there? ----------------
export interface Themes { markets: number; days: number; /** separate things really moving them */ real: number; /** share of all movement the biggest one explains */ biggest: number; /** the largest strengths, and the line above which one is not luck */ top: number[]; line: number }
/** All the strengths (eigenvalues) of a table of correlations, biggest first. Jacobi's method. */
export function strengths(M: number[][]): number[] {
  const A = M.map((r) => [...r]), n = A.length;
  for (let sweep = 0; sweep < 40; sweep++) { let off = 0; for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) off += A[i][j] ** 2; if (off < 1e-9) break;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(A[p][q]) < 1e-12) continue; const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c; for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; } for (let k = 0; k < n; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; } } }
  return A.map((r, i) => r[i]).sort((a, b) => b - a);
}
/** `sets`: each market's daily changes on the same days. */
export function themesOf(sets: number[][]): Themes | null {
  const days = sets[0]?.length ?? 0, use = sets.filter((s) => variance(s) > 0), n = use.length; if (n < 8 || days < 2 * n || days < 60) return null;
  const z = use.map((s) => { const m = mean(s), d = Math.sqrt(sum(s.map((x) => (x - m) ** 2)) / s.length); return s.map((x) => (x - m) / d); }), C = z.map((a, i) => z.map((b, j) => (i === j ? 1 : sum(a.map((x, k) => x * b[k])) / days))), e = strengths(C), line = (1 + Math.sqrt(n / days)) ** 2;
  return { markets: n, days, real: e.filter((x) => x > line).length, biggest: Math.round((100 * e[0]) / n), top: e.slice(0, 12).map((x) => +x.toFixed(2)), line: +line.toFixed(2) };
}

// ---------------- 10. Minimum spanning tree: the map of what moves with what ----------------
export interface Tree { names: string[]; /** [from, to, correlation] */ links: [number, number, number][]; hub: number; average: number }
export function treeOf(names: string[], corr: (number | null)[][]): Tree | null {
  const n = names.length; if (n < 3) return null; const far = (i: number, j: number) => Math.sqrt(2 * (1 - (corr[i][j] ?? 0))), inside = new Set([0]), links: [number, number, number][] = [];
  while (inside.size < n) { let best: [number, number] | null = null; for (const i of inside) for (let j = 0; j < n; j++) if (!inside.has(j) && (!best || far(i, j) < far(...best))) best = [i, j]; inside.add(best![1]); links.push([...best!, corr[best![0]][best![1]] ?? 0]); }
  const count = names.map((_, i) => links.filter((l) => l[0] === i || l[1] === i).length), pairs: number[] = []; for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (corr[i][j] !== null) pairs.push(corr[i][j]!);
  return { names, links, hub: count.indexOf(Math.max(...count)), average: +mean(pairs).toFixed(2) };
}

// ---------------- 12. Kelly: how much is too much? ----------------
/** The share of the account that grows it fastest, from the chance of winning and how many times the risk a win pays. Never below zero. */
export const kelly = (win: number, pays: number): number => (pays > 0 ? Math.max(0, win - (1 - win) / pays) : 0);
/** Growth per trade at a given share risked, per cent. */
export const growthAt = (win: number, pays: number, f: number): number => (f >= 1 ? -100 : 100 * (Math.exp(win * Math.log(1 + f * pays) + (1 - win) * Math.log(1 - f)) - 1));

// ---------------- 13. Thompson: which group deserves more? ----------------
export interface Arm { name: string; won: number; n: number; /** how often it comes out on top when each is drawn from what its record allows, per cent */ share: number }
/** Gamma draws (Marsaglia and Tsang), whole and half shapes above 1. */
const gammaDraw = (k: number, rnd: () => number): number => { const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d); for (;;) { const x = gaussian(rnd), v = (1 + c * x) ** 3; if (v > 0 && Math.log(1 - rnd()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v; } };
export function armsOf(groups: { name: string; won: number; n: number }[], draws = 4000): Arm[] {
  const use = groups.filter((g) => g.n > 0), rnd = seeded(), top = use.map(() => 0); if (use.length < 2) return [];
  for (let k = 0; k < draws; k++) { let best = 0, at = -1; use.forEach((g, i) => { const a = gammaDraw(1 + g.won, rnd), b = gammaDraw(1 + g.n - g.won, rnd), p = a / (a + b); if (p > at) { at = p; best = i; } }); top[best]++; }
  return use.map((g, i) => ({ ...g, share: Math.round((100 * top[i]) / draws) })).sort((a, b) => b.share - a.share);
}

// ---------------- 14. CVaR: the average of the worst days ----------------
/** The average of the worst 5% of results, as a loss above zero. */
export function badAverage(list: number[], share = 0.05): number | null { const k = Math.floor(list.length * share); return k < 5 ? null : Math.max(0, -mean([...list].sort((a, b) => a - b).slice(0, k))); }

// ---------------- 15. Wald: real or luck, as early as the results allow ----------------
export interface Proof { verdict: 'real' | 'none' | 'unsure'; /** the running score after each day, and the two lines it has to reach */ line: number[]; limit: number; days: number; trades: number }
/** Is the true average result nothing, or at least a fifth of what is risked? Trades finished on one day count once, because they win and lose together. */
export function proofOf(trades: { r: number; at: number }[], aim = 0.2, wrong = 0.05): Proof | null {
  const by = new Map<number, number[]>(); for (const t of trades) { const d = Math.floor(t.at / 86400); (by.get(d) ?? by.set(d, []).get(d)!).push(t.r); }
  const x = [...by].sort((a, b) => a[0] - b[0]).map(([, v]) => mean(v)); if (x.length < 10 || trades.length < 30) return null;
  const v = Math.max(variance(x), 0.01), limit = Math.log((1 - wrong) / wrong), line: number[] = []; let s = 0, verdict: Proof['verdict'] = 'unsure';
  for (const y of x) { s += (aim * y - (aim * aim) / 2) / v; line.push(+s.toFixed(2)); if (line.length >= 10 && Math.abs(s) >= limit) { verdict = s > 0 ? 'real' : 'none'; break; } }
  return { verdict, line, limit: +limit.toFixed(2), days: x.length, trades: trades.length };
}

export interface MarketModels { symbol: string; price?: number; at: number; note?: string; burst?: Burst | null; oneSided?: OneSided | null; calm?: Calm | null; finish?: Finish | null; jumps?: Jumps | null; forecast?: Forecast | null; worst?: number | null; days?: number }
export interface WideModels { leads: Lead[]; themes: Themes | null; tree: Tree | null }
export interface TradeModels { mine: Proof | null; paper: Proof | null; mineN: number; paperN: number; arms: Arm[]; /** different days the paper trades finished on: under ten, no group is called best */ armDays: number; /** from the paper record: share won, and what a win paid for each 1 lost */ record?: { win: number; pays: number; n: number; whose: 'mine' | 'paper' }; /** average of the worst 5% of past days on today's open trades, per cent of the balance */ bad?: number | null }
