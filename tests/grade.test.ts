import { describe, expect, it, vi } from 'vitest';

// These grade whole markets on every timeframe: honest work that can pass 5 seconds on a busy machine.
vi.setConfig({ testTimeout: 30000 });
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Candle, Tf } from '../shared/types';
import { CONDITIONS, KILL_ZONES, gradeBars, gradeSetup } from '../shared/engine/grade';
import { analyse, findSwings } from '../shared/engine';
import { findStructure, findLiquidity } from '../shared/engine/structure';
import { findFvgs, findOrderBlocks } from '../shared/engine/smc';
import { atr } from '../shared/indicators/math';

// The set-up checklist, checked against each condition's written rule worked out again by hand in this file,
// on made-up candles and (when the folder scratch-real/ is present) real market candles, at many moments in history.

type Set = Partial<Record<Tf, Candle[]>>;
const group = (c: Candle[], secs: number): Candle[] => {
  const out: Candle[] = [];
  for (const k of c) { const t = Math.floor(k.time / secs) * secs, last = out[out.length - 1]; if (last && last.time === t) { last.high = Math.max(last.high, k.high); last.low = Math.min(last.low, k.low); last.close = k.close; } else out.push({ ...k, time: t }); }
  return out;
};
/** A seeded random walk with trends, so every run of the tests sees the same candles. */
function madeUp(seed: number, n: number): Candle[] {
  let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const out: Candle[] = []; let p = 8000, drift = 0;
  for (let i = 0; i < n; i++) {
    if (i % 180 === 0) drift = (rnd() - 0.5) * 3;
    const o = p, c = o + drift + (rnd() - 0.5) * 16, h = Math.max(o, c) + rnd() * 7, l = Math.min(o, c) - rnd() * 7;
    out.push({ time: 1750000000 + i * 900, open: o, high: h, low: l, close: c, volume: 100 }); p = c;
  }
  return out;
}
const sets: { name: string; m15: Candle[]; d: Candle[]; w: Candle[] }[] = [];
for (const seed of [7, 99]) { const m15 = madeUp(seed, 9000); sets.push({ name: `made-up ${seed}`, m15, d: group(madeUp(seed + 1, 30000), 86400 * 3), w: group(madeUp(seed + 2, 30000), 86400 * 20) }); }
if (existsSync('scratch-real')) for (const f of readdirSync('scratch-real').filter((x) => x.endsWith('.json'))) { const j = JSON.parse(readFileSync(`scratch-real/${f}`, 'utf8')); sets.push({ name: `real ${j.name}`, m15: j.m15, d: j.d, w: j.w }); }

/** What the server hands over at moment `now`: only candles that had finished by then. */
const asOf = (s: (typeof sets)[0], now: number): Set => {
  const m15 = s.m15.filter((k) => k.time + 900 <= now).slice(-600);
  const all15 = s.m15.filter((k) => k.time + 900 <= now);
  return { '15m': m15, '1h': group(all15, 3600).slice(0, -1).slice(-600), '4h': group(all15, 14400).slice(0, -1).slice(-300), D: s.d.filter((k) => k.time + 86400 <= now).slice(-300), W: s.w.filter((k) => k.time + 7 * 86400 <= now).slice(-150) };
};

// ---- the rules again, by hand ----
const handEma = (v: number[], p: number) => { const k = 2 / (p + 1); let e = v.slice(0, p).reduce((a, b) => a + b, 0) / p; for (let i = p; i < v.length; i++) e = v[i] * k + e * (1 - k); return e; };
const handTrend = (c: Candle[] = []) => { if (c.length < 55) return 'none'; const v = c.map((x) => x.close), e20 = handEma(v, 20), e50 = handEma(v, 50), last = v[v.length - 1]; return last > e50 && e20 > e50 ? 'up' : last < e50 && e20 < e50 ? 'down' : 'flat'; };
const nyMinutes = (t: number) => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t * 1000)).split(':').map(Number); return p[0] * 60 + p[1]; };

