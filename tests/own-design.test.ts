import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { RSI } from 'trading-signals';
import { defaultParams, type IndicatorOutput, type IndicatorPlugin } from '../shared/indicators/api';
import { atr } from '../shared/indicators/math';
import type { Candle, Tf } from '../shared/types';

// Boobook's own-design indicators have no outside library to be compared with. So each one is checked here against
// its own written rule, worked out again from scratch on the candles: every box, line and mark it draws must be
// exactly what the rule says, at the right candle. The same checks run on made-up candles (always) and on real
// market candles (whenever a folder `scratch-real/` of downloaded prices is present).
interface Data { name: string; m15: Candle[]; d: Candle[]; w: Candle[]; tz: string; open: string; close: string }

function madeUp(): Data {
  let p = 7000, seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const m15: Candle[] = [];
  for (let t = 1699833600; m15.length < 3000; t += 900) { // from Monday 13/11/2023 00:00 UTC, weekdays only
    if ([0, 6].includes(new Date(t * 1000).getUTCDay())) continue;
    const o = p; p += (rnd() - 0.495) * 12 * (1 + 2 * Math.abs(Math.sin(m15.length / 37)));
    m15.push({ time: t, open: o, high: Math.max(o, p) + rnd() * 5, low: Math.min(o, p) - rnd() * 5, close: p, volume: 100 + Math.round(rnd() * 900) });
  }
  const group = (size: number, start: (t: number) => number) => { const out: Candle[] = []; for (const c of m15) { const s = start(c.time), l = out[out.length - 1]; if (l && l.time === s) { l.high = Math.max(l.high, c.high); l.low = Math.min(l.low, c.low); l.close = c.close; l.volume += c.volume; } else out.push({ ...c, time: s }); } return out; };
  return { name: 'made-up candles', m15, d: group(86400, (t) => t - (t % 86400)), w: group(604800, (t) => t - ((t - 345600) % 604800)), tz: 'Australia/Sydney', open: '10:00', close: '16:00' };
}
const SESS: Record<string, [string, string, string]> = { axjo: ['Australia/Sydney', '10:00', '16:00'], es: ['America/New_York', '09:30', '16:00'], gspc: ['America/New_York', '09:30', '16:00'], dax: ['Europe/Berlin', '09:00', '17:30'], audusd: ['America/New_York', '09:30', '16:00'] };
const sets: Data[] = [madeUp()];
if (existsSync('scratch-real')) for (const f of readdirSync('scratch-real').filter((x) => x.endsWith('.json'))) {
  const j = JSON.parse(readFileSync(`scratch-real/${f}`, 'utf8')), s = SESS[j.name] || SESS.es;
  sets.push({ name: `real ${j.symbol}`, m15: (j.m15 as Candle[]).filter((c) => c.time % 900 === 0), d: j.d, w: j.w, tz: s[0], open: s[1], close: s[2] });
}

