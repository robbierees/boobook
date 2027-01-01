import { exchangeOf, isExchangeList } from '../../shared/markets';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fitPanels, type AddOn, type AddOnType, type ChartSet, type Desk, type Layout, type Tf, type Workspace } from '../../shared/types';
import { DrawListPanel } from './DrawList';
import { HappenedPanel } from './Happened';
import { HistoryPanel } from './HistorySays';
import { ScreenerPanel } from './Screener';
import { BriefsPanel, EconomyPanel, MoodPanel, SeasonsPanel, StrengthPanel } from './Insights';
import { AgentPanel, AlertsPanel, DeskPanel, MarketsPanel, MeasurePanel, NewsPanel, OutlookPanel, ScanPanel, ScorecardPanel, WatchlistPanel } from './panels';
import { AccountTiles, Agreeing, ComingNews, Headlines, HeatMap, OpenTrades } from './Dashboard';
import { OrdersPanel } from './Orders';
import { WatcherPanel } from './Watcher';
import { askConfirm, askText, getState, openMenu, set, setWorkspace, toast, useStore } from './store';
import { COLS, ROWS, arrange, faceOf, freeSpot, moveTo, resizeTo, settle, type Box, type Face } from '../../shared/widgets';
import { FOLLOWS_MARKET, widgetBody } from './Widgets';
import { compactBody } from './Compact';
import { IS_DEMO, NOT_OFFERED } from './backend';
import { GENERAL_TEMPLATES, MARKET_TEMPLATES, deskMarket, openOn, openShare, templateCharts, type TemplateBox } from '../../shared/desktemplates';
import { SECTIONS } from '../../shared/markets';

