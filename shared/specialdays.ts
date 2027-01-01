// Days a share index does not behave as usual: the exchange is shut or closes early, big futures and options run out, or the index swaps companies.
// Closed days and early closes were read on 1 January 2027 from nyse.com, jpx.co.jp, hkex.com.hk, londonstockexchange.com and deutsche-boerse.com.
// The ASX bars programs from its site, so its days come from several published 2027 calendars that agree with each other.
// Expiry days follow each exchange's own rule, and index changes each index owner's rule. Where no rule could be confirmed, nothing is shown.
import { zonedToUnix } from './sessions';

export type DayKind = 'closed' | 'early' | 'expiry' | 'index';
export interface SpecialDay { ex: string; day: string; kind: DayKind; name: string; /** local clock time it closes */ at?: string }
export interface Exchange { id: string; name: string; index: string; tz: string; open: string; match: RegExp; closed: string; early: string }
export const DAYS_TO = '2027-12-31';
export const EXCHANGES: Exchange[] = [
  { id: 'AU', name: 'Australia', index: 'AUS200', tz: 'Australia/Sydney', open: '10:00', match: /^AUS?200/i, closed: '0101 New Year’s Day|0126 Australia Day|0326 Good Friday|0329 Easter Monday|0614 King’s Birthday|1227 Christmas Day holiday|1228 Boxing Day holiday', early: '1224 14:10 Christmas Eve|1231 14:10 New Year’s Eve' },
  { id: 'US', name: 'United States', index: 'US500', tz: 'America/New_York', open: '09:30', match: /^(US500|SPX500|NAS100|USTEC|US100|US30|US2000|US400)/i, closed: '0101 New Year’s Day|0118 Martin Luther King Jr Day|0215 Washington’s Birthday|0326 Good Friday|0531 Memorial Day|0618 Juneteenth holiday|0705 Independence Day holiday|0906 Labor Day|1125 Thanksgiving|1224 Christmas Day holiday', early: '1126 13:00 Day after Thanksgiving' },
  { id: 'JP', name: 'Japan', index: 'JPN225', tz: 'Asia/Tokyo', open: '09:00', match: /^(JPN225|JP225)/i, closed: '0101 New Year’s Day|0111 Coming of Age Day|0211 National Foundation Day|0223 Emperor’s Birthday|0322 Vernal Equinox holiday|0429 Showa Day|0503 Constitution Day|0504 Greenery Day|0505 Children’s Day|0719 Marine Day|0811 Mountain Day|0920 Respect for the Aged Day|0923 Autumnal Equinox|1011 Sports Day|1103 Culture Day|1123 Labor Thanksgiving Day|1231 Year-end holiday', early: '' },
  { id: 'HK', name: 'Hong Kong', index: 'HK50', tz: 'Asia/Hong_Kong', open: '09:30', match: /^(HK50|HK33|CHINAH|HSTECH)/i, closed: '0101 New Year’s Day|0208 Lunar New Year|0209 Lunar New Year|0326 Good Friday|0329 Easter Monday|0405 Ching Ming Festival|0513 Buddha’s Birthday|0609 Tuen Ng Festival|0701 Hong Kong SAR Day|0916 Day after Mid-Autumn Festival|1001 National Day|1008 Chung Yeung Festival|1227 Christmas holiday', early: '0205 12:00 Lunar New Year’s Eve|1224 12:00 Christmas Eve|1231 12:00 New Year’s Eve' },
  { id: 'UK', name: 'United Kingdom', index: 'UK100', tz: 'Europe/London', open: '08:00', match: /^UK100/i, closed: '0101 New Year’s Day|0326 Good Friday|0329 Easter Monday|0503 Early May holiday|0531 Spring holiday|0830 Summer holiday|1227 Christmas Day holiday|1228 Boxing Day holiday', early: '1224 12:30 Christmas Eve|1231 12:30 New Year’s Eve' },
  { id: 'DE', name: 'Germany', index: 'GER40', tz: 'Europe/Berlin', open: '09:00', match: /^(GER|DE40|DE30)/i, closed: '0101 New Year’s Day|0326 Good Friday|0329 Easter Monday|1224 Christmas Eve|1231 New Year’s Eve', early: '' },
];
export const exchangeFor = (symbol: string): Exchange | undefined => (/\.[A-Z]{2}(-\d+)?$/i.test(symbol) ? undefined : EXCHANGES.find((e) => e.match.test(symbol)));

const iso = (d: Date) => d.toISOString().slice(0, 10), date = (day: string) => new Date(`${day}T00:00:00Z`), step = (day: string, n: number) => iso(new Date(date(day).getTime() + n * 86400000));
const shut = new Map<string, Set<string>>();
const closedSet = (e: Exchange) => { let s = shut.get(e.id); if (!s) { s = new Set(e.closed.split('|').map((x) => `2027-${x.slice(0, 2)}-${x.slice(2, 4)}`)); shut.set(e.id, s); } return s; };
/** Is the exchange trading on this day? Only knows the year on the list. */
export const tradesOn = (e: Exchange, day: string) => { const w = date(day).getUTCDay(); return w !== 0 && w !== 6 && !closedSet(e).has(day) && !(day === LAST_DAY && SHUT_THEN.includes(e.id)); };
// The day before the list starts, so the first days of the year look back correctly. Sydney and Hong Kong's short day was checked against the broker's own candles.
const LAST_DAY = '2026-12-31', SHUT_THEN = ['JP', 'DE'];
/** The time an exchange closes early on this day, or undefined on an ordinary day. */
export const earlyClose = (e: Exchange, day: string): string | undefined => (day === LAST_DAY || day.startsWith('2027') ? e.early.split('|').find((x) => x && x.slice(0, 4) === day.slice(5, 7) + day.slice(8, 10))?.slice(5, 10) : undefined);
/** The sessions an exchange has held lately, newest first, including one running now. `usual` gives an ordinary close from its open. */
export function lastSessions(e: Exchange, now: number, usual: (open: number) => number): { open: number; close: number }[] {
  const out: { open: number; close: number }[] = [], on = (day: string, hm: string) => { const [y, mo, d] = day.split('-').map(Number), [h, m] = hm.split(':').map(Number); return zonedToUnix(e.tz, y, mo, d, h, m); };
  for (let i = 0, day = dayIn(e.tz, now); i < 14; i++, day = step(day, -1)) { if (!tradesOn(e, day)) continue; const open = on(day, e.open), early = earlyClose(e, day); if (open <= now) out.push({ open, close: early ? on(day, early) : usual(open) }); }
  return out;
}
const onOrBefore = (e: Exchange, day: string) => { while (!tradesOn(e, day)) day = step(day, -1); return day; }, onOrAfter = (e: Exchange, day: string) => { while (!tradesOn(e, day)) day = step(day, 1); return day; };
/** The nth weekday of a month: 5 is Friday. */
export function nth(year: number, month: number, weekday: number, n: number): string { const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); return iso(new Date(Date.UTC(year, month - 1, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7))); }

