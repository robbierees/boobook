// Weekly positioning: the US regulator's Commitments of Traders report (CFTC, "Legacy, futures only").
// Public data, no key. Field names and contract codes below were read from the regulator's own service
// (publicreporting.cftc.gov, dataset 6dca-aqww) and each code was checked against the name it returns.
// The report is for the futures market, as at each Tuesday, published the Friday after.

export interface CotContract { code: string; name: string; /** how the contract relates to the market on the chart, when it is not the same thing */ note?: string }
const C = (code: string, name: string): CotContract => ({ code, name });
export const COT: Record<string, CotContract> = {
  SP500: C('13874A', 'E-mini S&P 500'), NAS100: C('209742', 'E-mini Nasdaq 100'), DOW: C('124603', 'Dow Jones ($5)'), RUSSELL: C('239742', 'E-mini Russell 2000'), NIKKEI: C('240743', 'Nikkei 225 (yen)'),
  EUR: C('099741', 'Euro'), JPY: C('097741', 'Japanese yen'), GBP: C('096742', 'British pound'), AUD: C('232741', 'Australian dollar'), CAD: C('090741', 'Canadian dollar'), CHF: C('092741', 'Swiss franc'), NZD: C('112741', 'New Zealand dollar'), MXN: C('095741', 'Mexican peso'),
  GOLD: C('088691', 'Gold'), SILVER: C('084691', 'Silver'), COPPER: C('085692', 'Copper'), PLATINUM: C('076651', 'Platinum'), PALLADIUM: C('075651', 'Palladium'), OIL: C('067651', 'Crude oil (WTI)'), GAS: C('023651', 'Natural gas'),
  BTC: C('133741', 'Bitcoin'), ETH: C('146021', 'Ether'), VIX: C('1170E1', 'VIX'), USD: C('098662', 'US dollar index'),
};
const NAMED: [RegExp, keyof typeof COT][] = [
  [/^(US500|SPX500|SP500|US500\.?CASH|SPX)$/, 'SP500'], [/^(NAS100|USTEC|US100|NDX100|NASDAQ)$/, 'NAS100'], [/^(US30|DJ30|WS30|DOW)$/, 'DOW'], [/^(US2000|RUSSELL2000|RTY)$/, 'RUSSELL'], [/^(JPN225|JP225|NIKKEI225|NI225)$/, 'NIKKEI'],
  [/^(XAUUSD|GOLD)$/, 'GOLD'], [/^(XAGUSD|SILVER)$/, 'SILVER'], [/^(XPTUSD|PLATINUM)$/, 'PLATINUM'], [/^(XPDUSD|PALLADIUM)$/, 'PALLADIUM'], [/^(COPPER|XCUUSD)$/, 'COPPER'],
  [/^(USOIL|WTI|XTIUSD|SPOTCRUDE|CRUDE|CL)$/, 'OIL'], [/^(NATGAS|XNGUSD|NGAS)$/, 'GAS'], [/^(BTCUSD|BTCUSDT|BITCOIN)$/, 'BTC'], [/^(ETHUSD|ETHUSDT|ETHEREUM)$/, 'ETH'], [/^(VIX|VOLX)$/, 'VIX'], [/^(USDX|DXY|USDOLLAR|DX)$/, 'USD'],
];
const CURRENCIES = ['EUR', 'JPY', 'GBP', 'AUD', 'CAD', 'CHF', 'NZD', 'MXN'] as const;
/**
 * Which report lines cover a market. An index, metal or energy market has one. A currency pair has one per currency
 * that is not the US dollar, and the note says which side of the pair it is: traders long the yen are betting USDJPY falls.
 * A market with no US futures contract (AUS200, GER40, HK50 and the like) has none.
 */
export function contractsFor(symbol: string): CotContract[] {
  const s = String(symbol || '').toUpperCase().replace(/[^A-Z0-9.]/g, '');
  for (const [re, key] of NAMED) if (re.test(s)) return [COT[key]];
  if (/^[A-Z]{6}$/.test(s)) {
    const base = s.slice(0, 3), quote = s.slice(3), has = (c: string) => (CURRENCIES as readonly string[]).includes(c);
    const out: CotContract[] = [];
    if (has(base)) out.push({ ...COT[base], note: `${base} is the first currency in ${s}: traders long ${base} are betting ${s} rises.` });
    if (has(quote)) out.push({ ...COT[quote], note: `${quote} is the second currency in ${s}: traders long ${quote} are betting ${s} falls.` });
    if (out.length && (base === 'USD' || quote === 'USD' || out.length === 2)) return out;
  }
  return [];
}
export function cotUrl(code: string, weeks = 156): string {
  const q = new URLSearchParams({ $where: `cftc_contract_market_code='${code.replace(/[^A-Za-z0-9]/g, '')}'`, $order: 'report_date_as_yyyy_mm_dd DESC', $limit: String(weeks),
    $select: 'report_date_as_yyyy_mm_dd,open_interest_all,change_in_open_interest_all,noncomm_positions_long_all,noncomm_positions_short_all,comm_positions_long_all,comm_positions_short_all' });
  return `https://publicreporting.cftc.gov/resource/6dca-aqww.json?${q}`;
}
export interface CotWeek { date: string; openInterest: number; oiChange: number; specLong: number; specShort: number; commLong: number; commShort: number }
/** The service sends every number as text. Rows with a missing figure are dropped. Newest first, as asked for. */
export function parseCot(body: unknown): CotWeek[] {
  if (!Array.isArray(body)) return [];
  const n = (v: unknown) => (v === undefined || v === null || v === '' ? NaN : Number(v));
  return body.map((r: any) => ({ date: String(r?.report_date_as_yyyy_mm_dd || '').slice(0, 10), openInterest: n(r?.open_interest_all), oiChange: n(r?.change_in_open_interest_all) || 0, specLong: n(r?.noncomm_positions_long_all), specShort: n(r?.noncomm_positions_short_all), commLong: n(r?.comm_positions_long_all), commShort: n(r?.comm_positions_short_all) }))
    .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w.date) && [w.openInterest, w.specLong, w.specShort, w.commLong, w.commShort].every(Number.isFinite))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}
