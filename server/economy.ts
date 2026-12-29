// The economy: growth, inflation, unemployment and the interest rate for the countries picked in Settings.
// Built like the news feeds: a short list of free, public, official sources that need no key and no account.
//   - Reserve Bank of Australia statistical tables (CSV): Australia's cash rate, inflation, unemployment and growth.
//   - FRED, the US Federal Reserve Bank of St. Louis (public CSV download): the same four for the United States, and
//     unemployment and a short-term interest rate for other countries (OECD figures carried by FRED).
//   - World Bank (JSON): yearly growth, inflation and unemployment for any country, used wherever the others have nothing.
// Read-only: this file can only GET the addresses built by the three functions below.
// Shapes checked against the live services on 29/12/2026.
import { ECON_SERIES, econSeries, type EconCountry, type EconData, type EconFreq, type EconSeries, type EconSource } from '../shared/insights';

export const cleanCountries = (text: string): string[] => [...new Set(String(text || '').toUpperCase().split(/[^A-Z]+/).filter((c) => c.length === 2))].slice(0, 6);

// ---- the only addresses this file may ask for
const RBA_TABLES = ['f1.1', 'g1', 'h5', 'h1'] as const;
type RbaTable = (typeof RBA_TABLES)[number];
export function rbaUrl(table: string): string {
  if (!(RBA_TABLES as readonly string[]).includes(table)) throw new Error('That Reserve Bank table is not on the list');
  return `https://www.rba.gov.au/statistics/tables/csv/${table}-data.csv`;
}
export function fredUrl(id: string, fromYear: number): string {
  if (!/^[A-Z0-9]{4,24}$/.test(id) || !Number.isInteger(fromYear) || fromYear < 1950 || fromYear > 2100) throw new Error('That FRED series is not allowed');
  return `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${fromYear}-01-01`;
}
export function economyUrl(countries: string[], series: string): string {
  if (!ECON_SERIES.some((s) => s.id === series)) throw new Error('That figure is not on the list');
  if (!countries.length || countries.some((c) => !/^[A-Z]{2}$/.test(c))) throw new Error('Countries are two-letter codes such as AU, US, GB');
  return `https://api.worldbank.org/v2/country/${countries.join(';')}/indicator/${series}?format=json&per_page=400&mrv=22`;
}

// ---- what each figure is, and where it comes from
type Kind = 'growth' | 'inflation' | 'jobs' | 'rate';
const KINDS: Kind[] = ['growth', 'inflation', 'jobs', 'rate'];
const PLAIN: Record<Kind, { name: string; unit: string; wb: string | null }> = {
  growth: { name: 'Economic growth (GDP)', unit: '% a year', wb: 'NY.GDP.MKTP.KD.ZG' },
  inflation: { name: 'Inflation (consumer prices)', unit: '% a year', wb: 'FP.CPI.TOTL.ZG' },
  jobs: { name: 'Unemployment', unit: '% of the workforce', wb: 'SL.UEM.TOTL.ZS' },
  rate: { name: 'Interest rate', unit: '%', wb: null },
};
const RBA: Record<Kind, { table: RbaTable; id: string; freq: EconFreq; name: string }> = {
  growth: { table: 'h1', id: 'GGDPCVGDPY', freq: 'quarterly', name: 'Economic growth (GDP, year on year)' },
  inflation: { table: 'g1', id: 'GCPIAGYP', freq: 'quarterly', name: 'Inflation (CPI, year on year)' },
  jobs: { table: 'h5', id: 'GLFSURSA', freq: 'monthly', name: 'Unemployment rate' },
  rate: { table: 'f1.1', id: 'FIRMMCRT', freq: 'monthly', name: 'RBA cash rate target (monthly average)' },
};
const FRED_US: Record<Kind, { id: string; freq: EconFreq; name: string; how?: 'yoy' | 'monthEnd' }> = {
  growth: { id: 'A191RL1Q225SBEA', freq: 'quarterly', name: 'Economic growth (GDP, quarter at a yearly pace)' },
  inflation: { id: 'CPIAUCSL', freq: 'monthly', name: 'Inflation (CPI, year on year)', how: 'yoy' },
  jobs: { id: 'UNRATE', freq: 'monthly', name: 'Unemployment rate' },
  rate: { id: 'DFEDTARU', freq: 'monthly', name: 'Fed funds rate (top of the target range)', how: 'monthEnd' },
};
/** Other countries: OECD figures that FRED carries, where it has them. */
const fredOther = (cc: string): Partial<Record<Kind, { id: string; freq: EconFreq; name: string }>> => ({
  jobs: { id: `LRHUTTTT${cc}M156S`, freq: 'monthly', name: 'Unemployment rate' },
  rate: { id: `IRSTCI01${cc}M156N`, freq: 'monthly', name: 'Short-term interest rate (overnight, between banks)' },
});

