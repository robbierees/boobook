// The add-on library: browse packs (settings only, never code), install one with a click, share your own as a file.
import { useEffect, useRef, useState } from 'react';
import { get } from './api';
import { ADDONS } from './Desk';
import { arrange, packSize } from '../../shared/widgets';
import { PLUGINS } from './plugins';
import { askConfirm, getState, setPlaybook, setSettings, setWorkspace, toast, useStore } from './store';
import { IS_DEMO, NOT_OFFERED } from './backend';
import { BUILT_IN_PACKS, KIND_NAMES, cleanPack, packAdds, packKinds, type Pack, type PackKind, type PackParts } from '../../shared/packs';
import { shareTickers, MY_SHARES } from '../../shared/sharelists';
import type { AddOnType, IndicatorInstance } from '../../shared/types';

const DONE = 'boobook-packs', SCREENER = 'boobook-screener';
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const addonName = (t: AddOnType) => ADDONS.find((a) => a.type === t)?.name || t;
const indName = (id: string) => PLUGINS[id]?.name || `${id} (not in this copy)`;
const installed = (): string[] => { try { return JSON.parse(localStorage.getItem(DONE) || '[]'); } catch { return []; } };

/** An indicator's own defaults with the pack's settings laid over them. A setting the indicator does not have, or of the wrong kind, is ignored. */
export function packParams(plugin: string, given: Record<string, number | string | boolean> = {}): IndicatorInstance['params'] | null {
  const p = PLUGINS[plugin];
  if (!p) return null;
  const out: IndicatorInstance['params'] = {};
  for (const d of p.params) {
    const v = given[d.key];
    let ok = false;
    if (d.type === 'number') ok = typeof v === 'number' && (d.min === undefined || v >= d.min) && (d.max === undefined || v <= d.max);
    else if (d.type === 'boolean') ok = typeof v === 'boolean';
    else if (d.type === 'color') ok = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
    else if (d.type === 'select') ok = typeof v === 'string' && !!d.options?.includes(v);
    out[d.key] = ok ? (v as number | string | boolean) : d.default;
  }
  return out;
}

/** Puts a pack's parts into the app. Returns what was done and what was skipped, in plain words. */
export function installPack(pack: Pack): { done: string[]; skipped: string[] } {
  const done: string[] = [], skipped: string[] = [], x = pack.parts, st = getState();
  if (x.workspace) {
    if ((st.workspace.desks || []).length >= 12) skipped.push('The workspace was not added: you already have 12. Delete one first.');
    else { const ws = x.workspace; setWorkspace((w) => { w.desks = [...(w.desks || []), { id: uid(), name: ws.name, addons: ws.addons.map((a) => ({ id: uid(), ...a })) }]; }); done.push(`Workspace "${ws.name}" added. Find it in the Workspaces menu.`); }
  }
  if (x.indicators) {
    let n = 0;
    for (const i of x.indicators) {
      const params = packParams(i.plugin, i.params);
      if (!params) { skipped.push(`Indicator "${i.plugin}" is not in this copy of Boobook.`); continue; }
      const flat = (o: object) => JSON.stringify(Object.entries(o).sort(([x], [y]) => x.localeCompare(y)));
      const same = getState().workspace.indicators.some((q) => q.plugin === i.plugin && flat(packParams(q.plugin, q.params) || {}) === flat(params)); // an older copy of the same indicator may be missing newer settings
      if (same) { skipped.push(`${indName(i.plugin)} is already on your charts.`); continue; }
      setWorkspace((w) => { w.indicators.push({ id: `${i.plugin}-${uid()}`, plugin: i.plugin, params, visible: true }); }); n++;
    }
    if (n) done.push(`${n} indicator${n > 1 ? 's' : ''} added to your charts.`);
  }
  if (x.theme) { const t = x.theme; setSettings((s) => { s.theme = { ...t }; }); done.push('Theme applied. Change it back in Settings.'); }
  if (x.shares) {
    const have = shareTickers(MY_SHARES, st.settings.shareTickers || '').map((t) => t[0]), all = [...new Set([...have, ...x.shares])].slice(0, 100);
    setSettings((s) => { s.shareTickers = all.join(', '); }); done.push(`${all.length - have.length} tickers added to My share list (${all.length} in it now).`);
  }
  if (x.screener) {
    try { const old = JSON.parse(localStorage.getItem(SCREENER) || '{}'); localStorage.setItem(SCREENER, JSON.stringify({ ...old, tf: x.screener.tf, rules: x.screener.rules, match: x.screener.match, ...(x.screener.universe ? { universe: x.screener.universe } : {}) })); done.push('Screener set-up saved. Open Tools, Screener to use it.'); }
    catch { skipped.push('The screener set-up could not be saved in this browser.'); }
  }
  if (x.playbook) {
    const have = new Set(st.playbook.map((e) => e.title)), fresh = x.playbook.filter((e) => !have.has(e.title));
    if (fresh.length) { setPlaybook([...st.playbook, ...fresh.map((e) => ({ id: uid(), title: e.title, body: e.body, updatedAt: Math.floor(Date.now() / 1000) }))]); done.push(`${fresh.length} playbook note${fresh.length > 1 ? 's' : ''} added. See Tools, Playbook.`); }
    else skipped.push('Those playbook notes are already in your playbook.');
  }
  if (done.length) { try { localStorage.setItem(DONE, JSON.stringify([...new Set([...installed(), pack.id])].slice(-300))); } catch { /* private browsing */ } }
  return { done, skipped };
}

