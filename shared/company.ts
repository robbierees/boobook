// The Company page: what a share earns, how healthy it is, and what today's price is counting on.
// Every figure keeps the name of where it came from, and where two sources give the same figure they are compared.
// Sources, checked live 31/12/2026:
//   ASX company page (key-statistics): four years of sales and profit, today's price to earnings, dividend, total assets and debts.
//   Official US accounts (data.sec.gov companyfacts): figures from each yearly 10-K a company files.
//   Yahoo Finance (fundamentals-timeseries): four years of cash flow, debt and cash. Not an official service, so it is off until the owner switches it on.
// Pure sums, no network. Nothing here is a forecast or advice.
export type Source = 'ASX' | 'US accounts' | 'Yahoo';
export const FIELDS = ['sales', 'profit', 'opCash', 'capex', 'debt', 'cash', 'equity', 'assets', 'liabilities', 'shares', 'paid'] as const;
export type Field = (typeof FIELDS)[number];
/** One financial year. Money is in the company's reporting currency, whole units. */
export type Year = { end: string /* YYYY-MM */ } & Partial<Record<Field, number>> & { from: Partial<Record<Field, Source>> };
export interface Clash { end: string; field: Field; a: Source; av: number; b: Source; bv: number }
export interface Peer { ticker: string; name: string; value?: number; pe?: number; yieldPct?: number; margin?: number; growth?: number }
export interface Company {
  ticker: string; name: string; about?: string; sector?: string; site?: string; exchange?: string;
  /** what the share trades in, what the company writes its accounts in, and what the figures here are shown in: always AUD for an ASX share */ priceIn: string; accountsIn: string; moneyIn: string;
  price?: number; value?: number; pe?: number; eps?: number; yieldPct?: number;
  dividend?: { amount: number; currency: string; declared?: string; exDate?: string; payDate?: string; frankingPct?: number };
  years: Year[];
  /** the same years as the company wrote them, in accountsIn: for checking against its report */ filed: Year[];
  /** price to earnings at each year end, in the share's own currency */ past: { end: string; pe: number | null }[];
  peers: Peer[]; peerGroup?: string;
  /** a bank or insurer: debt and cash flow mean something else there */ lender: boolean;
  compared: number; clashes: Clash[];
  news: { date: string; headline: string; priceSensitive: boolean; url?: string }[];
  sources: string[]; missing: string[]; yahoo: boolean; /** an ASX share shown without reading the ASX's website */ asxOff?: boolean;
}

const fin = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
/** The ASX writes -99999.99 where there is no figure, such as price to earnings for a company making a loss. */
export const real = (x: unknown): number | undefined => { const n = fin(x); return n === undefined || n <= -99999 ? undefined : n; };
const monthOfSerial = (n: number) => new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 7);
const put = (m: Map<string, Year>, end: string, f: Field, v: number | undefined, from: Source) => { if (v === undefined) return; const y = m.get(end) ?? m.set(end, { end, from: {} }).get(end)!; y[f] = v; y.from[f] = from; };
const inOrder = (m: Map<string, Year>) => [...m.values()].sort((a, b) => a.end.localeCompare(b.end));

export function asxYears(stats: any): { years: Year[]; currency?: string } {
  const m = new Map<string, Year>(), list = Array.isArray(stats?.data?.incomeStatement) ? stats.data.incomeStatement : [];
  for (const x of list) { if (!fin(x?.fPeriodEndDate)) continue; const end = monthOfSerial(x.fPeriodEndDate); put(m, end, 'sales', real(x.revenue), 'ASX'); put(m, end, 'profit', real(x.netIncome), 'ASX'); }
  return { years: inOrder(m), currency: typeof list[0]?.curCode === 'string' ? list[0].curCode : undefined };
}

