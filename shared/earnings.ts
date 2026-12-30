// Earnings calendar: which companies report their results soon. From Finnhub's "Earnings Calendar" (free with a sign-up key).
// Field names are from Finnhub's own documentation: earningsCalendar[] with date, epsActual, epsEstimate, hour, quarter,
// revenueActual, revenueEstimate, symbol, year. `hour` is bmo (before market open), amc (after market close) or dmh (during market hours).
// The free plan covers US companies, one month back and what is coming.

export interface Earning { symbol: string; date: string; hour: 'bmo' | 'amc' | 'dmh' | ''; quarter: number | null; year: number | null; epsEstimate: number | null; epsActual: number | null; revenueEstimate: number | null; revenueActual: number | null }
export const HOUR_WORDS = { bmo: 'before the open', amc: 'after the close', dmh: 'during the day', '': 'time not given' } as const;
export const EARNINGS_DAYS = 14;

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
/** The address to ask for the next two weeks. The key is never part of it: it goes in a header. */
export function earningsUrl(now: number, days = EARNINGS_DAYS): string {
  return `https://finnhub.io/api/v1/calendar/earnings?from=${day(now)}&to=${day(now + days * 86400000)}`;
}
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Reads the answer. Rows without a symbol or a proper date are dropped. Everything is treated as plain data. */
export function parseEarnings(body: unknown): Earning[] {
  const list = (body as any)?.earningsCalendar;
  if (!Array.isArray(list)) return [];
  const out: Earning[] = [];
  for (const r of list) {
    const symbol = typeof r?.symbol === 'string' ? r.symbol.trim().toUpperCase() : '', date = typeof r?.date === 'string' ? r.date.slice(0, 10) : '';
    if (!/^[A-Z0-9.\-]{1,12}$/.test(symbol) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const hour = r.hour === 'bmo' || r.hour === 'amc' || r.hour === 'dmh' ? r.hour : '';
    out.push({ symbol, date, hour, quarter: num(r.quarter), year: num(r.year), epsEstimate: num(r.epsEstimate), epsActual: num(r.epsActual), revenueEstimate: num(r.revenueEstimate), revenueActual: num(r.revenueActual) });
  }
  return out;
}
export interface EarningsView { ready: boolean; note?: string; from: string; to: string; total: number; yours: Earning[]; coming: Earning[] }
/**
 * What the widget shows. `yours` are the companies you hold or have starred, soonest first. `coming` is everything from today on,
 * soonest first and, within a day, the biggest expected revenue first, so the well-known names lead. Capped at `limit`.
 */
export function earningsView(rows: Earning[], mine: string[], now: number, limit = 60): EarningsView {
  const today = day(now), want = new Set(mine.map((s) => s.toUpperCase()));
  const ahead = rows.filter((r) => r.date >= today).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (b.revenueEstimate ?? -1) - (a.revenueEstimate ?? -1) || (a.symbol < b.symbol ? -1 : 1)));
  return { ready: true, from: today, to: day(now + EARNINGS_DAYS * 86400000), total: ahead.length, yours: ahead.filter((r) => want.has(r.symbol)), coming: ahead.slice(0, limit) };
}
/** 91819000000 -> "91.8b" */
export function money(n: number | null): string {
  if (n === null) return '–';
  const a = Math.abs(n);
  return `${n < 0 ? '-' : ''}${a >= 1e9 ? `${(a / 1e9).toFixed(1)}b` : a >= 1e6 ? `${(a / 1e6).toFixed(0)}m` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : String(a)}`;
}
