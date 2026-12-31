import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as L from 'trading-signals';
import { backtest, registerStrategy, SETUPS, STRATEGIES } from '../shared/engine/backtest';
import type { StrategyPlugin } from '../shared/strategies/api';
import { atr as atrCalc } from '../shared/indicators/math';
import { psar, squeeze } from '../shared/indicators/extra';
import { adx } from '../shared/indicators/plugins/adx';
import { ema } from '../shared/indicators/math';
import type { Candle } from '../shared/types';

// Every strategy add-on file, checked two ways:
//  1. the honesty rules every strategy must keep (stop on the right side, one trade at a time, no future candles);
//  2. its own written rule, worked out again here candle by candle in the plainest way possible, and compared with
//     what the file gives: the same signals, at the same candles, with the same entry and stop.
// Run on made-up candles always, and on real prices when the temporary scratch-real folder is there.
const mods = import.meta.glob('../shared/strategies/plugins/*.ts', { eager: true }) as Record<string, { default: StrategyPlugin }>;
/** The trading day turns at 5pm New York: move the clock on seven hours and read the New York date. */
const nyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }), nyCache = new Map<number, number>();
const nyDay = (t: number) => { const h = Math.floor(t / 3600); if (!nyCache.has(h)) nyCache.set(h, Date.parse(nyFmt.format((h + 7) * 3600000)) / 86400000); return nyCache.get(h)!; };
const PLUGS = Object.entries(mods).map(([file, m]) => ({ file: file.split('/').pop()!.replace('.ts', ''), p: m.default }));
for (const { p } of PLUGS) registerStrategy(p);