/** Every add-on a workspace can hold. To offer a new one, add a line here and a case in `render` below. */
/** `w` is columns out of 12. `h` is quarter-screens (the older unit, still used by packs); `rows`, when given, is the exact height in twelfths of a screen. */
export const ADDONS: { type: AddOnType; name: string; about: string; w: number; h: number; rows?: number }[] = [
  { type: 'charts', name: 'Charts', about: 'Your 1 to 8 charts with all drawing tools. One per workspace.', w: 8, h: 4 },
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
  { type: 'drawings', name: 'My drawings', about: 'Everything drawn on the market on the chart: hide, lock, name or delete.', w: 4, h: 2 },
  { type: 'alerts', name: 'Alerts', about: 'Your price, line and indicator alerts.', w: 4, h: 2 },
  { type: 'history', name: 'What history says', about: 'What price is doing at support and resistance now, such as a rejection or a retest, and how that has gone before. Always with the counts.', w: 4, h: 3 },
  { type: 'happened', name: 'What happened after', about: 'Pick a gap, a big day, a run or a news release: every past time it happened here, and where price went next.', w: 4, h: 4 },
  { type: 'outlook', name: 'Outlook', about: 'What price did next after similar moments.', w: 4, h: 3 },
  { type: 'measure', name: 'Measure', about: 'Everything the measuring engine found on the selected chart.', w: 4, h: 3 },
  { type: 'scores', name: 'AI scores', about: 'How the AI\'s past calls turned out.', w: 4, h: 2 },
  { type: 'best', name: 'Matches your checklist', about: 'The markets across your whole broker that meet the most of the conditions you ticked, live.', w: 4, h: 2, rows: 5 },
  { type: 'checklist', name: 'Checklist', about: 'The conditions you chose, ticked or crossed for one market. Pin it to any market.', w: 3, h: 2, rows: 6 },
  { type: 'aipic', name: 'What the AI sees', about: 'The chart picture the AI looks at: candles, trend lines, zones and levels.', w: 6, h: 2, rows: 6 },
  { type: 'looks', name: 'Recent AI looks', about: 'What the AI looked at by itself, and why it said yes or no.', w: 4, h: 2, rows: 5 },
  { type: 'sessions', name: 'Sessions clock', about: 'Sydney, Tokyo, London and New York, the kill zones, and a countdown to the next one.', w: 3, h: 2, rows: 5 },
  { type: 'levels', name: 'Key levels', about: 'Today\'s and yesterday\'s high, low and close, and how far price is from each.', w: 3, h: 2, rows: 6 },
  { type: 'range', name: 'Day\'s range used', about: 'How much of an average day this market has already moved.', w: 3, h: 1, rows: 3 },
  { type: 'plan', name: 'Trading plan today', about: 'Trades taken, loss so far, and whether your own rules say stop.', w: 3, h: 2, rows: 5 },
  { type: 'size', name: 'Position size', about: 'Type the stop, get the size that risks what you chose.', w: 3, h: 2, rows: 5 },
  { type: 'minichart', name: 'Mini chart', about: 'A small live chart of any market. Put several side by side.', w: 3, h: 2, rows: 4 },
  { type: 'movers', name: 'Biggest movers', about: 'Top risers and fallers in your favourites or a section of the broker.', w: 3, h: 2, rows: 6 },
  { type: 'journal', name: 'My journal stats', about: 'Win rate and average result, by set-up and by market.', w: 4, h: 2, rows: 5 },
  { type: 'notes', name: 'Notes', about: 'A plain sticky note, saved as you type.', w: 3, h: 1, rows: 4 },
  { type: 'corr', name: 'Correlation grid', about: 'Which of your favourites move together, so two trades are not secretly one.', w: 4, h: 2, rows: 6 },
  { type: 'vol', name: 'Volatility gauge', about: 'How jumpy this market is against its own past, and the VIX fear index.', w: 3, h: 2, rows: 5 },
  { type: 'hours', name: 'When price moves', about: 'The busy and quiet hours for this market, in your time, and when the next busy stretch starts.', w: 6, h: 2, rows: 6 },
  { type: 'costs', name: 'Spread', about: 'The spread right now: what it costs to get in and out, as a price and as a per cent.', w: 3, h: 2, rows: 5 },
  { type: 'anns', name: 'ASX announcements', about: "Opens the ASX's announcement pages. If the ASX has given you permission to read its site, it lists them here instead: drill and assay results, price-sensitive ones, or just your shares.", w: 6, h: 4, rows: 9 },
  { type: 'banks', name: 'Central banks', about: 'All eight big central banks: the rate now, the last change, and a countdown to the next decision.', w: 6, h: 3, rows: 7 },
  { type: 'yields', name: 'Bond yields', about: 'Two and ten year government yields, and the gap behind the currency pair on your chart.', w: 6, h: 3, rows: 8 },
  { type: 'results', name: 'Results against forecasts', about: 'How far each big economic release beat or missed what was expected, from the official figures.', w: 6, h: 3, rows: 6 },
  { type: 'days', name: 'Special days', about: 'Exchange holidays, early closes, expiry days and index changes coming up.', w: 4, h: 3, rows: 7 },
  { type: 'asxall', name: 'Every ASX share', about: 'All of the ASX, about 1,700 shares: find one by code, company, price or industry and open its chart.', w: 8, h: 4 },
  { type: 'asxday', name: 'ASX market summary', about: 'How many shares rose and fell, which industries led, new 52-week highs and lows, and the biggest moves across the whole ASX.', w: 12, h: 2, rows: 5 },
  { type: 'asxetfs', name: 'Every ASX ETF', about: 'All of the ETFs on the ASX, about 450, grouped by what they hold, with returns, what they pay out, and up to four on one chart.', w: 8, h: 4 },
  { type: 'divs', name: 'Dividend calendar', about: 'ASX shares about to go ex-dividend, how much they pay, and which payments look like one-offs.', w: 4, h: 4, rows: 9 },
  { type: 'beforeopen', name: 'Before the open', about: 'Which US sectors moved overnight, the ASX sectors that go with them, and how often it carried over.', w: 8, h: 4, rows: 9 },
  { type: 'handover', name: 'Overnight handover', about: 'What the US did while Sydney, Tokyo or Hong Kong was shut, and how such nights have gone before.', w: 6, h: 3, rows: 7 },
  { type: 'paper', name: 'Paper trades', about: 'Every A and B set-up written down as if taken and scored by code: how many reached target, hit the stop, and which kinds do best. No real orders.', w: 6, h: 4, rows: 9 },
  { type: 'tracker', name: 'Results tracker', about: 'Results you chose to keep, your notes and PDFs, and what the share price did 1 day, 1 week and 1 month later.', w: 6, h: 4, rows: 9 },
  // The earnings calendar is NOT offered: its free date source failed a cross-check (see GUIDE.md and BUILD-ON-IT.md). The code is kept for anyone who adds a source they have verified.
  { type: 'cot', name: 'Positioning', about: 'How the big speculators are placed in the futures market, from the weekly US report.', w: 4, h: 2, rows: 6 },
];
const nameOf = (t: AddOnType) => ADDONS.find((a) => a.type === t)?.name || t;
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** Ready-made starting points. Everything can be changed afterwards. */
export /** A template that asks for one exchange's shares at the broker (ex:AU) falls back to the built-in ASX list when this broker has none. */
function fitList(opt: Record<string, string>): Record<string, string> {
  if (opt.list && isExchangeList(opt.list) && !getState().symbols.some((s) => exchangeOf(s.name) === opt.list.slice(3))) opt.list = opt.list === 'ex:AU' ? 'shares-asx' : 'Shares and other';
  if (opt.list?.startsWith('shares-') && !sharesOn()) opt.list = 'Indices'; // share prices are off, so measure something that can be read
  return opt;
}
type Ready = { id: string; name: string; about: string; build: () => AddOn[]; market?: boolean; /** opens with one chart on each of these timeframes */ tfs?: Tf[]; /** the kind of market it is about */ section?: string; /** the market its charts should open on, if any */ open?: () => string | null };
const sharesOn = () => !!getState().settings.companyYahoo && !IS_DEMO;
const placeAll = (boxes: TemplateBox[]): AddOn[] => boxes.map(([type, x, y, w, h, opt]) => ({ id: uid(), type, x, y, w, h, ...(opt ? { opt: fitList({ ...opt }) } : {}) }));
export const TEMPLATES: Ready[] = [
  ...GENERAL_TEMPLATES.map((t): Ready => ({ id: t.id, name: t.name, about: t.about, tfs: t.tfs, build: () => placeAll(t.lite && t.boxes.some((b) => NOT_OFFERED.has(b[0])) ? t.lite : t.boxes) })),
  // One for each kind of market. The layouts are plain data in shared/desktemplates.ts.
  ...MARKET_TEMPLATES.filter((t) => !NOT_OFFERED.has(t.id)).map((t): Ready => ({ id: t.id, name: t.name, about: t.about, market: true, tfs: t.tfs, section: t.section ?? (t.shares || t.fund ? 'Shares and other' : undefined), open: () => (t.shares ? openShare(getState().settings.watchlist, getState().symbols, sharesOn()) : t.fund && sharesOn() ? t.fund : openOn(t, getState().settings.watchlist, getState().symbols)), build: () => placeAll(t.boxes) })),
];

