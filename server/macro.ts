// Interest rates, government bond yields and economic results, straight from the offices that publish them. Free, no key, no account.
// Read-only: this file can only GET the addresses below, and nothing about the user is sent. Checked against the live services on 1/1/2027.
//   Policy rates: the Bank for International Settlements (all eight, a few days behind), and each bank's own daily figure where it has one.
//   Yields: US Treasury, Deutsche Bundesbank, Japan's Ministry of Finance, Bank of Canada, Reserve Bank of Australia.
//   Results: St Louis Fed (US statistics offices), UK Office for National Statistics, Eurostat.
import zlib from 'node:zlib';
import { bankRows, lastStep, newest, parseBis, type BankBoard, type RateNow } from '../shared/banks';
import { GIVE_UP, REACTS, amount, lookAgain, parseEurostat, parseFredDays, parseOns, periodFor, savedForecasts, valueFor, MEASURES, type Measure, type Result, type ResultsPage } from '../shared/results';
import { YIELD_COUNTRIES, pairCountries, pairYields, parseBundesbank, parseMof, parseRbaDaily, parseTreasury, parseValet, yieldRow, type PairYields, type YieldBoard, type YieldCountry, type YieldDay } from '../shared/yields';
import type { Candle } from '../shared/types';

const HOUR = 3600, iso = (s: number) => new Date(s * 1000).toISOString().slice(0, 10), YC = Object.keys(YIELD_COUNTRIES) as YieldCountry[];
export const FRED = (id: string, from: string) => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`;
const TREASURY = (y: number) => `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${y}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${y}&page&_format=csv`;
const BUBA = (years: string, from: string) => `https://api.statistiken.bundesbank.de/rest/data/BBSIS/D.I.ZST.ZI.EUR.S1311.B.A604.R${years}XX.R.A.A._Z._Z.A?format=csv&lang=en&startPeriod=${from}`;
const MOF = 'https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/';
const VALET = (ids: string, from: string) => `https://www.bankofcanada.ca/valet/observations/${ids}/csv?start_date=${from}`;
const RBA = (t: string) => `https://www.rba.gov.au/statistics/tables/csv/${t}-data.csv`;
const BIS = 'https://data.bis.org/static/bulk/WS_CBPOL_csv_col.zip';
const boe = (s: number) => { const d = (x: number) => { const t = new Date(x * 1000); return `${String(t.getUTCDate()).padStart(2, '0')}/${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][t.getUTCMonth()]}/${t.getUTCFullYear()}`; }; return `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${d(s - 200 * 86400)}&Dateto=${d(s)}&SeriesCodes=IUDBEDR&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N`; };

/** The first file inside a zip, as text. Enough for the BIS download, which holds one file. */
export function firstInZip(zip: Buffer): string {
  let end = zip.length - 22; while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--; if (end < 0) throw new Error('not a zip file');
  const c = zip.readUInt32LE(end + 16), way = zip.readUInt16LE(c + 10), size = zip.readUInt32LE(c + 20), at = zip.readUInt32LE(c + 42), from = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28), body = zip.subarray(from, from + size);
  return (way === 0 ? body : zlib.inflateRawSync(body, { maxOutputLength: 40_000_000 })).toString('utf8');
}
/** The Bank of England's download: "31 Dec 2026,4". */
export function parseBoe(csv: string): { day: string; v: number }[] {
  return csv.split(/\r?\n/).flatMap((l) => { const m = /^"?(\d\d) ([A-Z][a-z]{2}) (\d{4})"?,\s*"?([\d.]+)"?/.exec(l), k = m ? 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[2]) / 3 + 1 : 0; return m && k >= 1 ? [{ day: `${m[3]}-${String(k).padStart(2, '0')}-${m[1]}`, v: +m[4] }] : []; });
}