const YAHOO: Partial<Record<Field, string>> = { sales: 'OperatingRevenue', profit: 'NetIncome', opCash: 'OperatingCashFlow', capex: 'CapitalExpenditure', debt: 'TotalDebt', cash: 'CashAndCashEquivalents', equity: 'StockholdersEquity', assets: 'TotalAssets', liabilities: 'TotalLiabilitiesNetMinorityInterest', shares: 'OrdinarySharesNumber', paid: 'CashDividendsPaid' };
const FREE = 'FreeCashFlow';
export const yahooUrl = (ticker: string, now: number) => `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(ticker)}?type=${[...Object.values(YAHOO), FREE].map((t) => `annual${t}`).join(',')}&period1=1262304000&period2=${Math.floor(now)}`;
export function yahooYears(json: any): { years: Year[]; currency?: string } {
  const m = new Map<string, Year>(), free = new Map<string, number>(); let currency: string | undefined;
  for (const r of Array.isArray(json?.timeseries?.result) ? json.timeseries.result : []) {
    const type = String(r?.meta?.type?.[0] || ''), f = (Object.keys(YAHOO) as Field[]).find((k) => `annual${YAHOO[k]}` === type);
    for (const x of Array.isArray(r?.[type]) ? r[type] : []) {
      const v = fin(x?.reportedValue?.raw), end = String(x?.asOfDate || '').slice(0, 7); if (v === undefined || !/^\d{4}-\d{2}$/.test(end)) continue;
      if (type === `annual${FREE}`) free.set(end, v); else if (f) { put(m, end, f, f === 'capex' || f === 'paid' ? Math.abs(v) : v, 'Yahoo'); if (f !== 'shares') currency ||= x.currencyCode; }
    }
  }
  for (const [end, v] of free) { const y = m.get(end); if (y && y.opCash === undefined && y.capex !== undefined) put(m, end, 'opCash', v + y.capex, 'Yahoo'); } // the same sum turned round: what is left after spending, plus the spending
  return { years: inOrder(m), currency };
}

const US: Partial<Record<Field, string[]>> = {
  sales: ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet'], profit: ['NetIncomeLoss'], opCash: ['NetCashProvidedByUsedInOperatingActivities'], capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'],
  cash: ['CashAndCashEquivalentsAtCarryingValue'], equity: ['StockholdersEquity'], assets: ['Assets'], liabilities: ['Liabilities'], paid: ['PaymentsOfDividends', 'PaymentsOfDividendsCommonStock'],
};
/** A year that ends in the first days of a month belongs to the month before: some US companies end on the nearest weekend. */
const monthEnd = (d: string) => new Date(Date.parse(d) - 7 * 86400000).toISOString().slice(0, 7);
/** Yearly figures from the official US accounts: only whole years, only from yearly reports, the latest filing wins. */
export function usYears(facts: any): Year[] {
  const m = new Map<string, Year>(), g = facts?.facts?.['us-gaap'] || {}, days = (x: any) => (Date.parse(x.end) - Date.parse(x.start)) / 86400000;
  for (const f of Object.keys(US) as Field[]) for (const tag of [...US[f]!].reverse()) { // the first name in the list is written last, so it wins
    const best = new Map<string, { val: number; filed: string }>();
    for (const x of g[tag]?.units?.USD || []) {
      if (!/^10-K/.test(x.form || '') || fin(x.val) === undefined || (x.start && (days(x) < 340 || days(x) > 385))) continue;
      const end = monthEnd(x.end), was = best.get(end); if (!was || x.filed >= was.filed) best.set(end, { val: x.val, filed: x.filed });
    }
    for (const [end, x] of best) put(m, end, f, x.val, 'US accounts');
  }
  const eps = new Map<string, { val: number; filed: string }>(); // shares are worked back from the filed profit for each share, so profit and shares always belong together
  for (const x of g.EarningsPerShareDiluted?.units?.['USD/shares'] || []) { if (!/^10-K/.test(x.form || '') || !fin(x.val) || days(x) < 340 || days(x) > 385) continue; const end = monthEnd(x.end), was = eps.get(end); if (!was || x.filed >= was.filed) eps.set(end, x); }
  for (const [end, e] of eps) { const p = m.get(end)?.profit; if (p && Math.abs(e.val) >= 0.05 && p / e.val > 0) put(m, end, 'shares', p / e.val, 'US accounts'); }
  return inOrder(m).filter((y) => y.sales !== undefined || y.profit !== undefined).slice(-10); // balance figures alone are a quarter end, not a year
}

/** Puts sources together, first one first. The same figure from two places is compared; anything over 2% apart (5% for sales, which are counted differently) is reported. */
export function join(...lists: Year[][]): { years: Year[]; compared: number; clashes: Clash[] } {
  const m = new Map<string, Year>(), clashes: Clash[] = []; let compared = 0;
  lists.forEach((list, k) => { for (const y of list) {
    const was = m.get(y.end); if (!was) { if (k === 0 || !lists[0].length) m.set(y.end, { ...y, from: { ...y.from } }); continue; }
    for (const f of FIELDS) { const v = y[f]; if (v === undefined) continue; const w = was[f];
      if (w === undefined) { was[f] = v; was.from[f] = y.from[f]; continue; }
      if (f === 'shares') continue; // counted on different days and in different ways
      compared++; if (Math.abs(v - w) > Math.max(Math.abs(w), Math.abs(v)) * (f === 'sales' ? 0.05 : 0.02)) clashes.push({ end: y.end, field: f, a: was.from[f]!, av: w, b: y.from[f]!, bv: v }); }
  } });
  return { years: inOrder(m), compared, clashes };
}

