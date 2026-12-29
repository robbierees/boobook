import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { runZone, zoneSessionFor } from '../shared/zone';
import { sessionsBetween } from '../shared/sessions';
import type { Candle } from '../shared/types';

// The original TradingView script (daytrader_zone.pine), carried over statement by statement, in the order the
// script runs them on each bar of a 15-minute chart: same variables, same history table, same "bar before" tests.
// Boobook's own Daytrader Zone (shared/zone.ts) is written a different way round. Run on the same candles the two
// must give the same zone on every half hour, the same daily trend and the same trades, to the cent.
interface Out { edges: Map<number, [number, number]>; trend: Map<number, number>; trades: { side: number; entryTime: number; entryPrice: number; stop: number; exitTime?: number; exitPrice?: number; how?: string }[] }
function pine(bars: Candle[], tz: string, hours: [string, string], usualLength = 14, trendLength = 20, useBuffer = true, useStop = true): Out {
  const BUFFER_ATR = 0.25, STOP_SHARE = 0.5, ATR_LENGTH = 14, RANGE_LENGTH = 14, MAX_SLOTS = 40, na = (x: number) => Number.isNaN(x);
  const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const inSess = (t: number) => { const s = hhmm.format(new Date(t * 1000)); return s >= hours[0] && s < hours[1]; };
  const slotHistory: number[][] = Array.from({ length: MAX_SLOTS }, () => new Array<number>(usualLength).fill(NaN));
  const closes: number[] = [], ranges: number[] = [], trueRanges: number[] = [];
  let sessionOpen = NaN, sessionStart = NaN, previousClose = NaN, lastInSession = NaN, upperEdge = NaN, lowerEdge = NaN, dailyTrend = 0, holding = 0, entryPrice = NaN;
  let stopPrice = NaN, stopDistance = NaN, sessionHigh = NaN, sessionLow = NaN, prevClose15 = NaN, aggHigh = NaN, aggLow = NaN, aggClose = NaN, aggBucket = NaN, wasIn = false, lastInTime = NaN;
  const out: Out = { edges: new Map(), trend: new Map(), trades: [] };
  const shut = (time: number, price: number, how: string) => { const t = out.trades[out.trades.length - 1]; t.exitTime = time; t.exitPrice = price; t.how = how; };
  for (const b of bars) {
    const { time, open, high, low, close } = b, inSession = inSess(time), firstBar = inSession && !wasIn, afterClose = !inSession && wasIn;
    // the 15-minute ATR, from finished 15-minute candles only
    const bucket = Math.floor(time / 900);
    if (na(aggBucket) || bucket !== aggBucket) {
      if (!na(aggBucket)) { if (!na(prevClose15)) trueRanges.push(Math.max(aggHigh, prevClose15) - Math.min(aggLow, prevClose15)); prevClose15 = aggClose; }
      aggBucket = bucket; aggHigh = high; aggLow = low;
    } else { aggHigh = Math.max(aggHigh, high); aggLow = Math.min(aggLow, low); }
    aggClose = close;
    while (trueRanges.length > ATR_LENGTH) trueRanges.shift();
    const atrNow = trueRanges.length === ATR_LENGTH ? trueRanges.reduce((x, y) => x + y, 0) / ATR_LENGTH : NaN;
    // the session has ended (the bar after the last session bar)
    if (afterClose && holding !== 0) { shut(lastInTime, lastInSession, 'close'); holding = 0; }
    // a new session starts
    if (firstBar) {
      if (holding !== 0) { shut(lastInTime, lastInSession, 'close'); holding = 0; }
      if (!na(sessionHigh)) { ranges.push(sessionHigh - sessionLow); if (ranges.length > RANGE_LENGTH) ranges.shift(); }
      stopDistance = ranges.length === RANGE_LENGTH ? STOP_SHARE * (ranges.reduce((x, y) => x + y, 0) / RANGE_LENGTH) : NaN;
      sessionHigh = high; sessionLow = low;
      if (!na(lastInSession)) { closes.push(lastInSession); previousClose = lastInSession; if (closes.length > trendLength + 10) closes.shift(); }
      sessionOpen = open; sessionStart = time; upperEdge = NaN; lowerEdge = NaN; dailyTrend = 0;
      const n = closes.length;
      if (n >= trendLength + 1) { let total = 0; for (let i = n - 1 - trendLength; i <= n - 2; i++) total += closes[i]; const average = total / trendLength; dailyTrend = previousClose > average ? 1 : previousClose < average ? -1 : 0; }
      out.trend.set(time, dailyTrend);
    }
    // a half-hour check
    const minutesIn = inSession && !na(sessionStart) ? Math.round((time - sessionStart) / 60) : 0;
    const isCheck = inSession && !firstBar && minutesIn > 0 && minutesIn % 30 === 0;
    if (isCheck && !na(sessionOpen) && !na(previousClose)) {
      const slot = Math.round(minutesIn / 30);
      if (slot < MAX_SLOTS) {
        let total = 0, have = 0;
        for (let j = 0; j <= usualLength - 1; j++) { const v = slotHistory[slot][j]; if (!na(v)) { total += v; have += 1; } }
        if (have === usualLength) {
          const usual = total / usualLength;
          upperEdge = Math.max(sessionOpen, previousClose) * (1 + usual); lowerEdge = Math.min(sessionOpen, previousClose) * (1 - usual);
          out.edges.set(time, [upperEdge, lowerEdge]);
          let wanted = open > upperEdge ? 1 : open < lowerEdge ? -1 : 0;
          if (wanted !== dailyTrend) wanted = 0;
          let kept = false;
          if (useBuffer && holding !== 0 && wanted !== holding && !na(atrNow)) { const room = BUFFER_ATR * atrNow; kept = holding > 0 ? open > upperEdge - room : open < lowerEdge + room; }
          if (wanted !== holding && !kept) {
            if (holding !== 0) { shut(time, open, 'zone'); holding = 0; }
            if (wanted !== 0 && (!useStop || !na(stopDistance))) { holding = wanted; entryPrice = open; stopPrice = useStop ? open - wanted * stopDistance : NaN; out.trades.push({ side: wanted, entryTime: time, entryPrice, stop: stopPrice }); }
          }
        }
        for (let j = usualLength - 1; j >= 1; j--) slotHistory[slot][j] = slotHistory[slot][j - 1];
        slotHistory[slot][0] = Math.abs(open / sessionOpen - 1);
      }
    }
    // the stop, hit at any time after the entry
    if (useStop && inSession && holding !== 0 && !na(stopPrice)) {
      if ((holding > 0 && low <= stopPrice) || (holding < 0 && high >= stopPrice)) { shut(time, holding > 0 ? Math.min(open, stopPrice) : Math.max(open, stopPrice), 'stop'); holding = 0; }
    }
    if (inSession) { lastInSession = close; lastInTime = time; if (!firstBar) { sessionHigh = Math.max(sessionHigh, high); sessionLow = Math.min(sessionLow, low); } }
    wasIn = inSession;
  }
  return out;
}