function PackCard({ pack, onDone }: { pack: Pack; onDone: () => void }) {
  const [open, setOpen] = useState(false), have = installed().includes(pack.id), stranger = pack.from !== 'built-in';
  const go = async () => {
    if (stranger && pack.parts.playbook && !(await askConfirm(`Install "${pack.name}"?`, 'This pack adds playbook notes. Your AI reads those as your own strategy notes, so read them first (press "What is in it").', 'Install it'))) return;
    const r = installPack(pack);
    toast(r.done.length ? `${pack.name}: ${r.done.join(' ')}${r.skipped.length ? ` Skipped: ${r.skipped.join(' ')}` : ''}` : `${pack.name}: nothing new to add. ${r.skipped.join(' ')}`);
    onDone();
  };
  return (
    <div className="card pack">
      <div className="pack-head"><b>{pack.name}</b><span className="pack-tags">{packKinds(pack).map((k) => <i key={k}>{KIND_NAMES[k]}</i>)}</span></div>
      <span>{pack.about}</span>
      <span className="pack-by">By {pack.author} · {pack.from === 'built-in' ? 'comes with Boobook' : pack.from === 'community' ? 'from the shared shelf' : 'from a file'}</span>
      {open && (<div className="pack-in">
        <ul>{packAdds(pack, addonName, indName).map((l) => <li key={l}>{l}</li>)}</ul>
        {pack.parts.theme && <div className="pack-sw">{Object.entries(pack.parts.theme).map(([k, v]) => <i key={k} title={k} style={{ background: v }} />)}</div>}
        {pack.parts.playbook?.map((e) => <div key={e.title} className="pack-note"><b>{e.title}</b><pre>{e.body}</pre></div>)}
      </div>)}
      <div className="scr-row"><button className="primary" onClick={go}>{have ? 'Install again' : 'Install'}</button><button onClick={() => setOpen(!open)}>{open ? 'Hide' : 'What is in it'}</button>{have && <span>✓ Installed</span>}</div>
    </div>
  );
}

