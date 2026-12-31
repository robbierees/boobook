// The list in use, broken into your own categories first and then, for anything not in one, the usual market sections.
// Drag a market onto a category to file it there, or onto another market to put it just before. The menus do the same without dragging.
import { useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { sectionOf } from '../../shared/markets';
import { addGroup, deleteGroup, groupedList, moveGroup, putInGroup, renameGroup } from '../../shared/watchlists';
import { PriceTag, realHere } from './backend';
import type { PublicSettings } from './store';
import { askConfirm, askText, openMenu, setSettings, toast, useStore } from './store';

const KEY = 'boobook-closed-categories', TYPE = 'text/x-market';
const readClosed = (): string[] => { try { const x = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
const change = (fn: (s: PublicSettings) => void) => setSettings((s) => { try { fn(s); } catch (e) { toast((e as Error).message); } });
export async function newCategory(symbol?: string) {
  const n = await askText('Name the new category', '', 'Create');
  if (n !== null) change((s) => { const made = addGroup(s, n); if (symbol) putInGroup(s, symbol, made); });
}

/** Try-it site only: your own categories, then the markets with real prices, then the practice ones. No change anywhere else. */
const realFirst = (g: { own: boolean; symbols: string[] }) => (g.own ? 0 : realHere(g.symbols[0] || '') ? 1 : 2);
export function ListSections({ names, current, row }: { names: string[]; current?: string; row: (name: string) => ReactNode }) {
  const symbols = useStore((s) => s.symbols), groups = useStore((s) => s.settings.listGroups) || [], listName = useStore((s) => s.settings.listName) || 'Favourites';
  const [closed, setClosed] = useState(readClosed), [over, setOver] = useState('');
  const toggle = (id: string) => setClosed((was) => { const next = was.includes(id) ? was.filter((x) => x !== id) : [...was, id].slice(-100); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private browsing */ } return next; });
  const mine = (e: DragEvent) => e.dataTransfer.types.includes(TYPE);
  const drop = (e: DragEvent, to: string | null, before?: string) => { if (!mine(e)) return; e.preventDefault(); e.stopPropagation(); setOver(''); const n = e.dataTransfer.getData(TYPE); if (n && n !== before) change((s) => putInGroup(s, n, to, before)); };
  const menu = (e: MouseEvent, name: string, i: number) => {
    e.preventDefault(); e.stopPropagation();
    openMenu(e.clientX, e.clientY, [
      ...(current ? [{ label: `Put ${current.replace(/^\$/, '')} here`, fn: () => change((s) => putInGroup(s, current, name)) }, { sep: true }] : []),
      { label: 'Rename…', fn: async () => { const n = await askText('Rename this category', name, 'Rename'); if (n !== null) change((s) => renameGroup(s, name, n)); } },
      { label: 'Move up', disabled: i === 0, fn: () => change((s) => moveGroup(s, name, -1)) },
      { label: 'Move down', disabled: i === groups.length - 1, fn: () => change((s) => moveGroup(s, name, 1)) },
      { sep: true },
      { label: 'Delete category', danger: true, fn: async () => { if (await askConfirm(`Delete the category “${name}”?`, 'Its markets stay in this list, under their usual sections.', 'Delete', true)) change((s) => deleteGroup(s, name)); } },
    ], name);
  };
  return <>{groupedList(names, groups, (n) => sectionOf(n, symbols.find((x) => x.name === n)?.description)).sort((a, b) => realFirst(a) - realFirst(b)).map((g, i) => {
    const id = `${listName}|${g.own ? 'own' : 'auto'}|${g.name}`, shut = closed.includes(id), to = g.own ? g.name : null;
    return <div key={id} className={`rail-group${over === id ? ' over' : ''}`} onDragOver={(e) => { if (mine(e)) { e.preventDefault(); setOver(id); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(''); }} onDrop={(e) => drop(e, to)}>
      <div className={`rail-sec${g.own ? ' own' : ''}`} onContextMenu={g.own ? (e) => menu(e, g.name, i) : undefined}>
        <button className="rail-fold" aria-expanded={!shut} title={shut ? 'Show these markets' : 'Fold these markets away'} onClick={() => toggle(id)}>{shut ? '▸' : '▾'} {g.name} <span className="mono">{g.symbols.length}</span></button>{!g.own && <PriceTag symbol={g.symbols[0]} />}
        {g.own && <button className="rail-more" aria-label={`Change the category ${g.name}`} title="Rename, move or delete this category" onClick={(e) => menu(e, g.name, i)}>⋯</button>}
      </div>
      {!shut && g.symbols.map((n) => <div key={n} draggable onDragStart={(e) => { e.dataTransfer.setData(TYPE, n); e.dataTransfer.effectAllowed = 'move'; }} onDrop={(e) => drop(e, to, to ? n : undefined)}>{row(n)}</div>)}
      {!shut && g.own && !g.symbols.length && <div className="note">Drag a market here, or press ⋯ beside one and choose “Put in a category”.</div>}
    </div>;
  })}</>;
}
