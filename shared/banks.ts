// The eight central banks that move the major currencies: when each one next decides, and what its rate is now.
// Meeting dates were read on 1 January 2027 from each bank's own page (addresses below). The Bank of Canada's and the Reserve Bank of New Zealand's
// sites refuse programs, so theirs were read from search results of those banks' own pages. Add next year's dates here when they are published.
import { zonedToUnix } from './sessions';

export interface Bank { id: string; name: string; short: string; currency: string; /** the code the BIS uses */ area: string; tz: string; h: number; m: number; /** the bank gives no time of day */ noTime?: boolean; rate: string; page: string; days: string }
export const BANKS: Bank[] = [
  { id: 'fed', name: 'US Federal Reserve', short: 'Fed', currency: 'USD', area: 'US', tz: 'America/New_York', h: 14, m: 0, rate: 'Federal funds target range', page: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm', days: '2027:0127,0317,0428,0609,0728,0915,1027,1117' },
  { id: 'rba', name: 'Reserve Bank of Australia', short: 'RBA', currency: 'AUD', area: 'AU', tz: 'Australia/Sydney', h: 14, m: 30, rate: 'Cash rate target', page: 'https://www.rba.gov.au/schedules-events/board-meeting-schedules.html', days: '2027:0209,0323,0504,0622,0810,0928,1102,1214' },
  { id: 'ecb', name: 'European Central Bank', short: 'ECB', currency: 'EUR', area: 'XM', tz: 'Europe/Berlin', h: 14, m: 15, rate: 'Deposit rate', page: 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html', days: '2027:0204,0318,0429,0610,0722,0909,1028,1216' },
  { id: 'boe', name: 'Bank of England', short: 'BoE', currency: 'GBP', area: 'GB', tz: 'Europe/London', h: 12, m: 0, rate: 'Bank Rate', page: 'https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates', days: '2027:0204,0318,0429,0617,0729,0916,1104,1216' },
  { id: 'boj', name: 'Bank of Japan', short: 'BoJ', currency: 'JPY', area: 'JP', tz: 'Asia/Tokyo', h: 12, m: 0, noTime: true, rate: 'Overnight rate target', page: 'https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm', days: '2027:0122,0318,0428,0611,0722,0922,1029,1217' },
  { id: 'boc', name: 'Bank of Canada', short: 'BoC', currency: 'CAD', area: 'CA', tz: 'America/Toronto', h: 9, m: 45, rate: 'Overnight rate target', page: 'https://www.bankofcanada.ca/monetary-policy/key-interest-rate/', days: '2027:0127,0303,0428,0602,0721,0908,1027,1208' },
  { id: 'snb', name: 'Swiss National Bank', short: 'SNB', currency: 'CHF', area: 'CH', tz: 'Europe/Zurich', h: 9, m: 30, rate: 'Policy rate', page: 'https://www.snb.ch/en/services-events/digital-services/event-schedule', days: '2027:0318,0624,0923,1216' },
  { id: 'rbnz', name: 'Reserve Bank of New Zealand', short: 'RBNZ', currency: 'NZD', area: 'NZ', tz: 'Pacific/Auckland', h: 14, m: 0, rate: 'Official cash rate', page: 'https://www.rbnz.govt.nz/news-and-events/how-we-release-information/ocr-decision-dates-and-financial-stability-report-dates-to-feb-2028', days: '2027:0210,0317,0505,0616,0804,0915,1027,1208' },
];
const kept = new Map<string, number[]>();
/** Every decision on the list for one bank, oldest first, in Unix seconds. */
export function decisions(b: Bank): number[] {
  let l = kept.get(b.id); if (l) return l;
  l = b.days.split(' ').flatMap((y) => { const [year, days] = y.split(':'); return days.split(',').map((d) => zonedToUnix(b.tz, +year, +d.slice(0, 2), +d.slice(2), b.h, b.m)); }); kept.set(b.id, l); return l;
}
export const nextDecision = (b: Bank, now: number): number | undefined => decisions(b).find((t) => t > now);

/** One bank's rate. `low` is the bottom of a range. `since` is the day the rate took effect, `was` the one before it. */
export interface RateNow { rate: number; low?: number; asOf: string; since?: string; was?: number; source: string }
export interface BankRow { id: string; name: string; short: string; currency: string; rateName: string; page: string; now?: RateNow; next?: number; noTime?: boolean; /** the rate three years ago, then every change since: day and rate */ steps: { day: string; rate: number }[] }
export interface BankBoard { at: number; rows: BankRow[]; problems: string[]; note?: string }
export const rateWords = (r: RateNow): string => (r.low !== undefined ? `${r.low.toFixed(2)} to ${r.rate.toFixed(2)}%` : `${r.rate.toFixed(2)}%`);
export function bankRows(rates: Partial<Record<string, RateNow>>, steps: Partial<Record<string, { day: string; rate: number }[]>>, now: number): BankRow[] {
  return BANKS.map((b) => ({ id: b.id, name: b.name, short: b.short, currency: b.currency, rateName: b.rate, page: b.page, now: rates[b.id], next: nextDecision(b, now), noTime: b.noTime, steps: steps[b.id] ?? [] })).sort((x, y) => (x.next ?? Infinity) - (y.next ?? Infinity));
}

/** Splits one line of a CSV file, minding quotes. */
export function cells(line: string, by = ','): string[] { const out: string[] = []; let c = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === by && !q) { out.push(c); c = ''; } else c += ch; } out.push(c); return out; }
/**
 * The BIS policy rate file: one line for each country, one column for each day. Gives each bank's latest day the rate on `from` and every change after it.
 * For the US the BIS gives the middle of the range, so that line is only used for the changes.
 */