const chartsOf = (w: Workspace): ChartSet => ({ layout: w.layout, panels: structuredClone(w.panels), split: w.split });
/** Switches workspace. Each one remembers its own charts, so they are parked on the way out and restored on the way in. */
export function showDesk(id: string | null) {
  setWorkspace((w) => {
    const from = w.desk ? w.desks?.find((d) => d.id === w.desk) : null;
    if (from) from.charts = chartsOf(w); else w.home = chartsOf(w);
    const to = id ? w.desks?.find((d) => d.id === id) : null;
    const next = to ? to.charts : w.home;
    if (next && next.panels?.length >= 4) { w.layout = next.layout; w.panels = structuredClone(next.panels); w.split = next.split; fitPanels(w); }
    w.desk = to ? to.id : null;
  });
  set({ maxPane: null, selected: null });
}
const MAX_DESKS = 12;
export async function newDesk(templateId: string) {
  const t = TEMPLATES.find((x) => x.id === templateId) || TEMPLATES[0];
  if ((getState().workspace.desks?.length ?? 0) >= MAX_DESKS) { toast(`You have ${MAX_DESKS} workspaces, which is the most it can hold. Delete one you no longer use first.`); return; }
  const name = await askText('Name for the new workspace', t.id === 'blank' ? 'My workspace' : t.name, 'Create');
  if (!name) return;
  const id = `d-${uid()}`, open = t.open?.() ?? (t.tfs?.some((x) => x !== 'D' && x !== 'W' && x !== 'M') && getState().workspace.panels[0]?.symbol.startsWith('$') ? getState().settings.watchlist.find((s) => !s.startsWith('$')) ?? null : null); // a trading screen needs a market with prices under a day
  setWorkspace((w) => {
    const made = templateCharts(w.panels, open, t.tfs), charts = made ? { ...chartsOf(w), panels: made.panels, layout: made.layout as Layout } : undefined;
    if (charts) { delete charts.split; fitPanels(charts); }
    w.desks = [...(w.desks || []), { id, name: name.slice(0, 30), addons: t.build(), ...(charts ? { charts } : {}), ...(t.section ? { section: t.section } : {}) }];
  });
  if (t.open && !open) toast(`No ${t.name.toLowerCase()} market was found at your broker, so this opened on the chart you had. Pick a market from the list on the left.`);
  showDesk(id);
}
const edit = (deskId: string, fn: (d: Desk) => void) => setWorkspace((w) => { const d = w.desks?.find((x) => x.id === deskId); if (d) fn(d); });