type Point = { year: string; value: number | null };
/** One column of a Reserve Bank table, found by its series id. Dates are dd/mm/yyyy; empty cells (months not out yet) are skipped. */
export function parseRba(csv: string, id: string): Point[] {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/), head = lines.find((l) => l.startsWith('Series ID'));
  const col = head ? head.split(',').map((x) => x.trim()).indexOf(id) : -1;
  if (col < 1) throw new Error(`series ${id} is not in the table`);
  const out: Point[] = [];
  for (const l of lines) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4}),/.exec(l);
    if (!m) continue;
    const cell = (l.split(',')[col] || '').trim();
    if (cell !== '' && Number.isFinite(Number(cell))) out.push({ year: `${m[3]}-${m[2]}`, value: Number(cell) });
  }
  return out;
}
/** A FRED download: "date,value" lines, with "." where there is no figure. */
export function parseFred(csv: string): Point[] {
  const out: Point[] = [];
  for (const l of csv.split(/\r?\n/)) { const m = /^(\d{4})-(\d{2})-\d{2},(-?[\d.]+(?:e-?\d+)?)$/i.exec(l.trim()); if (m && Number.isFinite(Number(m[3]))) out.push({ year: `${m[1]}-${m[2]}`, value: Number(m[3]) }); }
  return out;
}
/** A price index by month -> the change on the same month a year earlier, in per cent. */
export function yearOnYear(index: Point[]): Point[] {
  const by = new Map(index.map((p) => [p.year, p.value as number]));
  return index.flatMap((p) => { const before = by.get(`${Number(p.year.slice(0, 4)) - 1}${p.year.slice(4)}`); return before ? [{ year: p.year, value: 100 * ((p.value as number) / before - 1) }] : []; });
}
/** Daily figures -> the last one of each month. */
export const monthEnd = (daily: Point[]): Point[] => [...new Map(daily.map((p) => [p.year, p])).values()];
const monthsOld = (period: string, now: number) => { const d = new Date(now); return (d.getUTCFullYear() - Number(period.slice(0, 4))) * 12 + (d.getUTCMonth() + 1 - Number(period.slice(5, 7) || 12)); };

