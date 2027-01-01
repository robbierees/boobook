// Measuring engine. Plain arithmetic on CLOSED candles only - no AI, and nothing here ever looks
// at a candle later than the last one it is given.
import type { Candle, Tf } from '../types';
import { TF_SECONDS } from '../timeframes';
import { atr as atrCalc } from '../indicators/math';
import { findFvgs, findOrderBlocks } from './smc';

export interface Swing {
  id: string;
  kind: 'high' | 'low';
  index: number;
  time: number; // when the swing happened
  price: number;
  confirmedIndex: number;
  confirmedAt: number; // when it could first be known (close of the confirming candle)
}

export interface Anchor { id: string; time: number; price: number }

export type MeasureType =
  | 'swing' | 'zone' | 'trendline' | 'channel' | 'range' | 'breakout' | 'retest'
  | 'fvg' | 'order-block'
  | 'double-top' | 'double-bottom' | 'triangle' | 'wedge' | 'flag' | 'head-shoulders' | 'inverse-head-shoulders';

export interface Measure {
  id: string;
  type: MeasureType;
  subtype?: string;
  tf: Tf;
  direction: 'up' | 'down' | 'neutral';
  anchors: Anchor[];
  touches: number;
  score: number; // 0-100
  reasons: string[];
  invalidation: number; // a close beyond this price cancels the idea
  level: number; // reference price (where the structure sits now)
  confirmedAt: number; // latest confirmation time of anything used
  /** Trend lines: how many candles the line has held for, from its first anchor to now. */
  span?: number;
  top?: number;
  bottom?: number;
}

export interface EngineCfg {
  swingStrength: number;
  atrPeriod: number;
  zoneTolAtr: number;
  lineTolAtr: number;
  /** Trend lines: fewest swing points that must sit on a line. */
  lineMinTouches: number;
  /** Trend lines: how close a swing point must be to count as on the line, in average candle ranges. */
  lineTouchR: number;
  /** Trend lines: how far a candle may poke through before the line is thrown out, in average candle ranges. */
  lineBreakR: number;
  /** Trend lines: how many of the latest swing points are tried as anchors. */
  lineSwings: number;
  /** Trend lines: a line that has held at least this many candles may have two touches instead of three. */
  lineLongSpan: number;
  minTouches: number;
}

export const DEFAULT_ENGINE: EngineCfg = { swingStrength: 3, atrPeriod: 14, zoneTolAtr: 0.5, lineTolAtr: 0.25, minTouches: 2, lineMinTouches: 3, lineTouchR: 0.1, lineBreakR: 0.08, lineSwings: 40, lineLongSpan: 30 };

export interface Analysis { tf: Tf; atr: number; lastClose: number; lastTime: number; swings: Swing[]; measures: Measure[] }

/**
 * Swing highs/lows: a candle whose high (low) is beyond the `n` candles on each side.
 * A swing at index i is only CONFIRMED when candle i+n has closed, and that is recorded.
 */
export function findSwings(c: Candle[], tf: Tf, n: number): Swing[] {
  const out: Swing[] = [];
  const s = TF_SECONDS[tf];
  for (let i = n; i + n < c.length; i++) {
    let hi = true, lo = true;
    for (let k = 1; k <= n && (hi || lo); k++) {
      if (!(c[i].high > c[i - k].high) || !(c[i].high >= c[i + k].high)) hi = false;
      if (!(c[i].low < c[i - k].low) || !(c[i].low <= c[i + k].low)) lo = false;
    }
    const conf = { confirmedIndex: i + n, confirmedAt: c[i + n].time + s };
    if (hi) out.push({ id: `${tf}:swing:H:${c[i].time}`, kind: 'high', index: i, time: c[i].time, price: c[i].high, ...conf });
    if (lo) out.push({ id: `${tf}:swing:L:${c[i].time}`, kind: 'low', index: i, time: c[i].time, price: c[i].low, ...conf });
  }
  return out;
}

const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
const anchorOf = (s: Swing): Anchor => ({ id: s.id, time: s.time, price: s.price });
const r2 = (v: number) => Math.round(v * 100) / 100;

interface Zone { top: number; bottom: number; mid: number; members: Swing[] }

function clusterZones(swings: Swing[], tol: number, minTouches: number): Zone[] {
  const sorted = [...swings].sort((a, b) => a.price - b.price);
  const zones: Zone[] = [];
  let cur: Swing[] = [];
  const flush = () => {
    if (cur.length >= minTouches) {
      const prices = cur.map((s) => s.price);
      const top = Math.max(...prices), bottom = Math.min(...prices);
      zones.push({ top, bottom, mid: (top + bottom) / 2, members: [...cur].sort((a, b) => a.index - b.index) });
    }
    cur = [];
  };
  for (const s of sorted) {
    if (cur.length && s.price - cur[0].price > tol * 2) flush();
    cur.push(s);
  }
  flush();
  return zones;
}

