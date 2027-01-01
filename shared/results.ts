// How a piece of economic news came out against what was expected. The forecast is the one saved before the release from the weekly calendar.
// The result comes from the official statistics office, never from the calendar. A result is only used when it is for the month or week the release was about.
export interface Measure { currency: string; title: RegExp; name: string; /** where the figure lives */ from: 'fred' | 'ons' | 'eurostat'; id: string; how: 'level' | 'pct' | 'yoy' | 'diff'; /** what the series is divided by to match the calendar's unit */ per?: number; unit: '%' | 'K' | 'M'; digits: number; /** which month the release is about, counted back from the month it comes out in */ back: number | 'week' | 'quarter' | 'flash' | 'late'; source: string }
const US = 'St Louis Fed, from the US statistics offices', UK = 'UK Office for National Statistics', EU = 'Eurostat';
const us = (title: RegExp, name: string, id: string, how: Measure['how'], x: Partial<Measure> = {}): Measure => ({ currency: 'USD', title, name, from: 'fred', id, how, unit: '%', digits: 1, back: 1, source: US, ...x });
export const MEASURES: Measure[] = [
  us(/^cpi m\/m$/i, 'Inflation, month', 'CPIAUCSL', 'pct'), us(/^cpi y\/y$/i, 'Inflation, year', 'CPIAUCNS', 'yoy'), us(/^core cpi m\/m$/i, 'Inflation without food and energy, month', 'CPILFESL', 'pct'), us(/^core cpi y\/y$/i, 'Inflation without food and energy, year', 'CPILFENS', 'yoy'),
  us(/^non-farm employment change$/i, 'New jobs', 'PAYEMS', 'diff', { unit: 'K', digits: 0 }), us(/^unemployment rate$/i, 'Unemployment', 'UNRATE', 'level'), us(/^average hourly earnings m\/m$/i, 'Hourly pay, month', 'CES0500000003', 'pct'),
  us(/^ppi m\/m$/i, 'Producer prices, month', 'PPIFIS', 'pct'), us(/^core ppi m\/m$/i, 'Producer prices without food and energy, month', 'PPIFES', 'pct'), us(/^core pce price index m\/m$/i, 'Core PCE inflation, month', 'PCEPILFE', 'pct', { back: 'late' }),
  us(/^retail sales m\/m$/i, 'Retail sales, month', 'RSAFS', 'pct'), us(/^jolts job openings$/i, 'Job openings', 'JTSJOL', 'level', { per: 1000, unit: 'M', digits: 2, back: 'late' }), us(/^unemployment claims$/i, 'New jobless claims, week', 'ICSA', 'level', { per: 1000, unit: 'K', digits: 0, back: 'week' }), us(/^(advance|prelim|final) gdp q\/q$/i, 'Economic growth, quarter', 'A191RL1Q225SBEA', 'level', { back: 'quarter' }),
  { currency: 'GBP', title: /^cpi y\/y$/i, name: 'Inflation, year', from: 'ons', id: 'economy/inflationandpriceindices/timeseries/d7g7/mm23', how: 'level', unit: '%', digits: 1, back: 1, source: UK },
  { currency: 'GBP', title: /^core cpi y\/y$/i, name: 'Inflation without food and energy, year', from: 'ons', id: 'economy/inflationandpriceindices/timeseries/dko8/mm23', how: 'level', unit: '%', digits: 1, back: 1, source: UK },
  { currency: 'GBP', title: /^unemployment rate$/i, name: 'Unemployment', from: 'ons', id: 'employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgsx/lms', how: 'level', unit: '%', digits: 1, back: 3, source: UK },
  { currency: 'EUR', title: /^cpi flash estimate y\/y$/i, name: 'Inflation, year', from: 'eurostat', id: 'prc_hicp_minr?geo=EA&coicop18=TOTAL&unit=RCH_A', how: 'level', unit: '%', digits: 1, back: 'flash', source: EU },
  { currency: 'EUR', title: /^final cpi y\/y$/i, name: 'Inflation, year', from: 'eurostat', id: 'prc_hicp_minr?geo=EA&coicop18=TOTAL&unit=RCH_A', how: 'level', unit: '%', digits: 1, back: 1, source: EU },
  { currency: 'EUR', title: /^unemployment rate$/i, name: 'Unemployment', from: 'eurostat', id: 'une_rt_m?geo=EA21&s_adj=SA&age=TOTAL&unit=PC_ACT&sex=T', how: 'level', unit: '%', digits: 1, back: 'late', source: EU },
];
export const measureOf = (e: { title: string; currency: string }): Measure | undefined => MEASURES.find((m) => m.currency === e.currency && m.title.test(e.title));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** The month, quarter or week a release is about, as the series names it: the first day of the month or quarter, or the Saturday a week ended. */
export function periodFor(m: Measure, time: number): string {
  const d = new Date(time * 1000), y = d.getUTCFullYear(), mo = d.getUTCMonth(), day = d.getUTCDate();
  if (m.back === 'week') { const s = new Date(Date.UTC(y, mo, day)); return iso(s.getTime() - ((s.getUTCDay() + 1) % 7 || 7) * 86400000); }
  if (m.back === 'quarter') return iso(Date.UTC(y, Math.floor(mo / 3) * 3 - 3, 1));
  const back = m.back === 'flash' ? (day >= 25 ? 0 : 1) : m.back === 'late' ? (day >= 20 ? 1 : 2) : m.back; return iso(Date.UTC(y, mo - back, 1));
}
/** Works a figure out from the official series, or null when that period is not out yet. */
export function valueFor(m: Measure, series: { day: string; v: number }[], period: string): number | null {
  const i = series.findIndex((x) => x.day === period); if (i < 0) return null; const v = series[i].v, b = (n: number) => series.find((x) => x.day === iso(Date.UTC(+period.slice(0, 4), +period.slice(5, 7) - 1 - n, 1)))?.v; let r: number | undefined = v;
  if (m.how === 'pct') { const p = b(1); r = p ? (v / p - 1) * 100 : undefined; } if (m.how === 'yoy') { const p = b(12); r = p ? (v / p - 1) * 100 : undefined; } if (m.how === 'diff') { const p = b(1); r = p === undefined ? undefined : v - p; }
  return r === undefined ? null : +(r / (m.per ?? 1)).toFixed(m.digits);
}
export const parseFredDays = (csv: string) => csv.split(/\r?\n/).flatMap((l) => { const [d, v] = l.split(','); return /^\d{4}-\d\d-\d\d$/.test(d) && v && Number.isFinite(+v) ? [{ day: d, v: +v }] : []; });
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const parseOns = (j: any) => (Array.isArray(j?.months) ? j.months : []).flatMap((x: any) => { const m = /^(\d{4}) ([A-Z]{3})/.exec(String(x?.date ?? '').toUpperCase()), k = m ? MON.indexOf(m[2]) : -1, v = Number(x?.value); return m && k >= 0 && x.value !== '' && Number.isFinite(v) ? [{ day: `${m[1]}-${String(k + 1).padStart(2, '0')}-01`, v }] : []; }) as { day: string; v: number }[];
/** Eurostat's answer, when only the month varies. */
export function parseEurostat(j: any): { day: string; v: number }[] { const t = j?.dimension?.time?.category?.index ?? {}, size: number[] = j?.size ?? []; if (size.slice(0, -1).some((n) => n !== 1)) return []; return Object.entries(t as Record<string, number>).flatMap(([k, i]) => { const v = j?.value?.[i]; return /^\d{4}-\d\d$/.test(k) && typeof v === 'number' ? [{ day: `${k}-01`, v }] : []; }).sort((a, b) => (a.day < b.day ? -1 : 1)); }