function body(a: AddOn, charts: React.ReactNode, symbol: string, kind: string | null, save: (fn: (x: AddOn) => void) => void) {
  const opt = (k: string, v: string) => save((x) => { x.opt = { ...x.opt, [k]: v }; });
  switch (a.type) {
    case 'charts': return charts;
    case 'favourites': return <WatchlistPanel />;
    case 'markets': return <MarketsPanel />;
    case 'depth': return <DeskPanel />;
    case 'scan': return <ScanPanel />;
    case 'screener': return <ScreenerPanel />;
    case 'strength': return <StrengthPanel start={a.opt?.tf as Tf | undefined} onTf={(v) => opt('tf', v)} />;
    case 'seasons': return <SeasonsPanel />;
    case 'mood': return <MoodPanel start={a.opt?.list} onList={(v) => opt('list', v)} />;
    case 'economy': return <EconomyPanel />;
    case 'briefs': return <BriefsPanel />;
    case 'news': return <NewsPanel />;
    case 'alerts': return <AlertsPanel />;
    case 'drawings': return <DrawListPanel />;
    case 'ai': return <AgentPanel />;
    case 'history': return <HistoryPanel />;
    case 'happened': return <HappenedPanel />;
    case 'outlook': return <OutlookPanel />;
    case 'measure': return <MeasurePanel />;
    case 'scores': return <ScorecardPanel />;
    case 'orders': return <OrdersPanel />;
    case 'watcher': return <WatcherPanel />;
    case 'heat': return <div className="addon-pad"><HeatMap /></div>;
    case 'trades': return <div className="addon-pad"><OpenTrades /></div>;
    case 'calendar': return <div className="addon-pad"><ComingNews symbol={symbol || undefined} kind={kind} /></div>;
    case 'headlines': return <div className="addon-pad"><Headlines max={14} /></div>;
    case 'account': return <div className="addon-pad account-row"><AccountTiles /></div>;
    default: return null;
  }
}

const MAX_WIDGETS = 24;
function useNarrow() {
  const q = '(max-width: 900px)';
  const [n, setN] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q), f = () => setN(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return n;
}

/**
 * One custom workspace: a board of widgets. Drag a widget by its title bar, resize it by its bottom-right corner;
 * the others move out of the way and everything slides up (the rules are in shared/widgets.ts).
 * `charts` is the chart area, handed in by the app so there is only ever one of it.
 */