export function analyse(all: Candle[], tf: Tf, given: Partial<EngineCfg> = DEFAULT_ENGINE, window = 300): Analysis {
  const cfg: EngineCfg = { ...DEFAULT_ENGINE, ...given }; // saved settings from before the trend line options existed still work
  const c = all.length > window ? all.slice(all.length - window) : all;
  const s = TF_SECONDS[tf];
  const measures: Measure[] = [];
  if (c.length < cfg.atrPeriod + cfg.swingStrength * 2 + 5) {
    return { tf, atr: NaN, lastClose: c.length ? c[c.length - 1].close : NaN, lastTime: c.length ? c[c.length - 1].time : 0, swings: [], measures };
  }
  const atrs = atrCalc(c, cfg.atrPeriod);
  const A = atrs[atrs.length - 1];
  const last = c.length - 1;
  const lastClose = c[last].close;
  const nowClose = c[last].time + s;
  const swings = findSwings(c, tf, cfg.swingStrength);
  const highs = swings.filter((x) => x.kind === 'high');
  const lows = swings.filter((x) => x.kind === 'low');
  const zTol = cfg.zoneTolAtr * A, lTol = cfg.lineTolAtr * A, pad = 0.25 * A;
  const confOf = (...sw: Swing[]) => Math.max(...sw.map((x) => x.confirmedAt));

  // --- swings (most recent ones are offered as raw anchor points)
  for (const sw of swings.slice(-12)) {
    measures.push({
      id: sw.id, type: 'swing', subtype: sw.kind, tf, direction: sw.kind === 'low' ? 'up' : 'down',
      anchors: [anchorOf(sw)], touches: 1, score: 30,
      reasons: [`Swing ${sw.kind} with ${cfg.swingStrength} lower/higher candles each side`],
      invalidation: sw.kind === 'low' ? sw.price - pad : sw.price + pad, level: sw.price, confirmedAt: sw.confirmedAt,
    });
  }

  // --- support / resistance zones
  const zones = clusterZones(swings, zTol, cfg.minTouches);
  const zoneMeasures: { z: Zone; m: Measure }[] = [];
  for (const z of zones) {
    const touches = z.members.length;
    const lastTouch = z.members[z.members.length - 1];
    const mixed = z.members.some((m) => m.kind === 'high') && z.members.some((m) => m.kind === 'low');
    const age = last - lastTouch.index;
    const support = z.mid <= lastClose;
    const tight = (z.top - z.bottom) <= zTol;
    const reasons = [`${touches} swing touches within ${r2(z.top - z.bottom)} points (limit ${r2(zTol * 2)} = ${cfg.zoneTolAtr} ATR each way)`];
    if (mixed) reasons.push('Acted as both support and resistance');
    if (age <= 20) reasons.push('Touched within the last 20 candles'); else if (age <= 60) reasons.push('Touched within the last 60 candles'); else reasons.push(`Last touched ${age} candles ago`);
    if (tight) reasons.push('Touches are tightly grouped');
    const m: Measure = {
      id: `${tf}:zone:${z.members[0].time}:${Math.round(z.mid * 100)}`, type: 'zone', subtype: support ? 'support' : 'resistance', tf,
      direction: support ? 'up' : 'down',
      anchors: z.members.slice(-6).map(anchorOf), touches,
      score: clamp(15 + 11 * Math.min(touches, 5) + (mixed ? 10 : 0) + (age <= 20 ? 12 : age <= 60 ? 6 : 0) + (tight ? 8 : 0)),
      reasons, invalidation: support ? z.bottom - pad : z.top + pad, level: z.mid,
      confirmedAt: confOf(...z.members), top: z.top, bottom: z.bottom,
    };
    zoneMeasures.push({ z, m });
  }
  // keep the best few zones: strongest first, and never more than 4 on each side of price
  zoneMeasures.sort((a, b) => b.m.score - a.m.score || Math.abs(a.z.mid - lastClose) - Math.abs(b.z.mid - lastClose));
  {
    let sup = 0, res = 0;
    const kept = zoneMeasures.filter((x) => (x.m.subtype === 'support' ? ++sup <= 4 : ++res <= 4));
    zoneMeasures.length = 0; zoneMeasures.push(...kept);
    for (const k of kept) measures.push(k.m);
  }

  // --- trend lines (and channels built on them)
  // trend line distances, in average candle ranges (pytrendline's unit)
  const R = Math.max(c.slice(-Math.min(c.length, 300)).reduce((t, x) => t + (x.high - x.low), 0) / Math.min(c.length, 300), 1e-9);
  const breakTol = cfg.lineBreakR * R, touchTol = cfg.lineTouchR * R;
  const lineAt = (a: Swing, b: Swing, idx: number) => a.price + ((b.price - a.price) / (b.index - a.index)) * (idx - a.index);
  const buildLines = (pts: Swing[], side: 'support' | 'resistance') => {
    // The search below follows pytrendline (github.com/ednunezg/pytrendline, MIT licence, (c) 2020 Eduardo Nunez),
    // rewritten for this engine: try a line through every pair of swing points, throw it out if any candle breaks
    // through it, count the swing points that sit on it, demand at least three, score tight many-point lines highest,
    // and keep only the best of any near-identical lines. One change from pytrendline: the main line is the LONGEST
    // well-touched one (candles spanned x touches), because that is the line a trader calls "the" trend line; a short
    // tight line across the last few lows must not beat the line that has held for years. Distances are measured in average candle ranges (R).
    const cands: { a: Swing; b: Swing; touch: Swing[]; score: number; rank: number; reasons: string[] }[] = [];
    const use = pts.slice(-cfg.lineSwings);
    for (let i = 0; i < use.length; i++) for (let j = i + 1; j < use.length; j++) {
      const a = use[i], b = use[j];
      if (b.index - a.index < 5) continue;
      if (side === 'support' ? b.price <= a.price : b.price >= a.price) continue; // rising support / falling resistance only
      const now = lineAt(a, b, last);
      if (now <= 0 || Math.abs(now - lastClose) > 8 * R) continue; // a line that ends nowhere near price is no use. Counted in candles, not per cent: a coin that halves and a currency that barely moves are judged alike
      let broken = false;
      for (let k = a.index; k <= last && !broken; k++) {
        const v = lineAt(a, b, k);
        const body = side === 'support' ? Math.min(c[k].open, c[k].close) : Math.max(c[k].open, c[k].close), wick = side === 'support' ? c[k].low : c[k].high, past = (x: number) => (side === 'support' ? v - x : x - v);
        if (past(body) > breakTol || past(wick) > (k <= b.index ? breakTol : 0.5 * R)) broken = true; // between its two anchors nothing may cut through, wicks included. After that the close is what matters: a wick may poke through by half a candle, a body may not
      }
      if (broken) continue;
      const touch = pts.filter((p) => p.index >= a.index && Math.abs(p.price - lineAt(a, b, p.index)) <= touchTol);
      const span = last - a.index;
      // three touches make a line; two are enough only for a long line between two well-separated major swings
      if (touch.length < cfg.lineMinTouches && !(touch.length >= 2 && span >= cfg.lineLongSpan && b.index - a.index >= cfg.lineLongSpan / 2)) continue;
      const err = Math.max(touch.reduce((t, p) => t + Math.abs(p.price - lineAt(a, b, p.index)), 0) / touch.length, R * 0.005);
      const recent = last - touch[touch.length - 1].index <= 30;
      const reasons = [`${touch.length} swing ${side === 'support' ? 'lows' : 'highs'} sit on the line (within ${r2(touchTol)} points)`, `Spans ${span} candles with no candle cutting through it`];
      if (recent) reasons.push('Last touch within 30 candles');
      cands.push({ a, b, touch, reasons, rank: span * Math.min(touch.length, 5) + R / err / 1000, score: clamp(25 + 15 * Math.min(touch.length, 4) + (span >= 30 ? 10 : 0) + (recent ? 10 : 0)) });
    }
    cands.sort((x, y) => y.rank - x.rank);
    const slopeOf = (cd: { a: Swing; b: Swing }) => (cd.b.price - cd.a.price) / (cd.b.index - cd.a.index);
    const kept: typeof cands = [];
    for (const cd of cands) {
      if (kept.length >= 3) break;
      // near-identical lines (about the same slope and the same price now) are one line: keep the best
      if (kept.some((k) => Math.abs(slopeOf(k) - slopeOf(cd)) <= 0.05 * R && Math.abs(lineAt(k.a, k.b, last) - lineAt(cd.a, cd.b, last)) <= R)) continue;
      if (kept.some((k) => k.a.id === cd.a.id && k.touch[k.touch.length - 1].id === cd.touch[cd.touch.length - 1].id)) continue;
      kept.push(cd);
    }
    for (const k of kept) {
      const bEnd = k.touch[k.touch.length - 1].index > k.b.index ? k.touch[k.touch.length - 1] : k.b;
      const now = lineAt(k.a, k.b, last);
      const dir = side === 'support' ? 'up' : 'down';
      const inval = side === 'support' ? now - 2 * lTol : now + 2 * lTol;
      const id = `${tf}:trendline:${side}:${k.a.time}:${k.b.time}`;
      measures.push({
        id, type: 'trendline', subtype: side, tf, direction: dir, anchors: [anchorOf(k.a), anchorOf(k.b)],
        touches: k.touch.length, score: k.score, reasons: k.reasons, invalidation: inval, level: now, confirmedAt: confOf(...k.touch), span: last - k.a.index,
      });
      // channel: parallel line through the furthest opposite swing
      const opp = (side === 'support' ? highs : lows).filter((p) => p.index >= k.a.index);
      if (opp.length >= 2) {
        const dist = (p: Swing) => (side === 'support' ? p.price - lineAt(k.a, k.b, p.index) : lineAt(k.a, k.b, p.index) - p.price);
        const far = opp.reduce((m, p) => (dist(p) > dist(m) ? p : m), opp[0]);
        const off = dist(far);
        const oppTouch = opp.filter((p) => Math.abs(dist(p) - off) <= lTol * 1.5);
        if (off > A && oppTouch.length >= 2) {
          measures.push({
            id: `${tf}:channel:${side}:${k.a.time}:${k.b.time}`, type: 'channel', subtype: side === 'support' ? 'rising' : 'falling', tf, direction: dir,
            anchors: [anchorOf(k.a), anchorOf(k.b), anchorOf(far)], touches: k.touch.length + oppTouch.length,
            score: clamp(k.score + 5 * oppTouch.length),
            reasons: [...k.reasons, `${oppTouch.length} swings on the parallel line ${r2(off)} points away`],
            invalidation: inval, level: now, confirmedAt: confOf(...k.touch, ...oppTouch), top: side === 'support' ? now + off : now, bottom: side === 'support' ? now : now - off,
          });
        }
      }
      void bEnd;
    }
  };
  buildLines(lows, 'support');
  buildLines(highs, 'resistance');

  // --- range: a resistance zone above and a support zone below that have contained every recent close
  {
    const above = zoneMeasures.filter((x) => x.z.mid > lastClose).sort((x, y) => x.z.mid - y.z.mid)[0];
    const below = zoneMeasures.filter((x) => x.z.mid <= lastClose).sort((x, y) => y.z.mid - x.z.mid)[0];
    if (above && below) {
      const top = above.z.top, bottom = below.z.bottom, height = top - bottom;
      const first = Math.min(above.z.members[0].index, below.z.members[0].index);
      let inside = 0;
      for (let k = last; k >= first; k--) { if (c[k].close > top + pad || c[k].close < bottom - pad) break; inside++; }
      if (inside >= 20 && height <= 10 * A && height >= 1.5 * A) {
        const startIdx = last - inside + 1;
        const touches = above.z.members.filter((m) => m.index >= startIdx).length + below.z.members.filter((m) => m.index >= startIdx).length;
        if (touches >= 3) measures.push({
          id: `${tf}:range:${c[startIdx].time}`, type: 'range', tf, direction: 'neutral',
          anchors: [{ id: `${tf}:range-top:${c[startIdx].time}`, time: c[startIdx].time, price: top }, { id: `${tf}:range-bottom:${c[last].time}`, time: c[last].time, price: bottom }],
          touches, score: clamp(40 + 8 * Math.min(touches, 5) + (inside >= 40 ? 10 : 0)),
          reasons: [`${inside} candles closed between ${r2(bottom)} and ${r2(top)}`, `${touches} swing touches of the edges`, `Height ${r2(height / A)} ATR`],
          invalidation: bottom - pad, level: (top + bottom) / 2, confirmedAt: Math.max(above.m.confirmedAt, below.m.confirmedAt), top, bottom,
        });
      }
    }
  }

  // --- breakouts and retests of zones
  for (const { z } of zoneMeasures) {
    for (const dir of ['up', 'down'] as const) {
      // A break needs price to have been closing on the OTHER side first (a dip back to the level and a bounce is not a new break),
      // and the break candle to close past the last swing high (low) as well, so a pop inside a sideways mess is not one either.
      let j = -1, side = 0;
      const want = dir === 'up' ? 1 : -1;
      for (let k = 0; k <= last; k++) {
        const now = c[k].close > z.top + pad ? 1 : c[k].close < z.bottom - pad ? -1 : 0;
        if (!now) continue;
        if (now === want && side === -want && k >= last - 30) {
          let past: Swing | undefined;
          for (const w of dir === 'up' ? highs : lows) if (w.confirmedIndex < k && (!past || w.index > past.index)) past = w;
          // and there must be room: not straight into the next resistance (support) within one average candle
          const wall = zoneMeasures.some(({ z: o }) => o !== z && o.members.filter((m) => m.confirmedIndex < k && m.kind === (dir === 'up' ? 'high' : 'low')).length >= 2 && (dir === 'up' ? o.top > c[k].close && o.bottom < c[k].close + A : o.bottom < c[k].close && o.top > c[k].close - A));
          j = !wall && (!past || (dir === 'up' ? c[k].close > past.price : c[k].close < past.price)) ? k : -1;
        }
        side = now;
      }
      if (j < 0) continue;
      const before = z.members.filter((m) => m.confirmedIndex < j);
      // the level had to be known before the break, and to have turned price back from this side: resistance for a break up, support for a break down
      const turned = before.filter((m) => m.kind === (dir === 'up' ? 'high' : 'low')).length;
      if (before.length < cfg.minTouches || turned < 2) continue;
      let failed = false, retest = -1;
      for (let k = j + 1; k <= last; k++) {
        if (dir === 'up' ? c[k].close < z.bottom - pad : c[k].close > z.top + pad) { failed = true; break; }
        if (retest < 0 && (dir === 'up' ? c[k].low <= z.top + zTol && c[k].close >= z.bottom : c[k].high >= z.bottom - zTol && c[k].close <= z.top)) retest = k;
      }
      if (failed) continue;
      const edge = dir === 'up' ? z.top : z.bottom;
      const strength = Math.abs(c[j].close - edge) / A;
      const anchors: Anchor[] = [anchorOf(before[0]), { id: `${tf}:break:${c[j].time}`, time: c[j].time, price: c[j].close }];
      const reasons = [`Closed ${dir === 'up' ? 'above resistance' : 'below support'} that had turned price back ${turned} times`, `Break candle closed ${r2(strength)} ATR beyond the edge`];
      const base: Omit<Measure, 'id' | 'type' | 'score'> = {
        tf, direction: dir, anchors, touches: turned, reasons, level: edge,
        invalidation: dir === 'up' ? z.bottom - pad : z.top + pad, confirmedAt: Math.max(confOf(...before), c[j].time + s), top: z.top, bottom: z.bottom,
      };
      if (retest >= 0) {
        measures.push({
          ...base, id: `${tf}:retest:${dir}:${c[j].time}`, type: 'retest',
          anchors: [...anchors, { id: `${tf}:retest-bar:${c[retest].time}`, time: c[retest].time, price: dir === 'up' ? c[retest].low : c[retest].high }],
          reasons: [...reasons, `Price came back to the zone ${retest - j} candles later and held`],
          score: clamp(50 + 8 * Math.min(before.length, 4) + Math.min(strength, 2) * 5 + 8), confirmedAt: Math.max(base.confirmedAt, c[retest].time + s),
        });
      } else {
        measures.push({ ...base, id: `${tf}:breakout:${dir}:${c[j].time}`, type: 'breakout', score: clamp(40 + 8 * Math.min(before.length, 4) + Math.min(strength, 2) * 5) });
      }
    }
  }

  // These shapes turn a move round, so there must be a move to turn. How far price had come from, walking back from the first swing: the lowest low
  // before a top, the highest high before a bottom. NaN when something nearby already went beyond the pattern: then it is not the top or bottom.
  const cameFrom = (at: number, beyond: number, span: number, top: boolean) => {
    let far = top ? Infinity : -Infinity;
    for (let k = at - 1; k >= 0 && k >= at - span; k--) { if (top ? c[k].high > beyond + pad : c[k].low < beyond - pad) return NaN; far = top ? Math.min(far, c[k].low) : Math.max(far, c[k].high); }
    return far;
  };

  // --- double tops / bottoms
  const doubles = (pts: Swing[], opp: Swing[], top: boolean) => {
    for (let i = pts.length - 1; i >= 1 && i >= pts.length - 4; i--) {
      const p1 = pts[i - 1], p2 = pts[i];
      if (p2.index - p1.index < 5 || Math.abs(p1.price - p2.price) > zTol) continue;
      const mids = opp.filter((o) => o.index > p1.index && o.index < p2.index);
      if (!mids.length) continue;
      const mid = mids.reduce((m, o) => (top ? (o.price < m.price ? o : m) : (o.price > m.price ? o : m)), mids[0]);
      const depth = top ? Math.min(p1.price, p2.price) - mid.price : mid.price - Math.max(p1.price, p2.price);
      if (depth < 2 * A) continue;
      const from = cameFrom(p1.index, top ? Math.max(p1.price, p2.price) : Math.min(p1.price, p2.price), Math.max(30, 3 * (p2.index - p1.index)), top);
      if (!(top ? from <= mid.price - 0.5 * depth : from >= mid.price + 0.5 * depth)) continue; // no fall before the two lows (or rise before the two highs): a pause, not a double (USDX, 31/12/2026)
      let exceeded = false, confirmed = false;
      for (let k = p2.index + 1; k <= last; k++) {
        if (top ? c[k].close > Math.max(p1.price, p2.price) + pad : c[k].close < Math.min(p1.price, p2.price) - pad) exceeded = true;
        if (top ? c[k].close < mid.price : c[k].close > mid.price) confirmed = true;
      }
      if (exceeded) continue;
      const diff = Math.abs(p1.price - p2.price) / A;
      const reasons = [`Two swing ${top ? 'highs' : 'lows'} ${r2(diff)} ATR apart, ${p2.index - p1.index} candles between`, `${r2(depth / A)} ATR ${top ? 'dip' : 'bounce'} between them`, `Price had ${top ? 'risen' : 'fallen'} ${r2(Math.abs(p1.price - from) / A)} ATR into the first one`];
      if (confirmed) reasons.push(`A candle has closed ${top ? 'below' : 'above'} the middle swing (confirmed)`); else reasons.push('Not confirmed yet: no close beyond the middle swing');
      measures.push({
        id: `${tf}:${top ? 'double-top' : 'double-bottom'}:${p1.time}:${p2.time}`, type: top ? 'double-top' : 'double-bottom', tf, direction: top ? 'down' : 'up',
        anchors: [anchorOf(p1), anchorOf(mid), anchorOf(p2)], touches: 2,
        score: clamp(45 + (1 - Math.min(diff / cfg.zoneTolAtr, 1)) * 15 + Math.min(depth / A - 2, 3) * 5 + (confirmed ? 15 : 0)),
        reasons, invalidation: top ? Math.max(p1.price, p2.price) + pad : Math.min(p1.price, p2.price) - pad, level: mid.price, confirmedAt: confOf(p1, p2, mid),
      });
    }
  };
  doubles(highs, lows, true);
  doubles(lows, highs, false);

  // --- head and shoulders (and inverse)
  const hs = (pts: Swing[], opp: Swing[], top: boolean) => {
    for (let i = pts.length - 1; i >= 2 && i >= pts.length - 3; i--) {
      const L = pts[i - 2], H = pts[i - 1], R = pts[i];
      const sgn = top ? 1 : -1;
      if (sgn * (H.price - L.price) < 0.5 * A || sgn * (H.price - R.price) < 0.5 * A) continue;
      if (Math.abs(L.price - R.price) > 1.5 * A) continue;
      const n1s = opp.filter((o) => o.index > L.index && o.index < H.index), n2s = opp.filter((o) => o.index > H.index && o.index < R.index);
      if (!n1s.length || !n2s.length) continue;
      const pick = (arr: Swing[]) => arr.reduce((m, o) => (top ? (o.price < m.price ? o : m) : (o.price > m.price ? o : m)), arr[0]);
      const n1 = pick(n1s), n2 = pick(n2s);
      const neckAt = (k: number) => n1.price + ((n2.price - n1.price) / (n2.index - n1.index)) * (k - n1.index), tall = sgn * (H.price - neckAt(H.index));
      if (tall <= 0 || Math.abs(n1.price - n2.price) > 0.5 * tall) continue; // a neckline this steep is not one (EURAUD, 31/12/2026)
      const from = cameFrom(L.index, H.price, Math.max(30, R.index - L.index), top);
      if (!(sgn * (Math.min(sgn * n1.price, sgn * n2.price) * sgn - from) >= 0.5 * tall)) continue; // nothing to turn round: price had not come from beyond the neckline
      const neckNow = n1.price + ((n2.price - n1.price) / (n2.index - n1.index)) * (last - n1.index);
      let exceeded = false, confirmed = false;
      for (let k = R.index + 1; k <= last; k++) {
        if (sgn * (c[k].close - R.price) > pad) exceeded = true;
        const neck = n1.price + ((n2.price - n1.price) / (n2.index - n1.index)) * (k - n1.index);
        if (sgn * (neck - c[k].close) > 0) confirmed = true;
      }
      if (exceeded) continue;
      const sym = Math.abs(L.price - R.price) / A, tilt = Math.abs(n1.price - n2.price) / A;
      const reasons = [`Head ${r2(Math.abs(H.price - Math.max(L.price, R.price)) / A)} ATR beyond the shoulders`, `Shoulders ${r2(sym)} ATR apart`, `Neckline tilt ${r2(tilt)} ATR`];
      reasons.push(confirmed ? 'A candle has closed through the neckline (confirmed)' : 'Not confirmed yet: no close through the neckline');
      measures.push({
        id: `${tf}:${top ? 'hs' : 'ihs'}:${L.time}:${R.time}`, type: top ? 'head-shoulders' : 'inverse-head-shoulders', tf, direction: top ? 'down' : 'up',
        anchors: [anchorOf(L), anchorOf(n1), anchorOf(H), anchorOf(n2), anchorOf(R)], touches: 3,
        score: clamp(45 + (1 - Math.min(sym / 1.5, 1)) * 15 + (1 - Math.min(tilt / 2, 1)) * 10 + (confirmed ? 15 : 0)),
        reasons, invalidation: R.price + sgn * pad, level: neckNow, confirmedAt: confOf(L, H, R, n1, n2),
      });
    }
  };
  hs(highs, lows, true);
  hs(lows, highs, false);

  // --- triangles and wedges: a line through recent swing highs and one through recent swing lows
  {
    const rh = highs.filter((x) => last - x.index <= 80).slice(-3), rl = lows.filter((x) => last - x.index <= 80).slice(-3);
    if (rh.length >= 2 && rl.length >= 2) {
      const h1 = rh[0], h2 = rh[rh.length - 1], l1 = rl[0], l2 = rl[rl.length - 1];
      const okMid = (arr: Swing[]) => arr.length < 3 || Math.abs(arr[1].price - lineAt(arr[0], arr[2], arr[1].index)) <= lTol * 2;
      const start = Math.max(Math.min(h1.index, l1.index), 0);
      const gapStart = lineAt(h1, h2, start) - lineAt(l1, l2, start), gapEnd = lineAt(h1, h2, last) - lineAt(l1, l2, last);
      const spanBars = last - start;
      const mvH = lineAt(h1, h2, last) - lineAt(h1, h2, start), mvL = lineAt(l1, l2, last) - lineAt(l1, l2, start);
      const flat = 0.75 * A;
      let inside = true;
      for (let k = Math.max(h1.index, l1.index); k <= last; k++) if (c[k].close > lineAt(h1, h2, k) + lTol || c[k].close < lineAt(l1, l2, k) - lTol) inside = false;
      // one shape, not two lines that happen to cross: both sides start together, both were touched lately, five touches at least, and price went to and fro between them
      const turns = [...rh, ...rl].sort((x, y) => x.index - y.index), swaps = turns.filter((x, i) => i > 0 && rh.includes(x) !== rh.includes(turns[i - 1])).length;
      const whole = turns.length >= 5 && swaps >= 3 && Math.abs(h1.index - l1.index) <= 0.35 * spanBars && last - Math.min(h2.index, l2.index) <= 0.5 * spanBars
        && !c.slice(Math.max(h1.index, l1.index) + 1).some((x) => Math.abs(x.close - x.open) > 0.45 * gapStart); // nor one giant candle jumping from side to side
      // nor a mostly empty shape: price may not stay away from either line (further than a fifth of the width) for over 55% of it
      const empty = (top: boolean) => { let run = 0, most = 0; for (let k = (top ? h1 : l1).index; k <= last; k++) { const u = lineAt(h1, h2, k), l = lineAt(l1, l2, k); run = (top ? u - c[k].high : c[k].low - l) < 0.2 * (u - l) ? 0 : run + 1; most = Math.max(most, run); } return most > 0.55 * spanBars; };
      if (whole && !empty(true) && !empty(false) && okMid(rh) && okMid(rl) && spanBars >= 15 && gapStart > 0 && gapEnd > 0 && gapEnd < 0.7 * gapStart && inside) {
        let type: MeasureType = 'triangle', subtype = '', direction: Measure['direction'] = 'neutral';
        if (mvH < -flat && mvL > flat) subtype = 'symmetrical';
        else if (Math.abs(mvH) <= flat && mvL > flat) { subtype = 'ascending'; direction = 'up'; }
        else if (mvH < -flat && Math.abs(mvL) <= flat) { subtype = 'descending'; direction = 'down'; }
        else if (mvH > flat && mvL > flat) { type = 'wedge'; subtype = 'rising'; direction = 'down'; }
        else if (mvH < -flat && mvL < -flat) { type = 'wedge'; subtype = 'falling'; direction = 'up'; }
        if (subtype) {
          const touches = rh.length + rl.length;
          const upNow = lineAt(h1, h2, last), loNow = lineAt(l1, l2, last);
          measures.push({
            id: `${tf}:${type}:${h1.time}:${l1.time}`, type, subtype, tf, direction,
            anchors: [anchorOf(h1), anchorOf(h2), anchorOf(l1), anchorOf(l2)], touches,
            score: clamp(35 + 8 * touches + (1 - gapEnd / gapStart) * 20),
            reasons: [`${rh.length} swing highs and ${rl.length} swing lows on converging lines`, `Width narrowed from ${r2(gapStart / A)} to ${r2(gapEnd / A)} ATR over ${spanBars} candles`, 'Every close is inside the lines'],
            invalidation: direction === 'down' ? upNow + pad : loNow - pad, level: direction === 'down' ? loNow : upNow, confirmedAt: confOf(...rh, ...rl), top: upNow, bottom: loNow,
          });
        }
      }
    }
  }

  // --- flags: a sharp move (pole) followed by a shallow pause
  {
    const flag = (bull: boolean) => {
      const from = bull ? lows : highs, to = bull ? highs : lows;
      for (let i = to.length - 1; i >= 0 && last - to[i].index <= 40; i--) {
        const tip = to[i];
        const base = [...from].reverse().find((f) => f.index < tip.index);
        if (!base || tip.index - base.index > 12) continue;
        const pole = bull ? tip.price - base.price : base.price - tip.price;
        const rest = last - tip.index, before = atrs[base.index], run = c.slice(base.index, tip.index + 1), size = (v: Candle[]) => v.reduce((t, x) => t + x.high - x.low, 0) / v.length;
        if (pole < 4 * Math.max(A, Number.isFinite(before) ? before : 0) || rest < 5 || rest > 25) continue;
        // a pole is a straight, sharp move made by bodies, not one long wick or a slow climb; a flag is quieter than its pole
        const body = Math.abs(c[tip.index].close - c[base.index].open), path = run.reduce((t, x, i) => t + Math.abs(x.close - (i ? run[i - 1].close : x.open)), 0);
        if (body < 0.6 * pole || body < 0.65 * path || size(c.slice(tip.index + 1, last + 1)) > 0.75 * size(run)) continue;
        // the tip is the furthest point of the pole and of the pause after it, and a long pole is still moving in its second half, not drifting
        const beyond = Math.max(...c.slice(base.index, last + 1).map((x) => (bull ? x.high - tip.price : tip.price - x.low))), half = c[base.index + Math.floor((tip.index - base.index) / 2)];
        if (beyond > 0.05 * pole || (tip.index - base.index >= 8 && Math.abs(c[tip.index].close - half.close) < 0.2 * pole)) continue;
        let ext = bull ? Infinity : -Infinity, extIdx = tip.index, broke = false;
        for (let k = tip.index + 1; k <= last; k++) {
          if (bull ? c[k].low < ext : c[k].high > ext) { ext = bull ? c[k].low : c[k].high; extIdx = k; }
          if (bull ? c[k].close > tip.price + pad : c[k].close < tip.price - pad) broke = true;
        }
        const retr = (bull ? tip.price - ext : ext - tip.price) / pole;
        if (broke || retr > 0.4 || retr < 0.1) continue;
        measures.push({
          id: `${tf}:flag:${bull ? 'bull' : 'bear'}:${base.time}:${tip.time}`, type: 'flag', subtype: bull ? 'bull' : 'bear', tf, direction: bull ? 'up' : 'down',
          anchors: [anchorOf(base), anchorOf(tip), { id: `${tf}:flag-ext:${c[extIdx].time}`, time: c[extIdx].time, price: ext }], touches: 2,
          score: clamp(40 + Math.min(pole / A - 4, 4) * 5 + (0.4 - retr) * 50),
          reasons: [`Pole of ${r2(pole / A)} ATR in ${tip.index - base.index} candles`, `Pause of ${last - tip.index} candles gave back ${Math.round(retr * 100)}% of it`],
          invalidation: bull ? ext - pad : ext + pad, level: tip.price, confirmedAt: Math.max(confOf(base, tip), c[extIdx].time + s),
        });
        break;
      }
    };
    flag(true);
    flag(false);
  }

  // --- fair value gaps and order blocks (most recent few of each; see ./smc)
  for (const z of [...findFvgs(c, atrs, swings).filter((x) => !x.inverted).slice(-5), ...findOrderBlocks(c, atrs, swings).filter((x) => !x.inverted).slice(-5)]) {
    const fvg = z.kind === 'fvg', up = z.direction === 'up';
    const mid = (z.top + z.bottom) / 2;
    const behind = up ? lastClose < z.bottom : lastClose > z.top; // price is already on the wrong side of it
    const reasons = fvg
      ? [`${up ? 'Bullish' : 'Bearish'} fair value gap of ${r2(z.sizeAtr)} ATR`, z.brokeStructure ? 'The move that left it also broke a swing' : 'The move did not break a swing', z.tested ? 'Price has already traded back into it (weaker on later visits)' : 'Fresh: not revisited yet', `Halfway line (consequent encroachment) at ${r2(mid)}`]
      : [`${up ? 'Bullish' : 'Bearish'} order block: last ${up ? 'down' : 'up'} candle before a break of structure`, `Price moved ${r2(z.sizeAtr)} ATR away from it`, z.hasGap ? 'The move away left a fair value gap' : 'No fair value gap in the move away', z.swept ? 'It first ran a nearby swing (took liquidity) before the move' : 'No sweep of a nearby swing first', z.tested ? 'Already mitigated: price has traded back into it' : 'Fresh: not revisited yet', `Halfway line (mean threshold) at ${r2(mid)}`];
    measures.push({
      id: `${tf}:${fvg ? 'fvg' : 'ob'}:${up ? 'bull' : 'bear'}:${c[z.startIndex].time}`, type: fvg ? 'fvg' : 'order-block', subtype: up ? 'bullish' : 'bearish', tf, direction: up ? 'up' : 'down',
      anchors: [{ id: `${tf}:${fvg ? 'fvg' : 'ob'}-start:${c[z.startIndex].time}`, time: c[z.startIndex].time, price: mid }], touches: z.tested ? 2 : 1,
      score: clamp((fvg ? 35 : 45) + Math.min(z.sizeAtr, 3) * (fvg ? 12 : 8) + (z.brokeStructure && fvg ? 15 : 0) + (z.hasGap ? 12 : 0) + (z.swept ? 8 : 0) + (z.tested ? 0 : 8) - (behind ? 25 : 0)),
      reasons, invalidation: up ? z.bottom - pad : z.top + pad, level: mid, confirmedAt: c[z.confirmedIndex].time + s, top: z.top, bottom: z.bottom,
    });
  }

  for (const m of measures) if (m.confirmedAt > nowClose) m.confirmedAt = nowClose; // can never be later than the data given
  measures.sort((a, b) => (a.type === 'swing' ? 1 : 0) - (b.type === 'swing' ? 1 : 0) || b.score - a.score);
  return { tf, atr: A, lastClose, lastTime: c[last].time, swings, measures };
}
