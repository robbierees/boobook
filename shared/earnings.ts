// Earnings calendar: which companies report their results soon. From Finnhub's "Earnings Calendar" (free with a sign-up key).
// Field names are from Finnhub's own documentation: earningsCalendar[] with date, epsActual, epsEstimate, hour, quarter,
// revenueActual, revenueEstimate, symbol, year. `hour` is bmo (before market open), amc (after market close) or dmh (during market hours).
// The free plan covers US companies, one month back and what is coming.

export interface Earning { /** the company's name, where we know it */ name?: string; /** true when the date is the data provider's estimate, not one the company has confirmed */ estimated?: boolean; symbol: string; date: string; hour: 'bmo' | 'amc' | 'dmh' | ''; quarter: number | null; year: number | null; epsEstimate: number | null; epsActual: number | null; revenueEstimate: number | null; revenueActual: number | null }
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
export interface EarningsView {
  /** the dates come from Yahoo Finance, which is switched off */ yahooOff?: boolean;
  ready: boolean; note?: string; from: string; to: string; total: number; yours: Earning[]; coming: Earning[];
  /** the fifty largest ASX companies, by next reporting date (no key needed) */ asx?: Earning[];
  /** how far the company-by-company look-up has got, while it is still filling in */ loading?: { done: number; of: number };
  /** why the full US list is missing: 'needs-key' or a plain sentence */ usNote?: string;
}
export const COMPANY_DAYS = 90;
/** Where to ask for one company's next reporting date (Yahoo Finance's company calendar). The ticker is written Yahoo's way: BHP.AX, AAPL. */
export function companyUrl(ticker: string, crumb: string): string {
  return `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=calendarEvents&crumb=${encodeURIComponent(crumb)}`;
}
/**
 * Reads one company's answer: quoteSummary.result[0].calendarEvents.earnings with earningsDate[] (each { raw: seconds, fmt: 'YYYY-MM-DD' }),
 * isEarningsDateEstimate, earningsAverage.raw and revenueAverage.raw. Checked against real answers for BHP.AX, CBA.AX and AAPL.
 * Null when the company has no date listed.
 */
export function parseCompany(ticker: string, body: unknown, name?: string): Earning | null {
  const e = (body as any)?.quoteSummary?.result?.[0]?.calendarEvents?.earnings, d = Array.isArray(e?.earningsDate) ? e.earningsDate[0] : null;
  const date = typeof d?.fmt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.fmt) ? d.fmt : typeof d?.raw === 'number' ? new Date(d.raw * 1000).toISOString().slice(0, 10) : '';
  if (!date) return null;
  return { symbol: ticker.toUpperCase(), name, date, hour: '', estimated: e.isEarningsDateEstimate === true, quarter: null, year: null, epsEstimate: num(e.earningsAverage?.raw), epsActual: null, revenueEstimate: num(e.revenueAverage?.raw), revenueActual: null };
}
/** Company look-ups from today on, within `days`, soonest first. */
export function companyAhead(rows: (Earning | null | undefined)[], now: number, days = COMPANY_DAYS): Earning[] {
  const from = day(now), to = day(now + days * 86400000);
  return rows.filter((r): r is Earning => !!r && r.date >= from && r.date <= to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.symbol < b.symbol ? -1 : 1));
}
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

/**
 * A broker's share CFD written the way the reporting-date source writes it: TWE.AU -> TWE.AX, AAPL.US -> AAPL.
 * Null for anything that is not plainly a share (indices, currencies, metals).
 */
export function brokerShare(symbol: string): string | null {
  const s = String(symbol || '').toUpperCase(), au = /^([A-Z0-9]{2,6})\.AU$/.exec(s), us = /^([A-Z]{1,5})\.US$/.exec(s);
  return au ? `${au[1]}.AX` : us ? us[1] : null;
}