function ShareYours({ onImport }: { onImport: (p: Pack) => void }) {
  const ws = useStore((s) => s.workspace), settings = useStore((s) => s.settings), playbook = useStore((s) => s.playbook);
  const desk = (ws.desks || []).find((d) => d.id === ws.desk);
  const [name, setName] = useState(''), [about, setAbout] = useState(''), [author, setAuthor] = useState('');
  const [pick, setPick] = useState<Record<PackKind, boolean>>({ workspace: !!desk, indicators: false, theme: false, shares: false, screener: false, playbook: false });
  const [err, setErr] = useState(''), file = useRef<HTMLInputElement>(null);
  const screener = (() => { try { return JSON.parse(localStorage.getItem(SCREENER) || 'null'); } catch { return null; } })();
  const mine = shareTickers(MY_SHARES, settings.shareTickers || '').map((t) => t[0]);
  const can: Record<PackKind, [boolean, string]> = {
    workspace: [!!desk, desk ? `The workspace on screen now: "${desk.name}"` : 'A workspace (open one of your workspaces first)'],
    indicators: [ws.indicators.length > 0, `The ${Math.min(12, ws.indicators.length)} indicators on my charts, with their settings`],
    theme: [true, 'My colour theme'],
    shares: [mine.length > 0, `My share list (${mine.length} tickers)`],
    screener: [!!screener?.rules?.length, 'My screener set-up'],
    playbook: [playbook.length > 0, `My playbook notes (${Math.min(5, playbook.length)}). Check they hold nothing private`],
  };
  const build = (): Pack => {
    const parts: PackParts = {};
    if (pick.workspace && desk) parts.workspace = { name: desk.name, addons: arrange(desk.addons).sort((a, b) => a.y - b.y || a.x - b.x).map((a) => ({ type: a.type, ...packSize(a.w, a.min || a.h) })) };
    if (pick.indicators) parts.indicators = ws.indicators.slice(0, 12).map((i) => ({ plugin: i.plugin, params: i.params }));
    if (pick.theme) parts.theme = settings.theme;
    if (pick.shares) parts.shares = mine;
    if (pick.screener && screener) parts.screener = { tf: screener.tf, rules: screener.rules, match: screener.match, universe: screener.universe };
    if (pick.playbook) parts.playbook = playbook.slice(0, 5).map((e) => ({ title: e.title, body: e.body }));
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34);
    return cleanPack({ boobook_pack: 1, id: `${slug || 'my-pack'}-${uid().slice(-4)}`, name, about, author, parts });
  };
  const save = (how: 'file' | 'copy') => {
    setErr('');
    try {
      if (!name.trim()) throw new Error('Give the pack a name first');
      const p = build(), body = JSON.stringify(p, null, 2);
      if (how === 'copy') { void navigator.clipboard.writeText(body).then(() => toast('Pack copied. Paste it anywhere.'), () => setErr('This browser would not copy. Use the download button.')); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' })); a.download = `${p.id}.boobook-pack.json`; a.click(); URL.revokeObjectURL(a.href);
      toast('Pack file downloaded. Send it to anyone with Boobook.');
    } catch (e) { setErr((e as Error).message); }
  };
  const read = async (f?: File) => {
    setErr('');
    if (!f) return;
    try { if (f.size > 200_000) throw new Error('That file is too big to be a pack'); onImport({ ...cleanPack(JSON.parse(await f.text())), from: 'file' }); }
    catch (e) { setErr(e instanceof SyntaxError ? 'That file is not a Boobook pack file' : (e as Error).message); }
    if (file.current) file.current.value = '';
  };
  return (
    <div className="card pack-share">
      <b>Import a pack file</b>
      <span>Someone sent you a pack? Choose the file. It is checked first, then shown below with an Install button.</span>
      <div className="scr-row"><input ref={file} type="file" accept=".json,application/json" aria-label="Choose a pack file" onChange={(e) => void read(e.target.files?.[0])} /></div>
      <b style={{ marginTop: 10 }}>Share yours</b>
      <span>Tick what to put in the pack. Only settings go in it: no account details, no keys, no trades.</span>
      {(Object.keys(can) as PackKind[]).map((k) => (<label key={k} className="pack-pick"><input type="checkbox" disabled={!can[k][0]} checked={pick[k] && can[k][0]} onChange={(e) => setPick({ ...pick, [k]: e.target.checked })} /> {can[k][1]}</label>))}
      <div className="scr-row"><input placeholder="Pack name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /><input placeholder="Your name or nickname (shown on the pack)" value={author} maxLength={40} onChange={(e) => setAuthor(e.target.value)} /></div>
      <div className="scr-row"><input style={{ flex: 1, minWidth: 240 }} placeholder="One line about it" value={about} maxLength={240} onChange={(e) => setAbout(e.target.value)} /></div>
      <div className="scr-row"><button className="primary" onClick={() => save('file')}>Download the pack file</button><button onClick={() => save('copy')}>Copy it as text</button></div>
      {err && <div className="err">{err}</div>}
      <div className="note">To put it on the public shelf for everyone, give the file to your AI and say: “Add this pack to library/community.json in the Boobook repository and open a pull request.” A person reads it before it goes on the shelf. A brand-new indicator is code, so it is not a pack: share the indicator file and let the other person's AI add it.</div>
    </div>
  );
}