interface Saved { yields: Partial<Record<YieldCountry, { at: number; days: YieldDay[] }>>; bis?: { at: number; rates: ReturnType<typeof parseBis> }; own: Record<string, { at: number; now: RateNow }>; results: Result[] }
export interface MacroDeps { /** keeps what was read, so a restart does not ask for it all again */ load: () => Partial<Saved> | null; save: (s: Saved) => void; kept: () => Parameters<typeof savedForecasts>[0]; candles: (symbol: string, tf: '15m' | 'D', to: number, count: number) => Promise<Candle[]>; fetch?: typeof fetch; now?: () => number }

export class Macro {
  private s: Saved; private tried = new Map<string, number>(); private trouble = new Map<string, string>(); private busy = new Map<string, Promise<void>>(); private looks = new Map<string, number>();
  private now: () => number; private f: typeof fetch;
  constructor(private d: MacroDeps) { const l = d.load() ?? {}; this.s = { yields: l.yields ?? {}, bis: l.bis, own: l.own ?? {}, results: l.results ?? [] }; this.now = d.now ?? (() => Date.now() / 1000); this.f = d.fetch ?? ((...a) => fetch(...a)); }
  private async get(url: string): Promise<Buffer> {
    const r = await this.f(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Boobook charts)', accept: '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error(`answered ${r.status}`);
    const b = Buffer.from(await r.arrayBuffer()); if (b.length > 12_000_000) throw new Error('sent too much'); return b;
  }
  private text = async (url: string) => (await this.get(url)).toString('utf8');
  /** Runs one reader when its last answer is older than `keep`. After a failure it waits 15 minutes, and what was read before stays. */
  private fresh(key: string, name: string, at: number | undefined, keep: number, run: () => Promise<void>): Promise<void> {
    const now = this.now(); if ((at && now - at < keep) || now - (this.tried.get(key) ?? 0) < 900) return this.busy.get(key) ?? Promise.resolve();
    this.tried.set(key, now);
    const p = run().then(() => { this.trouble.delete(key); this.tried.delete(key); this.d.save(this.s); }, (e) => { this.trouble.set(key, `${name} could not be read just now (${String((e as Error).message).slice(0, 80)}).`); }).finally(() => this.busy.delete(key)); this.busy.set(key, p); return p;
  }
  private problems = (of: string) => [...this.trouble].filter(([k]) => k.startsWith(of)).map(([, v]) => v);

  // ---------------- yields ----------------
  private read: Record<YieldCountry, () => Promise<YieldDay[]>> = {
    US: async () => { /* a new year has no file until its first trading day */ const y = new Date(this.now() * 1000).getUTCFullYear(), l = await Promise.all([y - 1, y].map((n) => this.text(TREASURY(n)).then(parseTreasury, (e) => { if (n === y && /404/.test((e as Error).message)) return []; throw e; }))); return l.flat(); },
    DE: async () => { const from = iso(this.now() - 420 * 86400), [a, b] = await Promise.all(['02', '10'].map((n) => this.text(BUBA(n, from)).then(parseBundesbank))); return [...new Set([...a.keys(), ...b.keys()])].sort().map((day) => ({ day, two: a.get(day), ten: b.get(day) })); },
    JP: async () => { const from = iso(this.now() - 420 * 86400), [a, b] = await Promise.all([`${MOF}historical/jgbcme_all.csv`, `${MOF}jgbcme.csv`].map((u) => this.text(u).then(parseMof))); return [...new Map([...a, ...b].filter((x) => x.day >= from).map((x) => [x.day, x])).values()].sort((x, y) => (x.day < y.day ? -1 : 1)); },
    CA: async () => parseValet(await this.text(VALET('BD.CDN.2YR.DQ.YLD,BD.CDN.10YR.DQ.YLD', iso(this.now() - 420 * 86400))), { two: 'BD.CDN.2YR.DQ.YLD', ten: 'BD.CDN.10YR.DQ.YLD' }),
    AU: async () => { const t = await this.text(RBA('f2')), from = iso(this.now() - 420 * 86400), ten = new Map(parseRbaDaily(t, 'FCMYGBAG10D').map((x) => [x.day, x.v])); return parseRbaDaily(t, 'FCMYGBAG2D').filter((x) => x.day >= from).map((x) => ({ day: x.day, two: x.v, ten: ten.get(x.day) })); },
  };
  private freshYields = (list: YieldCountry[]) => Promise.all(list.map((c) => this.fresh(`y-${c}`, YIELD_COUNTRIES[c].source, this.s.yields[c]?.at, 3 * HOUR, async () => { const days = await this.read[c](); if (days.length < 20) throw new Error('sent no figures'); this.s.yields[c] = { at: this.now(), days }; })));
  async yields(): Promise<YieldBoard> { await this.freshYields(YC); return { at: Math.floor(this.now()), rows: YC.flatMap((c) => yieldRow(c, this.s.yields[c]?.days ?? []) ?? []), problems: this.problems('y-') }; }
  async pair(symbol: string): Promise<PairYields> {
    const c = pairCountries(symbol); if (!c) return pairYields(symbol, [], [], []); await this.freshYields(c);
    const d = await this.d.candles(symbol, 'D', Math.floor(this.now()), 320); return pairYields(symbol, this.s.yields[c[0]]?.days ?? [], this.s.yields[c[1]]?.days ?? [], d.map((x) => ({ day: iso(x.time + 12 * HOUR), close: x.close }))); // a currency day opens the evening before: its middle falls on the right date
  }