function madeUp(n = 9000, step = 900): Candle[] {
  let p = 5000, seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), out: Candle[] = [];
  for (let t = 1699833600; out.length < n; t += step) {
    if ([0, 6].includes(new Date(t * 1000).getUTCDay())) continue;
    const o = p; p += (rnd() - 0.5 + 0.07 * Math.sin(out.length / 600)) * 9 * (1 + 2 * Math.abs(Math.sin(out.length / 53))) + (out.length % 61 === 0 ? (rnd() - 0.5) * 120 : 0);
    out.push({ time: t, open: o, high: Math.max(o, p) + rnd() * 4, low: Math.min(o, p) - rnd() * 4, close: p, volume: 1 + Math.floor(rnd() * 90) });
  }
  return out;
}
const sets: { name: string; tf: '15m' | 'D'; c: Candle[] }[] = [{ name: 'made-up 15m', tf: '15m', c: madeUp() }];
if (existsSync('scratch-real')) for (const f of readdirSync('scratch-real').filter((x) => x.endsWith('.json'))) {
  const j = JSON.parse(readFileSync(`scratch-real/${f}`, 'utf8'));
  sets.push({ name: `real ${j.symbol} 15m`, tf: '15m', c: (j.m15 as Candle[]).filter((k) => k.time % 900 === 0) }, { name: `real ${j.symbol} daily`, tf: 'D', c: j.d });
}

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
type Sig = [number, boolean, number, number]; // candle, long, entry, stop
/** Each rule again, straight from its wording. `A` is the 14-candle ATR. Returns the signal at candle i, if any. */
const RULES: Record<string, (c: Candle[], i: number, A: number[], extra: any) => Sig | null> = {
  'inside-bar': (c, i) => {
    if (i < 2) return null; const mother = c[i - 2], quiet = c[i - 1];
    if (quiet.high > mother.high || quiet.low < mother.low) return null;
    return c[i].close > mother.high ? [i, true, c[i].close, mother.low] : c[i].close < mother.low ? [i, false, c[i].close, mother.high] : null;
  },
  nr7: (c, i) => {
    if (i < 7) return null; const seven = c.slice(i - 7, i).map((k) => k.high - k.low), mine = seven[6];
    if (seven.slice(0, 6).some((r) => r <= mine)) return null; // it must be the narrowest of the seven outright
    return c[i].close > c[i - 1].high ? [i, true, c[i].close, c[i - 1].low] : c[i].close < c[i - 1].low ? [i, false, c[i].close, c[i - 1].high] : null;
  },
  'prev-day-breakout': (c, i, A, x) => {
    const day = (k: number) => nyDay(c[k].time), today = day(i);
    const before = x.days as Map<number, { hi: number; lo: number }>, y = before.get(x.order[x.order.indexOf(today) - 1]);
    if (!y || !Number.isFinite(A[i])) return null;
    for (let k = i - 1; k >= 0 && day(k) === today; k--) if (Number.isFinite(A[k]) && (c[k].close > y.hi || c[k].close < y.lo)) return null; // not the first break today
    return c[i].close > y.hi ? [i, true, c[i].close, c[i].close - 1.5 * A[i]] : c[i].close < y.lo ? [i, false, c[i].close, c[i].close + 1.5 * A[i]] : null;
  },
  'squeeze-breakout': (c, i, A, x) => {
    if (i < 5 || x.sq.on[i]) return null;
    for (let k = i - 5; k < i; k++) if (!x.sq.on[k]) return null; // five squeezed candles in a row, straight before this one
    const m = x.sq.mom[i]; if (!Number.isFinite(m) || m === 0 || !Number.isFinite(A[i])) return null;
    return [i, m > 0, c[i].close, m > 0 ? c[i].close - 2 * A[i] : c[i].close + 2 * A[i]];
  },
  'adx-di-cross': (c, i, A, x) => {
    const d = x.dx; if (i < 1 || !(d.adx[i] > 20) || !Number.isFinite(d.plus[i - 1]) || !Number.isFinite(d.minus[i - 1]) || !Number.isFinite(A[i])) return null;
    return d.plus[i] > d.minus[i] && d.plus[i - 1] <= d.minus[i - 1] ? [i, true, c[i].close, c[i].close - 2 * A[i]] : d.minus[i] > d.plus[i] && d.minus[i - 1] <= d.plus[i - 1] ? [i, false, c[i].close, c[i].close + 2 * A[i]] : null;
  },
  'ichimoku-breakout': (c, i) => {
    const mid = (k: number, p: number) => { const w = c.slice(k - p + 1, k + 1); return (Math.max(...w.map((q) => q.high)) + Math.min(...w.map((q) => q.low))) / 2; };
    const cloud = (k: number) => { const a = (mid(k - 26, 9) + mid(k - 26, 26)) / 2, b = mid(k - 26, 52); return [Math.max(a, b), Math.min(a, b)]; }; // drawn 26 candles ahead
    const all = (k: number, up: boolean) => { const u = up ? 1 : -1, [t, b] = cloud(k), a = mid(k, 9), q = mid(k, 26); return u * (c[k].close - (up ? t : b)) > 0 && u * (a - q) > 0 && u * ((a + q) / 2 - mid(k, 52)) > 0 && u * (c[k].close - (up ? c[k - 26].high : c[k - 26].low)) > 0; };
    if (i < 77) return null;
    for (const up of [true, false]) { if (!all(i, up)) continue; let first = true; for (let k = i - 1; k >= 77; k--) { const [t, b] = cloud(k); if (up ? c[k].close <= t : c[k].close >= b) break; if (all(k, up)) { first = false; break; } } if (first) return [i, up, c[i].close, mid(i, 26)]; } // the first full agreement since price was last in the cloud
    return null;
  },
  'golden-cross': (c, i, A) => {
    if (i < 200 || !Number.isFinite(A[i])) return null;
    const avg = (k: number, p: number) => sum(c.slice(k - p + 1, k + 1).map((q) => q.close)) / p;
    const f = avg(i, 50), s = avg(i, 200), f1 = avg(i - 1, 50), s1 = avg(i - 1, 200);
    return f > s && f1 <= s1 ? [i, true, c[i].close, c[i].close - 3 * A[i]] : f < s && f1 >= s1 ? [i, false, c[i].close, c[i].close + 3 * A[i]] : null;
  },
  'turtle-soup': (c, i, A) => {
    if (i < 20) return null; const w = c.slice(i - 20, i);
    const lo = Math.min(...w.map((q) => q.low)), hi = Math.max(...w.map((q) => q.high));
    const loAge = 20 - w.map((q) => q.low).lastIndexOf(lo), hiAge = 20 - w.map((q) => q.high).lastIndexOf(hi); // candles since the earlier extreme was last made
    return c[i].low < lo && loAge >= 4 && c[i].close > lo ? [i, true, c[i].close, c[i].low - 0.05 * A[i]] : c[i].high > hi && hiAge >= 4 && c[i].close < hi ? [i, false, c[i].close, c[i].high + 0.05 * A[i]] : null;
  },
  'psar-flip': (c, i, _A, x) => {
    const s = x.sar; if (i < 1 || !Number.isFinite(s[i]) || !Number.isFinite(s[i - 1])) return null;
    const below = s[i] <= c[i].low, wasBelow = s[i - 1] <= c[i - 1].low; // dots at or under the candle = rising
    return below !== wasBelow ? [i, below, c[i].close, s[i]] : null;
  },
  'engulfing-extreme': (c, i) => {
    if (i < 19) return null; const a = c[i - 1], b = c[i], w = c.slice(i - 19, i + 1);
    const lo = Math.min(...w.map((q) => q.low)), hi = Math.max(...w.map((q) => q.high));
    if (a.close < a.open && b.close > b.open && b.open <= a.close && b.close >= a.open && Math.min(a.low, b.low) === lo) return [i, true, b.close, lo];
    if (a.close > a.open && b.close < b.open && b.open >= a.close && b.close <= a.open && Math.max(a.high, b.high) === hi) return [i, false, b.close, hi];
    return null;
  },
  'keltner-breakout': (c, i, _A, x) => {
    const A = x.a10;
    const e = x.ema20; if (i < 21 || !Number.isFinite(e[i - 1]) || !Number.isFinite(A[i - 1])) return null;
    return c[i].close > e[i] + 2 * A[i] && c[i - 1].close <= e[i - 1] + 2 * A[i - 1] ? [i, true, c[i].close, e[i]] : c[i].close < e[i] - 2 * A[i] && c[i - 1].close >= e[i - 1] - 2 * A[i - 1] ? [i, false, c[i].close, e[i]] : null;
  },
  'three-bar-pullback': (c, i, _A, x) => {
    if (i < 30) return null; const red = (k: number) => c[k].close < c[k].open, green = (k: number) => c[k].close > c[k].open;
    for (const long of [true, false]) {
      let third = -1; for (let k = i - 5; k < i; k++) if (long ? red(k) && red(k - 1) && red(k - 2) && x.trix[k] > x.trixLine[k] : green(k) && green(k - 1) && green(k - 2) && x.trix[k] < x.trixLine[k]) third = k;
      if (third < 0) continue; let first = -1; for (let k = i; k > third; k--) if (long ? c[k].close > c[third].high : c[k].close < c[third].low) first = k;
      if (first === i) { const w = c.slice(third - 2, i + 1); return [i, long, c[i].close, long ? Math.min(...w.map((q) => q.low)) : Math.max(...w.map((q) => q.high))]; }
    }
    return null;
  },
};
/** The indicator numbers some rules lean on, from the second, independent library where it has them. */
function extras(c: Candle[]) {
  const dx = { adx: [] as (number | null)[], plus: [] as (number | null)[], minus: [] as (number | null)[] }, lib = new L.ADX(14), e = new L.EMA(20), ps = new L.PSAR({ accelerationStep: 0.02, accelerationMax: 0.2 });
  const ema20: (number | null)[] = [], sar: (number | null)[] = [];
  for (const k of c) {
    const v = lib.add(k); dx.adx.push(v == null ? null : Number(v)); dx.plus.push(lib.pdi == null ? null : Number(lib.pdi) * 100); dx.minus.push(lib.mdi == null ? null : Number(lib.mdi) * 100);
    const m = e.add(k.close); ema20.push(m == null ? null : Number(m)); const s = ps.add(k); sar.push(s == null ? null : Number(s));
  }
  const days = new Map<number, { hi: number; lo: number }>();
  for (const k of c) { const d = nyDay(k.time), x = days.get(d) || { hi: -Infinity, lo: Infinity }; x.hi = Math.max(x.hi, k.high); x.lo = Math.min(x.lo, k.low); days.set(d, x); }
  // The library's numbers must agree with ours once the different start-up has washed out. The rules then read ours,
  // so a tie that differs in the fifteenth decimal place cannot flip a signal.
  const mine = adx(c, 14), myEma = ema(c.map((k) => k.close), 20), mySar = psar(c, 0.02, 0.2), from = Math.min(600, Math.floor(c.length / 2));
  const worst = { adx: 0, ema: 0, sar: 0 };
  for (let i = from; i < c.length; i++) {
    worst.adx = Math.max(worst.adx, Math.abs(mine.adx[i] - dx.adx[i]!), Math.abs(mine.plus[i] - dx.plus[i]!), Math.abs(mine.minus[i] - dx.minus[i]!));
    worst.ema = Math.max(worst.ema, (Math.abs(myEma[i] - ema20[i]!) / c[i].close) * 100); worst.sar = Math.max(worst.sar, (Math.abs(mySar[i].value - sar[i]!) / c[i].close) * 100);
  }
  // Wilder's rule (and TradingView's) is that when the move up equals the move down, neither counts. The library counts
  // both, so on prices with such ties its ADX drifts from ours; there the ADX is only compared on tie-free data.
  let ties = 0; for (let i = 1; i < c.length; i++) { const up = c[i].high - c[i - 1].high; if (up > 0 && up === c[i - 1].low - c[i].low) ties++; }
  // TRIX by hand: three 9-candle averages one on another, each started from a plain average, then the change in percent and its 3-candle average
  const over = (v: number[], n: number) => { const o: number[] = v.map(() => NaN), at = v.findIndex((q) => !Number.isNaN(q)); let m = 0; for (let k = at; k < v.length; k++) { const seen = k - at + 1; if (seen <= n) { m += v[k] / n; if (seen === n) o[k] = m; } else { m = (v[k] * 2 + m * (n - 1)) / (n + 1); o[k] = m; } } return o; };
  const smooth = over(over(over(c.map((k) => k.close), 9), 9), 9), trix = smooth.map((v, k) => (k ? ((v - smooth[k - 1]) / smooth[k - 1]) * 100 : NaN)), trixLine = over(trix, 3);
  return { trix, trixLine, ties, worst, dx: mine, ema20: myEma, sar: mySar.map((x) => x.value), sq: squeeze(c, 20, 2, 1.5, true), days, order: [...days.keys()], a10: atrCalc(c, 10) };
}