export function DeskView({ desk, charts, slot }: { desk: Desk; charts: React.ReactNode; /** where its buttons go: the end of the row of workspace tabs */ slot?: HTMLElement | null }) {
  const [adding, setAdding] = useState(false);
  const [live, setLive] = useState<(AddOn & Box)[] | null>(null); // the layout while a widget is being dragged or resized
  const [held, setHeld] = useState<string | null>(null);
  const [max, setMax] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const [gridW, setGridW] = useState(1200); // the board's width, to know which widgets are too narrow for a one-line title bar
  useEffect(() => { const g = grid.current; if (!g || typeof ResizeObserver === 'undefined') return; const ro = new ResizeObserver(() => setGridW(g.clientWidth)); ro.observe(g); setGridW(g.clientWidth); return () => ro.disconnect(); }, []);
  const chartSymbol = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol || '');
  const chartTf = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.tf || '15m');
  const placed = useMemo(() => arrange(desk.addons), [desk.addons]);
  // a workspace made before widgets could be dragged gets its spots saved the first time it is opened
  useEffect(() => { if (desk.addons.some((a) => !Number.isFinite(a.x) || !Number.isFinite(a.y))) edit(desk.id, (d) => { d.addons = arrange(d.addons); }); }, [desk.id]);
  useEffect(() => { if (!max) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setMax(null); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [max]);
  const hasCharts = desk.addons.some((a) => a.type === 'charts');
  const canArrange = !desk.locked && !narrow;
  const shown = live || placed, order = narrow ? [...shown].sort((a, b) => a.y - b.y || a.x - b.x) : shown;
  const change = (id: string, fn: (a: AddOn) => void, first = false) => edit(desk.id, (d) => { const list = arrange(d.addons), a = list.find((x) => x.id === id); if (!a) return; fn(a); d.addons = settle(list, first ? id : undefined); });

  const add = (type: AddOnType) => {
    if (desk.addons.length >= MAX_WIDGETS) { toast(`A workspace holds up to ${MAX_WIDGETS} widgets.`); return; }
    const def = ADDONS.find((a) => a.type === type)!, h = def.rows ?? def.h * 3, id = uid();
    edit(desk.id, (d) => { const list = arrange(d.addons); d.addons = [...list, { id, type, w: def.w, h, ...freeSpot(list, def.w, h) }]; });
    setAdding(false);
    window.setTimeout(() => grid.current?.querySelector(`[data-widget="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
  };
  /** Dragging and corner-resizing. The pointer's travel is turned into whole cells, so a widget always lands on the grid. */
  const grab = (e: React.PointerEvent, a: AddOn & Box, mode: 'move' | 'size') => {
    if (!canArrange || e.button !== 0 || max) return;
    if (mode === 'move' && (e.target as HTMLElement).closest('button, select, input, textarea, a')) return;
    const g = grid.current; if (!g) return;
    e.preventDefault();
    const cs = getComputedStyle(g), pad = parseFloat(cs.paddingLeft) || 0, gap = parseFloat(cs.columnGap) || 0;
    const colW = (g.clientWidth - 2 * pad + gap) / COLS, rowH = (g.clientHeight - 2 * pad + gap) / ROWS;
    const x0 = e.clientX, y0 = e.clientY + g.scrollTop, base = placed;
    let last: (AddOn & Box)[] | null = null;
    const moved = (ev: PointerEvent) => {
      const dx = Math.round((ev.clientX - x0) / colW), dy = Math.round((ev.clientY + g.scrollTop - y0) / rowH);
      last = mode === 'move' ? moveTo(base, a.id, a.x + dx, a.y + dy) : resizeTo(base, a.id, a.w + dx, a.h + dy);
      setLive(last);
    };
    const done = () => {
      window.removeEventListener('pointermove', moved); window.removeEventListener('pointerup', done); window.removeEventListener('pointercancel', done);
      const end = last; setLive(null); setHeld(null);
      if (end) edit(desk.id, (d) => { d.addons = end; });
    };
    setHeld(a.id);
    window.addEventListener('pointermove', moved); window.addEventListener('pointerup', done); window.addEventListener('pointercancel', done);
  };
  /** A widget that shows one market either follows the chart or is pinned to a market picked here. */
  const pickMarket = (e: React.MouseEvent, a: AddOn) => {
    const pin = (symbol?: string) => change(a.id, (x) => { if (symbol) x.symbol = symbol; else delete x.symbol; });
    const favs = getState().settings.watchlist || [];
    openMenu(e.clientX, e.clientY, [
      { label: `${a.symbol ? '' : '✓ '}Follow the chart`, fn: () => pin() },
      ...favs.slice(0, 14).map((s) => ({ label: `${a.symbol === s ? '✓ ' : ''}${s}`, fn: () => pin(s) })),
      { label: 'Another market…', fn: async () => {
        const typed = await askText('Which market should this widget show?', a.symbol || '', 'Pin it'); if (!typed) return;
        const hit = getState().symbols.find((x) => x.name.toLowerCase() === typed.trim().toLowerCase());
        if (hit) pin(hit.name); else toast(`“${typed}” is not a market on your broker. Check the spelling in the Markets list.`);
      } },
    ], `Market for ${nameOf(a.type)}`);
  };

  const rename = async () => { const n = await askText('Rename this workspace', desk.name); if (n) edit(desk.id, (d) => { d.name = n.slice(0, 30); }); };
  const remove = async () => { if (await askConfirm(`Delete the workspace “${desk.name}”?`, 'Only this layout is removed. Your charts, drawings, alerts and trades are not touched.', 'Delete it', true)) { showDesk(null); setWorkspace((w) => { w.desks = (w.desks || []).filter((d) => d.id !== desk.id); }); } };

  const lock = () => edit(desk.id, (d) => { d.locked = !d.locked; });
  const bar = (<>
    <button className={adding ? 'on' : ''} aria-expanded={adding} title="Add a widget to this workspace. Drag a widget by its title to move it, or by its bottom-right corner to resize it" onClick={() => setAdding(!adding)}>+ Add a widget</button>
    <label className="desk-market" title="The kind of market this workspace is about. Lists on it, like the AI watcher's matches, show that kind only. Any market shows everything.">
      <span>Market</span>
      <select aria-label="The kind of market this workspace is about" value={deskMarket(desk) ?? ''} onChange={(e) => edit(desk.id, (d) => { d.section = e.target.value; })}>
        <option value="">Any market</option>{SECTIONS.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </label>
    {desk.locked && !narrow && <button className="on" title="Widgets are fixed in place. Press to move, resize or close them again." onClick={lock}>Locked</button>}
    <button aria-haspopup="menu" aria-label="Lock, rename or delete this workspace" title="Lock, rename or delete this workspace" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.right - 270, r.bottom + 4, [...(narrow ? [] : [{ label: desk.locked ? 'Unlock the layout' : 'Lock the layout so nothing moves', fn: lock }]), { label: 'Rename this workspace', fn: () => void rename() }, { label: 'Delete this workspace', fn: () => void remove() }], desk.name); }}>⋯</button>
  </>);

  return (
    <div className="desk">
      {slot && !narrow ? createPortal(bar, slot) : <div className="desk-bar"><b className="desk-name">{desk.name}</b>{bar}</div>}
      {adding && (
        <div className="addon-menu">
          {ADDONS.filter((a) => !NOT_OFFERED.has(a.type)).map((a) => { const used = a.type === 'charts' && hasCharts; return (
            <button key={a.type} disabled={used} onClick={() => add(a.type)}><b>{a.name}</b><span>{used ? 'Already in this workspace' : a.about}</span></button>); })}
        </div>
      )}
      {!desk.addons.length && !adding && <div className="desk-empty"><b>This workspace is empty.</b><span>Press “Add a widget” to put charts, a checklist, key levels, the AI or anything else here.</span></div>}
      <div className={`desk-grid${held ? ' dragging' : ''}`} ref={grid}>
        {order.map((a) => {
          const big = max === a.id, face: Face = big ? 'large' : narrow ? 'medium' : faceOf(a.w, a.h, a.type), follows = FOLLOWS_MARKET.includes(a.type), symbol = a.symbol || chartSymbol;
          const save = (fn: (x: AddOn) => void) => change(a.id, fn);
          return (
            <div key={a.id} data-widget={a.id} data-wide={a.w > 4 || undefined} className={`addon t-${a.type} face-${face}${a.min ? ' min' : ''}${big ? ' max' : ''}${held === a.id ? ' held' : ''}${!big && (narrow ? (gridW > 640 && a.w <= 4 ? gridW / 2 : gridW) : (gridW / COLS) * a.w) < 330 ? ' slim' : ''}`} style={{ gridColumn: `${a.x + 1} / span ${a.w}`, gridRow: `${a.y + 1} / span ${a.h}` }}>
              <div className={`addon-head${canArrange ? ' grab' : ''}`} onPointerDown={(e) => grab(e, a, 'move')} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button')) setMax(big ? null : a.id); }}>
                <b>{nameOf(a.type)}</b>
                {follows && <button className="addon-market" title={a.symbol ? `Pinned to ${a.symbol}. Press to change.` : 'Follows the chart. Press to pin it to one market.'} onClick={(e) => pickMarket(e, a)}>{symbol || 'No market'}{a.symbol ? ' · pinned' : ''}</button>}
                <span className="addon-tools">
                  {!big && <button aria-label={a.min ? 'Open this widget up' : 'Fold this widget to its title'} title={a.min ? 'Open up' : 'Fold to the title bar'} onClick={() => change(a.id, (x) => { if (x.min) { x.h = x.min; delete x.min; } else { x.min = x.h; x.h = 1; } }, true)}>{a.min ? '▢' : '▁'}</button>}
                  {!a.min && <button aria-label={big ? 'Leave full screen' : 'Show this widget full screen'} title={big ? 'Back to the board (Esc)' : 'Full screen'} onClick={() => setMax(big ? null : a.id)}>{big ? 'Back' : '⤢'}</button>}
                  {!desk.locked && !big && <button className="wg-x" aria-label="Close this widget" title="Close this widget" onClick={() => edit(desk.id, (d) => { d.addons = settle(arrange(d.addons).filter((x) => x.id !== a.id)); })}>✕</button>}
                </span>
              </div>
              {!a.min && <div className="addon-body">{widgetBody({ a, face, symbol, save }) ?? (face === 'small' && !narrow ? compactBody(a.type, chartSymbol, chartTf) : undefined) ?? body(a, charts, symbol, deskMarket(desk), save)}</div>}
              {canArrange && !a.min && !big && <div className="addon-size" title="Drag to resize" aria-hidden="true" onPointerDown={(e) => grab(e, a, 'size')} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