export interface CotView {
  date: string; weeks: number; openInterest: number; oiChange: number;
  /** large speculators ("non-commercial"): funds and other big traders who are not hedging */
  specLong: number; specShort: number; specNet: number; specNetChange: number | null;
  /** commercial hedgers: producers and users of the thing itself */
  commNet: number;
  /** where this week's speculator net sits among all the weeks loaded: 0 = the most short, 100 = the most long */
  rank: number | null;
  /** how much of every open contract the speculators' net position is, in per cent */
  netPctOfOi: number | null;
  read: string;
}
/** Plain numbers from the weekly rows (newest first). The rank needs at least 26 weeks, or it is left out. */
export function cotView(weeks: CotWeek[]): CotView | null {
  const w = weeks[0]; if (!w) return null;
  const net = (x: CotWeek) => x.specLong - x.specShort, now = net(w), prev = weeks[1];
  const all = weeks.map(net), below = all.filter((v) => v < now).length, same = all.filter((v) => v === now).length;
  const rank = weeks.length >= 26 ? Math.round((100 * (below + (same - 1) / 2)) / (weeks.length - 1 || 1)) : null;
  const read = rank === null ? 'Not enough weeks loaded to say how unusual this is.'
    : rank >= 90 ? 'Speculators are about as long as they have been in this period. A crowded trade can turn sharply.'
    : rank <= 10 ? 'Speculators are about as short as they have been in this period. A crowded trade can turn sharply.'
    : now > 0 ? 'Speculators are net long, within their usual range.' : now < 0 ? 'Speculators are net short, within their usual range.' : 'Speculators are flat.';
  return { date: w.date, weeks: weeks.length, openInterest: w.openInterest, oiChange: w.oiChange, specLong: w.specLong, specShort: w.specShort, specNet: now, specNetChange: prev ? now - net(prev) : null,
    commNet: w.commLong - w.commShort, rank, netPctOfOi: w.openInterest > 0 ? +((100 * now) / w.openInterest).toFixed(1) : null, read };
}

// ---- how jumpy a market is ----
export interface VolView { atrPct: number; rank: number; days: number; label: 'quiet' | 'normal' | 'busy' | 'wild' }
/**
 * `atrPct` values, oldest first: each day's average true range (14 days) as a per cent of that day's close.
 * The rank is where the latest sits among them all: 0 = the quietest it has been, 100 = the wildest.
 */
export function volView(atrPct: number[]): VolView | null {
  const v = atrPct.filter((x) => Number.isFinite(x) && x > 0); if (v.length < 60) return null;
  const now = v[v.length - 1], below = v.filter((x) => x < now).length, same = v.filter((x) => x === now).length;
  const rank = Math.round((100 * (below + (same - 1) / 2)) / (v.length - 1));
  return { atrPct: +now.toFixed(2), rank, days: v.length, label: rank >= 90 ? 'wild' : rank >= 65 ? 'busy' : rank <= 20 ? 'quiet' : 'normal' };
}

// ---- what a trade costs ----
export interface SwapInfo { long: number; short: number; unit: 'pips' | 'percent' | 'points'; tripleDay?: string; everyHours?: number; weekends?: boolean }
export interface Costs { symbol: string; bid: number; ask: number; spread: number; spreadPct: number; swap: SwapInfo | null; note?: string }
const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/**
 * Reads the overnight charge out of cTrader's symbol details. Field names and enum values are from the official
 * ProtoOASymbol definition: swapLong, swapShort (numbers); swapCalculationType PIPS = 0, PERCENTAGE = 1 (a year, in per cent),
 * POINTS = 2, default PIPS; swapRollover3Days is a day of the week MONDAY = 1 to SUNDAY = 7, default MONDAY;
 * swapPeriod in hours; chargeSwapAtWeekends. The JSON connection may send an enum as its number or its name.
 */
export function swapFromCtrader(y: any): SwapInfo | null {
  if (!y || typeof y.swapLong !== 'number' || typeof y.swapShort !== 'number') return null;
  const t = y.swapCalculationType, unit = t === 1 || t === 'PERCENTAGE' ? 'percent' : t === 2 || t === 'POINTS' ? 'points' : 'pips';
  const d = y.swapRollover3Days, day = typeof d === 'number' ? DAYS[d] : typeof d === 'string' ? DAYS.find((x) => x.toUpperCase() === d) : 'Monday';
  return { long: y.swapLong, short: y.swapShort, unit, tripleDay: day || undefined, everyHours: typeof y.swapPeriod === 'number' && y.swapPeriod > 0 ? y.swapPeriod : undefined, weekends: typeof y.chargeSwapAtWeekends === 'boolean' ? y.chargeSwapAtWeekends : undefined };
}