describe('strategy add-on files', () => {
  it('every file is a complete card, named after its id, and joins the list the app shows', () => {
    expect(PLUGS.length).toBeGreaterThanOrEqual(12);
    for (const { file, p } of PLUGS) {
      expect(p.id, file).toBe(file);
      expect(p.name.length).toBeGreaterThan(5); expect(p.group.length).toBeGreaterThan(3);
      expect(p.rule.length, `${file}: the rule must be spelled out`).toBeGreaterThan(120); expect(p.about.length).toBeGreaterThan(40);
      expect(/stop/i.test(p.rule), `${file}: the rule must say where the stop goes`).toBe(true);
      expect(STRATEGIES.get(p.id)).toBe(p); expect(SETUPS.filter((s) => s.id === p.id).length).toBe(1);
      expect(RULES[p.id], `${file}: has no rule check in this test yet`).toBeTypeOf('function');
    }
    expect(new Set(SETUPS.map((s) => s.id)).size).toBe(SETUPS.length);
  });
  it('a broken or repeated file cannot get in', () => {
    const n = SETUPS.length;
    registerStrategy({ ...PLUGS[0].p }); registerStrategy({ id: 'order-block' } as any); registerStrategy({ id: '', signals: () => [] } as any); registerStrategy(undefined as any);
    expect(SETUPS.length).toBe(n);
  });
});