function byHand(c: Set, long: boolean, now: number, entry: number, inv?: number, target?: number): Record<string, boolean> {
  const want = long ? 'up' : 'down', against = long ? 'down' : 'up', out: Record<string, boolean> = {};
  const d = handTrend(c.D), w = handTrend(c.W), h4 = handTrend(c['4h']), h1t = handTrend(c['1h']);
  out.trendHigh = d === want && w !== against;
  out.trendMid = h4 === want && h1t !== against;
  const m15 = c['15m']!, h1 = c['1h']!;
  const sw15 = findSwings(m15, '15m', 3), b = findStructure(m15, sw15);
  out.structure = b.length > 0 && b[b.length - 1].direction === want;
  // the latest confirmed 1-hour swing high and swing low
  const sw1 = h1.length >= 30 ? findSwings(h1, '1h', 3) : [];
  const hi = sw1.filter((s) => s.kind === 'high').sort((a, z) => z.index - a.index)[0], lo = sw1.filter((s) => s.kind === 'low').sort((a, z) => z.index - a.index)[0];
  out.value = !!hi && !!lo && hi.price > lo.price && (long ? entry < (hi.price + lo.price) / 2 : entry > (hi.price + lo.price) / 2);
  // reference points at the entry: within half an average 1-hour candle, on the right side
  const pad = 0.5 * ((h1.length ? atr(h1, 14)[h1.length - 1] : 0) || atr(m15, 14)[m15.length - 1] || 0), near = (p: number) => Math.abs(entry - p) <= pad, inside = (lo2: number, hi2: number) => entry >= lo2 - pad && entry <= hi2 + pad;
  const kinds = new Set<string>();
  for (const tf of ['W', 'D', '4h', '1h'] as Tf[]) {
    const cc = c[tf] || []; if (cc.length < 40) continue;
    for (const m of analyse(cc, tf, { swingStrength: 3 }).measures) {
      if (m.type === 'trendline' && (m.subtype === 'support') === long && near(m.level)) kinds.add('trend line');
      if (m.type === 'channel' && near(long ? m.bottom! : m.top!)) kinds.add('trend line');
      if (tf === 'W') continue; // weekly: trend lines and channels only
      if (m.type === 'zone' && m.subtype === (long ? 'support' : 'resistance') && inside(m.bottom!, m.top!)) kinds.add('zone');
      if (m.type === 'range' && near(long ? m.bottom! : m.top!)) kinds.add('zone');
    }
  }
  out.trigger = false;
  for (const [cc, tf] of [[m15, '15m'], [h1, '1h']] as const) {
    if (cc.length < 30) continue;
    const at = atr(cc, 14), sw = tf === '15m' ? sw15 : sw1;
    for (const z of findFvgs(cc, at, sw)) if (z.direction === want && inside(z.bottom, z.top)) kinds.add('fair value gap');
    for (const z of findOrderBlocks(cc, at, sw)) if (z.direction === want && inside(z.bottom, z.top)) kinds.add('order block');
    if (cc.length < 40) continue;
    const since = cc[cc.length - 30].time, shapes = ['breakout', 'retest', 'double-top', 'double-bottom', 'triangle', 'wedge', 'flag', 'head-shoulders', 'inverse-head-shoulders'];
    if (analyse(cc, tf, { swingStrength: 3 }).measures.some((m) => shapes.includes(m.type) && m.direction === want && m.confirmedAt >= since && (!['breakout', 'retest'].includes(m.type) || (long ? m15[m15.length - 1].close > m.level : m15[m15.length - 1].close < m.level)))) out.trigger = true;
    for (const p of findLiquidity(cc, sw, at)) if (p.kind === (long ? 'low' : 'high') && p.swept === true && p.takenIndex !== undefined && cc.length - 1 - p.takenIndex <= 29 && (long ? m15[m15.length - 1].close > p.price : m15[m15.length - 1].close < p.price)) out.trigger = true;
  }
  out.reference = kinds.size >= 1; out.confluence = kinds.size >= 2;
  const m = nyMinutes(now);
  out.session = ((m >= 1200 && m < 1439) || (m >= 120 && m < 300) || (m >= 420 && m < 600));
  out.reward = inv !== undefined && target !== undefined && Math.abs(target - entry) / Math.abs(entry - inv) >= 2 - 1e-9;
  return out;
}

