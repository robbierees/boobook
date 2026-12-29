import { useState } from 'react';
import type { AddOn, AddOnType, ChartSet, Desk, Workspace } from '../../shared/types';
import { ScreenerPanel } from './Screener';
import { BriefsPanel, EconomyPanel, MoodPanel, SeasonsPanel, StrengthPanel } from './Insights';
import { AgentPanel, AlertsPanel, DeskPanel, MarketsPanel, MeasurePanel, NewsPanel, OutlookPanel, ScanPanel, ScorecardPanel, WatchlistPanel } from './panels';
import { AccountTiles, Agreeing, ComingNews, Headlines, HeatMap, OpenTrades } from './Dashboard';
import { OrdersPanel } from './Orders';
import { WatcherPanel } from './Watcher';
import { askConfirm, askText, set, setWorkspace, toast } from './store';

/** Every add-on a workspace can hold. To offer a new one, add a line here and a case in `render` below. */
export const ADDONS: { type: AddOnType; name: string; about: string; w: number; h: number }[] = [
  { type: 'charts', name: 'Charts', about: 'Your 1, 2 or 4 charts with all drawing tools. One per workspace.', w: 8, h: 4 },
  { type: 'favourites', name: 'Favourites', about: 'Your favourite markets with live prices.', w: 3, h: 2 },
  { type: 'markets', name: 'All markets', about: 'Everything your broker offers, by section.', w: 3, h: 2 },
  { type: 'heat', name: 'Heat map', about: 'Favourites as coloured tiles with the trend on five timeframes.', w: 6, h: 2 },
  { type: 'depth', name: 'Depth and key levels', about: 'Depth of market, key levels, your trades and the size helper.', w: 4, h: 4 },
  { type: 'trades', name: 'Open trades', about: 'Each trade with a stop-to-target bar showing where price is.', w: 4, h: 2 },
  { type: 'orders', name: 'Orders', about: 'Open trades, waiting orders and closed trades in one table. Change or close your own.', w: 8, h: 2 },
  { type: 'account', name: 'Account', about: 'Balance, open trades, closed today, AI runs.', w: 12, h: 1 },
  { type: 'screener', name: 'Screener', about: 'Find which markets match rules you pick: new highs, strong trends, oversold, coiling.', w: 8, h: 3 },
  { type: 'strength', name: 'Currency strength', about: 'Which major currencies are strongest and weakest right now.', w: 4, h: 2 },
  { type: 'seasons', name: 'Seasons', about: 'How the selected market has done in each month of the year.', w: 6, h: 2 },
  { type: 'mood', name: 'Mood and rotation', about: 'How many markets are taking part, a fear and greed score, and who is leading.', w: 6, h: 3 },
  { type: 'economy', name: 'The economy', about: 'Growth, inflation and unemployment for the countries you pick.', w: 6, h: 2 },
  { type: 'briefs', name: 'Briefings', about: 'The AI\'s morning brief and week in review.', w: 4, h: 3 },
  { type: 'scan', name: 'Scan', about: 'Trend by timeframe, new events and how markets move together.', w: 4, h: 2 },
  { type: 'calendar', name: 'News coming up', about: 'The next economic releases with a countdown, and where timeframes agree.', w: 4, h: 2 },
  { type: 'headlines', name: 'Headlines', about: 'The latest headlines.', w: 4, h: 2 },
  { type: 'news', name: 'News and calendar (full)', about: 'The whole news tab: calendar and all headlines.', w: 4, h: 3 },
  { type: 'ai', name: 'AI chat', about: 'Ask the AI and run Analyse.', w: 4, h: 4 },
  { type: 'watcher', name: 'AI watcher', about: 'The AI looks over your favourites by itself and lists the set-ups it finds.', w: 4, h: 3 },
  { type: 'alerts', name: 'Alerts', about: 'Your price, line and indicator alerts.', w: 4, h: 2 },
  { type: 'outlook', name: 'Outlook', about: 'What price did next after similar moments.', w: 4, h: 3 },
  { type: 'measure', name: 'Measure', about: 'Everything the measuring engine found on the selected chart.', w: 4, h: 3 },
  { type: 'scores', name: 'AI scores', about: 'How the AI\'s past calls turned out.', w: 4, h: 2 },
];
const nameOf = (t: AddOnType) => ADDONS.find((a) => a.type === t)?.name || t;
const WIDTHS = [3, 4, 6, 8, 9, 12];
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const make = (type: AddOnType, w?: number, h?: number): AddOn => { const d = ADDONS.find((a) => a.type === type)!; return { id: uid(), type, w: w ?? d.w, h: h ?? d.h }; };