let all: SpecialDay[] | null = null;
export function specialDays(): SpecialDay[] {
  if (all) return all; const out: SpecialDay[] = [], Y = 2027;
  for (const e of EXCHANGES) {
    for (const x of e.closed.split('|')) out.push({ ex: e.id, day: `${Y}-${x.slice(0, 2)}-${x.slice(2, 4)}`, kind: 'closed', name: x.slice(5) });
    if (e.early) for (const x of e.early.split('|')) out.push({ ex: e.id, day: `${Y}-${x.slice(0, 2)}-${x.slice(2, 4)}`, kind: 'early', at: x.slice(5, 10), name: x.slice(11) });
    for (const m of [3, 6, 9, 12]) {
      const third = nth(Y, m, 5, 3);
      if (e.id === 'AU') out.push({ ex: 'AU', day: onOrBefore(e, nth(Y, m, 4, 3)), kind: 'expiry', name: 'Share price index futures expire' });
      if (e.id === 'US') out.push({ ex: 'US', day: onOrBefore(e, third), kind: 'expiry', name: 'Quarterly futures and options expire' });
      if (e.id === 'UK') out.push({ ex: 'UK', day: onOrBefore(e, third), kind: 'expiry', name: 'FTSE 100 futures expire' });
      if (e.id === 'DE') out.push({ ex: 'DE', day: onOrBefore(e, third), kind: 'expiry', name: 'DAX futures expire' });
      if (e.id === 'JP') out.push({ ex: 'JP', day: onOrBefore(e, nth(Y, m, 5, 2)), kind: 'expiry', name: 'Nikkei 225 futures settle at the open' });
      if (e.id === 'AU') out.push({ ex: 'AU', day: onOrAfter(e, step(third, 3)), kind: 'index', name: 'S&P/ASX 200 changes take effect' });
      if (e.id === 'US') out.push({ ex: 'US', day: onOrAfter(e, step(third, 3)), kind: 'index', name: m === 12 ? 'S&P 500 and yearly Nasdaq-100 changes take effect' : 'S&P 500 changes take effect' });
      if (e.id === 'UK') out.push({ ex: 'UK', day: onOrAfter(e, step(third, 3)), kind: 'index', name: 'FTSE 100 changes take effect' });
    }
    if (e.id === 'JP') for (const m of [4, 10]) out.push({ ex: 'JP', day: onOrAfter(e, `${Y}-${String(m).padStart(2, '0')}-01`), kind: 'index', name: 'Nikkei 225 changes take effect' });
    if (e.id === 'HK') for (let m = 1; m <= 12; m++) { const end = onOrBefore(e, iso(new Date(Date.UTC(Y, m, 0)))); out.push({ ex: 'HK', day: onOrBefore(e, step(end, -1)), kind: 'expiry', name: 'Hang Seng futures: last trading day' }); }
  }
  const order: DayKind[] = ['closed', 'early', 'expiry', 'index'];
  return (all = out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : order.indexOf(a.kind) - order.indexOf(b.kind) || a.ex.localeCompare(b.ex))));
}
/** Today's date on an exchange's own clock. */
export function dayIn(tz: string, now: number): string { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now * 1000)); }
/** What is coming, each exchange judged by its own clock. */
export const daysAhead = (now: number, ex?: string, count = 60): SpecialDay[] => specialDays().filter((d) => (!ex || d.ex === ex) && d.day >= dayIn(EXCHANGES.find((e) => e.id === d.ex)!.tz, now)).slice(0, count);
/** When this exchange next opens, skipping weekends and its closed days. */
export function nextOpen(e: Exchange, now: number): number | undefined {
  const [h, m] = e.open.split(':').map(Number); let day = dayIn(e.tz, now);
  for (let i = 0; i < 20; i++, day = step(day, 1)) { if (day > DAYS_TO) return undefined; if (!tradesOn(e, day)) continue; const [y, mo, d] = day.split('-').map(Number), t = zonedToUnix(e.tz, y, mo, d, h, m); if (t > now) return t; }
  return undefined;
}
export const KIND_WORDS: Record<DayKind, string> = { closed: 'Closed', early: 'Closes early', expiry: 'Expiry', index: 'Index change' };
/** The holiday an exchange is closed for on its own date at that moment, if there is one. */
export function holidayOn(ex: string, t: number): string | undefined { const e = EXCHANGES.find((x) => x.id === ex); return e && specialDays().find((d) => d.ex === ex && d.kind === 'closed' && d.day === dayIn(e.tz, t))?.name; }