/** "188K", "0.3%" or "7.55M" as a number, when it is in the unit expected. */
export function amount(s: string | undefined, unit: Measure['unit']): number | null { const m = /^(-?[\d.,]+)\s*([%KMBT]?)$/.exec((s ?? '').trim()); if (!m || m[2] !== unit) return null; const v = +m[1].replace(/,/g, ''); return Number.isFinite(v) ? v : null; }
export const figure = (v: number, m: { unit: string; digits: number }) => `${v.toFixed(m.digits)}${m.unit}`;
export interface Result { key: string; time: number; currency: string; title: string; name: string; impact: string; unit: string; digits: number; forecast: number | null; previous: number | null; actual?: number; /** when this copy first had the result, Unix seconds */ foundAt?: number; source: string; /** price move in the hour after, in % */ move?: { symbol: string; pct: number } }
export interface ResultsPage { at: number; rows: Result[]; /** releases coming up that will be filled in */ next: { time: number; currency: string; name: string; forecast: number | null; unit: string; digits: number }[]; problems: string[]; note?: string }
export const against = (r: Pick<Result, 'actual' | 'forecast' | 'digits'>): number | null => (r.actual === undefined || r.forecast === null ? null : +(r.actual - r.forecast).toFixed(r.digits));
type Kept = { title: string; currency: string; time: number; impact: string; forecast?: string; previous?: string; seen?: number };
/** The last forecast written down before each release came out. One written down afterwards is not used: it could have been changed. */
export function savedForecasts(kept: Kept[], from: number, to: number): { e: Kept; m: Measure }[] {
  const best = new Map<string, { e: Kept; m: Measure }>();
  for (const e of kept) { if (e.time < from || e.time > to || (e.seen ?? 0) >= e.time) continue; const m = measureOf(e), k = `${e.time}|${e.currency}|${e.title}`; if (m && (best.get(k)?.e.seen ?? -1) <= (e.seen ?? 0)) best.set(k, { e, m }); }
  return [...best.values()].sort((a, b) => a.e.time - b.e.time);
}
/** How long to leave between looks for a result: often at first, then less and less. */
export const lookAgain = (since: number): number => Math.min(6 * 3600, Math.max(120, since / 4));
/** After this long with no result for the right month, stop looking: a later figure could belong to another month. */
export const GIVE_UP = 4 * 86400;
/** The pair, or index, whose move in the next hour is shown beside a result. */
export const REACTS: Record<string, string> = { USD: 'EURUSD', GBP: 'GBPUSD', EUR: 'EURUSD' };
