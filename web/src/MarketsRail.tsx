// The markets column: your favourites and every market on the account, always one click away beside the charts.
import { Tick } from './plotkit';
import { Spark } from './PhoneHome';
import { TrendStrip, useTrends } from './Terminal';
import { useMemo, useState } from 'react';
import { SECTIONS, sectionOf } from '../../shared/markets';
import { isShareSymbol, shareDigits, shareSymbol, findShares } from '../../shared/sharelists';
import { deleteList, newList, renameList, switchList } from '../../shared/watchlists';
import { ListSections, newCategory } from './ListSections';
import { MarketIcon } from './MarketIcon';
import { useShareCloses } from './ShareBits';
import type { PublicSettings } from './store';
import { askConfirm, askText, marketMenu, setSettings, setSymbol, toast, useStore } from './store';

export function MarketsRail({ onClose }: { onClose: () => void }) {
  const symbols = useStore((s) => s.symbols);
  const list = useStore((s) => s.settings.watchlist);
  const listName = useStore((s) => s.settings.listName) || 'Favourites';
  const others = useStore((s) => s.settings.otherLists) || [];
  const prices = useStore((s) => s.prices);
  const prevClose = useStore((s) => s.prevClose);
  const current = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol);
  const closes = useShareCloses(list);
  const [view, setView] = useState<'fav' | 'all'>(() => (localStorage.getItem('boobook-rail-view') === 'all' ? 'all' : 'fav'));
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({ Indices: true });
  const pick = (v: 'fav' | 'all') => { setView(v); try { localStorage.setItem('boobook-rail-view', v); } catch { /* private browsing */ } };
  const needle = q.trim().toLowerCase();
  const bySection = useMemo(() => {
    const g: Record<string, typeof symbols> = {};
    for (const s of symbols) (g[sectionOf(s.name, s.description)] ??= []).push(s);
    for (const k of Object.keys(g)) g[k].sort((a, b) => a.name.localeCompare(b.name));
    return g;
  }, [symbols]);
  const change = (fn: (s: PublicSettings) => void) => setSettings((s) => { try { fn(s); } catch (e) { toast((e as Error).message); } });
  const star = (name: string) => setSettings((s) => { s.watchlist = s.watchlist.includes(name) ? s.watchlist.filter((x) => x !== name) : [...s.watchlist, name]; });
  const digits = (name: string) => symbols.find((x) => x.name === name)?.digits ?? (isShareSymbol(name) ? 2 : 1);
  const quote = (name: string): { price: string; pct: number | null } => {
    const p = prices[name], pc = prevClose[name], c = closes[name];
    if (p !== undefined) return { price: p.toFixed(digits(name)), pct: pc ? ((p - pc) / pc) * 100 : null };
    if (c) return { price: c.price.toFixed(shareDigits(c.price)), pct: c.prev ? ((c.price - c.prev) / c.prev) * 100 : null };
    return { price: '', pct: null };
  };
  const trends = useTrends();
  const favRow = (name: string) => {
    const k = quote(name);
    return (
      <div key={name} className={`rail-row${name === current ? ' on' : ''}`} title={`Open ${name.replace(/^\$/, '')}. Right-click for more.`} onClick={() => setSymbol(name)} onContextMenu={(e) => marketMenu(e, name)}>
        <b><MarketIcon name={name} />{name.replace(/^\$/, '')}</b>
        <Spark name={name} price={prices[name]} dir={k.pct === null ? '' : k.pct >= 0 ? 'up' : 'down'} />
        <span className="mono"><Tick v={prices[name]}>{k.price}</Tick></span>
        <span className={`mono ${k.pct === null ? '' : k.pct >= 0 ? 'up' : 'down'}`}>{k.pct === null ? '' : `${k.pct >= 0 ? '+' : '−'}${Math.abs(k.pct).toFixed(2)}`}</span>
        <TrendStrip t={trends[name]} />
        <button className="rail-x" aria-label={`Options for ${name}`} title="Put in a category, remove, set an alert" onClick={(e) => { e.stopPropagation(); marketMenu(e, name); }}>⋯</button>
      </div>
    );
  };
  const favs = needle && list.length > 12 ? list.filter((n) => n.toLowerCase().includes(needle)) : list;
  const shares = view === 'all' && needle.length >= 2 ? findShares(needle).slice(0, 6) : [];
  return (
    <div className="rail" aria-label="Markets">
      <div className="rail-head">
        <span className="seg">
          <button className={view === 'fav' ? 'on' : ''} title="The markets you have starred" onClick={() => pick('fav')}>My markets</button>
          <button className={view === 'all' ? 'on' : ''} title="Every market on your account, by section" onClick={() => pick('all')}>All markets</button>
        </span>
        <button className="rail-hide" title="Hide the markets column (bring it back with Markets at the top)" aria-label="Hide the markets column" onClick={onClose}>◂</button>
      </div>
      {view === 'fav' && (
        <div className="rail-lists">
          <select aria-label="Which list" title="Keep several named lists and switch between them here" value={listName} onChange={(e) => change((s) => switchList(s, e.target.value))}>
            {[listName, ...others.map((l) => l.name)].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button title="Start a new, empty list" aria-label="New list" onClick={async () => { const n = await askText('Name the new list', '', 'Create'); if (n !== null) change((s) => newList(s, n)); }}>＋</button>
          <button title="Rename this list" aria-label="Rename this list" onClick={async () => { const n = await askText('Rename this list', listName, 'Rename'); if (n !== null) change((s) => renameList(s, n)); }}>✎</button>
          <button title="Delete this list" aria-label="Delete this list" disabled={!others.length} onClick={async () => { if (await askConfirm(`Delete the list “${listName}”?`, 'The markets stay on your broker. Only this list goes.', 'Delete', true)) change((s) => deleteList(s)); }}>✕</button>
        </div>
      )}
      {(view === 'all' || list.length > 12) && <input placeholder={view === 'fav' ? 'Filter this list' : 'Find a market'} value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="rail-body">
        {view === 'fav' && (<>
          <div className="rail-row rail-cols"><b>Market</b><span className="rl-s">Day</span><span>Last</span><span>Chg %</span><span className="rl-t" title="Trend on the week, day, 4 hour, 1 hour and 15 minute charts"><i>W</i><i>D</i><i>4</i><i>1</i><i>15</i></span></div>
          <ListSections names={favs} current={current} row={favRow} />
          {!list.length && <div className="note">No favourites yet. Press All, then the ☆ beside any market.</div>}
          {list.length > 0 && !favs.length && <div className="note">Nothing in this list matches.</div>}
          {current && !list.includes(current) && <button className="rail-add" onClick={() => star(current)}>★ Add {current.replace(/^\$/, '')}</button>}
          <button className="rail-add" title="Break this list into your own categories, such as Gold, Watching or Swing trades" onClick={() => void newCategory()}>＋ New category</button>
        </>)}
        {view === 'all' && (<>
          {SECTIONS.map((sec) => {
            const all = bySection[sec] || [], rows = needle ? all.filter((s) => s.name.toLowerCase().includes(needle) || (s.description || '').toLowerCase().includes(needle)) : all;
            if (!rows.length) return null;
            const isOpen = needle ? true : !!open[sec];
            return (
              <div key={sec}>
                <button className="rail-sec as-btn" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [sec]: !isOpen })}>{isOpen ? '▾' : '▸'} {sec} <span className="mono">{rows.length}</span></button>
                {isOpen && rows.slice(0, 300).map((s) => (
                  <div key={s.name} className={`rail-row all${s.name === current ? ' on' : ''}`} title={s.description || s.name} onClick={() => setSymbol(s.name)} onContextMenu={(e) => marketMenu(e, s.name)}>
                    <button className={`rail-star${list.includes(s.name) ? ' on' : ''}`} aria-label={list.includes(s.name) ? `Remove ${s.name} from favourites` : `Add ${s.name} to favourites`} title={list.includes(s.name) ? 'In your favourites. Press to remove.' : 'Add to favourites'} onClick={(e) => { e.stopPropagation(); star(s.name); }}>{list.includes(s.name) ? '★' : '☆'}</button>
                    <b><MarketIcon name={s.name} />{s.name}</b><span className="rail-desc">{s.description}</span>
                  </div>
                ))}
              </div>
            );
          })}
          {shares.length > 0 && <div><div className="rail-sec">Shares (free daily prices)</div>{shares.map(([ticker, name]) => (
            <div key={ticker} className="rail-row all" title={`${name}: open as a daily chart`} onClick={() => setSymbol(shareSymbol(ticker))}>
              <button className={`rail-star${list.includes(shareSymbol(ticker)) ? ' on' : ''}`} aria-label={`Favourite ${ticker}`} onClick={(e) => { e.stopPropagation(); star(shareSymbol(ticker)); }}>{list.includes(shareSymbol(ticker)) ? '★' : '☆'}</button>
              <b><MarketIcon name={shareSymbol(ticker)} />{ticker}</b><span className="rail-desc">{name}</span>
            </div>
          ))}</div>}
          {!symbols.length && <div className="note">The market list has not arrived yet.</div>}
        </>)}
      </div>
    </div>
  );
}
