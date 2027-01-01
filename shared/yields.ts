// Government bond yields, and the gap between two countries' yields beside their currency pair.
// When one country's yields rise against another's, its currency often gains. The link comes and goes, so how well it has held lately is always measured.
import { cells } from './banks';
import { majorPair } from './insights';

export interface YieldDay { day: string; two?: number; ten?: number }
export type YieldCountry = 'US' | 'DE' | 'JP' | 'CA' | 'AU';
export const YIELD_COUNTRIES: Record<YieldCountry, { name: string; currency: string; bond: string; source: string }> = {
  US: { name: 'United States', currency: 'USD', bond: 'US Treasury bonds', source: 'US Treasury' },
  DE: { name: 'Germany', currency: 'EUR', bond: 'German government bonds', source: 'Deutsche Bundesbank' },
  JP: { name: 'Japan', currency: 'JPY', bond: 'Japanese government bonds', source: 'Japan’s Ministry of Finance' },
  CA: { name: 'Canada', currency: 'CAD', bond: 'Canadian government bonds', source: 'Bank of Canada' },
  AU: { name: 'Australia', currency: 'AUD', bond: 'Australian government bonds', source: 'Reserve Bank of Australia' },
};
const num = (s: string | undefined) => { const t = (s ?? '').trim(); return t && Number.isFinite(+t) ? +t : undefined; }, two = (n: number | string) => String(n).padStart(2, '0'), tidy = (l: YieldDay[]) => l.filter((x) => x.two !== undefined || x.ten !== undefined).sort((a, b) => (a.day < b.day ? -1 : 1));
const rows = (csv: string) => csv.replace(/^\uFEFF/, '').split(/\r?\n/);
/** US Treasury: Date (mm/dd/yyyy), then one column for each length. */
export function parseTreasury(csv: string): YieldDay[] {
  const l = rows(csv), h = cells(l[0]), a = h.indexOf('2 Yr'), b = h.indexOf('10 Yr'); if (a < 0 || b < 0) return [];
  return tidy(l.slice(1).flatMap((x) => { const c = cells(x), m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(c[0]); return m ? [{ day: `${m[3]}-${m[1]}-${m[2]}`, two: num(c[a]), ten: num(c[b]) }] : []; }));
}
/** Bundesbank: one file for each length. Days with no value are marked with a dot. */
export const parseBundesbank = (csv: string): Map<string, number> => new Map(rows(csv).flatMap((x) => { const c = cells(x), v = num(c[1]); return /^\d{4}-\d\d-\d\d$/.test(c[0]) && v !== undefined ? [[c[0], v] as [string, number]] : []; }));
/** Japan's Ministry of Finance: Date (yyyy/m/d), 1Y to 40Y. */
export function parseMof(csv: string): YieldDay[] {
  const l = rows(csv), at = l.findIndex((x) => x.startsWith('Date,')); if (at < 0) return []; const h = cells(l[at]), a = h.indexOf('2Y'), b = h.indexOf('10Y');
  return tidy(l.slice(at + 1).flatMap((x) => { const c = cells(x), m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(c[0]); return m ? [{ day: `${m[1]}-${two(m[2])}-${two(m[3])}`, two: num(c[a]), ten: num(c[b]) }] : []; }));
}
/** Bank of Canada: after a heading line, "date","series","series". The order of the columns is not fixed. */
export function parseValet(csv: string, ids: { two?: string; ten?: string }): YieldDay[] {
  const l = rows(csv), at = l.findIndex((x) => /^"?date"?,/.test(x)); if (at < 0) return []; const h = cells(l[at]), a = h.indexOf(ids.two ?? '-'), b = h.indexOf(ids.ten ?? '-');
  return tidy(l.slice(at + 1).flatMap((x) => { const c = cells(x); return /^\d{4}-\d\d-\d\d$/.test(c[0]) ? [{ day: c[0], two: a > 0 ? num(c[a]) : undefined, ten: b > 0 ? num(c[b]) : undefined }] : []; }));
}
const MON = 'JanFebMarAprMayJunJulAugSepOctNovDec';
/** A Reserve Bank of Australia daily table (dd-Mmm-yyyy), one column found by its series id. */
export function parseRbaDaily(csv: string, id: string): { day: string; v: number }[] {
  const l = rows(csv), h = l.find((x) => x.startsWith('Series ID')), at = h ? cells(h).map((x) => x.trim()).indexOf(id) : -1; if (at < 1) throw new Error('the Reserve Bank table has changed');
  return l.flatMap((x) => { const c = cells(x), m = /^(\d\d)-([A-Z][a-z]{2})-(\d{4})$/.exec(c[0]), v = m ? num(c[at]) : undefined; return m && v !== undefined ? [{ day: `${m[3]}-${two(MON.indexOf(m[2]) / 3 + 1)}-${m[1]}`, v }] : []; });
}

