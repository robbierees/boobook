// When does price move? Each hour of the day beside the market's usual hour. It says when, never which way. Plain arithmetic, no AI.
/** One hour: `x` is its size beside an average hour (1 = average), `n` how many past hours that rests on. */
export interface HourBar { hour: number; x: number; n: number }
/** A busy hour is at least this many times the usual one, a quiet hour at most this many. */
export const BUSY = 1.2, QUIET = 0.75;
const round = (h: number) => ((h % 24) + 24) % 24;
/** Hours counted on a market's own clock (so daylight saving there does not blur them), moved to the reader's clock. Both offsets are seconds from UTC, now. */
export const onMyClock = (bars: HourBar[], theirs: number, mine: number): HourBar[] => bars.map((b) => ({ ...b, hour: round(b.hour + (mine - theirs) / 3600) })).sort((a, b) => a.hour - b.hour);
export interface Pulse { kind: 'busy' | 'quiet' | 'usual' | 'shut'; x?: number; /** when a busy stretch is on: the hour it ends. Otherwise the hour the next one starts */ at?: number; /** whole hours and part hours until then */ inHours?: number }
/** What this hour is usually like, and when that changes. `now` is the hour on the reader's clock, 13.5 = half past one. */
export function pulse(bars: HourBar[], now: number): Pulse {
  const find = (h: number) => bars.find((b) => round(h - b.hour) < 1), here = find(now), busy = (b?: HourBar) => !!b && b.x >= BUSY, kind: Pulse['kind'] = !here ? 'shut' : busy(here) ? 'busy' : here.x <= QUIET ? 'quiet' : 'usual', start = here ? now - round(now - here.hour) : Math.floor(now);
  for (let k = 1; k <= 24; k++) { const b = find(start + k + 1e-6); if (busy(b) !== (kind === 'busy')) return { kind, x: here?.x, at: round(b ? b.hour : start + k), inHours: start + k - now }; }
  return { kind, x: here?.x };
}
/** 23 is 11 pm, 0 is 12 am, 9.5 is 9:30 am. */
export const hourName = (h: number) => { const v = round(h), m = Math.round((v % 1) * 60), q = Math.floor(v); return `${q % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${q < 12 ? 'am' : 'pm'}`; };
export const waitName = (h: number) => { const m = Math.max(1, Math.round(h * 60)), q = Math.floor(m / 60), r = m % 60; return [q ? `${q} h` : '', r ? `${r} min` : ''].filter(Boolean).join(' '); };

export const HOUR_GROUPS: { id: string; name: string; sections: string[]; known: string[] }[] = [
  { id: 'fx', name: 'Currency pairs', sections: ['Forex'], known: ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'EURJPY', 'GBPJPY', 'AUDJPY'] },
  { id: 'indices', name: 'Share indices', sections: ['Indices'], known: ['AUS200', 'US500', 'NAS100', 'US30', 'GER40', 'UK100', 'JPN225', 'HK50'] },
  { id: 'other', name: 'Metals, energy and crypto', sections: ['Metals', 'Energy', 'Crypto'], known: ['XAUUSD', 'XAGUSD', 'SPOTCRUDE', 'SPOTBRENT', 'NATGAS', 'BTCUSD', 'ETHUSD', 'COPPER'] },
];
/** Which markets stand for each group: the well known ones this broker lists, then favourites, then whatever it has, eight at most. */
export function groupMarkets(listed: { name: string; section: string }[], favourites: string[]): { id: string; name: string; markets: string[] }[] {
  const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return HOUR_GROUPS.map((g) => { const mine = listed.filter((s) => g.sections.includes(s.section)), best = [...g.known.map((k) => mine.find((s) => plain(s.name) === k)?.name), ...favourites.filter((f) => mine.some((s) => s.name === f))].filter((x): x is string => !!x); if (new Set(best).size < 3) best.push(...mine.map((s) => s.name)); const markets = [...new Set(best)].slice(0, 8), kinds = g.sections.filter((k) => mine.some((s) => s.section === k && markets.includes(s.name))), said = kinds.map((k, i) => (i ? k.toLowerCase() : k));
    return { id: g.id, name: g.sections.length > 1 && said.length < g.sections.length ? said.join(' and ') : g.name, markets }; }).filter((g) => g.markets.length);
}
/** The middle of a group: each market counts once. An hour most of the group does not trade is left blank. */
export function groupHours(lists: HourBar[][]): HourBar[] {
  return Array.from({ length: 24 }, (_, hour) => { const v = lists.map((l) => l.find((b) => Math.floor(b.hour) === hour)).filter((b): b is HourBar => !!b); return { hour, x: v.reduce((s, b) => s + b.x, 0) / (v.length || 1), n: v.length * 2 >= lists.length ? v.reduce((s, b) => s + b.n, 0) : 0 }; }).filter((b) => b.n > 0);
}
/** `more`: still being counted, ask again soon. Hours here are on each market's own clock. */
export interface HourGroups { groups: { id: string; name: string; markets: { symbol: string; tz: string; byHour: HourBar[] }[]; of: number }[]; more?: boolean }