function madeUp(): Candle[] {
  let p = 5000, seed = 5; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), out: Candle[] = [];
  for (let t = 1699833600; out.length < 9000; t += 900) { // a 24-hour market, weekdays only, with trending and quiet stretches
    if ([0, 6].includes(new Date(t * 1000).getUTCDay())) continue;
    const o = p; p += (rnd() - 0.5 + 0.06 * Math.sin(out.length / 700)) * 9 * (1 + 2 * Math.abs(Math.sin(out.length / 53))) + (out.length % 61 === 0 ? (rnd() - 0.5) * 160 : 0); // now and then a sharp jolt, so stops get hit
    out.push({ time: t, open: o, high: Math.max(o, p) + rnd() * 4, low: Math.min(o, p) - rnd() * 4, close: p, volume: 1 });
  }
  return out;
}
const sets: { name: string; bars: Candle[]; symbol: string }[] = [{ name: 'made-up US index', bars: madeUp(), symbol: 'US500' }, { name: 'made-up GER40', bars: madeUp(), symbol: 'GER40' }];
// Only round-the-clock candles (index CFDs and futures, which is what a broker gives). On a chart that shows nothing but
// the cash session the original script never sees a bar outside the session, so it never starts a second session;
// Boobook splits sessions by the exchange's clock and so works there too (see the last test in this file).
const SYM: Record<string, string> = { es: 'US500', nq: 'NAS100' };
if (existsSync('scratch-real')) for (const f of readdirSync('scratch-real').filter((x) => x.endsWith('.json'))) {
  const j = JSON.parse(readFileSync(`scratch-real/${f}`, 'utf8')); if (SYM[j.name]) sets.push({ name: `real ${j.symbol}`, bars: (j.m15 as Candle[]).filter((c) => c.time % 900 === 0), symbol: SYM[j.name] });
}

