// What each ASX fund holds, worked out from its name, and what it has returned.
import { sydneyDay } from './beforeopen';
import type { Candle } from './types';

/** One fund: code, name, price, last day %, dollars traded a day, then returns with distributions put back in: a month, a year, five years (% a year), and what it paid out over the last year as % of the price. */
export type EtfRow = [ticker: string, name: string, price: number, pct: number, traded: number, m1?: number | null, y1?: number | null, y5?: number | null, paid?: number | null];
export interface EtfList { at: number; /** the trading day the returns run to */ day?: string; note?: string; reading?: { done: number; total: number }; rows: EtfRow[] }
/** The return from the last close on or before the same date `months` earlier, in %. More than a year is given as % a year. Checked on 1 January 2027 against the issuers' own figures to 30 November 2026:
 * A200 7.42 against 7.40 over a year and 8.34 against 8.36 over five, VAS 6.34 against 6.37 and 7.81 against 7.87, GEAR 7.97 against 7.80, AAA 4.36 against 4.38.
 * Funds holding overseas shares differ more over short spans, because the issuer values them after those markets close and this uses the price on the ASX. */
export function backReturn(c: Candle[], months: number): number | undefined {
  const last = c[c.length - 1]; if (!last) return undefined;
  const end = sydneyDay(last.time), [y, m, d] = end.split('-').map(Number), first = new Date(Date.UTC(y, m - 1 - months, 1)), long = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, long)); const from = first.toISOString().slice(0, 10); let was: Candle | undefined;
  for (let i = c.length - 1; i >= 0; i--) if (sydneyDay(c[i].time) <= from) { was = c[i]; break; }
  if (!was || !(was.close > 0) || first.getTime() / 1000 - was.time > 15 * 86400) return undefined;
  const up = last.close / was.close; return +(100 * ((months > 12 ? up ** (12 / months) : up) - 1)).toFixed(1);
}
/** Where a comparison over some years starts: the last weekly close at or before the date, or the first one there is. */
export function etfStart(points: [number, number][], want: number): number { let at = points[0]?.[0] ?? want; for (const [x] of points) { if (x > want) break; at = x; } return at; }
/** The latest day on which a fund's figures in the source do not add up: a price that jumps three times over from one close to the next (units were joined or split and the older prices were left as they were),
 * or two payments within three days (the estimate and the final one both counted). Anything measured across that day is left blank. Found on 1 January 2027 in BBOZ, BBUS and SNAS, and in MICH, MQWS and others. */