let kept: { key: string; at: number; ms: number; data: EconData } | null = null;
/** `yearlyOnly` skips the Reserve Bank and FRED (the try-it site runs in a browser, which those two do not allow). */
export async function economy(countryText: string, fetchImpl: typeof fetch = fetch, now = Date.now(), opts: { yearlyOnly?: boolean } = {}): Promise<EconData> {
  const countries = cleanCountries(countryText), key = `${countries.join(',')}|${opts.yearlyOnly ? 'y' : 'f'}`;
  if (!countries.length) return { at: Math.floor(now / 1000), countries: [], source: 'World Bank', problems: [], note: 'No countries chosen. Add two-letter codes such as AU, US in Settings.' };
  if (kept && kept.key === key && now - kept.at < kept.ms) return kept.data;
  const problems: string[] = [], from = new Date(now).getUTCFullYear() - 21;
  const get = async (url: string) => {
    const ask = () => fetchImpl(url, { signal: AbortSignal.timeout(20000) });
    let r = await ask().catch(() => null);
    if (!r || r.status >= 500) r = await ask(); // these services are sometimes slow: one more try
    return r;
  };
  const text = async (url: string) => { const r = await get(url); if (!r.ok) throw new Error(`answered ${r.status}`); return r.text(); };
  const used = new Map<string, EconSource>();
  const mark = (name: string, ok: boolean, note?: string) => { const had = used.get(name); used.set(name, { name, ok: ok && (had?.ok ?? true), note: note || had?.note }); };

  // 1. the yearly figures for every country in one go (also gives the countries their names)
  const names = new Map<string, string>(), yearly = new Map<string, Point[]>();
  for (const s of ECON_SERIES) {
    try {
      const r = await get(economyUrl(countries, s.id));
      if (!r.ok) throw new Error(`the World Bank answered ${r.status}`);
      const body = (await r.json()) as unknown, rows = Array.isArray(body) && Array.isArray(body[1]) ? (body[1] as any[]) : [];
      if (!rows.length) throw new Error('no figures came back');
      for (const row of rows) {
        const code = String(row?.country?.id || '').toUpperCase();
        if (!countries.includes(code)) continue;
        if (row.country.value) names.set(code, String(row.country.value));
        const k = `${code}|${s.id}`;
        yearly.set(k, [...(yearly.get(k) || []), { year: String(row.date), value: typeof row.value === 'number' ? row.value : null }]);
      }
      mark('World Bank', true);
    } catch (e) { problems.push(`${s.name}: ${(e as Error).message.slice(0, 80)}`); mark('World Bank', false, (e as Error).message.slice(0, 80)); }
  }

  // 2. the fresher official figures, country by country
  const rbaFiles = new Map<string, Promise<string>>();
  const rba = (table: RbaTable) => { if (!rbaFiles.has(table)) rbaFiles.set(table, text(rbaUrl(table))); return rbaFiles.get(table)!; };
  const out: EconCountry[] = [];
  for (const cc of countries) {
    const series: EconSeries[] = [];
    for (const kind of KINDS) {
      const plain = PLAIN[kind];
      let made: EconSeries | null = null;
      if (!opts.yearlyOnly) {
        try {
          if (cc === 'AU') { const d = RBA[kind]; made = econSeries(d.id, d.name, plain.unit, parseRba(await rba(d.table), d.id), d.freq, 'Reserve Bank of Australia'); mark('Reserve Bank of Australia', true); }
          else {
            const d = cc === 'US' ? FRED_US[kind] : fredOther(cc)[kind];
            if (d) {
              const r = await get(fredUrl(d.id, from - ('how' in d && d.how === 'yoy' ? 1 : 0)));
              if (r.status === 404) made = null; // FRED has no such series for this country: use the yearly figure
              else {
                if (!r.ok) throw new Error(`FRED answered ${r.status}`);
                let pts = parseFred(await r.text());
                if ('how' in d && d.how === 'yoy') pts = yearOnYear(pts);
                if ('how' in d && d.how === 'monthEnd') pts = monthEnd(pts);
                if (d.freq === 'quarterly') pts = pts.map((p) => ({ ...p, year: `${p.year.slice(0, 5)}${String(Number(p.year.slice(5)) + 2).padStart(2, '0')}` })); // FRED dates a quarter by its first month; show its last, like the Reserve Bank
                const s = econSeries(d.id, d.name, plain.unit, pts, d.freq, cc === 'US' ? 'FRED (Federal Reserve Bank of St. Louis)' : 'OECD, from FRED');
                if (s.latest !== null && monthsOld(s.year, now) <= 12) made = s; // an abandoned series is worse than a yearly one
                mark('FRED', true);
              }
            }
          }
        } catch (e) { const src = cc === 'AU' ? 'Reserve Bank of Australia' : 'FRED'; problems.push(`${cc} ${plain.name}: ${src} ${(e as Error).message.slice(0, 70)}`); mark(src, false, (e as Error).message.slice(0, 70)); }
      }
      if (!made || made.latest === null) made = plain.wb ? econSeries(plain.wb, plain.name, plain.unit, yearly.get(`${cc}|${plain.wb}`) || [], 'yearly', 'World Bank') : econSeries('rate', plain.name, plain.unit, [], 'monthly');
      series.push(made);
    }
    out.push({ code: cc, name: names.get(cc) || cc, series });
  }
  const sources = [...used.values()];
  const data: EconData = { at: Math.floor(now / 1000), countries: out, source: sources.filter((s) => s.ok).map((s) => s.name).join(', ') || 'none answered', sources, problems: problems.slice(0, 10) };
  kept = { key, at: now, ms: problems.length ? 10 * 60 * 1000 : 6 * 3600 * 1000, data }; // a half answer is only kept for ten minutes
  return data;
}
/** For tests. */
export const forgetEconomy = () => { kept = null; };