for (const S of sets) describe(`strategy add-ons on ${S.name}`, () => {
  const c = S.c, A = atrCalc(c, 14), X = extras(c);
  it('the ADX, 20 EMA and parabolic SAR the rules lean on match the second library', () => { if (!X.ties) expect(X.worst.adx, 'ADX and DI, in points').toBeLessThan(0.02); expect(X.worst.ema, 'EMA, per cent of price').toBeLessThan(0.001); expect(X.worst.sar, 'SAR, per cent of price').toBeLessThan(0.001); });
  for (const { p } of PLUGS) {
    it(`${p.id}: gives exactly the signals its written rule gives`, () => {
      if (p.id === 'prev-day-breakout' && S.tf === 'D') { expect(p.signals({ candles: c, tf: 'D', atr: A })).toEqual([]); return; }
      const first = p.id === 'psar-flip' ? 5 : 0; // the SAR's first few dots are a start-up guess
      const got = p.signals({ candles: c, tf: S.tf, atr: A }).filter((s) => s.index >= first).map((s) => [s.index, s.long, s.entry, s.stop] as Sig);
      const want: Sig[] = []; for (let i = first; i < c.length; i++) { const s = RULES[p.id](c, i, A, X); if (s) want.push(s); }
      expect(got.map((s) => [s[0], s[1]]), 'which candles, and which side').toEqual(want.map((s) => [s[0], s[1]]));
      got.forEach((s, k) => { expect(s[2]).toBeCloseTo(want[k][2], 6); expect(Math.abs(s[3] - want[k][3]) / c[s[0]].close, 'stop').toBeLessThan(1e-9); });
      if (S.name.startsWith('made-up')) expect(got.length, `${p.id} never fired`).toBeGreaterThan(3);
    });
    it(`${p.id}: trades keep the honesty rules and never use candles that have not happened`, () => {
      const r = backtest(c, S.tf, { setup: p.id, withTrend: false }); if (!r) return; // too little history
      let lastExit = 0;
      for (const t of r.trades) {
        expect(Number.isFinite(t.r) && Number.isFinite(t.entry) && Number.isFinite(t.stop)).toBe(true);
        expect(t.long ? t.stop < t.entry : t.stop > t.entry, 'stop on the wrong side').toBe(true);
        expect(t.entryTime, 'two trades at once').toBeGreaterThanOrEqual(lastExit); lastExit = t.exitTime;
      }
      // signals worked out on the first part of the history are the same ones the full history gives for that part
      const cutAt = Math.floor(c.length * 0.7), part = p.signals({ candles: c.slice(0, cutAt), tf: S.tf, atr: atrCalc(c.slice(0, cutAt), 14) }), full = p.signals({ candles: c, tf: S.tf, atr: A }).filter((s) => s.index < cutAt);
      expect(part).toEqual(full);
    });
  }
});
