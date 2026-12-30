// "What has price done next, from moments like this one?" Plain arithmetic on CLOSED candles, no AI.
//
// How it works: describe the current moment with five numbers (short and medium momentum, where price sits in
// its recent range, distance from the 20 EMA, RSI), find the past moments on this same chart that looked most
// alike, and report what price did over the following candles. The same question is asked of EVERY past moment
// as a yardstick, so it is plain whether "moments like now" were any different from normal.
//
// No future candles: a past moment at candle i is only used if its whole outcome (i+1 .. i+horizon) had already
// closed inside the data given. Nothing later than the last candle given is ever read.
// This is a description of the past. It is not a forecast and not advice.
import type { Candle, Tf } from '../types';
import { atr as atrCalc, ema, rsi } from '../indicators/math';

export interface OutlookHorizon {
  bars: number;
  higherPct: number; // % of similar moments that closed higher after `bars` candles
  median: number; p25: number; p75: number; // move in price units, scaled to today's ATR
  bestTypical: number; worstTypical: number; // median of the furthest run up / down on the way (price units)
  baselineHigherPct: number; baselineMedian: number; // the same, for every past moment
  lean: 'up' | 'down' | 'none'; // only set when the difference from the baseline is bigger than chance would easily give
}
export interface Outlook {
  tf: Tf; lastTime: number; lastClose: number; atr: number;
  sample: number; // how many similar past moments were used
  searched: number; // how many past moments were compared
  horizons: OutlookHorizon[];
  cone: { step: number; p25: number; p50: number; p75: number }[]; // typical path, as PRICES, one entry per candle ahead
  state: string[]; // plain-words description of "now"
  note: string;
}

const q = (sorted: number[], p: number) => { if (!sorted.length) return NaN; const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
const sortNum = (a: number[]) => [...a].sort((x, y) => x - y);

export function outlook(c: Candle[], tf: Tf, horizons = [5, 10, 20], k = 40): Outlook | null {
  const n = c.length, H = Math.max(...horizons), warm = 30;
  if (n < warm + H + 120) return null;
  const closes = c.map((x) => x.close);
  const A = atrCalc(c, 14), E = ema(closes, 20), R = rsi(closes, 14);
  const feat = (i: number): number[] | null => {
    const a = A[i]; if (!Number.isFinite(a) || a <= 0 || !Number.isFinite(E[i]) || !Number.isFinite(R[i])) return null;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - 19; j <= i; j++) { hi = Math.max(hi, c[j].high); lo = Math.min(lo, c[j].low); }
    return [(closes[i] - closes[i - 3]) / a, (closes[i] - closes[i - 10]) / a, hi > lo ? (closes[i] - lo) / (hi - lo) : 0.5, (closes[i] - E[i]) / a, R[i] / 100];
  };
  const last = n - 1, now = feat(last);
  if (!now) return null;
  // every past moment whose outcome is fully known
  const idx: number[] = [], F: number[][] = [];
  for (let i = warm; i <= last - H; i++) { const f = feat(i); if (f) { idx.push(i); F.push(f); } }
  if (idx.length < 100) return null;
  // put the five numbers on one scale (using past moments only)
  const D = now.length, mean = Array(D).fill(0), sd = Array(D).fill(0);
  for (const f of F) for (let d = 0; d < D; d++) mean[d] += f[d] / F.length;
  for (const f of F) for (let d = 0; d < D; d++) sd[d] += (f[d] - mean[d]) ** 2 / F.length;
  for (let d = 0; d < D; d++) sd[d] = Math.sqrt(sd[d]) || 1;
  const dist = F.map((f) => { let s = 0; for (let d = 0; d < D; d++) s += ((f[d] - now[d]) / sd[d]) ** 2; return s; });
  // nearest first, skipping moments that sit within 5 candles of one already chosen (they are the same episode)
  const order = idx.map((_, j) => j).sort((a, b) => dist[a] - dist[b]);
  const picked: number[] = [];
  for (const j of order) { if (picked.length >= k) break; if (picked.every((p) => Math.abs(idx[p] - idx[j]) > 5)) picked.push(j); }
  const scale = A[last];
  const move = (i: number, h: number) => (closes[i + h] - closes[i]) / A[i]; // in ATRs of that day, so different years compare fairly
  const out: OutlookHorizon[] = horizons.map((h) => {
    const m = sortNum(picked.map((j) => move(idx[j], h))), base = sortNum(idx.map((i) => move(i, h)));
    const up = picked.map((j) => { let b = 0; for (let s = 1; s <= h; s++) b = Math.max(b, (c[idx[j] + s].high - closes[idx[j]]) / A[idx[j]]); return b; });
    const dn = picked.map((j) => { let b = 0; for (let s = 1; s <= h; s++) b = Math.min(b, (c[idx[j] + s].low - closes[idx[j]]) / A[idx[j]]); return b; });
    const p = m.filter((x) => x > 0).length / m.length, pb = base.filter((x) => x > 0).length / base.length;
    // moments whose look-ahead overlaps are not separate cases: only the ones at least h candles apart count towards how sure this is
    let apart = 0, lastAt = -Infinity; for (const i of picked.map((j) => idx[j]).sort((a, b) => a - b)) if (i - lastAt >= h) { apart++; lastAt = i; }
    const se = Math.sqrt((pb * (1 - pb)) / Math.max(1, apart));
    return {
      bars: h, higherPct: Math.round(p * 100), median: q(m, 0.5) * scale, p25: q(m, 0.25) * scale, p75: q(m, 0.75) * scale,
      bestTypical: q(sortNum(up), 0.5) * scale, worstTypical: q(sortNum(dn), 0.5) * scale,
      baselineHigherPct: Math.round(pb * 100), baselineMedian: q(base, 0.5) * scale,
      lean: apart >= 20 && Math.abs(p - pb) > 2 * se ? (p > pb ? 'up' : 'down') : 'none',
    };
  });
  const raw = Array.from({ length: H }, (_, s) => { const m = sortNum(picked.map((j) => move(idx[j], s + 1))); return [q(m, 0.25), q(m, 0.5), q(m, 0.75)]; });
  // lightly smoothed (average of each step and its neighbours) so the shape reads as a cone, not a saw
  const sm = (s: number, d: number) => { let t = 0, w = 0; for (let j = Math.max(0, s - 1); j <= Math.min(H - 1, s + 1); j++) { t += raw[j][d]; w++; } return closes[last] + (t / w) * scale; };
  const cone = raw.map((_, s) => ({ step: s + 1, p25: sm(s, 0), p50: sm(s, 1), p75: sm(s, 2) }));
  const state = [
    now[1] > 1 ? 'Price has risen over the last 10 candles' : now[1] < -1 ? 'Price has fallen over the last 10 candles' : 'Little net movement over the last 10 candles',
    now[2] > 0.8 ? 'Near the top of its 20-candle range' : now[2] < 0.2 ? 'Near the bottom of its 20-candle range' : 'In the middle of its 20-candle range',
    now[3] > 0.5 ? 'Above the 20 EMA' : now[3] < -0.5 ? 'Below the 20 EMA' : 'Close to the 20 EMA',
    `RSI ${Math.round(now[4] * 100)}`,
  ];
  return {
    tf, lastTime: c[last].time, lastClose: closes[last], atr: scale, sample: picked.length, searched: idx.length, horizons: out, cone, state,
    note: 'What happened after similar past moments on this chart. A description of the past, not a forecast: the same set-up has gone both ways before.',
  };
}
