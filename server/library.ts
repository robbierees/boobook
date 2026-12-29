// The add-on library's shared shelf: one JSON file of packs in a public GitHub repository.
// Read-only, one fixed address shape, and every pack is checked by shared/packs.ts before it leaves this file.
import { cleanLibrary, type Pack } from '../shared/packs';

export const DEFAULT_LIBRARY_REPO = 'robbierees/boobook';
export function libraryUrl(repo: string): string {
  const r = String(repo || '').trim() || DEFAULT_LIBRARY_REPO;
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/.test(r) || r.includes('..')) throw new Error('The library repository is written owner/name, for example robbierees/boobook');
  return `https://raw.githubusercontent.com/${r}/main/library/community.json`;
}
export interface LibraryData { at: number; repo: string; packs: Pack[]; problems: string[] }
let kept: { key: string; at: number; data: LibraryData } | null = null;
export async function communityPacks(repo: string, fetchImpl: typeof fetch = fetch, now = Date.now(), fresh = false): Promise<LibraryData> {
  const url = libraryUrl(repo), name = String(repo || '').trim() || DEFAULT_LIBRARY_REPO;
  if (!fresh && kept && kept.key === url && now - kept.at < 3600 * 1000) return kept.data;
  let data: LibraryData;
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(15000) });
    if (r.status === 404) throw new Error(`there is no library/community.json in ${name} yet`);
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const body = await r.text();
    if (body.length > 2_000_000) throw new Error('the shared shelf file is too big');
    const c = cleanLibrary(JSON.parse(body));
    data = { at: Math.floor(now / 1000), repo: name, packs: c.packs.map((p) => ({ ...p, from: 'community' as const })), problems: c.problems };
    kept = { key: url, at: now, data };
  } catch (e) { data = { at: Math.floor(now / 1000), repo: name, packs: [], problems: [`The shared shelf could not be read: ${(e as Error).message.slice(0, 100)}. The built-in packs still work.`] }; }
  return data;
}
export const forgetLibrary = () => { kept = null; };
