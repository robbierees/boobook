// The Daytrader Zone rules, in plain code. The same rules as the TradingView script
// "Daytrader Zone" (daytrader_zone.pine), worked from 15-minute candles:
//   1. For each half hour of the cash session, the "usual distance" is how far price normally is from
//      the session open at that time, averaged over the last N sessions (earlier sessions only).
//   2. Upper edge = the higher of today's open and yesterday's close, plus that usual distance.
//      Lower edge = the lower of the two, minus it.
//   3. Daily trend is up when yesterday's close is above the average of the N session closes before it.
//   4. Long above the zone with the trend up, short below it with the trend down, flat otherwise and
//      flat at the session close. Price is only checked on the half hour, at the open of that candle.
//   5. Exit buffer: a trade is kept until price is inside the zone by more than a quarter of the 15-minute ATR.
//   6. Stop: half the average high-to-low range of the last 14 cash sessions, away from the entry.
// Nothing here looks at a candle that has not happened yet. It places no orders.
import type { Candle } from './types';
import type { Session } from './sessions';

export interface ZoneOpts { usual: number; trend: number; buffer: boolean; stop: boolean }
export interface ZoneTrade {
  side: 1 | -1; entryTime: number; entryPrice: number; stop?: number;
  exitTime?: number; exitPrice?: number; reason?: 'zone' | 'stop' | 'close'; resultPct?: number;
}
export interface ZoneSession {
  open: number; close: number;      // the session's clock times
  start: number;                    // time of the first candle inside it
  sessionOpen: number; prevClose?: number;
  trend: -1 | 0 | 1;
  stopDistance?: number;
  steps: { time: number; upper: number; lower: number }[]; // the zone, set at each half-hour check
  trades: ZoneTrade[];
  lastTime: number; lastClose: number;
}

const BUFFER_ATR = 0.25, STOP_SHARE = 0.5, ATR_LENGTH = 14, RANGE_LENGTH = 14, MAX_SLOTS = 40;
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