describe('the set-up checklist', () => {
  it('has nine conditions, each with a written rule, and an A needs 8 and a B needs 6', () => {
    expect(CONDITIONS).toHaveLength(9);
    for (const c of CONDITIONS) { expect(c.name.length).toBeGreaterThan(8); expect(c.rule.length).toBeGreaterThan(40); }
    expect(new Set(CONDITIONS.map((c) => c.id)).size).toBe(9);
    expect(gradeBars(9)).toEqual({ a: 8, b: 6 });
    expect(CONDITIONS.find((c) => c.id === 'reference')!.rule).toMatch(/trend line.*support or resistance zone.*fair value gap or order block/); // not only smart-money levels
    expect(KILL_ZONES.map((z) => z.open)).toEqual(['20:00', '02:00', '07:00']);
  });

  for (const s of sets) it(`${s.name}: every condition matches its rule worked out by hand, at many moments, both directions`, () => {
    const first = s.m15[Math.min(s.m15.length - 1, 1200)].time, last = s.m15[s.m15.length - 1].time;
    let looked = 0; const seen: Record<string, [number, number]> = {};
    for (let i = 0; i < 60; i++) {
      const now = Math.floor(first + ((last - first) * i) / 59) + 900 + (i % 7) * 3600;
      const c = asOf(s, now); if ((c['15m'] || []).length < 60) continue;
      const m15 = c['15m']!, px = m15[m15.length - 1].close, a = atr(m15, 14)[m15.length - 1] || px * 0.002;
      for (const long of [true, false]) {
        const entry = px, inv = long ? px - 1.5 * a : px + 1.5 * a, target = long ? px + (i % 2 ? 3.2 : 2.4) * a : px - (i % 2 ? 3.2 : 2.4) * a;
        const g = gradeSetup({ direction: long ? 'long' : 'short', candles: c, now, entry, invalidation: inv, target });
        const hand = byHand(c, long, now, entry, inv, target);
        for (const k of g.checks) { expect(`${k.id} ${k.met}`, `${s.name} moment ${i} ${long ? 'long' : 'short'}: ${k.detail}`).toBe(`${k.id} ${hand[k.id]}`); (seen[k.id] ||= [0, 0])[k.met ? 0 : 1]++; }
        // what gets drawn on the chart is what was measured, and nothing from later than the moment graded
        expect(g.marks.filter((m) => m.kind === 'level').length).toBe(new Set(g.refs.map((x) => (x.kind === 'channel' ? 'trend line' : x.kind === 'range' ? 'zone' : x.kind))).size);
        expect(g.marks.some((m) => m.kind === 'trigger')).toBe(hand.trigger);
        for (const m of g.marks) { expect(m.from).toBeLessThan(now); if (m.to !== undefined) { expect(m.to).toBeLessThan(now); expect(m.to).toBeGreaterThanOrEqual(m.from); } expect(m.top).toBeGreaterThanOrEqual(m.bottom); expect(m.words).not.toMatch(/undefined|NaN/); }
        expect(g.of).toBe(9); expect(g.met).toBe(Object.values(hand).filter(Boolean).length);
        expect(g.grade).toBe(g.met >= 8 ? 'A' : g.met >= 6 ? 'B' : 'C');
        looked++;
      }
    }
    expect(looked).toBeGreaterThan(60);
    // the check means something only if conditions were seen both met and not met
    for (const id of ['trendMid', 'structure', 'value', 'reference', 'confluence', 'trigger', 'session']) { expect(seen[id][0], `${s.name}: ${id} never met`).toBeGreaterThan(0); expect(seen[id][1], `${s.name}: ${id} never unmet`).toBeGreaterThan(0); }
  });

  it('turned upside down, a buy grades exactly as the sell did', () => {
    for (const s of sets.slice(0, 3)) {
      const now = s.m15[s.m15.length - 1].time + 900, c = asOf(s, now);
      const top = 2 * Math.max(...Object.values(c).flatMap((x) => x!.map((k) => k.high)));
      const flip: Set = {}; for (const [tf, list] of Object.entries(c)) flip[tf as Tf] = list!.map((k) => ({ ...k, open: top - k.open, high: top - k.low, low: top - k.high, close: top - k.close }));
      const px = c['15m']![c['15m']!.length - 1].close;
      const a = gradeSetup({ direction: 'long', candles: c, now, entry: px, invalidation: px - 10, target: px + 25 });
      const b = gradeSetup({ direction: 'short', candles: flip, now, entry: top - px, invalidation: top - px + 10, target: top - px - 25 });
      // The measuring engine groups swings into zones starting from the lowest price, so its zones are not an exact mirror image
      // when a chart is turned upside down. The conditions built on those zones are checked against their written rule above instead.
      const mirror = (g: typeof a) => g.checks.filter((k) => !['reference', 'confluence', 'trigger'].includes(k.id)).map((k) => `${k.id} ${k.met}`);
      expect(mirror(b)).toEqual(mirror(a));
    }
  });

  it('never looks past the moment it is asked about', () => {
    const s = sets[0], now = s.m15[5000].time + 900, c = asOf(s, now);
    const before = JSON.stringify(gradeSetup({ direction: 'long', candles: c, now }));
    for (const tf of Object.keys(c) as Tf[]) expect(c[tf]!.every((k) => k.time < now)).toBe(true);
    expect(JSON.stringify(gradeSetup({ direction: 'long', candles: asOf(s, now), now }))).toBe(before);
  });

  it('refuses a stop or target on the wrong side, and switched-off conditions do not count', () => {
    const s = sets[0], now = s.m15[5000].time + 900, c = asOf(s, now), px = c['15m']![c['15m']!.length - 1].close;
    expect(() => gradeSetup({ direction: 'long', candles: c, now, entry: px, invalidation: px + 5 })).toThrow(/below/);
    expect(() => gradeSetup({ direction: 'short', candles: c, now, entry: px, target: px + 5 })).toThrow(/below/);
    const all = gradeSetup({ direction: 'long', candles: c, now }), some = gradeSetup({ direction: 'long', candles: c, now, off: ['confluence', 'trigger', 'session', 'reward'] });
    expect(all.checks.find((k) => k.id === 'reward')!.met).toBe(false); // no stop and target given
    expect(some.of).toBe(5); expect(some.checks.map((k) => k.id)).toEqual(['trendHigh', 'trendMid', 'structure', 'value', 'reference']);
    expect(gradeBars(5)).toEqual({ a: 5, b: 3 });
    const only = gradeSetup({ direction: 'long', candles: c, now, entry: px, invalidation: px - 10, target: px + 30, off: CONDITIONS.map((k) => k.id).filter((k) => k !== 'reward') });
    expect([only.of, only.met, only.grade, only.rr]).toEqual([1, 1, 'A', 3]);
    expect(gradeSetup({ direction: 'long', candles: c, now, blockers: ['news'] }).blockers).toEqual(['news']);
  });

  it('the market\'s own first two hours count as a session when it has one', () => {
    const s = sets[0], c = asOf(s, s.m15[5000].time + 900);
    const cash = { tz: 'Europe/London', open: '15:30', close: '21:00' }, met = (now: number, c2?: typeof cash) => gradeSetup({ direction: 'long', candles: c, now, cashSession: c2 }).checks.find((k) => k.id === 'session')!.met;
    const t = Date.UTC(2026, 6, 15, 15, 0) / 1000; // 16:00 in London, 11:00 in New York on 15/07/2026: outside every kill zone
    expect(met(t)).toBe(false);
    expect(met(t, cash)).toBe(true);                 // half an hour into the market's own session
    expect(met(t + 105 * 60, cash)).toBe(false);     // 17:45 London: more than two hours in
    expect(met(t - 3600, cash)).toBe(false);         // 15:00 London: not open yet
    expect(met(Date.UTC(2026, 6, 15, 12, 0) / 1000)).toBe(true);  // 08:00 New York: New York kill zone
    expect(met(Date.UTC(2026, 6, 15, 7, 30) / 1000)).toBe(true);  // 03:30 New York: London kill zone
    expect(met(Date.UTC(2026, 6, 16, 1, 0) / 1000)).toBe(true);   // 21:00 New York: Asian kill zone
    expect(met(Date.UTC(2026, 6, 15, 10, 30) / 1000)).toBe(false); // 06:30 New York: between them
  });
});
