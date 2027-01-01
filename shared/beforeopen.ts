// Before the open: what each part of Wall Street did overnight, the ASX sector that goes with it, whether that sector was already trending,
// and how often an overnight move really carried over. ASX sector indices have no true opening price (their shares open one group at a time,
// so the index "opens" at the last close), so each sector here is the plain average of its biggest shares, which do.
import { odds, type Odds } from './analytics';
import { shared } from './handover';
import { localDate, zonedToUnix } from './sessions';
import type { Candle } from './types';

export interface LeadSector { id: string; name: string; /** the US fund that stands for it */ us: string; usName: string; /** the ASX's big names in it */ shares: string[]; /** the industry the whole-ASX list files it under */ industry?: string }
const S = (id: string, name: string, us: string, usName: string, shares: string, industry?: string): LeadSector => ({ id, name, us, usName, shares: shares.split(' ').map((x) => `${x}.AX`), industry });
/** Chosen in advance by what the fund holds, never by which pair fitted best. */
export const LEADS: LeadSector[] = [
  S('miners', 'Miners', 'PICK', 'Global miners', 'BHP RIO FMG S32 MIN', 'Mining and materials'), S('gold', 'Gold miners', 'GDX', 'Gold miners', 'NST EVN PRU RRL RSG'),
  S('uranium', 'Uranium', 'URA', 'Uranium', 'PDN BOE DYL LOT BMN'), S('energy', 'Oil and gas', 'XLE', 'US energy', 'WDS STO BPT KAR VEA', 'Oil, gas, coal and uranium'),
  S('banks', 'Banks and finance', 'XLF', 'US banks and finance', 'CBA NAB WBC ANZ MQG', 'Banks and finance'), S('tech', 'Technology', 'XLK', 'US technology', 'WTC XRO TNE NXT DTL', 'Technology'),
  S('health', 'Health', 'XLV', 'US health', 'CSL RMD COH SHL RHC', 'Health'), S('property', 'Property', 'XLRE', 'US property', 'GMG SCG SGP MGR VCX', 'Property'),
  S('retail', 'Retail and travel', 'XLY', 'US shops and travel', 'WES ALL JBH HVN FLT', 'Retail, travel and cars'), S('food', 'Food and household', 'XLP', 'US food and household', 'WOW COL TWE A2M EDV', 'Food and household'),
  S('media', 'Media and telecoms', 'XLC', 'US media and telecoms', 'TLS REA CAR SEK TPG', 'Media and telecoms'), S('industry', 'Industrials', 'XLI', 'US industrials', 'BXB TCL QAN CPU ALQ', 'Industrials'),
  S('power', 'Utilities', 'XLU', 'US utilities', 'ORG AGL APA', 'Utilities'),
];
/** The wider picture, from the broker's own live prices: the first name the broker lists is used. */
export const BACKDROP: { name: string; symbols: string[] }[] = [
  { name: 'US 500', symbols: ['US500', 'SPX500'] }, { name: 'ASX 200', symbols: ['AUS200'] }, { name: 'Gold', symbols: ['XAUUSD', 'GOLD'] }, { name: 'Copper', symbols: ['Copper', 'COPPER', 'XCUUSD'] },
  { name: 'Oil (Brent)', symbols: ['SpotBrent', 'XBRUSD', 'UKOIL'] }, { name: 'Aussie dollar', symbols: ['AUDUSD'] },
];
const SYD = 'Australia/Sydney', NY = 'America/New_York';
const key = (tz: string, t: number) => { const d = localDate(tz, t); return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`; };
export const sydneyDay = (t: number) => key(SYD, t);
export interface Day { day: string; open: number; close: number }
/** Daily candles by their own exchange's date, the running day left out: `shut` is when that exchange is done, in minutes after its midnight. */
export function daysOf(c: Candle[], where: 'asx' | 'us', now: number): { done: Day[]; running?: Day } {
  const tz = where === 'asx' ? SYD : NY, today = key(tz, now), d = localDate(tz, now), over = d.h * 60 + d.min >= (where === 'asx' ? 16 * 60 + 35 : 16 * 60 + 20), by = new Map<string, Day>();
  for (const x of c) if (x.open > 0 && x.close > 0) by.set(key(tz, x.time), { day: key(tz, x.time), open: x.open, close: x.close });
  const all = [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1)), last = all[all.length - 1];
  return last?.day === today && !over ? { done: all.slice(0, -1), running: last } : { done: all };
}
export interface Move { day: string; /** against the last close, % */ gap: number; /** open to close, % */ after: number }
/** The free source sometimes repeats the day before's opening price, or its close, where the real opening price should be (about 2% of days, and far more on the newest one; checked against a broker's candles on 1/1/2027). Such a day says nothing about the jump, so it is not used. */
export const copied = (a: Day, b: Day) => Math.abs(b.open / a.open - 1) < 1e-6 || Math.abs(b.open / a.close - 1) < 1e-6;
/** One sector's days: the plain average of its shares. A day needs at least three of them (all, when there are only three). */
export function sectorDays(shares: Day[][]): Move[] {
  const by = new Map<string, { gap: number[]; after: number[] }>();
  for (const s of shares) for (let i = 1; i < s.length; i++) { const a = s[i - 1], b = s[i]; if (copied(a, b)) continue; const gap = (b.open / a.close - 1) * 100, after = (b.close / b.open - 1) * 100; if (Math.abs(gap) > 40 || Math.abs(after) > 40) continue; /* a figure that bad is a mistake in the data */ const e = by.get(b.day) ?? { gap: [], after: [] }; e.gap.push(gap); e.after.push(after); by.set(b.day, e); }
  const avg = (x: number[]) => x.reduce((p, v) => p + v, 0) / x.length;
  return [...by].filter(([, e]) => e.gap.length >= 3).map(([day, e]) => ({ day, gap: avg(e.gap), after: avg(e.after) })).sort((a, b) => (a.day < b.day ? -1 : 1));
}
/** What the US did between two Sydney sessions: every New York day on or after the last Sydney day and before this one. Undefined when New York did not trade. */
export function overnight(us: Day[], last: string, day: string): { pct: number; day: string } | undefined {
  let lo = 0, hi = us.length; while (lo < hi) { const m = (lo + hi) >> 1; if (us[m].day < day) lo = m + 1; else hi = m; }
  const end = us[lo - 1]; let i = lo - 1; while (i >= 0 && us[i].day >= last) i--;
  return end && i >= 0 && end.day >= last ? { pct: (end.close / us[i].close - 1) * 100, day: end.day } : undefined;
}
export interface LeadNight { day: string; us: number; gap: number; after: number }
export const nightsFor = (m: Move[], us: Day[]): LeadNight[] => m.flatMap((x, i) => { const u = i ? overnight(us, m[i - 1].day, x.day) : undefined; return u ? [{ day: x.day, us: u.pct, gap: x.gap, after: x.after }] : []; });
export interface Side { n: number; /** averages, % */ gap: number; after: number; /** opened the same way as the US; went on the same way after the open */ opened: Odds; went: Odds; /** how often it goes that way after the open on any day */ usual: number; /** does the move carry on after the open? */ carries: boolean }
const median = (x: number[]) => { const s = [...x].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
/** Nights at least as big as a usual one, up (1) or down (-1). "Carries" is a hard test, because 26 of them are made at once: well beyond chance, on average worth having, and there in both the older and the newer half. */
export function sideOf(all: LeadNight[], way: 1 | -1, unit: number): Side {
  const l = all.filter((x) => x.us * way >= unit), n = l.length, avg = (x: LeadNight[], f: (q: LeadNight) => number) => (x.length ? x.reduce((s, q) => s + f(q), 0) / x.length : 0), went = l.filter((x) => x.after * way > 0).length, usual = all.length ? all.filter((x) => x.after * way > 0).length / all.length : 0;
  const score = (x: LeadNight[]) => (x.length ? (x.filter((q) => q.after * way > 0).length / x.length - usual) / Math.sqrt(Math.max(1e-9, (usual * (1 - usual)) / x.length)) : 0), half = n >> 1, holds = (x: LeadNight[]) => score(x) > 1.5 && avg(x, (q) => q.after) * way > 0.05;
  return { n, gap: avg(l, (x) => x.gap), after: avg(l, (x) => x.after), opened: odds(l.filter((x) => x.gap * way > 0).length, n), went: odds(went, n), usual: Math.round(usual * 100), carries: n >= 60 && score(l) > 2.9 && avg(l, (x) => x.after) * way > 0.1 && holds(l.slice(0, half)) && holds(l.slice(half)) };
}
export type Trend = 'up' | 'down' | 'sideways';
/** Where the sector was already going: its average share against its own 20 and 50-day averages, up to the last close. */
export function trendOf(days: Day[][]): { trend: Trend; month: number } | undefined {
  const by = new Map<string, number[]>(); for (const s of days) for (let i = Math.max(1, s.length - 160); i < s.length; i++) { const r = s[i].close / s[i - 1].close; if (Math.abs(r - 1) < 0.4) by.set(s[i].day, [...(by.get(s[i].day) ?? []), r]); } // closing prices only
  const r = [...by].filter(([, x]) => x.length >= 3).sort((a, b) => (a[0] < b[0] ? -1 : 1)); if (r.length < 60) return undefined; let v = 100; const p = r.map(([, x]) => (v *= x.reduce((s, q) => s + q, 0) / x.length)), mean = (k: number) => p.slice(-k).reduce((s, x) => s + x, 0) / k, now = p[p.length - 1], a = mean(20), b = mean(50);
  return { trend: now > b && a > b ? 'up' : now < b && a < b ? 'down' : 'sideways', month: (now / p[p.length - 22] - 1) * 100 };
}
export interface Strong { symbol: string; month?: number | null }
export interface LeadRow { id: string; name: string; us: string; usName: string; /** last night, % */ move?: number; /** a usual night for it, % */ unit: number; /** at least a usual night */ big: boolean; trend?: Trend; month?: number; side?: Side; nights: number; from?: string; inGap: number; inAfter: number; /** today, once Sydney is open: the jump, and the move since */ gap?: number; since?: number; strong: Strong[]; note?: string }
export interface BeforeOpen { at: number; note?: string; wait?: boolean; /** the Sydney day this is about */ day?: string; opens?: number; state?: 'waiting' | 'trading'; /** the New York day the moves are from */ usDay?: string; /** New York is trading now, or has not yet */ early?: boolean; /** New York closes again before Sydney opens, so the plan is not ready to write down */ more?: boolean; rows: LeadRow[]; backdrop: { name: string; symbol: string; pct: number }[]; problems: string[]; /** the plan for this day: a draft until it has been written down */ plan?: OpenPlan & { draft: boolean; due?: number } }
/** One sector's row. `day` is the Sydney day it is about, `last` the one before it. */
export function leadRow(l: LeadSector, usDays: Day[], shares: { done: Day[]; running?: Day }[], last: string, day: string): LeadRow {
  const m = sectorDays(shares.map((s) => s.done)), all = nightsFor(m, usDays), unit = median(all.map((x) => Math.abs(x.us))), u = overnight(usDays, last, day), big = !!u && Math.abs(u.pct) >= unit, t = trendOf(shares.map((s) => s.done.filter((x) => x.day < day)));
  const today = sectorDays(shares.map((s) => { const r = s.running ?? s.done.find((d) => d.day === day), was = s.done.filter((d) => d.day < day).pop(); return r?.day === day && was ? [was, r] : []; }))[0];
  return { id: l.id, name: l.name, us: l.us, usName: l.usName, move: u?.pct, unit, big, ...(t ?? {}), ...(u && all.length >= 250 && big ? { side: sideOf(all, u.pct > 0 ? 1 : -1, unit) } : {}), nights: all.length, from: all[0]?.day, inGap: Math.round(shared(all.map((x) => x.us), all.map((x) => x.gap))), inAfter: Math.round(shared(all.map((x) => x.us), all.map((x) => x.after))), ...(today ? { gap: today.gap, since: today.after } : {}), strong: [] };
}
/** With its trend, against it, or neither: the overnight move only counts when it was at least a usual one. */
export const standing = (r: LeadRow): 'with' | 'against' | '' => (!r.big || r.move === undefined || !r.trend || r.trend === 'sideways' ? '' : (r.move > 0) === (r.trend === 'up') ? 'with' : 'against');
/** Best night first. */
export const byMove = (a: LeadRow, b: LeadRow) => (b.move ?? -99) - (a.move ?? -99);
/** The day it is about: today until Sydney has closed, then the next day it trades. And the one before it. */
export function sydneyDays(now: number, trades: (day: string) => boolean): { day: string; last: string } {
  const step = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10), c = localDate(SYD, now); let day = sydneyDay(now); if (c.h * 60 + c.min >= 16 * 60 + 35) day = step(day, 1);
  for (let i = 0; i < 12 && !trades(day); i++) day = step(day, 1); let last = step(day, -1); for (let i = 0; i < 12 && !trades(last); i++) last = step(last, -1); return { day, last };
}
/** The strongest of a sector's big shares over the last month, best first. */
export function strongest(l: LeadSector, days: Day[][], n = 3, weakest = false): { ticker: string; month: number }[] {
  return l.shares.flatMap((t, i) => { const d = days[i] ?? [], a = d[d.length - 22], b = d[d.length - 1]; return a && b ? [{ ticker: t, month: (b.close / a.close - 1) * 100 }] : []; }).sort((a, b) => (weakest ? a.month - b.month : b.month - a.month)).slice(0, n);
}
const pc = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`, list = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`), low = (r: LeadRow) => r.name.toLowerCase();
/** The night in two or three plain sentences: what was biggest, what goes with its own trend, and what history says about chasing it. */
export function openWords(d: BeforeOpen): string[] {
  const r = d.rows.filter((x) => x.move !== undefined); if (!r.length) return []; const big = r.filter((x) => x.big), out: string[] = [], up = big.filter((x) => x.move! > 0).slice(0, 2), down = big.filter((x) => x.move! < 0).slice(-2).reverse();
  if (!big.length) return [`A quiet night: no US sector moved more than it usually does${d.early ? ' so far' : ''}, so it says little about ${d.state === 'trading' ? 'today' : 'the next open'}.`];
  out.push(`${[up.length ? `Strongest in the US: ${list(up.map((x) => `${low(x)} ${pc(x.move!)}`))}.` : '', down.length ? `Weakest: ${list(down.map((x) => `${low(x)} ${pc(x.move!)}`))}.` : ''].filter(Boolean).join(' ')}`);
  const w = big.filter((x) => standing(x) === 'with'); out.push(w.length ? `Going the same way as the ASX sector’s own trend: ${list(w.map((x) => `${low(x)} (${x.trend})`))}.` : 'None of the big moves goes the same way as the ASX sector’s own trend.');
  const c = big.filter((x) => x.side?.carries); out.push(c.length ? `After a night like this, ${list(c.map(low))} ${c.length > 1 || /s$/.test(low(c[0])) ? 'have' : 'has'} kept going after the open more often than not, by a small amount. For the rest, most of the move has come in the opening jump and what followed was not reliable.` : 'After nights like this, most of the move has come in the opening jump and what followed was not reliable, so chasing it has had no edge.');
  return out;
}

// ---- the plan, written half an hour before Sydney opens and then left alone ----
/** One share to watch: what would make it worth a look half an hour in, and what rules it out. Prices are the last session's. */
export interface PlanShare { symbol: string; close: number; /** the last session's high (or low, going down) */ trigger: number; /** opening beyond this has already used up a usual day */ tooFar: number }
export interface PlanItem { id: string; name: string; way: 'up' | 'down'; move: number; /** such nights have carried on after the open */ carries: boolean; shares: PlanShare[] }
export interface OpenPlan { day: string; at: number; words: string[]; items: PlanItem[] }
/** When it is written and when the Asian session pick is made, by Sydney's clock, so both move with daylight saving. */
export const PLAN_TIME = '09:30', ASIA_TIME = '10:30';
const hm = (t: string) => { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(t.trim()); return m ? [Number(m[1]), Number(m[2])] : undefined; };
/** A Sydney time of day as Unix seconds, on a Sydney date. */
export function sydneyAt(day: string, time: string): number | undefined { const c = hm(time), [y, m, d] = day.split('-').map(Number); return c && zonedToUnix(SYD, y, m, d, c[0], c[1]); }
/** Whether New York has a close still to come between now and Sydney's next open, so that the figures can change. */
export function usToCome(now: number, opens: number, nyTrades: (day: string) => boolean): boolean {
  for (let t = now - 86400; t < opens + 86400; t += 43200) { const day = new Date(t * 1000).toISOString().slice(0, 10), [y, m, d] = day.split('-').map(Number), shut = zonedToUnix('America/New_York', y, m, d, 16, 0); if (shut > now && shut < opens && nyTrades(day)) return true; }
  return false;
}
/** The levels for one share from its finished daily candles, or undefined when they make no sense together. */
export function planShare(symbol: string, c: Candle[], way: 'up' | 'down'): PlanShare | undefined {
  const a = c.slice(-15), b = a[a.length - 1]; if (a.length < 15) return undefined; let sum = 0; for (let i = 1; i < a.length; i++) sum += Math.max(a[i].high, a[i - 1].close) - Math.min(a[i].low, a[i - 1].close);
  const day = sum / (a.length - 1), trigger = way === 'up' ? b.high : b.low, tooFar = way === 'up' ? b.close + day : b.close - day; return day > 0 && (way === 'up' ? tooFar > trigger : tooFar < trigger) ? { symbol, close: b.close, trigger, tooFar } : undefined;
}
/** Up to three sectors where a big night agrees with the sector's own trend, the biggest against its usual night first. */
export const planRows = (rows: LeadRow[]): LeadRow[] => rows.filter((r) => standing(r) === 'with').sort((a, b) => Number(!!b.side?.carries) - Number(!!a.side?.carries) || Math.abs(b.move!) / b.unit - Math.abs(a.move!) / a.unit).slice(0, 3);
export function planNote(p: OpenPlan): string {
  const up = p.items.filter((i) => i.way === 'up'), down = p.items.filter((i) => i.way === 'down'), say = (i: PlanItem) => `${i.name.toLowerCase()} (${i.shares.map((s) => s.symbol.replace(/^\$|\.(AX|AU)$/g, '')).join(', ')})`;
  return p.items.length ? [up.length ? `Watch for strength: ${list(up.map(say))}.` : '', down.length ? `Watch for weakness: ${list(down.map(say))}.` : ''].filter(Boolean).join(' ') : 'Nothing lines up today: no big US move goes with an ASX sector’s own trend. There is no need to trade the open.';
}
