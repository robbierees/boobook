import { SECTIONS } from './markets';
// Several named watchlists. `watchlist` is always the list in use (the app's Favourites); the others wait in `otherLists`.
// Each list can be broken into the owner's own categories (`listGroups` for the list in use, `groups` for the ones waiting).
export interface ListGroup { name: string; symbols: string[] }
export interface NamedList { name: string; symbols: string[]; groups?: ListGroup[] }
export interface ListState { watchlist: string[]; listName: string; otherLists: NamedList[]; listGroups?: ListGroup[] }
export const GROUPS_MAX = 20;
const inUse = (s: ListState): NamedList => ({ name: s.listName || 'Favourites', symbols: [...s.watchlist], ...(s.listGroups?.length ? { groups: s.listGroups } : {}) });
export const LISTS_MAX = 12;
export const cleanListName = (raw: unknown): string => String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 30);
export const listNames = (s: ListState): string[] => [s.listName || 'Favourites', ...(s.otherLists || []).map((l) => l.name)];
const taken = (s: ListState, name: string) => listNames(s).some((n) => n.toLowerCase() === name.toLowerCase());
/** Each function changes `s` in place and throws a plain-English reason if it cannot. */
export function switchList(s: ListState, name: string): void {
  const i = (s.otherLists || []).findIndex((l) => l.name === name);
  if (i < 0) return; // already showing, or gone
  const next = s.otherLists[i];
  s.otherLists = [...s.otherLists.slice(0, i), inUse(s), ...s.otherLists.slice(i + 1)];
  s.listName = next.name; s.watchlist = [...next.symbols]; s.listGroups = next.groups ?? [];
}
export function newList(s: ListState, raw: unknown): void {
  const name = cleanListName(raw);
  if (!name) throw new Error('Give the list a name');
  if (taken(s, name)) throw new Error('You already have a list with that name');
  if (listNames(s).length >= LISTS_MAX) throw new Error(`You can keep up to ${LISTS_MAX} lists`);
  s.otherLists = [...(s.otherLists || []), inUse(s)];
  s.listName = name; s.watchlist = []; s.listGroups = [];
}
export function renameList(s: ListState, raw: unknown): void {
  const name = cleanListName(raw);
  if (!name) throw new Error('Give the list a name');
  if (name.toLowerCase() !== (s.listName || '').toLowerCase() && taken(s, name)) throw new Error('You already have a list with that name');
  s.listName = name;
}
/** Deletes the list in use and shows the next one. The last list cannot be deleted. */
export function deleteList(s: ListState): void {
  if (!(s.otherLists || []).length) throw new Error('This is your only list');
  const [next, ...rest] = s.otherLists;
  s.listName = next.name; s.watchlist = [...next.symbols]; s.listGroups = next.groups ?? []; s.otherLists = rest;
}
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Adds an empty category to the list in use and returns its tidied name. */
export function addGroup(s: ListState, raw: unknown): string {
  const name = cleanListName(raw), all = s.listGroups || [];
  if (!name) throw new Error('Give the category a name');
  if (all.some((g) => sameName(g.name, name))) throw new Error('You already have a category with that name');
  if (all.length >= GROUPS_MAX) throw new Error(`A list can have up to ${GROUPS_MAX} categories`);
  s.listGroups = [...all, { name, symbols: [] }]; return name;
}
export function renameGroup(s: ListState, was: string, raw: unknown): void {
  const name = cleanListName(raw), all = s.listGroups || [];
  if (!name) throw new Error('Give the category a name');
  if (all.some((g) => g.name !== was && sameName(g.name, name))) throw new Error('You already have a category with that name');
  s.listGroups = all.map((g) => (g.name === was ? { ...g, name } : g));
}
/** Its markets stay in the list and go back under their usual sections. */
export function deleteGroup(s: ListState, name: string): void { s.listGroups = (s.listGroups || []).filter((g) => g.name !== name); }
export function moveGroup(s: ListState, name: string, by: -1 | 1): void {
  const all = [...(s.listGroups || [])], i = all.findIndex((g) => g.name === name), j = i + by;
  if (i < 0 || j < 0 || j >= all.length) return;
  [all[i], all[j]] = [all[j], all[i]]; s.listGroups = all;
}
/** Files a market under one category (null = none), before another market when given. A market not in the list yet is added to it. */
export function putInGroup(s: ListState, symbol: string, to: string | null, before?: string): void {
  if (to !== null && !(s.listGroups || []).some((g) => g.name === to)) return;
  if (!s.watchlist.includes(symbol)) s.watchlist = [...s.watchlist, symbol];
  s.listGroups = (s.listGroups || []).map((g) => {
    const rest = g.symbols.filter((x) => x !== symbol); if (g.name !== to) return { ...g, symbols: rest };
    const at = before ? rest.indexOf(before) : -1; return { ...g, symbols: at < 0 ? [...rest, symbol] : [...rest.slice(0, at), symbol, ...rest.slice(at)] };
  });
}
/** How a list is shown: its own categories in order, then the usual sections for the rest. Every market in `names` appears exactly once. */
export function groupedList(names: string[], groups: ListGroup[], section: (name: string) => string): { name: string; own: boolean; symbols: string[] }[] {
  const left = new Set(names), own = groups.map((g) => ({ name: g.name, own: true, symbols: g.symbols.filter((x) => left.delete(x)) }));
  return [...own, ...SECTIONS.map((sec) => ({ name: sec as string, own: false, symbols: [...left].filter((x) => section(x) === sec) })).filter((g) => g.symbols.length)];
}
export function cleanGroups(raw: unknown): ListGroup[] {
  const out: ListGroup[] = [], used = new Set<string>();
  for (const g of Array.isArray(raw) ? raw : []) {
    const name = cleanListName(g?.name); if (!name || out.some((x) => sameName(x.name, name)) || out.length >= GROUPS_MAX) continue;
    out.push({ name, symbols: (Array.isArray(g?.symbols) ? g.symbols : []).filter((x: unknown) => typeof x === 'string' && x.length < 40 && !used.has(x) && !!used.add(x)).slice(0, 200) });
  }
  return out;
}
/** Tidies lists read from disk or a backup: names unique, sizes capped. */
export function cleanLists(raw: unknown): NamedList[] {
  const out: NamedList[] = [];
  for (const l of Array.isArray(raw) ? raw : []) {
    const name = cleanListName(l?.name);
    if (!name || out.some((x) => x.name.toLowerCase() === name.toLowerCase()) || out.length >= LISTS_MAX - 1) continue;
    const groups = cleanGroups(l?.groups);
    out.push({ ...(groups.length ? { groups } : {}), name, symbols: (Array.isArray(l?.symbols) ? l.symbols : []).filter((x: unknown) => typeof x === 'string' && x.length < 40).slice(0, 60) });
  }
  return out;
}