  // ---------------- policy rates ----------------
  private own: Record<string, () => Promise<RateNow>> = {
    fed: async () => { const from = iso(this.now() - 400 * 86400), [hi, lo] = await Promise.all(['DFEDTARU', 'DFEDTARL'].map((id) => this.text(FRED(id, from)).then(parseFredDays))); return { ...this.step(hi), low: lo[lo.length - 1].v, source: 'St Louis Fed' }; },
    ecb: async () => ({ ...this.step(parseFredDays(await this.text(FRED('ECBDFR', iso(this.now() - 400 * 86400))))), source: 'St Louis Fed, from the ECB' }),
    rba: async () => ({ ...this.step(parseRbaDaily(await this.text(RBA('f1')), 'FIRMMCRTD')), source: 'Reserve Bank of Australia' }),
    boe: async () => ({ ...this.step(parseBoe(await this.text(boe(this.now())))), source: 'Bank of England' }),
    boc: async () => ({ ...this.step(parseValet(await this.text(VALET('V39079', iso(this.now() - 400 * 86400))), { two: 'V39079' }).map((x) => ({ day: x.day, v: x.two! }))), source: 'Bank of Canada' }),
  };
  private step(v: { day: string; v: number }[]) { const s = lastStep(v); if (!s) throw new Error('sent no figures'); return s; }
  async banks(): Promise<BankBoard> {
    await Promise.all([
      this.fresh('b-bis', 'The Bank for International Settlements', this.s.bis?.at, 24 * HOUR, async () => { const rates = parseBis(firstInZip(await this.get(BIS)), iso(this.now() - 3 * 365 * 86400)); if (Object.keys(rates).length < 6) throw new Error('the file has changed'); this.s.bis = { at: this.now(), rates }; }),
      ...Object.keys(this.own).map((id) => this.fresh(`b-${id}`, `The ${id === 'fed' ? 'US' : id.toUpperCase()} rate`, this.s.own[id]?.at, 2 * HOUR, async () => { this.s.own[id] = { at: this.now(), now: await this.own[id]() }; })),
    ]);
    const rates: Record<string, RateNow | undefined> = {}, steps: Record<string, { day: string; rate: number }[]> = {};
    for (const id of ['fed', 'rba', 'ecb', 'boe', 'boj', 'boc', 'snb', 'rbnz']) {
      const b = this.s.bis?.rates[id], half = id === 'fed' ? 0.125 : 0, all = b?.steps.map((x) => ({ day: x.day, rate: x.rate + half })) ?? [], last = all[all.length - 1], own = this.s.own[id]?.now; // the BIS gives the middle of the Fed's range; its top is used here
      rates[id] = newest(b && { rate: b.rate + half, ...(half ? { low: b.rate - half } : {}), asOf: b.asOf, ...(all.length > 1 ? { since: last.day, was: all[all.length - 2].rate } : {}), source: 'Bank for International Settlements' }, own);
      steps[id] = own?.since && (!last || own.since > last.day) && own.rate !== last?.rate ? [...all, { day: own.since, rate: own.rate }] : all;
    }
    return { at: Math.floor(this.now()), rows: bankRows(rates as Record<string, RateNow>, steps, this.now()), problems: this.problems('b-') };
  }