type Shelf = { packs?: Pack[]; problems?: string[]; repo?: string; error?: string };
export function LibraryPanel() {
  const [shelf, setShelf] = useState<Shelf | null>(null), [kind, setKind] = useState<PackKind | 'all' | 'share'>('all'), [find, setFind] = useState(''), [files, setFiles] = useState<Pack[]>([]), [, tick] = useState(0);
  const load = (fresh = false) => { setShelf(null); get<Shelf>(`/api/library${fresh ? '?fresh=1' : ''}`).then(setShelf, (e) => setShelf({ error: String(e?.message || e) })); };
  useEffect(() => load(), []);
  const builtIn = BUILT_IN_PACKS.filter((p) => !IS_DEMO || (!p.parts.shares && !p.parts.workspace?.addons.some((a) => NOT_OFFERED.has(a.type)))).map((p) => ({ ...p, from: 'built-in' as const })), ids = new Set(builtIn.map((p) => p.id));
  const all = [...files, ...builtIn, ...(shelf?.packs || []).filter((p) => !ids.has(p.id))];
  const q = find.trim().toLowerCase();
  const shown = all.filter((p) => (kind === 'all' || (kind !== 'share' && !!p.parts[kind])) && (!q || `${p.name} ${p.about} ${p.author}`.toLowerCase().includes(q)));
  return (
    <div className="list insight library">
      <div className="scr-row">
        <button className={kind === 'all' ? 'on' : ''} onClick={() => setKind('all')}>All ({all.length})</button>
        {(Object.keys(KIND_NAMES) as PackKind[]).map((k) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{KIND_NAMES[k]}</button>)}
        <button className={kind === 'share' ? 'on' : ''} onClick={() => setKind('share')}>Share yours / import</button>
      </div>
      {kind === 'share' ? <ShareYours onImport={(p) => { setFiles((f) => [p, ...f.filter((x) => x.id !== p.id)]); setKind('all'); toast(`“${p.name}” passed the checks. It is first in the list: press Install.`); }} /> : (<>
        <div className="scr-row"><input placeholder="Search the library" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search the library" /><button onClick={() => load(true)}>Refresh the shared shelf</button>
          <span>{!shelf ? 'Reading the shared shelf…' : `${shelf.packs?.length || 0} on the shared shelf${shelf.repo ? ` (${shelf.repo})` : ''}, ${builtIn.length} built in`}</span></div>
        <div className="note">A pack is settings only, never code, and every pack is checked before it is shown. Installing adds to what you have; it never deletes your workspaces, indicators or notes.</div>
        {shelf?.error && <div className="err">{shelf.error}</div>}
        {shelf?.problems && shelf.problems.length > 0 && <div className="note">{shelf.problems.join(' ')}</div>}
        <div className="pack-grid">{shown.map((p) => <PackCard key={`${p.from}-${p.id}`} pack={p} onDone={() => tick((n) => n + 1)} />)}</div>
        {!shown.length && <div className="note">Nothing matches.</div>}
      </>)}
    </div>
  );
}
export function LibraryModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2>Add-on library</h2><button onClick={onClose}>Close</button></div>
        <LibraryPanel />
      </div>
    </div>
  );
}
