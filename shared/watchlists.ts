// Several named watchlists. `watchlist` is always the list in use (the app's Favourites); the others wait in `otherLists`.
export interface ListState { watchlist: string[]; listName: string; otherLists: { name: string; symbols: string[] }[] }
export const LISTS_MAX = 12;
export const cleanListName = (raw: unknown): string => String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 30);
export const listNames = (s: ListState): string[] => [s.listName || 'Favourites', ...(s.otherLists || []).map((l) => l.name)];
const taken = (s: ListState, name: string) => listNames(s).some((n) => n.toLowerCase() === name.toLowerCase());
/** Each function changes `s` in place and throws a plain-English reason if it cannot. */
export function switchList(s: ListState, name: string): void {
  const i = (s.otherLists || []).findIndex((l) => l.name === name);
  if (i < 0) return; // already showing, or gone
  const next = s.otherLists[i];
  s.otherLists = [...s.otherLists.slice(0, i), { name: s.listName || 'Favourites', symbols: [...s.watchlist] }, ...s.otherLists.slice(i + 1)];
  s.listName = next.name; s.watchlist = [...next.symbols];
}
export function newList(s: ListState, raw: unknown): void {
  const name = cleanListName(raw);
  if (!name) throw new Error('Give the list a name');
  if (taken(s, name)) throw new Error('You already have a list with that name');
  if (listNames(s).length >= LISTS_MAX) throw new Error(`You can keep up to ${LISTS_MAX} lists`);
  s.otherLists = [...(s.otherLists || []), { name: s.listName || 'Favourites', symbols: [...s.watchlist] }];
  s.listName = name; s.watchlist = [];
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
  s.listName = next.name; s.watchlist = [...next.symbols]; s.otherLists = rest;
}
/** Tidies lists read from disk or a backup: names unique, sizes capped. */
export function cleanLists(raw: unknown): { name: string; symbols: string[] }[] {
  const out: { name: string; symbols: string[] }[] = [];
  for (const l of Array.isArray(raw) ? raw : []) {
    const name = cleanListName(l?.name);
    if (!name || out.some((x) => x.name.toLowerCase() === name.toLowerCase()) || out.length >= LISTS_MAX - 1) continue;
    out.push({ name, symbols: (Array.isArray(l?.symbols) ? l.symbols : []).filter((x: unknown) => typeof x === 'string' && x.length < 40).slice(0, 60) });
  }
  return out;
}