  // ---------------- results against forecasts ----------------
  private async series(m: Measure, time: number): Promise<{ day: string; v: number }[]> {
    if (m.from === 'fred') return parseFredDays(await this.text(FRED(m.id, iso(time - 460 * 86400)))); if (m.from === 'ons') return parseOns(JSON.parse(await this.text(`https://www.ons.gov.uk/${m.id}/data`))); return parseEurostat(JSON.parse(await this.text(`https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${m.id}&format=JSON&lang=EN`)));
  }
  private looking: Promise<void> | null = null;
  /** Looks for results that are due. Called every minute or two; each release is asked for often at first and then less and less. */
  look(): Promise<void> { return (this.looking ??= this.lookNow().finally(() => { this.looking = null; })); }
  private async lookNow() {
    const now = this.now(); let any = false;
    for (const { e, m } of savedForecasts(this.d.kept(), now - GIVE_UP, now - 30)) {
      const key = `${e.time}|${e.currency}|${e.title}`, since = now - e.time; let row = this.s.results.find((r) => r.key === key);
      if (!row) { row = { key, time: e.time, currency: e.currency, title: e.title, name: m.name, impact: e.impact, unit: m.unit, digits: m.digits, forecast: amount(e.forecast, m.unit), previous: amount(e.previous, m.unit), source: m.source }; this.s.results.push(row); any = true; }
      if (row.actual === undefined && now - (this.looks.get(key) ?? 0) >= lookAgain(since)) {
        this.looks.set(key, now); try { const v = valueFor(m, await this.series(m, e.time), periodFor(m, e.time)); this.trouble.delete(`r-${m.from}`); if (v !== null) { row.actual = v; row.foundAt = Math.floor(this.now()); any = true; } } catch (x) { this.trouble.set(`r-${m.from}`, `${m.source} could not be read just now (${String((x as Error).message).slice(0, 80)}).`); }
      }
      if (!row.move && since > HOUR + 60 && REACTS[e.currency]) { const sym = REACTS[e.currency], c = await this.d.candles(sym, '15m', e.time + 2 * HOUR, 12).catch(() => []), a = c.find((x) => x.time >= e.time - 60 && x.time < e.time + 900), b = [...c].reverse().find((x) => x.time < e.time + HOUR - 60); if (a && b && b.time >= a.time + 2700 - 60) { row.move = { symbol: sym, pct: (b.close / a.open - 1) * 100 }; any = true; } }
    }
    if (any) { this.s.results = this.s.results.sort((a, b) => a.time - b.time).slice(-600); this.d.save(this.s); }
  }
  async results(): Promise<ResultsPage> {
    await Promise.race([this.look(), new Promise((r) => setTimeout(r, 6000))]); const now = this.now();
    return { at: Math.floor(now), rows: [...this.s.results].reverse().slice(0, 80), next: savedForecasts(this.d.kept(), now, now + 10 * 86400).map(({ e, m }) => ({ time: e.time, currency: e.currency, name: m.name, forecast: amount(e.forecast, m.unit), unit: m.unit, digits: m.digits })), problems: this.problems('r-') };
  }
}
export const COVERED = [...new Set(MEASURES.map((m) => m.currency))];
