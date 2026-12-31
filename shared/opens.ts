// When each market opens: the one place that knows. Share indices open with their own exchange, currencies, metals and energy with
// London, crypto with the new day, and anything else (single shares, crops) when it starts trading again after being shut.
import { exchangeOf, sectionOf } from './markets';
import { CASH_START, localDate, sessionsBetween, zonedToUnix, type Session } from './sessions';

export interface CashHours { tz: string; open: string; close: (t: number) => string; name: string }
const fixed = (tz: string, open: string, close: string, name: string): CashHours => ({ tz, open, close: () => close, name });
/** The share market's own trading hours for an index. Everything else trades round the clock, so its day is the broker's day. */
export function cashHours(symbol: string): CashHours | null {
  const s = symbol.toUpperCase(); if (exchangeOf(symbol)) return null; // a share whose code starts like an index (GERN.US)
  if (/^AUS?200/.test(s)) return fixed('Australia/Sydney', '10:00', '16:00', 'Sydney');
  if (/^(US500|NAS100|US30|US2000|US400|US100)/.test(s)) return fixed('America/New_York', '09:30', '16:00', 'New York');
  if (/^UK100/.test(s)) return fixed('Europe/London', '08:00', '16:30', 'London');
  if (/^(GER|DE40|DE30|FRA40|EUSTX|EU50|SPA35|NETH25|SWI20|IT40)/.test(s)) return fixed('Europe/Berlin', '09:00', '17:30', 'Europe');
  if (/^(JPN225|JP225)/.test(s)) return { tz: 'Asia/Tokyo', open: '09:00', close: (t) => (t < 1730732400 ? '15:00' : '15:30'), name: 'Tokyo' }; // Tokyo began closing at 3:30pm on 5 November 2024
  if (/^HK50/.test(s)) return fixed('Asia/Hong_Kong', '09:30', '16:00', 'Hong Kong');
  return null;
}
/** More exchanges, for the opening lines on the chart. Hours from the exchanges' own sites (tsx.com, hkex.com.hk, sse.com.cn, sgx.com). */
function moreHours(symbol: string): CashHours | null {
  const s = symbol.toUpperCase(), ex = exchangeOf(symbol);
  if (ex) return ex === 'US' ? fixed('America/New_York', '09:30', '16:00', 'New York') : ex === 'AU' ? fixed('Australia/Sydney', '10:00', '16:00', 'Sydney') : null; // US shares can also trade outside the exchange's hours
  if (/^(SPX500|USTEC|VIX)/.test(s)) return fixed('America/New_York', '09:30', '16:00', 'New York');
  if (/^CA60/.test(s)) return fixed('America/Toronto', '09:30', '16:00', 'Toronto');
  if (/^(FR40|NL25|ESPIX)/.test(s)) return fixed('Europe/Berlin', '09:00', '17:30', 'Europe');
  if (/^(HK33|CHINAH|HSTECH)/.test(s)) return fixed('Asia/Hong_Kong', '09:30', '16:00', 'Hong Kong');
  if (/^CN50/.test(s)) return fixed('Asia/Shanghai', '09:30', '15:00', 'Shanghai');
  if (/^(SCI25|SG30)/.test(s)) return fixed('Asia/Singapore', '09:00', '17:00', 'Singapore');
  return null;
}

/** The choice an opening-line indicator offers. */
export const OWN_OPEN = 'the market’s own open';
export const OPEN_CHOICES = [OWN_OPEN, CASH_START];
const SHUT = 5 * 3600; // longer than any lunch break or nightly pause, shorter than any night an exchange is shut
type Bar = { time: number };
/** Sessions read off the candles: each one starts when trading resumes after the market was shut. The last has no end yet. */
function afterShut(src: Bar[], step: number): { open: number; close?: number }[] {
  const out: { open: number; close?: number }[] = [];
  for (let i = 1; i < src.length; i++) if (src[i].time - (src[i - 1].time + step) >= SHUT) { if (out.length) out[out.length - 1].close = src[i - 1].time + step; out.push({ open: src[i].time }); }
  return out;
}
function onClock(h: CashHours, from: number, to: number, everyDay = false): Session[] {
  const usual = h.close(to);
  return sessionsBetween(from, to, h.tz, h.open, usual, everyDay).map((s) => {
    const then = h.close(s.open); if (then === usual) return s;
    const d = localDate(h.tz, s.open), [hh, mm] = then.split(':').map(Number); return { open: s.open, close: zonedToUnix(h.tz, d.y, d.m, d.d, hh, mm) };
  });
}
function roundTheClock(symbol: string): 'crypto' | 'london' | null {
  if (exchangeOf(symbol)) return null; const kind = sectionOf(symbol);
  return kind === 'Crypto' ? 'crypto' : kind === 'Forex' || kind === 'Metals' || kind === 'Energy' || /^(USD|EUR|JPY|GBP|AUD|CAD|CHF|NZD|D)X/i.test(symbol) ? 'london' : null;
}
/** What opens, to follow "the first hour after". */
export function openWords(symbol: string): string {
  const own = cashHours(symbol) ?? moreHours(symbol), kind = own ? null : roundTheClock(symbol);
  return own ? `${own.name === 'Europe' ? 'Europe’s exchanges open' : `${own.name} opens`}` : kind === 'crypto' ? 'the new day begins (midnight UTC)' : kind === 'london' ? 'London opens' : 'it opens';
}
/** Every open of this market across these candles (`step` seconds each). `gap`: only opens that follow a close, so a price can jump there. */
export function opensOf(symbol: string, src: Bar[], step: number, use: 'hour' | 'gap', which: unknown = OWN_OPEN, cash = { tz: 'Australia/Sydney', open: '10:00', close: '16:00' }): { open: number; close?: number }[] {
  if (!src.length) return [];
  const from = src[0].time - (use === 'gap' ? 4 * 86400 : 0), to = src[src.length - 1].time + step;
  if (which === CASH_START) return sessionsBetween(from, to, cash.tz, cash.open, cash.close);
  const own = cashHours(symbol) ?? moreHours(symbol); if (own) return onClock(own, from, to);
  if (use === 'gap') return afterShut(src, step);
  const kind = roundTheClock(symbol);
  if (kind === 'crypto') return sessionsBetween(from, to, 'UTC', '00:00', '24:00', true);
  if (kind === 'london') return sessionsBetween(from, to, 'Europe/London', '08:00', '16:30');
  return afterShut(src, step);
}
