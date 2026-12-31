// Everything drawn on a market in one list: find it, hide it, lock it, name it or delete it.
import { useState } from 'react';
import { TOOL } from '../../shared/drawtools';
import { formatTime } from '../../shared/sessions';
import { showsOn } from '../../shared/timeframes';
import type { Drawing } from '../../shared/types';
import { MarketIcon } from './MarketIcon';
import { ToolPic } from './DrawTools';
import { askConfirm, askText, keepAiDrawing, removeDrawing, set, setDrawings, setSymbol, setWorkspace, toast, updateDrawing, useStore } from './store';

const nameOf = (d: Drawing) => d.name || d.label || (TOOL[d.type].words && d.text?.trim() ? d.text.trim().slice(0, 40) : '') || TOOL[d.type].name;
/** An AI drawing can be several lines that belong together: they are hidden and shown as one. */
const partOf = (a: Drawing, b: Drawing) => a.id === b.id || (a.owner === 'ai' && b.owner === 'ai' && !!a.measureId && a.measureId === b.measureId && a.createdAt === b.createdAt);

export function DrawListPanel({ onPick }: { /** a drawing was picked: close whatever is covering the chart */ onPick?: () => void }) {
  const drawings = useStore((s) => s.drawings), selected = useStore((s) => s.selected), alerts = useStore((s) => s.alerts), tz = useStore((s) => s.settings.timezone);
  const symbol = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)].symbol), tf = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)].tf);
  const colors = useStore((s) => s.settings.colors), symbols = useStore((s) => s.symbols), allHidden = useStore((s) => !!s.workspace.hideDrawings), aiShown = useStore((s) => s.workspace.showAiLayer), replay = useStore((s) => !!s.workspace.replay?.active);
  const [every, setEvery] = useState(false), [find, setFind] = useState('');
  const words = find.trim().toLowerCase(), pool = drawings.filter((d) => !!d.replay === (d.owner === 'ai' ? replay : !!d.replay) && (every || d.symbol === symbol));
  const list = pool.filter((d, i) => pool.findIndex((x) => partOf(d, x)) === i).filter((d) => !words || `${nameOf(d)} ${TOOL[d.type].name} ${d.symbol}`.toLowerCase().includes(words)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const mine = list.filter((d) => d.owner === 'user'), ai = list.filter((d) => d.owner === 'ai'), loose = mine.filter((d) => !d.locked && d.type !== 'long' && d.type !== 'short');
  const change = (of: Drawing[], patch: Partial<Drawing>) => setDrawings(drawings.map((d) => (of.some((x) => partOf(x, d)) ? { ...d, ...patch } : d)));
  const pick = (d: Drawing) => {
    if (d.symbol !== symbol) setSymbol(d.symbol);
    if (d.hidden) change([d], { hidden: undefined });
    if (d.owner === 'user' && allHidden) setWorkspace((w) => { w.hideDrawings = false; });
    if (d.owner === 'ai' && !aiShown) setWorkspace((w) => { w.showAiLayer = true; });
    if (!showsOn(d.showOn, tf)) toast(`This one is set not to show on ${tf}. Pick another timeframe, or press ${tf} beside “Show on”`);
    set({ selected: d.id, tool: 'cursor', goTo: { id: d.id, symbol: d.symbol, n: Date.now() } }); onPick?.();
  };
  const row = (d: Drawing) => {
    const digits = symbols.find((x) => x.name === d.symbol)?.digits ?? 2, name = nameOf(d), own = d.owner === 'user', at = d.points[0], alert = alerts.some((a) => a.active && a.drawingId === d.id);
    return (
      <div key={d.id} className={`dl-row${d.id === selected ? ' on' : ''}${d.hidden ? ' off' : ''}`}>
        <button className="dl-main" title="Show it on the chart" onClick={() => pick(d)}>
          <span className="dl-pic" style={{ color: d.color || (own ? colors.user : colors.ai) }}><ToolPic id={d.type} /></span>
          <span className="dl-words"><b>{every && <><MarketIcon name={d.symbol} />{d.symbol} </>}{name}</b>
            <span>{[name !== TOOL[d.type].name && TOOL[d.type].name, at && (TOOL[d.type].n === 1 && d.type === 'vline' ? '' : at.price.toFixed(digits)), `drawn on ${d.createdTf}`, d.createdAt && formatTime(d.createdAt, tz).split(' ')[0], d.hidden && 'hidden', d.locked && 'locked', alert && 'alert on'].filter(Boolean).join(' · ')}</span></span>
        </button>
        <span className="dl-acts">
          <button aria-pressed={!d.hidden} title={d.hidden ? 'Show it again' : 'Hide it. An alert on it still works'} onClick={() => change([d], { hidden: d.hidden ? undefined : true })}>{d.hidden ? 'Show' : 'Hide'}</button>
          {own && <button aria-pressed={!!d.locked} className={d.locked ? 'on' : ''} title="A locked drawing cannot be moved or rubbed out" onClick={() => change([d], { locked: d.locked ? undefined : true })}>{d.locked ? 'Unlock' : 'Lock'}</button>}
          {own && <button title="Give it your own name" onClick={async () => { const t = await askText('Name for this drawing', d.name || ''); if (t) updateDrawing(d.id, { name: t.slice(0, 60) }); }}>Name</button>}
          {!own && <button title="Make it yours. The AI can no longer change or remove it" onClick={() => keepAiDrawing(d.id)}>Keep</button>}
          <button title="Delete it. Undo brings yours back" aria-label={`Delete ${name}`} onClick={async () => { if (d.locked && !(await askConfirm(`Delete ${name}?`, 'It is locked.', 'Delete it', true))) return; removeDrawing(d.id); }}>✕</button>
        </span>
      </div>
    );
  };
  const where = every ? 'every market' : symbol;
  return (
    <div className="list drawlist">
      <div className="row wrap">
        <span className="seg"><button className={every ? '' : 'on'} aria-pressed={!every} onClick={() => setEvery(false)}>{symbol}</button><button className={every ? 'on' : ''} aria-pressed={every} onClick={() => setEvery(true)}>Every market</button></span>
        {(list.length > 8 || find) && <input placeholder="Find a drawing" aria-label="Find a drawing" value={find} onChange={(e) => setFind(e.target.value)} />}
      </div>
      {allHidden && <div className="note">Your drawings are all hidden for now. <button onClick={() => setWorkspace((w) => { w.hideDrawings = false; })}>Show them</button></div>}
      {!list.length && <div className="note">{find ? 'Nothing by that name.' : `Nothing drawn on ${where} yet. Pick a tool beside the chart and it will be listed here.`}</div>}
      {mine.length > 0 && (<>
        <h3>Yours ({mine.length})</h3>
        {mine.length > 1 && <div className="row wrap">
          <button onClick={() => change(mine, { hidden: mine.some((d) => !d.hidden) ? true : undefined })}>{mine.some((d) => !d.hidden) ? 'Hide all' : 'Show all'}</button>
          <button onClick={() => change(mine, { locked: mine.some((d) => !d.locked) ? true : undefined })}>{mine.some((d) => !d.locked) ? 'Lock all' : 'Unlock all'}</button>
          {loose.length > 0 && <button title="Locked drawings and buy and sell plans stay" onClick={async () => { if (await askConfirm(`Delete ${loose.length} drawing${loose.length === 1 ? '' : 's'} on ${where}?`, 'Locked ones and buy and sell plans stay. Undo brings them back.', 'Delete them', true)) setDrawings(drawings.filter((d) => !loose.some((x) => x.id === d.id))); }}>Delete all</button>}
        </div>}
        {mine.map(row)}
      </>)}
      {ai.length > 0 && <><h3>Drawn by the AI ({ai.length})</h3>{!aiShown && <div className="note">AI drawings are switched off in View.</div>}{ai.map(row)}</>}
    </div>
  );
}