export function runZone(bars: Candle[], sessions: Session[], o: ZoneOpts): ZoneSession[] {
  const out: ZoneSession[] = [];
  const slotHist: number[][] = [];          // per half-hour slot, newest first
  const closes: number[] = [], ranges: number[] = [], trs: number[] = [];
  let si = 0, curIdx = -1, cur: ZoneSession | null = null;
  let holding: ZoneTrade | null = null;
  let hi = NaN, lo = NaN, upper = NaN, lower = NaN;

  const closeTrade = (time: number, price: number, reason: ZoneTrade['reason']) => {
    if (!holding) return;
    holding.exitTime = time; holding.exitPrice = price; holding.reason = reason;
    holding.resultPct = holding.side * (price / holding.entryPrice - 1) * 100;
    holding = null;
  };

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    // the 15-minute ATR from finished candles only: the 14 candles before this one
    if (i >= 2) { const p = bars[i - 1], pc = bars[i - 2].close; trs.push(Math.max(p.high, pc) - Math.min(p.low, pc)); if (trs.length > ATR_LENGTH) trs.shift(); }
    const atr = trs.length === ATR_LENGTH ? avg(trs) : NaN;

    while (si < sessions.length && sessions[si].close <= b.time) si++;
    const inSession = si < sessions.length && b.time >= sessions[si].open;

    // the session has ended: flat at the close
    if (cur && holding && (!inSession || si !== curIdx)) closeTrade(cur.lastTime, cur.lastClose, 'close');
    if (!inSession) continue;

    const first = si !== curIdx;
    if (first) {
      if (cur) {
        ranges.push(hi - lo); if (ranges.length > RANGE_LENGTH) ranges.shift();
        closes.push(cur.lastClose); if (closes.length > o.trend + 10) closes.shift();
      }
      const prevClose: number | undefined = cur ? cur.lastClose : undefined;
      let trend: -1 | 0 | 1 = 0;
      const n = closes.length;
      if (n >= o.trend + 1 && prevClose !== undefined) {
        const a = avg(closes.slice(n - 1 - o.trend, n - 1));
        trend = prevClose > a ? 1 : prevClose < a ? -1 : 0;
      }
      cur = {
        open: sessions[si].open, close: sessions[si].close, start: b.time, sessionOpen: b.open, prevClose, trend,
        stopDistance: ranges.length === RANGE_LENGTH ? STOP_SHARE * avg(ranges) : undefined,
        steps: [], trades: [], lastTime: b.time, lastClose: b.close,
      };
      out.push(cur); curIdx = si;
      hi = b.high; lo = b.low; upper = NaN; lower = NaN;
    }
    const s = cur!;

    // a half-hour check, at the open of this candle
    const minutesIn = Math.round((b.time - s.start) / 60);
    if (!first && minutesIn > 0 && minutesIn % 30 === 0 && s.prevClose !== undefined) {
      const slot = minutesIn / 30;
      if (slot < MAX_SLOTS) {
        const h = slotHist[slot] || (slotHist[slot] = []);
        if (h.length >= o.usual) {
          const usual = avg(h.slice(0, o.usual));
          upper = Math.max(s.sessionOpen, s.prevClose) * (1 + usual);
          lower = Math.min(s.sessionOpen, s.prevClose) * (1 - usual);
          s.steps.push({ time: b.time, upper, lower });
          let wanted = b.open > upper ? 1 : b.open < lower ? -1 : 0;
          if (wanted !== s.trend) wanted = 0;
          const side: number = holding ? holding.side : 0;
          let kept = false;
          if (o.buffer && holding && wanted !== side && !Number.isNaN(atr)) {
            const room = BUFFER_ATR * atr;
            kept = side > 0 ? b.open > upper - room : b.open < lower + room;
          }
          if (wanted !== side && !kept) {
            if (holding) closeTrade(b.time, b.open, 'zone');
            if (wanted !== 0 && (!o.stop || s.stopDistance !== undefined)) {
              holding = { side: wanted as 1 | -1, entryTime: b.time, entryPrice: b.open, stop: o.stop ? b.open - wanted * s.stopDistance! : undefined };
              s.trades.push(holding);
            }
          }
        }
        h.unshift(Math.abs(b.open / s.sessionOpen - 1)); // remembered for later sessions only
        if (h.length > o.usual) h.length = o.usual;
      }
    }

    // the stop can be hit at any time after the entry
    if (o.stop && holding && holding.stop !== undefined) {
      const t: ZoneTrade = holding;
      if ((t.side > 0 && b.low <= t.stop!) || (t.side < 0 && b.high >= t.stop!)) closeTrade(b.time, t.side > 0 ? Math.min(b.open, t.stop!) : Math.max(b.open, t.stop!), 'stop');
    }

    s.lastTime = b.time; s.lastClose = b.close;
    if (!first) { hi = Math.max(hi, b.high); lo = Math.min(lo, b.low); }
  }
  return out;
}

/** The cash session each index is read on. Anything unrecognised falls back to US hours. `tested` = one of the markets the rules were built on. */
export function zoneSessionFor(symbol: string, mode: string): { tz: string; open: string; close: string; tested: boolean } {
  const t = symbol.toUpperCase(), has = (...k: string[]) => k.some((x) => t.includes(x));
  const ger = has('GER', 'DE40', 'DE30', 'DAX'), us = has('NAS', 'US100', 'USTEC', 'NDX', 'US500', 'SPX', 'SP500');
  const tested = ger || us;
  if (mode.startsWith('US')) return { tz: 'America/New_York', open: '09:30', close: '16:00', tested };
  if (mode.startsWith('GER')) return { tz: 'Europe/Berlin', open: '09:00', close: '17:30', tested };
  if (ger || has('STX50', 'STOXX', 'EU50', 'SX5E')) return { tz: 'Europe/Berlin', open: '09:00', close: '17:30', tested };
  if (has('FRA40', 'CAC', 'PX1')) return { tz: 'Europe/Paris', open: '09:00', close: '17:30', tested };
  if (has('AUS200', 'AU200', 'XJO', 'AS51')) return { tz: 'Australia/Sydney', open: '10:00', close: '16:00', tested };
  if (has('UK100', 'FTSE', 'UKX')) return { tz: 'Europe/London', open: '08:00', close: '16:30', tested };
  if (has('JPN225', 'JP225', 'NI225', 'NKY')) return { tz: 'Asia/Tokyo', open: '09:00', close: '15:00', tested };
  if (has('HK50', 'HSI')) return { tz: 'Asia/Hong_Kong', open: '09:30', close: '16:00', tested };
  return { tz: 'America/New_York', open: '09:30', close: '16:00', tested };
}