/** Ready-made starting points. Everything can be changed afterwards. */
export const TEMPLATES: { id: string; name: string; about: string; build: () => AddOn[] }[] = [
  { id: 'trading', name: 'Trading desk', about: 'Charts, depth, open trades and the orders table', build: () => [make('charts', 8, 3), make('depth', 4, 2), make('trades', 4, 2), make('orders', 8, 1)] },
  { id: 'news', name: 'News desk', about: 'Charts, news coming up, headlines and the heat map', build: () => [make('charts', 8, 3), make('calendar', 4, 2), make('headlines', 4, 2), make('heat', 8, 1)] },
  { id: 'overview', name: 'Market overview', about: 'Account, heat map, scan, open trades and the AI', build: () => [make('account', 12, 1), make('heat', 8, 2), make('ai', 4, 3), make('scan', 4, 1), make('trades', 4, 1)] },
  { id: 'blank', name: 'Blank', about: 'Start empty and add what you want', build: () => [] },
];

const chartsOf = (w: Workspace): ChartSet => ({ layout: w.layout, panels: structuredClone(w.panels), split: w.split });
/** Switches workspace. Each one remembers its own charts, so they are parked on the way out and restored on the way in. */
export function showDesk(id: string | null) {
  setWorkspace((w) => {
    const from = w.desk ? w.desks?.find((d) => d.id === w.desk) : null;
    if (from) from.charts = chartsOf(w); else w.home = chartsOf(w);
    const to = id ? w.desks?.find((d) => d.id === id) : null;
    const next = to ? to.charts : w.home;
    if (next && next.panels?.length === 4) { w.layout = next.layout; w.panels = structuredClone(next.panels); w.split = next.split; }
    w.desk = to ? to.id : null;
  });
  set({ maxPane: null, selected: null });
}
export async function newDesk(templateId: string) {
  const t = TEMPLATES.find((x) => x.id === templateId) || TEMPLATES[0];
  const name = await askText('Name for the new workspace', t.id === 'blank' ? 'My workspace' : t.name, 'Create');
  if (!name) return;
  const id = `d-${uid()}`;
  setWorkspace((w) => { w.desks = [...(w.desks || []), { id, name: name.slice(0, 30), addons: t.build() }].slice(0, 12); });
  showDesk(id);
}
const edit = (deskId: string, fn: (d: Desk) => void) => setWorkspace((w) => { const d = w.desks?.find((x) => x.id === deskId); if (d) fn(d); });

function body(type: AddOnType, charts: React.ReactNode) {
  switch (type) {
    case 'charts': return charts;
    case 'favourites': return <WatchlistPanel />;
    case 'markets': return <MarketsPanel />;
    case 'depth': return <DeskPanel />;
    case 'scan': return <ScanPanel />;
    case 'screener': return <ScreenerPanel />;
    case 'strength': return <StrengthPanel />;
    case 'seasons': return <SeasonsPanel />;
    case 'mood': return <MoodPanel />;
    case 'economy': return <EconomyPanel />;
    case 'briefs': return <BriefsPanel />;
    case 'news': return <NewsPanel />;
    case 'alerts': return <AlertsPanel />;
    case 'ai': return <AgentPanel />;
    case 'outlook': return <OutlookPanel />;
    case 'measure': return <MeasurePanel />;
    case 'scores': return <ScorecardPanel />;
    case 'orders': return <OrdersPanel />;
    case 'watcher': return <WatcherPanel />;
    case 'heat': return <div className="addon-pad"><HeatMap /></div>;
    case 'trades': return <div className="addon-pad"><OpenTrades /></div>;
    case 'calendar': return <div className="addon-pad"><ComingNews /><span className="lab" style={{ marginTop: 12 }}>Timeframes agreeing</span><Agreeing /></div>;
    case 'headlines': return <div className="addon-pad"><Headlines max={14} /></div>;
    case 'account': return <div className="addon-pad account-row"><AccountTiles /></div>;
  }
}

