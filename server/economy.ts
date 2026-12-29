// The economy: yearly growth, inflation and unemployment for the countries picked in Settings, from the World Bank's
// free public figures (no key, no account). Read-only: this file can only GET the three series below from one host.
// Response shape checked against the live service on 29/12/2026: [ {page info}, [ { country: {id, value}, date, value }, ... ] ].
import { ECON_SERIES, econSeries, type EconCountry, type EconData } from '../shared/insights';

const HOST = 'https://api.worldbank.org';
export const cleanCountries = (text: string): string[] => [...new Set(String(text || '').toUpperCase().split(/[^A-Z]+/).filter((c) => c.length === 2))].slice(0, 6);
/** The only addresses this file may ask for. */
export function economyUrl(countries: string[], series: string): string {
  if (!ECON_SERIES.some((s) => s.id === series)) throw new Error('That figure is not on the list');
  if (!countries.length || countries.some((c) => !/^[A-Z]{2}$/.test(c))) throw new Error('Countries are two-letter codes such as AU, US, GB');
  return `${HOST}/v2/country/${countries.join(';')}/indicator/${series}?format=json&per_page=400&mrv=22`;
}

let kept: { key: string; at: number; data: EconData } | null = null;
export async function economy(countryText: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<EconData> {
  const countries = cleanCountries(countryText), key = countries.join(',');
  if (!countries.length) return { at: Math.floor(now / 1000), countries: [], source: 'World Bank', problems: [], note: 'No countries chosen. Add two-letter codes such as AU, US in Settings.' };
  if (kept && kept.key === key && now - kept.at < 24 * 3600 * 1000) return kept.data; // the figures change a few times a year
  const byCountry = new Map<string, EconCountry>(countries.map((c) => [c, { code: c, name: c, series: [] }])), problems: string[] = [];
  for (const s of ECON_SERIES) {
    const points = new Map<string, { year: string; value: number | null }[]>(countries.map((c) => [c, []]));
    try {
      const ask = () => fetchImpl(economyUrl(countries, s.id), { signal: AbortSignal.timeout(20000) });
      let r = await ask().catch(() => null);
      if (!r || r.status >= 500) r = await ask(); // the service is sometimes slow: one more try
      if (!r.ok) throw new Error(`the World Bank answered ${r.status}`);
      const body = (await r.json()) as unknown;
      const rows = Array.isArray(body) && Array.isArray(body[1]) ? (body[1] as any[]) : [];
      if (!rows.length) throw new Error('no figures came back');
      for (const row of rows) {
        const code = String(row?.country?.id || '').toUpperCase(), c = byCountry.get(code);
        if (!c) continue;
        if (row.country.value) c.name = String(row.country.value);
        points.get(code)!.push({ year: String(row.date), value: typeof row.value === 'number' ? row.value : null });
      }
    } catch (e) { problems.push(`${s.name}: ${(e as Error).message.slice(0, 80)}`); }
    for (const c of countries) byCountry.get(c)!.series.push(econSeries(s.id, s.name, s.unit, points.get(c)!));
  }
  const data: EconData = { at: Math.floor(now / 1000), countries: [...byCountry.values()], source: 'World Bank, World Development Indicators', problems };
  if (!problems.length) kept = { key, at: now, data }; // a half answer is not kept, so the next look tries again
  return data;
}