// ---------------- the gap beside a pair ----------------
export interface YieldRow { country: YieldCountry; name: string; currency: string; asOf: string; two?: number; ten?: number; /** change over the last five readings, in points */ two5?: number; ten5?: number; source: string }
export interface YieldBoard { at: number; rows: YieldRow[]; problems: string[]; note?: string }
export type Link = 'strong' | 'loose' | 'none' | 'opposite';
export interface PairYields { symbol: string; note?: string; base?: YieldRow; quote?: YieldRow; points?: { day: string; gap: number; price: number }[]; gap?: number; gapWas?: number; gap10?: number; link?: { r: number; n: number; word: Link }; asOf?: string }
export function yieldRow(country: YieldCountry, l: YieldDay[]): YieldRow | undefined {
  const last = l[l.length - 1], was = l[l.length - 6]; if (!last) return undefined; const c = YIELD_COUNTRIES[country], d = (a?: number, b?: number) => (a !== undefined && b !== undefined ? a - b : undefined);
  return { country, name: c.name, currency: c.currency, asOf: last.day, two: last.two, ten: last.ten, two5: d(last.two, was?.two), ten5: d(last.ten, was?.ten), source: c.source };
}
export const countryOf = (ccy: string) => (Object.keys(YIELD_COUNTRIES) as YieldCountry[]).find((k) => YIELD_COUNTRIES[k].currency === ccy);
export function pairCountries(symbol: string): [YieldCountry, YieldCountry] | null { const p = majorPair(symbol); if (!p) return null; const a = countryOf(p[0]), b = countryOf(p[1]); return a && b ? [a, b] : null; }
const WINDOW = 60;
/** How closely two runs of day-to-day changes have moved together: 1 is always together, 0 is not at all, -1 is always opposite. */
export function together(a: number[], b: number[]): number | null {
  const n = a.length; if (n < 30 || b.length !== n) return null; const ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; } return aa && bb ? ab / Math.sqrt(aa * bb) : null;
}
/** With 60 days, anything inside a quarter either way is what two unrelated things would show by luck. */
export const linkWord = (r: number): Link => (r >= 0.5 ? 'strong' : r >= 0.25 ? 'loose' : r <= -0.25 ? 'opposite' : 'none');
/** `closes` is the pair's price at the end of each trading day. Only days that both countries and the pair have are used. */
export function pairYields(symbol: string, base: YieldDay[], quote: YieldDay[], closes: { day: string; close: number }[]): PairYields {
  const c = pairCountries(symbol); if (!c) return { symbol, note: 'Yields are shown for currency pairs made of AUD, CAD, EUR, JPY and USD.' };
  const q = new Map(quote.map((x) => [x.day, x])), p = new Map(closes.map((x) => [x.day, x.close])), points = base.flatMap((x) => { const y = q.get(x.day), price = p.get(x.day); return x.two !== undefined && y?.two !== undefined && price ? [{ day: x.day, gap: +(x.two - y.two).toFixed(3), price }] : []; }).slice(-250), last = points[points.length - 1];
  const b = yieldRow(c[0], base), k = yieldRow(c[1], quote); if (!last || !b || !k) return { symbol, base: b, quote: k, note: 'There are not enough matching days yet.' };
  const w = points.slice(-(WINDOW + 1)), r = together(w.slice(1).map((x, i) => x.gap - w[i].gap), w.slice(1).map((x, i) => Math.log(x.price / w[i].price))), tens = base.flatMap((x) => { const y = q.get(x.day); return x.ten !== undefined && y?.ten !== undefined ? [x.ten - y.ten] : []; });
  return { symbol, base: b, quote: k, points, gap: last.gap, gapWas: points[points.length - 21]?.gap, gap10: tens[tens.length - 1], link: r === null ? undefined : { r, n: w.length - 1, word: linkWord(r) }, asOf: last.day };
}