export function doubtDay(c: Candle[], paid: { day: string; amount: number }[] = []): string | undefined {
  let last: string | undefined; const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
  for (let i = c.length - 1; i > 0; i--) { const x = c[i].close / c[i - 1].close; if (x > 3 || x < 1 / 3) { last = sydneyDay(c[i].time); break; } }
  const p = [...paid].sort((a, b) => a.day.localeCompare(b.day)); for (let i = 1; i < p.length; i++) if (at(p[i].day) - at(p[i - 1].day) <= 3 * 86400000 && (!last || p[i].day > last)) last = p[i].day;
  return last;
}
/** What was paid out in the year to `end`, as % of the price. Nothing for a fund younger than that. */
export const paidYield = (paid: { day: string; amount: number }[], end: string, price: number): number => { const from = `${Number(end.slice(0, 4)) - 1}${end.slice(4)}`; return +((100 * paid.filter((p) => p.day > from && p.day <= end).reduce((a, p) => a + p.amount, 0)) / price).toFixed(1); };
export const ETF_GROUPS = ['Australian shares', 'US shares', 'World shares', 'Asia, Europe and emerging', 'Industries and themes', 'Property and infrastructure', 'Bonds and cash', 'Gold, oil and currencies', 'Crypto', 'Ready-made mix', 'Geared and bear'] as const;
export type EtfGroup = (typeof ETF_GROUPS)[number];
/** Funds whose names do not say enough, each looked up by what it holds. */
const BY_CODE: Record<string, EtfGroup> = { LEND: 'Industries and themes', GPEQ: 'Industries and themes', CRYP: 'Industries and themes', VDIF: 'Ready-made mix', R3AL: 'Property and infrastructure', GROW: 'Ready-made mix', HJHI: 'Bonds and cash', IVE: 'World shares', WXOZ: 'World shares', WXHG: 'World shares', USD: 'Gold, oil and currencies', MFOA: 'Australian shares', FIRE: 'Australian shares', LNYN: 'World shares', WCMQ: 'World shares', ACDC: 'Industries and themes', SWTZ: 'Australian shares', IMLC: 'Australian shares', IISV: 'Australian shares', INES: 'Australian shares', INIF: 'Australian shares', IIGF: 'Australian shares', DIVI: 'Australian shares', ASUS: 'Australian shares', AASF: 'Australian shares', MVS: 'Australian shares', OZXX: 'Australian shares', ISLM: 'World shares', B1SM: 'World shares', VEU: 'World shares', EXUS: 'World shares', DJRE: 'Property and infrastructure', BOND: 'Bonds and cash', GOVT: 'Bonds and cash', HCRD: 'Bonds and cash' };
const RULES: [RegExp, EtfGroup][] = [
  [/\bgeared\b|\bbear\b|\bultra (short|long)\b|\bstrong (us|australian) dollar\b/, 'Geared and bear'],
  [/\b(bitcoin|ethereum)\b/, 'Crypto'],
  [/\b(physical gold|gold bullion|perth mint gold|physical silver|crude oil|commodity)\b/, 'Gold, oil and currencies'],
  [/\b(bonds?|bd|fixed (interest|income|term|rate)|floating rate|credit|debt|subordinated deb|hybrids?|treasury|cash|sukuk|inflation|capital securities|rmbs|ausbond|income opportunities|diversified income|financial income|core income|bdc|yield plus|short term active yield)\b(?! flow)/, 'Bonds and cash'],
  [/\b(diversified|balanced|core\+|high growth esg)\b/, 'Ready-made mix'],
  [/\b(property|real estate|reit|listed p)\b|(?<!ai )(?<!intelligence )\binfrastructure\b(?! and data)/, 'Property and infrastructure'],
  [/\b(miners?|mining|metals?|minerals|resources?|financials?|financia|banks?|semiconductor|cyber\w*|robot\w*|artificial|ai|uranium|battery|lithium|hydrogen|healthcare|biotech|technology|tech|software|defen[cs]e|space|games|gaming|energy|agriculture|climate|electric|quantum|royalties|consumer|magnificent|fang\+?|disruption|natural|infrastructure|new economy|new world)\b(?!.*\bex (financials|resources)\b)(?!.*\bex financials\b)/, 'Industries and themes'],
  [/\b(asia|asian|japan|china|india|korea|emerging|europe|euro|ftse 100|topix|ex us)\b(?!.*\bex (japan|china)\b(?!.*(asia|emerging)))/, 'Asia, Europe and emerging'],
  [/\b(s&p 500|s&p mid-cap|s&p small-cap|nasdaq|us|u\.s\.|russell 2000|jpmorgan equity premium)\b/, 'US shares'],
  [/\b(global|international|world|eafe|wide moat)\b/, 'World shares'],
  [/\b(australian?|australia|s&p\/asx|ex-?20)\b/, 'Australian shares'],
];
/** The group a fund belongs in. The maker's own name is taken off first ("SPDR ETFs Australia", "iShares … (AU)"). */
export function etfGroup(ticker: string, name: string): EtfGroup | 'Other' {
  const code = ticker.replace(/\.AX$/, ''); if (BY_CODE[code]) return BY_CODE[code];
  const n = name.toLowerCase().replace(/^.*?spdr etfs australia - state stree?t? /, '').replace(/^global x /, '').replace(/\(aud? ?\w*\)/g, ' ').replace(/\bex[ -]us\b/g, 'ex us').replace(/\bex[ -]australia\b/g, 'world').replace(/u\.s\./g, 'us');
  return RULES.find(([r]) => r.test(n))?.[1] ?? 'Other';
}