/** One custom workspace: a grid of add-ons. `charts` is the chart area, handed in by the app so there is only ever one of it. */
export function DeskView({ desk, charts }: { desk: Desk; charts: React.ReactNode }) {
  const [editing, setEditing] = useState(desk.addons.length === 0);
  const [adding, setAdding] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const hasCharts = desk.addons.some((a) => a.type === 'charts');
  const move = (id: string, by: number) => edit(desk.id, (d) => { const i = d.addons.findIndex((a) => a.id === id), j = i + by; if (i < 0 || j < 0 || j >= d.addons.length) return; const [x] = d.addons.splice(i, 1); d.addons.splice(j, 0, x); });
  const size = (id: string, dw: number, dh: number) => edit(desk.id, (d) => { const a = d.addons.find((x) => x.id === id); if (!a) return; if (dw) { const i = WIDTHS.indexOf(a.w) < 0 ? 2 : WIDTHS.indexOf(a.w); a.w = WIDTHS[Math.max(0, Math.min(WIDTHS.length - 1, i + dw))]; } if (dh) a.h = Math.max(1, Math.min(4, a.h + dh)); });
  const swap = (a: string, b: string) => edit(desk.id, (d) => { const i = d.addons.findIndex((x) => x.id === a), j = d.addons.findIndex((x) => x.id === b); if (i < 0 || j < 0) return; const t = d.addons[i]; d.addons[i] = d.addons[j]; d.addons[j] = t; });
  const add = (type: AddOnType) => { if (desk.addons.length >= 12) { toast('A workspace holds up to 12 add-ons.'); return; } edit(desk.id, (d) => { d.addons.push(make(type)); }); setAdding(false); };
  return (
    <div className="desk">
      <div className="desk-bar">
        <b className="desk-name">{desk.name}</b>
        <button className="primary" onClick={() => setAdding(!adding)}>+ Add an add-on</button>
        <button className={editing ? 'on' : ''} title="Move, resize or remove add-ons" onClick={() => setEditing(!editing)}>{editing ? 'Done arranging' : 'Arrange'}</button>
        <button onClick={async () => { const n = await askText('Rename this workspace', desk.name); if (n) edit(desk.id, (d) => { d.name = n.slice(0, 30); }); }}>Rename</button>
        <span className="spacer" />
        <button className="danger" onClick={async () => { if (await askConfirm(`Delete the workspace “${desk.name}”?`, 'Only this layout is removed. Your charts, drawings, alerts and trades are not touched.', 'Delete it', true)) { showDesk(null); setWorkspace((w) => { w.desks = (w.desks || []).filter((d) => d.id !== desk.id); }); } }}>Delete workspace</button>
      </div>
      {adding && (
        <div className="addon-menu">
          {ADDONS.map((a) => { const used = a.type === 'charts' && hasCharts; return (
            <button key={a.type} disabled={used} onClick={() => add(a.type)}><b>{a.name}</b><span>{used ? 'Already in this workspace' : a.about}</span></button>); })}
        </div>
      )}
      {!desk.addons.length && !adding && <div className="desk-empty"><b>This workspace is empty.</b><span>Press “Add an add-on” to put charts, depth, news, the AI or anything else here.</span></div>}
      <div className="desk-grid">
        {desk.addons.map((a, i) => (
          <div key={a.id} className={`addon t-${a.type}${dragId && dragId !== a.id ? ' droppable' : ''}`} style={{ gridColumn: `span ${a.w}`, gridRow: `span ${a.h}` }}
            onDragOver={(e) => { if (dragId && dragId !== a.id) e.preventDefault(); }} onDrop={(e) => { if (dragId && dragId !== a.id) { e.preventDefault(); swap(dragId, a.id); } setDragId(null); }}>
            <div className="addon-head" draggable={editing} onDragStart={(e) => { setDragId(a.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-addon', a.id); }} onDragEnd={() => setDragId(null)} title={editing ? 'Drag onto another add-on to swap places' : undefined}>
              <b>{nameOf(a.type)}</b>
              {editing && (
                <span className="addon-tools">
                  <button aria-label="Move earlier" title="Move earlier" disabled={i === 0} onClick={() => move(a.id, -1)}>◀</button>
                  <button aria-label="Move later" title="Move later" disabled={i === desk.addons.length - 1} onClick={() => move(a.id, 1)}>▶</button>
                  <button title="Narrower" disabled={a.w <= WIDTHS[0]} onClick={() => size(a.id, -1, 0)}>Narrower</button>
                  <button title="Wider" disabled={a.w >= 12} onClick={() => size(a.id, 1, 0)}>Wider</button>
                  <button title="Shorter" disabled={a.h <= 1} onClick={() => size(a.id, 0, -1)}>Shorter</button>
                  <button title="Taller" disabled={a.h >= 4} onClick={() => size(a.id, 0, 1)}>Taller</button>
                  <button className="danger" aria-label="Remove this add-on" title="Remove this add-on" onClick={() => edit(desk.id, (d) => { d.addons = d.addons.filter((x) => x.id !== a.id); })}>✕</button>
                </span>
              )}
            </div>
            <div className="addon-body">{body(a.type, charts)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