for (const S of sets) for (const [buffer, stop] of [[true, true], [false, false], [true, false], [false, true]] as const) describe(`Daytrader Zone against the original TradingView script: ${S.name}, buffer ${buffer ? 'on' : 'off'}, stop ${stop ? 'on' : 'off'}`, () => {
  const cfg = zoneSessionFor(S.symbol, 'Auto (from the market)');
  const theirs = pine(S.bars, cfg.tz, [cfg.open, cfg.close], 14, 20, buffer, stop);
  const ours = runZone(S.bars, sessionsBetween(S.bars[0].time, S.bars[S.bars.length - 1].time + 900, cfg.tz, cfg.open, cfg.close), { usual: 14, trend: 20, buffer, stop });
  it('the same zone on every half hour', () => {
    const mine = new Map<number, [number, number]>(); for (const s of ours) for (const st of s.steps) mine.set(st.time, [st.upper, st.lower]);
    expect(mine.size).toBe(theirs.edges.size); expect(mine.size).toBeGreaterThan(50);
    for (const [t, [u, l]] of theirs.edges) { expect(mine.get(t)![0]).toBeCloseTo(u, 9); expect(mine.get(t)![1]).toBeCloseTo(l, 9); }
  });
  it('the same daily trend at every session open', () => {
    expect(ours.length).toBe(theirs.trend.size);
    for (const s of ours) expect(s.trend).toBe(theirs.trend.get(s.start));
  });
  it('the same trades: side, entry, stop, exit and reason', () => {
    const mine = ours.flatMap((s) => s.trades).map((t) => ({ side: t.side as number, entryTime: t.entryTime, entryPrice: t.entryPrice, stop: t.stop ?? NaN, exitTime: t.exitTime, exitPrice: t.exitPrice, how: t.reason as string | undefined }));
    expect(mine).toEqual(theirs.trades);
    if (S.name.startsWith('made-up')) {
      expect(mine.length).toBeGreaterThan(5);
      const how = new Set(mine.map((t) => t.how)); // every way out is exercised: back in the zone, the session close and (when on) the stop
      expect(how.has('zone') && how.has('close')).toBe(true); if (stop && S.symbol === 'US500') expect(how.has('stop')).toBe(true);
    }
  });
});

describe('Daytrader Zone on a chart that shows only the cash session', () => {
  it('still starts a new session every day (the original script cannot)', () => {
    const cfg = zoneSessionFor('US500', 'Auto (from the market)'), hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: cfg.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const cash = madeUp().filter((b) => { const t = hhmm.format(new Date(b.time * 1000)); return t >= cfg.open && t < cfg.close; });
    const ours = runZone(cash, sessionsBetween(cash[0].time, cash[cash.length - 1].time + 900, cfg.tz, cfg.open, cfg.close), { usual: 14, trend: 20, buffer: true, stop: true });
    expect(ours.length).toBeGreaterThan(80);
    expect(pine(cash, cfg.tz, [cfg.open, cfg.close]).trend.size).toBe(1);
    // and it gives the same answers as it does on the round-the-clock candles those came from
    const full = madeUp(), whole = runZone(full, sessionsBetween(full[0].time, full[full.length - 1].time + 900, cfg.tz, cfg.open, cfg.close), { usual: 14, trend: 20, buffer: false, stop: false });
    const cashOnly = runZone(cash, sessionsBetween(cash[0].time, cash[cash.length - 1].time + 900, cfg.tz, cfg.open, cfg.close), { usual: 14, trend: 20, buffer: false, stop: false });
    expect(cashOnly.flatMap((x) => x.steps)).toEqual(whole.flatMap((x) => x.steps));
    expect(cashOnly.map((x) => x.trend)).toEqual(whole.map((x) => x.trend));
  });
});