const BALANCE: Field[] = ['debt', 'cash', 'equity', 'assets', 'liabilities'];
const lastDay = (end: string) => Date.UTC(+end.slice(0, 4), +end.slice(5, 7), 0) / 1000 + 86399;
/** Figures in another currency. What came in over a year uses that year's average rate; what was held on the last day uses that day's. Null when any year has no rate, so currencies are never mixed. */
export function inMoney(years: Year[], rates: { time: number; close: number }[]): Year[] | null {
  const out: Year[] = [];
  for (const y of years) {
    const t = lastDay(y.end), over = rates.filter((x) => x.time > t - 365 * 86400 && x.time <= t), end = over[over.length - 1]; if (over.length < 40 || t - end.time > 12 * 86400) return null;
    const mean = over.reduce((a, x) => a + x.close, 0) / over.length, z: Year = { ...y, from: { ...y.from } };
    for (const f of FIELDS) if (f !== 'shares' && z[f] !== undefined) z[f] = z[f]! * (BALANCE.includes(f) ? end.close : mean);
    out.push(z);
  }
  return out;
}

export interface Split { time: number; times: number }
/** Share counts said in today's shares. A source may or may not have done this already, so each split is judged by whether the count really jumped. */
export function sharesNow(years: Year[], splits: Split[]): Map<string, number> {
  const known = years.filter((y) => y.shares), out = new Map(known.map((y) => [y.end, y.shares!])), at = (y: Year) => Date.UTC(+y.end.slice(0, 4), +y.end.slice(5, 7), 0) / 1000;
  for (const s of splits) {
    const now = known.findIndex((y) => at(y) >= s.time); if (now < 1) continue; const full = Math.log(s.times);
    for (let i = now - 1; i >= Math.max(0, now - 4); i--) { // later filings restate a few earlier years, so the jump can sit further back
      const jump = Math.log(known[i + 1].shares! / known[i].shares!); if (Math.abs(jump - full) >= Math.abs(jump)) continue;
      for (let j = 0; j <= i; j++) out.set(known[j].end, out.get(known[j].end)! * s.times); break;
    }
  }
  return out;
}
/** Price to earnings at each year end. `closes` are split-adjusted closes; `fx` turns the accounts' currency into the share's at that time. A loss has none. */
export function pastPe(years: Year[], shares: Map<string, number>, closes: { time: number; close: number }[], fx: ((t: number) => number | undefined) | null): { end: string; pe: number | null }[] {
  return years.flatMap((y) => {
    const n = shares.get(y.end), t = Date.UTC(+y.end.slice(0, 4), +y.end.slice(5, 7), 0) / 1000 + 86399, rate = fx ? fx(t) : 1; if (!n || y.profit === undefined || !rate) return [];
    let c: { time: number; close: number } | undefined; for (const x of closes) { if (x.time > t) break; c = x; }
    if (!c || t - c.time > 12 * 86400) return []; // no price near that day
    return [{ end: y.end, pe: y.profit > 0 ? c.close / ((y.profit / n) * rate) : null }];
  });
}
export const middle = (list: number[]): number | undefined => { if (!list.length) return undefined; const s = [...list].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
/** Growth a year between two figures, in %. Means nothing when either is a loss. */
export const yearly = (from: number | undefined, to: number | undefined, years: number): number | undefined => (from && to && from > 0 && to > 0 && years > 0 ? ((to / from) ** (1 / years) - 1) * 100 : undefined);
/** What is left after running and keeping up the business. */
export const freeCash = (y: Year | undefined): number | undefined => (y?.opCash !== undefined && y.capex !== undefined ? y.opCash - y.capex : undefined);

export interface Sum { /** profit for each share now */ eps: number; /** growth a year, % */ growth: number; /** the return wanted a year, % */ want: number; /** price to earnings people pay at the end */ later: number; /** part of profit paid out, 0 to 1 */ payout: number }
export const YEARS_OUT = 10;
/** What a share is worth today if profit grows at that rate for ten years, the dividends are paid, and it is then sold at `later` times profit. */
export function worthNow(s: Sum): number {
  let eps = s.eps, sum = 0; const r = 1 + s.want / 100;
  for (let t = 1; t <= YEARS_OUT; t++) { eps *= 1 + s.growth / 100; sum += (eps * s.payout) / r ** t; }
  return sum + (eps * s.later) / r ** YEARS_OUT;
}
/** The growth today's price needs for the wanted return. Null when it is outside -50% to +100% a year. */
export function growthNeeded(price: number, s: Omit<Sum, 'growth'>): number | null {
  if (!(s.eps > 0) || !(price > 0)) return null; let lo = -50, hi = 100;
  if (worthNow({ ...s, growth: lo }) > price || worthNow({ ...s, growth: hi }) < price) return null;
  for (let i = 0; i < 60; i++) { const g = (lo + hi) / 2; if (worthNow({ ...s, growth: g }) < price) lo = g; else hi = g; }
  return (lo + hi) / 2;
}

const SIGN: Record<string, string> = { AUD: 'A$', USD: 'US$', NZD: 'NZ$', GBP: '£', EUR: '€', CAD: 'C$' };
export function big(n: number, cur: string): string { const a = Math.abs(n), s = SIGN[cur] ?? `${cur} `, f = (x: number, w: string) => `${n < 0 ? '-' : ''}${s}${x >= 100 ? x.toFixed(0) : x.toFixed(1)} ${w}`; return a >= 1e12 ? f(a / 1e12, 'trillion') : a >= 999.5e6 ? f(a / 1e9, 'billion') : a >= 1e6 ? f(a / 1e6, 'million') : `${n < 0 ? '-' : ''}${s}${Math.round(a).toLocaleString('en-AU')}`; }
/** The company in a few plain sentences, only from figures that are there. */
export function plainWords(c: Company): string[] {
  const out: string[] = [], y = c.years, last = y[y.length - 1], prev = y[y.length - 2], first = y[0], cur = c.moneyIn, year = (e: string) => e.slice(0, 4);
  if (last?.sales !== undefined && last.profit !== undefined) {
    const move = prev?.sales ? ((last.sales - prev.sales) / Math.abs(prev.sales)) * 100 : undefined;
    out.push(`In ${year(last.end)} it took in ${big(last.sales, cur)}${move !== undefined ? `, ${Math.abs(move) < 1 ? 'about the same as' : `${Math.abs(move).toFixed(0)}% ${move > 0 ? 'more' : 'less'} than`} the year before` : ''}, and ${last.profit >= 0 ? `kept ${big(last.profit, cur)} as profit${last.sales > 0 && last.profit / last.sales >= 0.01 ? `, ${((last.profit / last.sales) * 100).toFixed(0)} cents of every dollar` : ''}` : `lost ${big(-last.profit, cur)}`}.`);
  }
  if (y.length >= 3) { const losses = y.filter((x) => (x.profit ?? 0) < 0).length, n = +year(last.end) - +year(first.end), g = yearly(first.profit, last.profit, n);
    if (losses) out.push(`It made a loss in ${losses} of the last ${y.length} years.`); else if (g !== undefined) out.push(`Profit has ${Math.abs(g) < 1 ? 'stayed about flat' : `${g > 0 ? 'grown' : 'shrunk'} about ${Math.abs(g).toFixed(0)}% a year`} over ${n} years.`); }
  if (!c.lender) {
    const f = freeCash(last); if (f !== undefined) out.push(f >= 0 ? `After running and keeping up the business, ${big(f, cur)} of cash was left over.` : `It spent ${big(-f, cur)} more cash than it brought in.${last.cash ? ` It held ${big(last.cash, cur)}, enough for about ${last.cash / -f >= 1.75 ? `${Math.round(last.cash / -f)} years` : `${Math.max(1, Math.round((last.cash / -f) * 12))} months`} at that rate.` : ''}`);
    if (last?.debt !== undefined && last.cash !== undefined) { const net = last.debt - last.cash; out.push(net <= 0 ? 'It holds more cash than debt.' : `It owes ${big(net, cur)} more than the cash it holds${f && f > 0 ? `, about ${(net / f).toFixed(1)} years of that spare cash` : ''}.`); }
  }
  const was = c.past.flatMap((p) => (p.pe ? [p.pe] : [])), use = middle(was);
  if (c.pe) out.push(`You pay ${c.pe.toFixed(1)} times a year's profit${use && was.length >= 3 ? `. At its last ${was.length} profitable year ends the middle figure was ${use.toFixed(1)}, so it is ${c.pe > use * 1.1 ? 'dearer than' : c.pe < use * 0.9 ? 'cheaper than' : 'close to'} its own past` : ''}.`);
  else if ((c.eps ?? last?.profit ?? 1) <= 0) out.push('There is no price to earnings, because it did not make a profit over the latest 12 months.');
  return out;
}
export const FIELD_WORDS: Record<Field, string> = { sales: 'Sales', profit: 'Profit', opCash: 'Cash from the business', capex: 'Spent on equipment and buildings', debt: 'Debt', cash: 'Cash and term deposits', equity: 'Owners’ share', assets: 'Owns in total', liabilities: 'Owes in total', shares: 'Shares', paid: 'Dividends paid' };