async function run(id: string, D: Data, params: Record<string, unknown> = {}, tf: Tf = '15m', candles = D.m15): Promise<IndicatorOutput> {
  const pl = (await import(`../shared/indicators/plugins/${id}.ts`)).default as IndicatorPlugin;
  return pl.compute({ symbol: 'US500', tf, candles, params: { ...defaultParams(pl), ...params } as never, other: (t: Tf) => (t === 'D' ? D.d : t === 'W' ? D.w : t === '15m' ? D.m15 : []), session: { tz: D.tz, open: D.open, close: D.close } });
}
const idx = (c: Candle[], t: number) => { const i = c.findIndex((x) => x.time === t); expect(i, `a candle at ${new Date(t * 1000).toISOString()}`).toBeGreaterThanOrEqual(0); return i; };
const clock = (t: number, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t * 1000));
/** A swing high/low by the plain rule: higher than the n candles before it and not lower than the n after. */
const isSwing = (c: Candle[], i: number, n: number, kind: 'high' | 'low') => { if (i - n < 0 || i + n >= c.length) return false; for (let k = 1; k <= n; k++) { if (kind === 'high' ? !(c[i].high > c[i - k].high && c[i].high >= c[i + k].high) : !(c[i].low < c[i - k].low && c[i].low <= c[i + k].low)) return false; } return true; };
const weekday = (t: number, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short' }).format(new Date(t * 1000));
const body = (k: Candle) => Math.abs(k.close - k.open);

for (const D of sets) describe(`own-design indicators follow their written rules: ${D.name}`, () => {
  const c = D.m15.slice(0, -1), A = atr(c, 14); // closed candles only

  it('fair value gaps: the box is exactly the hole between candle 1 and candle 3, and it is the right three boxes', async () => {
    const boxes = (await run('smc', D, { showOb: false })).boxes!;
    const hand: { from: number; top: number; bottom: number; up: boolean; tested: boolean }[] = [];
    for (let i = 2; i < c.length; i++) {
      const one = c[i - 2], mid = c[i - 1], three = c[i]; if (!(A[i] > 0)) continue;
      for (const up of [true, false]) {
        const top = up ? three.low : one.low, bottom = up ? one.high : three.high;
        if (!(top > bottom) || top - bottom < 0.3 * A[i]) continue;                                   // a real hole, at least 0.3 ATR
        if (up ? !(mid.close > one.high && mid.close > mid.open) : !(mid.close < one.low && mid.close < mid.open)) continue;
        if (body(mid) < 0.5 * A[i] || body(mid) < 0.5 * (mid.high - mid.low)) continue;               // a displacement candle
        let failed = false, tested = false;
        for (let k = i + 1; k < c.length && !failed; k++) { if (up ? c[k].close < bottom : c[k].close > top) failed = true; else if (up ? c[k].low <= top : c[k].high >= bottom) tested = true; }
        if (!failed) hand.push({ from: one.time, top, bottom, up, tested });
      }
    }
    const want = hand.slice(-3);
    expect(boxes.map((b) => [b.from, b.top, b.bottom, b.label, !!b.faded])).toEqual(want.map((h) => [h.from, h.top, h.bottom, `FVG ${h.up ? '▲' : '▼'}`, h.tested]));
  });

  it('order blocks: the box is the last opposite candle(s) before a strong move that has not been closed through', async () => {
    const boxes = (await run('smc', D, { showFvg: false, max: 20 })).boxes!;
    for (const b of boxes) {
      const up = b.label.includes('▲'), f = idx(c, b.from);
      let len = 0;
      for (const n of [1, 2, 3]) { const run = c.slice(f, f + n); if (run.length === n && run.every((k) => (up ? k.close < k.open : k.close > k.open)) && Math.max(...run.map((k) => k.high)) === b.top && Math.min(...run.map((k) => k.low)) === b.bottom) len = n; }
      expect(len, `block at ${new Date(b.from * 1000).toISOString()} is 1 to 3 opposite candles, high to low`).toBeGreaterThan(0);
      let j = -1; // the strong move: within 10 candles, a close at least 1 ATR beyond the block
      for (let k = f + len; k < Math.min(c.length, f + len + 10) && j < 0; k++) if (up ? c[k].close - b.top >= A[k] : b.bottom - c[k].close >= A[k]) j = k;
      expect(j, 'a move of at least 1 ATR away from the block').toBeGreaterThan(0);
      let tested = false;
      for (let k = j + 1; k < c.length; k++) { expect(up ? c[k].close >= b.bottom : c[k].close <= b.top, 'no close through the block since').toBe(true); if (up ? c[k].low <= b.top : c[k].high >= b.bottom) tested = true; }
      expect(!!b.faded, 'faded exactly when price has come back into it').toBe(tested);
    }
  });

  it('market structure: each line sits on a real swing and ends at the first close beyond it', async () => {
    const segs = (await run('structure', D, { max: 40 })).segments!;
    expect(segs.length).toBeGreaterThan(3);
    segs.forEach((s, n) => {
      const up = s.label.includes('▲'), a = idx(c, s.from.time), b = idx(c, s.to.time);
      expect(isSwing(c, a, 5, up ? 'high' : 'low')).toBe(true);
      expect(s.from.price).toBe(up ? c[a].high : c[a].low);
      expect(up ? c[b].close > s.from.price : c[b].close < s.from.price).toBe(true);
      expect(b).toBeGreaterThan(a + 5);
      for (let k = a + 5; k < b; k++) expect(up ? c[k].close <= s.from.price : c[k].close >= s.from.price).toBe(true);
      if (n > 0) expect(s.label.startsWith('CHoCH')).toBe(segs[n - 1].label.includes('▲') !== up); // against the last break = change of character
    });
  });

  it('liquidity: a standing pool has never been traded through, and a taken one ends at the first candle through it', async () => {
    const o = await run('liquidity', D, { max: 30 });
    for (const l of o.levels!) {
      const high = l.label.startsWith('EQH'), f = idx(c, l.from);
      expect(isSwing(c, f, 3, high ? 'high' : 'low')).toBe(true);
      for (let k = f; k < c.length; k++) expect(high ? c[k].high <= l.price : c[k].low >= l.price, `${l.label} not yet traded through`).toBe(true);
      const equal = c.filter((_, k) => k >= f && isSwing(c, k, 3, high ? 'high' : 'low') && Math.abs((high ? c[k].high : c[k].low) - l.price) <= 0.15 * A[k]).length;
      expect(equal, 'at least two swings at the level').toBeGreaterThanOrEqual(2);
    }
    for (const s of o.segments!) {
      const high = s.label.includes('▼'), f = idx(c, s.from.time), t = idx(c, s.to.time), p = s.from.price;
      for (let k = f; k < t; k++) expect(high ? c[k].high <= p : c[k].low >= p).toBe(true);
      expect(high ? c[t].high > p : c[t].low < p).toBe(true);
      expect(s.label.startsWith('Sweep')).toBe(high ? c[t].close < p : c[t].close > p); // closed back inside = a sweep
    }
  });

  it('premium and discount: the range runs between the latest swing high and low, stretched to any newer extreme, split at exactly half', async () => {
    const o = await run('premium-discount', D);
    if (!o.boxes) return;
    const [prem, disc, ote] = o.boxes, last = (kind: 'high' | 'low') => { for (let i = c.length - 9; i >= 8; i--) if (isSwing(c, i, 8, kind)) return i; return -1; };
    let h = last('high'), l = last('low');
    for (let k = h + 1; k < c.length; k++) if (c[k].high > c[h].high) h = k;   // price has gone on past the swing: the range stretches with it
    for (let k = l + 1; k < c.length; k++) if (c[k].low < c[l].low) l = k;
    expect(prem.top).toBe(c[h].high); expect(disc.bottom).toBe(c[l].low);
    expect(prem.bottom).toBeCloseTo((c[h].high + c[l].low) / 2, 9); expect(disc.top).toBe(prem.bottom); expect(o.levels![0].price).toBe(prem.bottom);
    const size = c[h].high - c[l].low, upLeg = l < h;
    expect([ote.top, ote.bottom].map((x) => +(upLeg ? (c[h].high - x) / size : (x - c[l].low) / size).toFixed(6)).sort()).toEqual([0.62, 0.79]);
    expect(ote.label).toBe(`Entry zone ${upLeg ? '▲' : '▼'}`);
    for (const k of c.slice(Math.max(h, l))) expect(k.close <= prem.top && k.close >= disc.bottom, 'price is inside its own dealing range').toBe(true);
  });

  it('first-hour range: the high and low of the first hour after the session opens', async () => {
    const lv = (await run('first-hour', D, { starts: 'the session in Settings' })).levels!;
    expect(lv.length).toBeGreaterThan(4);
    for (const l of lv) {
      expect(clock(l.from - 3600, D.tz)).toBe(D.open);
      const hour = D.m15.filter((k) => k.time >= l.from - 3600 && k.time < l.from);
      expect(l.price).toBe(l.label === '1H High' ? Math.max(...hour.map((k) => k.high)) : Math.min(...hour.map((k) => k.low)));
    }
  });

  it('opening gap: the last price of the previous session against the first price of this one', async () => {
    const lv = (await run('gap', D, { starts: 'the session in Settings' })).levels!;
    expect(lv.length).toBeGreaterThan(4);
    for (let n = 0; n < lv.length; n += 2) {
      const pc = lv[n], op = lv[n + 1];
      expect(clock(pc.from, D.tz)).toBe(D.open); expect(clock(pc.to!, D.tz)).toBe(D.close);
      const first = D.m15.find((k) => k.time >= pc.from)!;
      expect(op.price).toBe(first.open);
      // walk back to the previous session's closing time on the exchange's own clock, then take the last candle before it
      let t = pc.from - 900; while (clock(t, D.tz) !== D.close || ['Sat', 'Sun'].includes(weekday(t, D.tz))) t -= 900;
      const prev = [...D.m15].reverse().find((k) => k.time < t)!;
      expect(pc.price).toBe(prev.close);
      expect(op.label).toBe(`Open (gap ${first.open >= prev.close ? '+' : ''}${((first.open / prev.close - 1) * 100).toFixed(2)}%)`);
    }
  });

  it('session boxes: each box spans the session on that city\'s own clock, from its high to its low', async () => {
    const boxes = (await run('killzones', D)).boxes!;
    const want: Record<string, [string, string, string]> = { Asia: ['Asia/Tokyo', '09:00', '15:30'], London: ['Europe/London', '08:00', '16:30'], 'New York': ['America/New_York', '09:30', '16:00'] };
    for (const b of boxes) {
      const [tz, open, close] = want[b.label];
      expect(clock(b.from, tz)).toBe(open); expect(clock(b.to!, tz)).toBe(close);
      const inside = D.m15.filter((k) => k.time >= b.from && k.time < b.to!);
      expect(b.top).toBe(Math.max(...inside.map((k) => k.high))); expect(b.bottom).toBe(Math.min(...inside.map((k) => k.low)));
    }
  });

  it('kill zones: each box is that window on the New York clock, on every day the market traded in it', async () => {
    const boxes = (await run('killzones', D, { mode: 'Kill zones (New York time)', days: 30 })).boxes!, tz = 'America/New_York';
    const want: Record<string, [string, string]> = { 'Asia KZ': ['20:00', '23:59'], 'London KZ': ['02:00', '05:00'], 'NY KZ': ['07:00', '10:00'] };
    for (const b of boxes) {
      const [open, close] = want[b.label];
      expect(clock(b.from, tz)).toBe(open); expect(clock(b.to!, tz)).toBe(close);
      const inside = D.m15.filter((k) => k.time >= b.from && k.time < b.to!);
      expect(b.top).toBe(Math.max(...inside.map((k) => k.high))); expect(b.bottom).toBe(Math.min(...inside.map((k) => k.low)));
    }
    // worked out again from the candles alone: every New York day in the last three weeks with candles inside a window has its box
    const last = D.m15[D.m15.length - 1].time, day = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t * 1000));
    for (const [label, [open, close]] of Object.entries(want)) {
      const days = new Set(D.m15.filter((k) => k.time > last - 21 * 86400 && clock(k.time, tz) >= open && clock(k.time, tz) < close).map((k) => day(k.time)));
      const drawn = new Set(boxes.filter((b) => b.label === label).map((b) => day(b.from)));
      for (const d of days) expect(drawn.has(d), `${label} on ${d} (${weekday(Date.parse(d + 'T12:00:00Z') / 1000, 'UTC')})`).toBe(true);
    }
  });

  it('failed zones flipped: a gap or block that was closed through is redrawn the other way round from that candle', async () => {
    // fair value gaps, with the failed ones: the full list worked out again by hand
    const boxes = (await run('smc', D, { showOb: false, showFailed: true, max: 20 })).boxes!;
    const hand: [number, number, number, string, boolean][] = [];
    for (let i = 2; i < c.length; i++) {
      const one = c[i - 2], mid = c[i - 1], three = c[i]; if (!(A[i] > 0)) continue;
      for (const up of [true, false]) {
        const top = up ? three.low : one.low, bottom = up ? one.high : three.high;
        if (!(top > bottom) || top - bottom < 0.3 * A[i]) continue;
        if (up ? !(mid.close > one.high && mid.close > mid.open) : !(mid.close < one.low && mid.close < mid.open)) continue;
        if (body(mid) < 0.5 * A[i] || body(mid) < 0.5 * (mid.high - mid.low)) continue;
        let flip = -1, gone = false, tested = false;
        for (let k = i + 1; k < c.length && !gone; k++) {
          if (flip < 0) { if (up ? c[k].close < bottom : c[k].close > top) { flip = k; tested = false; } else if (up ? c[k].low <= top : c[k].high >= bottom) tested = true; }
          else if (up ? c[k].close > top : c[k].close < bottom) gone = true;          // closed back through: finished for good
          else if (up ? c[k].high >= bottom : c[k].low <= top) tested = true;         // came back to it from the other side
        }
        if (gone) continue;
        // a failed bullish gap is now resistance (▼), a failed bearish gap is now support (▲)
        hand.push(flip < 0 ? [one.time, top, bottom, `FVG ${up ? '▲' : '▼'}`, tested] : [c[flip].time, top, bottom, `IFVG ${up ? '▼' : '▲'}`, tested]);
      }
    }
    expect(boxes.map((b) => [b.from, b.top, b.bottom, b.label, !!b.faded])).toEqual(hand.slice(-20));
    expect(boxes.filter((b) => b.label.startsWith('IFVG')).every((b) => b.dashed && b.border)).toBe(true);
    // breaker blocks: a failed order block, read the other way from the candle that closed through it
    const obs = (await run('smc', D, { showFvg: false, showFailed: true, max: 20 })).boxes!.filter((b) => b.label.startsWith('Breaker'));
    for (const b of obs) {
      const nowUp = b.label.includes('▲'), f = idx(c, b.from); // nowUp: it was a bearish block (a run of rising candles) that price closed above
      expect(nowUp ? c[f].close > b.top : c[f].close < b.bottom, 'starts at a close through the old block').toBe(true);
      let found = false; // the old block: 1 to 3 candles of the right colour, high to low, somewhere in the stretch before
      for (let s0 = 0; s0 < f && !found; s0++) for (const n of [1, 2, 3]) { const r = c.slice(s0, s0 + n); if (s0 + n <= f && r.every((k) => (nowUp ? k.close > k.open : k.close < k.open)) && Math.max(...r.map((k) => k.high)) === b.top && Math.min(...r.map((k) => k.low)) === b.bottom) found = true; }
      expect(found, 'the box is the old block, high to low').toBe(true);
      let tested = false;
      for (let k = f + 1; k < c.length; k++) { expect(nowUp ? c[k].close >= b.bottom : c[k].close <= b.top, 'not closed back through since').toBe(true); if (nowUp ? c[k].low <= b.top : c[k].high >= b.bottom) tested = true; }
      expect(!!b.faded).toBe(tested);
    }
  });

  it('volume profile: no volume is lost, the POC is the busiest row and the value area holds 70%', async () => {
    const { profile } = await import('../shared/indicators/plugins/volume-profile');
    const win = D.m15.slice(-150), p = profile(win, 30)!;
    if (!p) return;
    const total = win.reduce((s, k) => s + (k.volume || 0), 0);
    expect(p.bins.reduce((s, x) => s + x, 0)).toBeCloseTo(total, 4);
    expect(p.bins[p.poc]).toBe(Math.max(...p.bins));
    const inVa = p.bins.slice(p.vaFrom, p.vaTo + 1).reduce((s, x) => s + x, 0);
    expect(inVa).toBeGreaterThanOrEqual(0.7 * total - 1e-6);
    expect(p.vaFrom <= p.poc && p.poc <= p.vaTo).toBe(true);
    // each candle's volume lands only in rows its own high-low range touches
    const k = win[win.length - 2], only = profile([k], 30)!; expect(only.bins.reduce((s, x) => s + x, 0)).toBeCloseTo(k.volume || 0, 6);
    const lv = (await run('volume-profile', D)).levels!;
    expect(lv.map((l) => l.label)).toEqual(['POC', 'VAH', 'VAL']); expect(lv[1].price).toBeGreaterThan(lv[0].price); expect(lv[2].price).toBeLessThan(lv[0].price);
  });

  it('divergence: price and RSI really do disagree between the two swings', async () => {
    const segs = (await run('divergence', D, { hidden: true, max: 40 })).segments!, r = new RSI(14), rsi: number[] = [];
    for (const k of c) { try { rsi.push(r.add(k.close) as number ?? NaN); } catch { rsi.push(NaN); } }
    expect(segs.length).toBeGreaterThan(3);
    for (const s of segs) {
      const bull = s.label.includes('bull'), hidden = s.label.startsWith('Hidden'), a = idx(c, s.from.time), b = idx(c, s.to.time);
      expect(isSwing(c, a, 5, bull ? 'low' : 'high') && isSwing(c, b, 5, bull ? 'low' : 'high')).toBe(true);
      expect([s.from.price, s.to.price]).toEqual(bull ? [c[a].low, c[b].low] : [c[a].high, c[b].high]);
      const priceUp = s.to.price > s.from.price;
      if (a > 200) expect(rsi[b] > rsi[a]).toBe(!priceUp);                 // momentum went the other way to price
      expect(hidden).toBe(bull ? priceUp : !priceUp);                       // regular: lower low (bull) or higher high (bear)
    }
  });

  it('harmonic patterns: every leg is at its Fibonacci ratio', async () => {
    const segs = (await run('harmonics', D, { max: 10 })).segments!;
    const R: Record<string, number[][]> = { Gartley: [[0.618, 0.618], [0.382, 0.886], [1.13, 1.618], [0.786, 0.786]], Bat: [[0.382, 0.5], [0.382, 0.886], [1.618, 2.618], [0.886, 0.886]], Butterfly: [[0.786, 0.786], [0.382, 0.886], [1.618, 2.24], [1.27, 1.27]], Crab: [[0.382, 0.618], [0.382, 0.886], [2.618, 3.618], [1.618, 1.618]] };
    for (let n = 0; n + 5 < segs.length + 1; n += 6) {
      const legs = segs.slice(n, n + 4), pts = [legs[0].from, ...legs.map((s) => s.to)].map((q) => q.price), name = legs[3].label.split(' ')[0];
      const [X, Ax, B, C, Dd] = pts, xa = Math.abs(Ax - X), ab = Math.abs(B - Ax), bc = Math.abs(C - B), cd = Math.abs(Dd - C);
      const got = [ab / xa, bc / ab, cd / bc, Math.abs(Dd - Ax) / xa];
      got.forEach((v, k) => { const [lo, hi] = R[name][k]; expect(v, `${name} ratio ${k}`).toBeGreaterThanOrEqual(lo - 0.06 * Math.max(1, lo) - 1e-9); expect(v).toBeLessThanOrEqual(hi + 0.06 * Math.max(1, hi) + 1e-9); });
    }
  });

  it('trend score: five yes/no checks worth 20 each', async () => {
    const pts = (await run('trend-score', D)).lines![0].points, cl = D.m15.map((k) => k.close), avg = (i: number, n: number) => cl.slice(i - n + 1, i + 1).reduce((s, x) => s + x, 0) / n;
    expect(pts.length).toBeGreaterThan(100);
    for (const q of pts.slice(-60)) {
      const i = D.m15.findIndex((k) => k.time === q.time), w = D.m15.slice(i - 99, i + 1), hi = Math.max(...w.map((k) => k.high)), lo = Math.min(...w.map((k) => k.low));
      const n = [cl[i] > avg(i, 50), avg(i, 50) > avg(i, 200), avg(i, 200) > avg(i - 20, 200), cl[i] > cl[i - 100], (cl[i] - lo) / (hi - lo) >= 0.75].filter(Boolean).length * 20;
      expect(q.value).toBe(n);
    }
  });

  it('trend filter, band breakout, ribbon and trailing stop: the lines are what their rules say', async () => {
    const cl = D.m15.map((k) => k.close), at = new Map(D.m15.map((k, i) => [k.time, i])), avg = (i: number, n: number) => cl.slice(i - n + 1, i + 1).reduce((s, x) => s + x, 0) / n;
    for (const l of (await run('trend-filter', D)).lines!) for (const q of l.points.slice(-20)) { const i = at.get(q.time)!; expect(q.value).toBeCloseTo(avg(i, 200), 6); }
    const bb = (await run('band-breakout', D)).lines!;
    for (let n = 1; n <= 30; n++) { const i = cl.length - n, m = avg(i, 100), sd = Math.sqrt(cl.slice(i - 99, i + 1).reduce((s, x) => s + (x - m) ** 2, 0) / 100), v = (k: number) => bb[k].points.find((q) => q.time === D.m15[i].time)!.value; expect(v(2)).toBeCloseTo(m, 6); expect((v(0) - m) / sd).toBeCloseTo(3, 1); expect((m - v(1)) / sd).toBeCloseTo(1, 1); }
    const trail = (await run('percent-trail', D, { pct: 1 })).lines!;
    for (const l of trail) { const up = l.name.includes(' up '); l.points.forEach((q, n) => { const k = D.m15[at.get(q.time)!]; if (n > 0 && n < l.points.length - 1) { expect(up ? q.value >= l.points[n - 1].value - 1e-9 : q.value <= l.points[n - 1].value + 1e-9, 'the stop never moves back').toBe(true); expect(up ? k.close >= q.value - 1e-9 || n === l.points.length - 1 : true).toBe(true); } }); }
  });

  it('candlestick patterns: each mark has the textbook shape', async () => {
    const marks = (await run('candle-patterns', D, { continuation: true, indecision: true, max: 300 })).marks!;
    expect(marks.length).toBeGreaterThan(50);
    const top = (k: Candle) => Math.max(k.open, k.close), bot = (k: Candle) => Math.min(k.open, k.close);
    for (const m of marks) {
      const i = idx(c, m.time), a = c[i], b = c[i - 1], r = a.high - a.low, bull = !m.above, why = `${m.text} at ${new Date(m.time * 1000).toISOString()}`;
      expect(m.price, why).toBe(m.above ? a.high : a.low);
      if (m.text === 'Engulf') { expect(bull ? a.close > a.open && b.close < b.open : a.close < a.open && b.close > b.open, why).toBe(true); expect(top(a) >= top(b) && bot(a) <= bot(b) && body(a) > body(b), why).toBe(true); }
      if (m.text === 'Harami') expect(top(a) < top(b) && bot(a) > bot(b) && (bull ? b.close < b.open : b.close > b.open), why).toBe(true);
      if (m.text === 'Inside') expect(a.high < b.high && a.low > b.low, why).toBe(true);
      if (m.text === 'Outside') expect(a.high > b.high && a.low < b.low, why).toBe(true);
      if (m.text === 'Hammer' || m.text === 'Hang') expect(bot(a) - a.low >= 2 * body(a) && a.high - top(a) < bot(a) - a.low, why).toBe(true);
      if (m.text === 'Star' || m.text === 'InvH') expect(a.high - top(a) >= 2 * body(a) && bot(a) - a.low < a.high - top(a), why).toBe(true);
      if (m.text === 'Doji' || m.text === 'DFly' || m.text === 'Grave') expect(body(a) <= 0.1 * r + 1e-12, why).toBe(true);
      if (m.text === 'Maru') expect(body(a) >= 0.95 * r, why).toBe(true);
      if (m.text === 'Pierce') expect(b.close < b.open && a.close > a.open && a.close > (b.open + b.close) / 2 && a.close < b.open, why).toBe(true);
      if (m.text === 'Cloud') expect(b.close > b.open && a.close < a.open && a.close < (b.open + b.close) / 2 && a.close > b.open, why).toBe(true);
      if (m.text === '3 Sold') expect([c[i - 2], b, a].every((k) => k.close > k.open) && a.close > b.close && b.close > c[i - 2].close, why).toBe(true);
      if (m.text === '3 Crows') expect([c[i - 2], b, a].every((k) => k.close < k.open) && a.close < b.close && b.close < c[i - 2].close, why).toBe(true);
    }
  });

  it('Daytrader Zone: the zone edges, the daily trend, the entries and the stops are what the six written rules give', async () => {
    const o = await run('zone', D, { session: 'US index: 09:30-16:00 New York' });
    if (!o.lines?.length) return;
    const tz = 'America/New_York', day = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t * 1000));
    // sessions by the New York clock: every weekday's candles from 09:30 up to 16:00
    const sess: { bars: Candle[] }[] = [];
    let lastDay = '';
    for (const k of D.m15) { const hm = clock(k.time, tz); if (hm < '09:30' || hm >= '16:00' || ['Sat', 'Sun'].includes(weekday(k.time, tz))) continue; if (day(k.time) !== lastDay) { sess.push({ bars: [] }); lastDay = day(k.time); } sess[sess.length - 1].bars.push(k); }
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const openAt = (n: number, slot: number) => sess[n].bars.find((k) => k.time === sess[n].bars[0].time + slot * 1800)?.open;
    const usual = (n: number, slot: number) => { const h: number[] = []; for (let j = n - 1; j >= 1 && h.length < 14; j--) { const x = openAt(j, slot); if (x !== undefined) h.push(Math.abs(x / sess[j].bars[0].open - 1)); } return h.length === 14 ? mean(h) : NaN; };
    const close = (n: number) => sess[n].bars[sess[n].bars.length - 1].close;
    let checked = 0;
    for (let n = Math.max(22, sess.length - 12); n < sess.length; n++) {
      const start = sess[n].bars[0].time, open = sess[n].bars[0].open, pc = close(n - 1);
      const topLine = o.lines.filter((l) => l.title === 'Zone top').find((l) => l.points[0].time >= start && l.points[0].time < start + 86400 / 2);
      const bottomLine = o.lines.filter((l) => l.title === 'Zone bottom').find((l) => l.points[0].time >= start && l.points[0].time < start + 86400 / 2);
      if (!topLine || !bottomLine) continue;
      for (let slot = 1; slot < 13; slot++) {
        const t = start + slot * 1800, u = usual(n, slot), up = topLine.points.find((q) => q.time === t), dn = bottomLine.points.find((q) => q.time === t);
        if (!up || !dn || Number.isNaN(u) || openAt(n, slot) === undefined) continue;
        expect(up.value).toBeCloseTo(Math.max(open, pc) * (1 + u), 6); expect(dn.value).toBeCloseTo(Math.min(open, pc) * (1 - u), 6); checked++;
      }
      // daily trend: yesterday's close against the average of the 20 session closes before it
      const before = mean(Array.from({ length: 20 }, (_, k) => close(n - 2 - k))), trend = pc > before ? 'trend up' : pc < before ? 'trend down' : 'no trend';
      const lvl = o.levels!.find((l) => l.label.startsWith('Open') && l.from === start)!;
      expect(lvl.label).toContain(trend); expect(lvl.price).toBe(open);
      // entries: on a half hour, at that candle's open, outside the zone on the trend's side; stop half the usual session range away
      const ranges = mean(Array.from({ length: 14 }, (_, k) => { const b = sess[n - 1 - k].bars; return Math.max(...b.map((x) => x.high)) - Math.min(...b.map((x) => x.low)); }));
      for (const box of o.boxes!.filter((b) => b.from >= start && b.from < start + 86400 / 2)) {
        const long = box.label.startsWith('Long'), k = sess[n].bars.find((x) => x.time === box.from)!, slot = (box.from - start) / 1800;
        expect(Number.isInteger(slot) && slot >= 1, 'entered on a half hour').toBe(true);
        expect(box.label).toContain(`${long ? 'Long' : 'Short'} ${k.open} `);
        expect(trend).toBe(long ? 'trend up' : 'trend down');
        const u = usual(n, slot); expect(long ? k.open > Math.max(open, pc) * (1 + u) : k.open < Math.min(open, pc) * (1 - u)).toBe(true);
        const stop = o.segments!.find((s) => s.from.time === box.from)!; expect(stop.from.price).toBeCloseTo(k.open - (long ? 1 : -1) * 0.5 * ranges, 6);
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('previous day/week levels and pivots come from the finished candle before', async () => {
    const find = (from: number) => { for (const src of [D.d, D.w]) { const i = src.findIndex((k) => k.time === from); if (i > 0) return src[i - 1]; } return null; };
    const prev = (await run('prev-levels', D)).levels || [];
    for (const l of prev) { const day = D.d.findIndex((k) => k.time === l.from), wk = D.w.findIndex((k) => k.time === l.from); const ok = (day > 0 && [D.d[day - 1].high, D.d[day - 1].low].includes(l.price)) || (wk > 0 && [D.w[wk - 1].high, D.w[wk - 1].low].includes(l.price)); expect(ok, `${l.label} at ${l.price}`).toBe(true); }
    const piv = (await run('pivots', D)).levels || [];
    for (const l of piv.filter((x) => x.label === 'P')) { const k = find(l.from)!; expect(l.price).toBeCloseTo((k.high + k.low + k.close) / 3, 9); }
    for (const l of piv.filter((x) => x.label === 'R1')) { const k = find(l.from)!; expect(l.price).toBeCloseTo(2 * (k.high + k.low + k.close) / 3 - k.low, 9); }
    for (const l of piv.filter((x) => x.label === 'S2')) { const k = find(l.from)!; expect(l.price).toBeCloseTo((k.high + k.low + k.close) / 3 - (k.high - k.low), 9); }
  });
});