export function parseBis(csv: string, from: string): Record<string, { asOf: string; rate: number; steps: { day: string; rate: number }[] }> {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/), head = cells(lines[0]), out: ReturnType<typeof parseBis> = {}, area = head.indexOf('REF_AREA'), freq = head.indexOf('FREQ'); if (area < 0 || freq < 0) throw new Error('the BIS file has changed');
  for (const l of lines.slice(1)) {
    const b = BANKS.find((x) => l.startsWith(`D,Daily,${x.area},`)); if (!b) continue; const c = cells(l); let last: number | undefined, asOf = ''; const steps: { day: string; rate: number }[] = [];
    for (let i = 0; i < head.length; i++) { if (!/^\d{4}-\d\d-\d\d$/.test(head[i]) || !c[i] || !Number.isFinite(+c[i])) continue; const r = +c[i]; if (head[i] >= from && !steps.length) steps.push({ day: head[i], rate: last ?? r }); if (r !== last && head[i] >= from && last !== undefined) steps.push({ day: head[i], rate: r }); last = r; asOf = head[i]; }
    if (last !== undefined) out[b.id] = { asOf, rate: last, steps };
  }
  return out;
}
/** The day a run of daily figures last changed, and what it was before. */
export function lastStep(v: { day: string; v: number }[]): { rate: number; asOf: string; since?: string; was?: number } | null {
  if (!v.length) return null; const end = v[v.length - 1]; for (let i = v.length - 1; i > 0; i--) if (v[i].v !== v[i - 1].v) return { rate: end.v, asOf: end.day, since: v[i].day, was: v[i - 1].v }; return { rate: end.v, asOf: end.day };
}

/** Which of two readings of one bank's rate is newer. Keeps the day it changed when only the older one knows it. */
export function newest(a: RateNow | undefined, b: RateNow | undefined): RateNow | undefined {
  if (!a || !b) return a ?? b; const n = b.asOf >= a.asOf ? b : a, o = n === a ? b : a; return n.since || n.rate !== o.rate ? n : { ...n, since: o.since, was: o.was };
}
/** A flag on the chart for each decision, unless the news calendar already has one for that bank's rate around then. */
export function bankMarks(have: { currency: string; time: number; title: string }[]): { title: string; currency: string; time: number; impact: string }[] {
  return BANKS.flatMap((b) => decisions(b).filter((t) => !have.some((e) => e.currency === b.currency && Math.abs(e.time - t) < 14 * 3600 && /rate|statement|policy/i.test(e.title))).map((time) => ({ title: `${b.name} rate decision${b.noTime ? ' (no set time, usually around midday Tokyo)' : ''}`, currency: b.currency, time, impact: 'High' })));
}
