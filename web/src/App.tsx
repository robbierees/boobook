import { holidayOn } from '../../shared/specialdays';
import { MarketColumn, NewsTables, QuoteBar } from './Terminal';
import { PhoneMarkets, PhoneMore, PhoneNav, usePhone, type MoreGroup, type PhoneTab } from './PhoneHome';
import { onPhone } from './phone';
import { NoticeBell, NoticePopups } from './Notices';
import { MarketIcon } from './MarketIcon';
import { OrdersPanel } from './Orders';
import { DemoUi, IS_DEMO, realHere, useRealUp } from './backend';
import { MarketsRail } from './MarketsRail';
import { useShareCloses } from './ShareBits';
import { findShares, isShareSymbol, shareDigits, shareSymbol } from '../../shared/sharelists';
import { planOf } from './draw';
import { PlanCard, PlanFollower } from './PlanCard';
import { sizeWords } from '../../shared/tradeplan';
import { Suspense, useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { later } from './later';
import { Dashboard } from './Dashboard';
import { applyTheme } from './theme';
import { WatcherPanel } from './Watcher';
import { DeskView, TEMPLATES, newDesk, showDesk } from './Desk';
import type { Drawing, DrawingType } from '../../shared/types';
import { LAYOUTS, TFS, fitPanels, type ChartStyle, type Layout, type Tf } from '../../shared/types';
/** The keys keep the timeframes they have always had; the newer ones are a click away. */
const KEY_TFS: Tf[] = ['1m', '5m', '15m', '1h', '4h', 'D', 'W'];
import { formatTime, zonedToUnix } from '../../shared/sessions';
import { ChartPane } from './ChartPane';
import { TfButtons, TfMenu } from './TfBar';
import { DrawListPanel } from './DrawList';
import { dividers, gridFor, stackTwo, keepSplit, moveDivider, tracks } from '../../shared/grid';
import { PlanLines, PlanModal } from './Plan';
import { HappenedPanel } from './Happened';
import { HistoryPanel } from './HistorySays';
import { secId, AgentPanel, AlertsPanel, BacktestModal, DeskPanel, JournalModal, TrackRecordModal, IndicatorsModal, PlaybookModal, MeasurePanel, NewsPanel, OutlookPanel, ScanPanel, ScorecardPanel, SettingsModal } from './panels';
import { send } from './api';
import { ChartTypes, StylePic, styleNow } from './ChartTypes';
import { DraftBar, DrawToolsModal, ToolPic, pinsOf } from './DrawTools';
import { TOOL, readLevels, toolWord } from '../../shared/drawtools';
import { RUNS, runsOn, TOUCHABLE } from '../../shared/lines';
import { STYLES } from '../../shared/charttypes';
import { useMoney } from './money';
import { sizeFor } from '../../shared/money';
import { marketMenu,
  askConfirm, askText, loadTrades, clearAiDrawings, getState, keepAiDrawing, redo, removeDrawing, set, setAlerts, setSettings, setSymbol, setTf, setWorkspace, startReplay, stepReplay, stopReplay,
  toast, undo, updateDrawing, useStore, lineValueAt, type Tool } from './store';
import { TabsMore } from './TabsMore';

const TOOLS: { id: Tool; label: string; tip: string; glyph: string; key: string }[] = [
  { id: 'cursor', glyph: '↖', label: 'Select', tip: 'Select and move drawings', key: 'v' },
  { id: 'hline', glyph: '―', label: 'H-line', tip: 'Horizontal line: one click', key: 'h' },
  { id: 'trend', glyph: '╱', label: 'Trend', tip: 'Trend line: two clicks', key: 't' },
  { id: 'ray', glyph: '↗', label: 'Ray', tip: 'Ray: two clicks, extends to the right', key: 'r' },
  { id: 'channel', glyph: '⫽', label: 'Channel', tip: 'Channel: two clicks for the line, a third for the width', key: 'c' },
  { id: 'rect', glyph: '▭', label: 'Box', tip: 'Rectangle: two corner clicks', key: 'b' },
  { id: 'fib', glyph: '☰', label: 'Fib', tip: 'Fib retracement: click the start then the end of the move', key: 'f' },
  { id: 'measure', glyph: '⇲', label: 'Measure', tip: 'Ruler: click the start then the end. Shows the price change, per cent, candles and time between them', key: 'm' },
  { id: 'text', glyph: 'T', label: 'Text', tip: 'Text note: one click', key: 'x' },
  { id: 'long', glyph: '▲', label: 'Buy', tip: 'Plan a buy: click where you would enter. The stop and target open out and can be dragged', key: 'l' },
  { id: 'short', glyph: '▼', label: 'Sell', tip: 'Plan a sell: click where you would enter. The stop and target open out and can be dragged', key: 's' },
];

interface Command { label: string; about: string; fn: () => void }
function SymbolSearch({ home, onPick, commands, ask }: { /** on the phone's markets page the box is empty, ready to search */ home?: boolean; onPick?: () => void; /** pages and tools that can be opened by name */ commands?: Command[]; /** hands the words to the AI's own box */ ask?: (text: string) => void } = {}) {
  const symbols = useStore((s) => s.symbols);
  const current = useStore((s) => s.workspace.panels[s.active].symbol);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return symbols.slice(0, 40);
    return symbols.filter((s) => s.name.toLowerCase().includes(t) || (s.description || '').toLowerCase().includes(t)).slice(0, 40);
  }, [q, symbols]);
  const shares = useMemo(() => (IS_DEMO ? [] : findShares(q)), [q]); // the try-it site runs in the browser, which the share-price service refuses
  const goes = useMemo(() => { const t = q.trim().toLowerCase(); return t.length < 2 || !commands ? [] : commands.filter((c) => c.label.toLowerCase().includes(t) || (t.length > 3 && c.about.toLowerCase().includes(t))).slice(0, 6); }, [q, commands]);
  const words = q.trim(), question = !!ask && words.length > 2, first = goes.find((c) => c.label.toLowerCase().startsWith(words.toLowerCase())) && !hits.some((h) => h.name.toLowerCase().startsWith(words.toLowerCase())) ? goes[0] : null;
  const favs = useStore((s) => s.settings.watchlist);
  const fav = favs.includes(current);
  return (
    <div className="search">
      <input id="symbol-search" value={open ? q : home ? '' : current} placeholder={home ? 'Search' : commands ? 'Market, tool or question' : 'Search any market'} onFocus={() => { setOpen(true); setQ(''); }} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && first) { first.fn(); (e.target as HTMLInputElement).blur(); } else if (e.key === 'Enter' && !hits.length && !shares.length && question) { ask!(words); (e.target as HTMLInputElement).blur(); } else if (e.key === 'Enter' && (hits[0] || shares[0])) { setSymbol(hits[0] ? hits[0].name : shareSymbol(shares[0][0])); onPick?.(); (e.target as HTMLInputElement).blur(); } }} />
      {open && (
        <div className="dropdown">
          {goes.map((c) => <div key={c.label} className="row go" onMouseDown={c.fn}><b>{c.label}</b> <span>{c.about}</span></div>)}
          {hits.map((s) => (<div key={s.name} className="row" onMouseDown={() => { setSymbol(s.name); onPick?.(); }}><b><MarketIcon name={s.name} />{s.name}</b> <span>{s.description}</span></div>))}
          {shares.map(([t, n]) => (<div key={`$${t}`} className="row" title="A share chart from the free price source: daily and weekly candles only" onMouseDown={() => { setSymbol(shareSymbol(t)); onPick?.(); }}><b><MarketIcon name={shareSymbol(t)} />${t}</b> <span>{n ? `${n} · ` : ''}share chart, free daily prices</span></div>))}
          {question && <div className="row go ask" onMouseDown={() => ask!(words)}><b>Ask the AI</b> <span>“{words}”</span></div>}
          {!hits.length && !shares.length && !goes.length && !question && <div className="row">No match. For a share your broker does not list, type $ and its ticker, e.g. $BHP.AX or $AAPL</div>}
        </div>
      )}
      {!home && <button className={`star${fav ? ' on' : ''}`} title={fav ? `Remove ${current} from Favourites` : `Add ${current} to Favourites`} aria-label="Favourite" onClick={() => setSettings((x) => { x.watchlist = fav ? x.watchlist.filter((y) => y !== current) : [...x.watchlist, current]; })}>{fav ? '★' : '☆'}</button>}
    </div>
  );
}

/** A small drop-down menu for the top bar. Closes on a click outside or Esc. */
/** A small picture of a screen split into so many charts. */
function GridPic({ n }: { n: Layout }) {
  const [c, r] = n === 1 ? [1, 1] : n === 2 ? [1, 2] : [n / 2, 2];
  return <svg className="grid-pic" viewBox="0 0 20 16" aria-hidden="true"><rect x="1" y="1" width="18" height="14" rx="2" />{Array.from({ length: c - 1 }, (_, i) => <path key={i} d={`M${1 + (18 * (i + 1)) / c} 1V15`} />)}{r > 1 && <path d="M1 8H19" />}</svg>;
}
function Menu({ label, title, bare, children }: { label: React.ReactNode; title?: string; /** no arrow after it */ bare?: boolean; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', down); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <span className="menu" ref={ref}>
      <button className={open ? 'on' : ''} title={title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{label}{bare ? '' : ' ▾'}</button>
      {open && <div className="menu-list" role="menu" ref={(el) => { // moved left when it would run off the side of the window
        if (!el || el.dataset.placed) return; el.dataset.placed = '1';
        const b = el.getBoundingClientRect(), over = b.right - (document.documentElement.clientWidth - 8);
        if (over > 0 && b.left > 8) el.style.marginLeft = `${-Math.min(over, b.left - 8)}px`;
      }}>{children(() => setOpen(false))}</div>}
    </span>
  );
}

function ReplayStart({ close }: { close: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const [when, setWhen] = useState('');
  return (
    <div className="menu-block">
      <b>Replay a past day</b>
      <div>Pick a moment (Brisbane time). The charts then step forward candle by candle from there.</div>
      <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Replay start, in Brisbane time" />
      <button className="primary" onClick={() => {
        const m = when.match(/^(\d+)-(\d+)-(\d+)T(\d+):(\d+)/);
        if (!m) { toast('Pick a date and time for the replay first'); return; }
        const t = zonedToUnix(tz, +m[1], +m[2], +m[3], +m[4], +m[5]);
        if (t >= Date.now() / 1000) { toast('Replay needs a moment in the past'); return; }
        startReplay(t); close();
      }}>Start replay</button>
    </div>
  );
}

function ReplayBar() {
  const replay = useStore((s) => s.workspace.replay);
  const tz = useStore((s) => s.settings.timezone);
  const tf = useStore((s) => s.workspace.panels[s.active].tf);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing || !replay?.active) return;
    const t = setInterval(() => stepReplay(1), 1200);
    return () => clearInterval(t);
  }, [playing, replay?.active]);
  if (!replay?.active) return null;
  return (
    <span className="group replay-on">
      <b>REPLAY {formatTime(replay.cursor, tz)} Bris</b>
      <button onClick={() => stepReplay(-1)} title={`Back one ${tf} candle`}>◀</button>
      <button onClick={() => stepReplay(1)} title={`Forward one ${tf} candle`}>▶ Step</button>
      <button onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
      <button onClick={() => { setPlaying(false); stopReplay(); }}>Exit replay</button>
    </span>
  );
}

function SelectedBar() {
  const d = useStore((s) => s.drawings.find((x) => x.id === s.selected));
  const inHand = useStore((s) => s.tool !== 'cursor');
  const alerts = useStore((s) => s.alerts);
  const colors = useStore((s) => s.settings.colors);
  if (inHand) return <DraftBar />;
  if (!d) return null;
  if ((d.type === 'long' || d.type === 'short') && d.owner === 'user') return <PlanCard key={d.id} d={d} />;
  const all = !d.showOn?.length;
  const toggleTf = (tf: Tf) => {
    const cur = all ? [...TFS] : [...d.showOn!];
    const next = cur.includes(tf) ? cur.filter((x) => x !== tf) : [...cur, tf];
    updateDrawing(d.id, { showOn: next.length === TFS.length ? [] : next.length ? next : [d.createdTf] });
  };
  const canAlert = TOUCHABLE.includes(d.type), meta = TOOL[d.type], words = !!meta.words || ['pricenote', 'pricelabel', 'icon'].includes(d.type), mine = d.owner === 'user', wide = Math.round(d.width || 1);
  return (
    <div className="selbar">
      <b>{`${d.owner === 'ai' ? 'AI drawing' : d.origin === 'ai' ? 'Kept AI drawing' : 'Your drawing'}: ${toolWord(d.type)}`}{d.locked ? ' (locked)' : ''}</b>
      {d.label && <span>“{d.label}”</span>}
      {d.score !== undefined && <span>Quality {d.score}/100</span>}
      {d.invalidation !== undefined && <span>Wrong if price closes beyond {d.invalidation.toFixed(1)}</span>}
      {d.reason && <span className="reason">{d.reason}</span>}
      <span className="group">Show on:
        {TFS.map((tf) => (<button key={tf} className={all || d.showOn!.includes(tf) ? 'on' : ''} onClick={() => toggleTf(tf)}>{tf}</button>))}
      </span>
      {mine && <span className="group">
        <input type="color" value={d.color || colors.user} onChange={(e) => updateDrawing(d.id, { color: e.target.value })} title="Colour" aria-label="Colour" />
        {[1, 2, 3, 4].map((n) => <button key={n} className={wide === n ? 'on' : ''} aria-pressed={wide === n} title={`${words ? 'Size' : 'Thickness'} ${n}`} aria-label={`${words ? 'Size' : 'Thickness'} ${n}`} onClick={() => updateDrawing(d.id, { width: n })}>{words ? <span style={{ fontSize: 10 + n * 2 }}>A</span> : <i className="pen" style={{ height: n }} />}</button>)}
        {!words && ([[undefined, 'Solid'], ['dash', 'Dashes'], ['dot', 'Dots']] as const).map(([k, n]) => <button key={n} className={d.dash === k ? 'on' : ''} aria-pressed={d.dash === k} onClick={() => updateDrawing(d.id, { dash: k })}>{n}</button>)}
      </span>}
      {mine && meta.levels && <button title="Change which level lines it shows" onClick={async () => {
        const t = await askText('Levels to show, with commas between (0.618 or 61.8%)', (d.levels ?? meta.levels!).join(', ')); if (t === null) return;
        const got = readLevels(t); if (got) updateDrawing(d.id, { levels: got }); else toast('Those are not all numbers, so nothing was changed');
      }}>Levels</button>}
      {mine && d.type in RUNS && <button className={runsOn(d) ? 'on' : ''} aria-pressed={runsOn(d)} title="On: it carries on to the right edge, so you can see price come back to it. Off: it stops at your last click" onClick={() => updateDrawing(d.id, { run: !runsOn(d) })}>Carry on right</button>}
      {mine && meta.words && <button onClick={async () => { const t = await askText(meta.words!, d.text || ''); if (t) updateDrawing(d.id, { text: t }); }}>Edit text</button>}
      {mine && <button aria-pressed={!!d.locked} className={d.locked ? 'on' : ''} title="A locked drawing cannot be moved or rubbed out" onClick={() => updateDrawing(d.id, { locked: !d.locked })}>{d.locked ? 'Unlock' : 'Lock'}</button>}
      {mine && <button title={`Every new ${toolWord(d.type)} starts with this colour, thickness and levels`} onClick={() => { setWorkspace((w) => { w.penStyle = { ...w.penStyle, [d.type]: { color: d.color, width: d.width, dash: d.dash, levels: d.levels, run: d.run } }; }); toast(`New ones will look like this`); }}>Use this look</button>}
      {canAlert && <button onClick={() => {
        if (lineValueAt(d, Math.floor(Date.now() / 1000)) === null) { toast(d.type in RUNS ? 'It stops before now. Press “Carry on right” first' : 'This line does not reach the current time, so it cannot be touched'); return; }
        setAlerts([...alerts, { id: `a-${Date.now().toString(36)}`, symbol: d.symbol, kind: 'drawing', drawingId: d.id, active: true, note: d.label || toolWord(d.type) }]);
        toast(d.type === 'channel' && d.points.length > 2 ? 'Alert set: it goes off when price touches either side of the channel' : meta.levels ? 'Alert set: it goes off at the first level price touches' : 'Alert set: you will hear a sound when price touches this line');
      }}>Alert on touch</button>}
      {d.owner === 'ai' && <button onClick={() => keepAiDrawing(d.id)} title="Make it yours. The AI can no longer change or remove it.">Keep this one</button>}
      <button onClick={() => removeDrawing(d.id)}>Delete</button>
    </div>
  );
}

function FeedBanner() {
  const st = useStore((s) => s.status);
  const link = useStore((s) => s.linkUp);
  const replay = useStore((s) => s.workspace.replay?.active), realUp = useRealUp(), onReal = useStore((s) => realHere(s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol || ''));
  // only complain once the link has been down for a few seconds (it is briefly down while the page is still loading)
  const [downLong, setDownLong] = useState(false);
  useEffect(() => { if (link) { setDownLong(false); return; } const t = setTimeout(() => setDownLong(true), 4000); return () => clearTimeout(t); }, [link]);
  if (replay) return null;
  if (!link && !downLong) return null;
  if (!link) return <div className="banner bad">APP SERVER NOT RESPONDING - prices are frozen. {location.protocol === 'https:' ? 'Reload the page in a minute.' : 'Use the desktop shortcut to start it again.'}</div>;
  if (onReal && !realUp) return <div className="banner bad"><b>PRICES STOPPED</b><span> - the live crypto prices have stopped arriving, so what you see is out of date. Trying again by itself.</span></div>;
  if (st.state === 'login-expired') return <div className="banner bad">LOGIN EXPIRED - {st.detail}. Charts are stopped. Switch back to fake prices in Settings.</div>;
  if (st.stale || st.state === 'down') return <div className="banner bad"><b>FEED DOWN</b><span> - no new price for more than {Math.round((Date.now() - st.lastTickAt) / 1000)} seconds while the market is open. What you see may be out of date.</span></div>;
  if (st.state === 'reconnecting' || st.state === 'connecting') return <div className="banner warn">Reconnecting to the price feed… missed candles will be filled in automatically.</div>;
  return null;
}

// The Tools windows load only when first opened, so the charts appear sooner.
const ScreenerPage = later(() => import('./ScreenerPage'), 'ScreenerPage');
const AnalyticsPage = later(() => import('./Analytics'), 'AnalyticsPage');
const CompanyPage = later(() => import('./Company'), 'CompanyPage');
const LearnPage = later(() => import('./Learn'), 'LearnPage');
const InsightsModal = later(() => import('./Insights'), 'InsightsModal');
const LibraryModal = later(() => import('./Library'), 'LibraryModal');
const MyJournalModal = later(() => import('./MyJournal'), 'MyJournalModal');
const CompareModal = later(() => import('./Extras'), 'CompareModal');
const GrowthModal = later(() => import('./Extras'), 'GrowthModal');
const HoldingsModal = later(() => import('./Extras'), 'HoldingsModal');
const SetupModal = later(() => import('./Extras'), 'SetupModal');
const ShortcutsModal = later(() => import('./Help'), 'ShortcutsModal');
const SizeModal = later(() => import('./Help'), 'SizeModal');
const TourModal = later(() => import('./Help'), 'TourModal');
const FEED_NAME: Record<string, string> = { oanda: 'OANDA', crypto: 'Crypto', ctrader: 'cTrader' };
export function App() {
  const ready = useStore((s) => s.ready);
  // a brand-new copy (nothing drawn, no alerts) opens the quick tour once
  useEffect(() => { // anything on the page can open Settings at one of its sections
    const open = (e: Event) => { setModal('settings'); const to = (e as CustomEvent).detail; if (to) window.setTimeout(() => document.getElementById(secId(to))?.scrollIntoView({ block: 'start' }), 120); };
    window.addEventListener('boobook-settings', open); return () => window.removeEventListener('boobook-settings', open);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { if (import.meta.env.VITE_DEMO_PROJECT || localStorage.getItem('boobook-tour')) return; /* the try-it site has its own welcome */ const z = getState(); localStorage.setItem('boobook-tour', 'seen'); if (!z.drawings.length && !z.alerts.length && !new URLSearchParams(location.search).has('notour')) setModal('tour'); } catch { /* private browsing: no tour */ }
  }, [ready]);
  const ws = useStore((s) => s.workspace);
  const theme = useStore((s) => s.settings?.theme);
  useEffect(() => applyTheme(theme), [theme]);
  const active = useStore((s) => s.active), maxed = useStore((s) => s.maxPane);
  const tool = useStore((s) => s.tool);
  const status = useStore((s) => s.status);
  const botTrades = useStore((x) => x.botTrades);
  const clean = useStore((x) => x.clean);
  const toasts = useStore((s) => s.toasts);
  const canUndo = useStore((s) => s.undo.length > 0);
  const canRedo = useStore((s) => s.redo.length > 0);
  const [tab, setTab] = useState<'market' | 'ai' | 'scan' | 'news' | 'alerts' | 'drawings' | 'analysis'>('market');
  // the markets column beside the charts: open by default on a wide screen, and it remembers what you chose
  const [railOpen, setRailOpen] = useState(() => { if (window.innerWidth < 1000) return false; const v = localStorage.getItem('boobook-rail'); return v ? v === '1' : window.innerWidth >= 1280; });
  useEffect(() => { if (window.innerWidth < 1000) return; try { localStorage.setItem('boobook-rail', railOpen ? '1' : '0'); } catch { /* private browsing */ } }, [railOpen]);
  useEffect(() => { let was = window.innerWidth; const f = () => { const w = window.innerWidth; if (w < 1000 && was >= 1000) setRailOpen(false); was = w; }; window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []); // turning a tablet upright puts the column away
  const realUp = useRealUp();
  const [analysisView, setAnalysisView] = useState<'history' | 'happened' | 'desk' | 'outlook' | 'measure' | 'score'>('history');
  const [dockH, setDockH] = useState(() => clampDock(Number(localStorage.getItem('boobook-trades-dock-h')) || DOCK_H));
  useEffect(() => { try { localStorage.setItem('boobook-trades-dock-h', String(dockH)); } catch { /* private browsing */ } }, [dockH]);
  const dragDock = (e: React.PointerEvent) => {
    e.preventDefault(); const y0 = e.clientY, h0 = dockH;
    const move = (ev: PointerEvent) => setDockH(clampDock(h0 + (y0 - ev.clientY)));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  // The open-trades panel under the charts on the Charts page. Remembered; starts open on a big screen.
  /** on a phone the trades panel is a sheet over the chart, opened from the bottom bar and never left open by itself */
  const [tradesSheet, setTradesSheet] = useState(false);
  const [tradesDock, setTradesDock] = useState(() => { const v = localStorage.getItem('boobook-trades-dock'); return v ? v === '1' : window.innerWidth > 1100; });
  useEffect(() => { try { localStorage.setItem('boobook-trades-dock', tradesDock ? '1' : '0'); } catch { /* private browsing */ } }, [tradesDock]);
  const [sideOpen, setSideOpen] = useState(() => localStorage.getItem('cv.sideOpen') !== '0' && window.innerWidth > 1100);
  const [slot, setSlot] = useState<HTMLElement | null>(null); // where the open workspace puts its own buttons, so it needs no row for them
  const [sideW, setSideW] = useState(() => Math.max(320, Math.min(760, Number(localStorage.getItem('cv.sideW')) || 400)));
  useEffect(() => { localStorage.setItem('cv.sideOpen', sideOpen ? '1' : '0'); localStorage.setItem('cv.sideW', String(sideW)); }, [sideOpen, sideW]);
  const dragSide = (e: React.PointerEvent) => {
    e.preventDefault();
    const move = (ev: PointerEvent) => setSideW(Math.max(320, Math.min(760, window.innerWidth - ev.clientX)));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const phone = usePhone();
  const [page, setPage] = useState<'dash' | 'analytics' | 'company' | 'screener' | 'learn' | 'markets' | 'more' | null>(() => (onPhone() ? 'markets' : null)), dash = page === 'dash', setDash = (on: boolean) => setPage(on ? 'dash' : null); // the full-screen pages over the charts
  useEffect(() => { document.querySelector('.wsbar [role=tab].on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [page, ws?.desk]); // a narrow screen shows only some of the pages along the top
  const [lessonAt, setLesson] = useState(''); // a lesson another screen asked for
  const [anAt, setAnAt] = useState<{ view?: 'open'; n: number }>({ n: 0 }); // the part of Analytics a message asked for
  const closePage = useCallback(() => setPage(null), []);
  const [aiView, setAiView] = useState<'chat' | 'watch'>('chat');
  // a phone opens on its markets page, and only shows a workspace when you pick one there, so your computer's screen is left as it was
  const [deskOpen, setDeskOpen] = useState(false);
  useEffect(() => { // on a phone the timeframes run off the side: bring the chosen one into view
    const strip = phone ? document.querySelector<HTMLElement>('.tb-strip') : null, on = strip?.querySelector('.seg button.on'); if (!strip || !on) return;
    const s = strip.getBoundingClientRect(), b = on.getBoundingClientRect(); if (b.left < s.left || b.right > s.right) strip.scrollLeft += b.left + b.width / 2 - (s.left + s.width / 2);
  }, [ready, phone, page, ws?.panels[Math.min(active, ws.layout - 1)]?.tf]);
  useEffect(() => { if (!phone) { setPage((p) => (p === 'markets' || p === 'more' ? null : p)); setTradesSheet(false); } }, [phone]);
  const desk = phone && !deskOpen ? null : ws?.desk ? (ws.desks || []).find((d) => d.id === ws.desk) || null : null; // ws is not there until the app has loaded
  useEffect(() => { // a buy or sell started from a market's name: bring the charts to the front so the plan can be seen
    const show = () => { setPage(null); setModal(null); if (onPhone()) { setDeskOpen(false); setSideOpen(false); setTradesSheet(false); return; } const w = getState().workspace, on = (w.desks || []).find((d) => d.id === w.desk); if (on && !on.addons.some((a) => a.type === 'charts')) showDesk(null); };
    const company = () => setPage('company'); window.addEventListener('boobook-company', company); const finder = () => setPage('screener'); window.addEventListener('boobook-screener', finder); const lesson = (e: Event) => { setLesson(String((e as CustomEvent).detail || '')); setPage('learn'); }; window.addEventListener('boobook-learn', lesson);
    const before = () => { setModal(null); setSideOpen(false); setTradesSheet(false); setAnAt((x) => ({ view: 'open', n: x.n + 1 })); setPage('analytics'); }; window.addEventListener('boobook-beforeopen', before);
    window.addEventListener('boobook-charts', show); return () => { window.removeEventListener('boobook-beforeopen', before); window.removeEventListener('boobook-charts', show); window.removeEventListener('boobook-company', company); window.removeEventListener('boobook-screener', finder); window.removeEventListener('boobook-learn', lesson); };
  }, []);
  const [modal, setModal] = useState<'settings' | 'tools' | 'indicators' | 'playbook' | 'plan' | 'backtest' | 'journal' | 'record' | 'insights' | 'myjournal' | 'library' | 'holdings' | 'compare' | 'setup' | 'growth' | 'size' | 'keys' | 'tour' | null>(null);

  const modalRef = useRef(modal);
  modalRef.current = modal;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (getState().dialog || getState().menu || getState().orderFor) return; // the pop-up handles its own keys
      if (e.key === 'Escape' && modalRef.current) { setModal(null); return; }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') set({ tool: 'cursor', selected: null });
      if (e.key === 'Enter' && getState().drafted > 1) window.dispatchEvent(new CustomEvent('boobook-draft', { detail: 'finish' }));
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !modalRef.current) {
        const k = e.key.toLowerCase();
        const t = TOOLS.find((x) => x.key === k);
        if (t) set({ tool: t.id as DrawingType | 'cursor' });
        else if (k >= '1' && k <= '7') setTf(KEY_TFS[Number(k) - 1]);
        else if (k === '/') { e.preventDefault(); document.getElementById('symbol-search')?.focus(); }
        else if (e.key === '?') setModal('keys');
        else if (k === 'd') setModal('tools');
        else if (k === 'e') set({ tool: 'erase', selected: null });
      }
      if (e.key === 'Delete' || e.key === 'Backspace') { const id = getState().selected; if (id) removeDrawing(id); }
      if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  useEffect(() => { if (ready && active >= ws.layout) set({ active: ws.layout - 1 }); }, [ready, active, ws?.layout]);

  if (!ready) return <div className="loading"><span className="brand"><i />Boobook</span> loading…</div>;
  const panel = ws.panels[Math.min(active, ws.layout - 1)];

  const goPhone = (t: PhoneTab) => { setModal(null); setTradesSheet(t === 'trades'); setSideOpen(t === 'ai'); if (t === 'ai') setTab('ai'); setPage(t === 'markets' || t === 'more' ? t : null); setDeskOpen(false); };
  const phoneTab: PhoneTab = sideOpen ? (tab === 'ai' ? 'ai' : 'more') : tradesSheet ? 'trades' : page === 'markets' ? 'markets' : page || desk ? 'more' : 'charts';
  const chartUp = !page && !desk && !sideOpen && !tradesSheet; // the phone shows its chart tools only with a chart in view
  const side = (t: typeof tab) => () => { setPage(null); setTab(t); setSideOpen(true); }, open = (m: NonNullable<typeof modal>) => () => setModal(m);
  const magnetOn = ws.magnet !== false;
  const magnetButton = (where: string) => (<button className={`${where}${magnetOn ? ' on' : ''}`} aria-pressed={magnetOn} title="Magnet: the ends of your lines jump to a nearby candle's high, low, open or close, or to a support or resistance line" onClick={() => { setWorkspace((w) => { w.magnet = !magnetOn; }); toast(magnetOn ? 'Magnet off: lines go exactly where you put them' : 'Magnet on: lines snap to the candles'); }}><span className="glyph"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M5 3v9a7 7 0 0 0 14 0V3h-4.500v9a2.500 2.500 0 0 1-5 0V3zM5 7.500h4.500M14.500 7.500H19" /></svg></span>Magnet</button>);
  // support and resistance on every chart, one tap on the phone
  const levelsOn = !clean && ws.indicators.some((i) => i.plugin === 'support-resistance' && i.visible);
  const flipLevels = () => { const show = !levelsOn; if (show && clean) set({ clean: false }); setWorkspace((w) => { const l = w.indicators.filter((i) => i.plugin === 'support-resistance'); if (l.length) for (const i of l) i.visible = show; else if (show) w.indicators.push({ id: 'support-resistance', plugin: 'support-resistance', params: {}, visible: true }); }); };
  const more: MoreGroup[] = [
    { name: 'Your screens', items: [
      { label: 'Dashboard', about: 'Account, markets, trades and news together', fn: () => setPage('dash') },
      { label: 'Analytics', about: 'What is moving, ranges, levels and your results', fn: () => setPage('analytics') },
      { label: 'Company', about: 'What a share earns, how healthy it is and what it costs', fn: () => setPage('company') },
      ...(ws.desks || []).map((d) => ({ label: d.name, about: 'Your own workspace', fn: () => { setPage(null); setDeskOpen(true); showDesk(d.id); } })),
    ] },
    { name: 'On the charts', items: [
      { label: 'Indicators', about: 'Add, hide or change them', fn: open('indicators') },
      { label: levelsOn ? 'Levels: on' : 'Levels: off', about: 'Support and resistance on every chart', fn: flipLevels },
      { label: 'My drawings', about: 'Hide, lock, name or delete them', fn: side('drawings') },
    ] },
    { name: 'Watch', items: [
      { label: 'AI watcher', about: 'Looks for set-ups by itself', fn: () => { setAiView('watch'); side('ai')(); } },
      { label: 'Alerts', about: 'Prices and lines you are waiting on', fn: side('alerts') },
      { label: 'News', about: 'Headlines and the calendar', fn: side('news') },
      { label: 'Scan', about: 'Your list, checked quickly', fn: side('scan') },
      { label: 'Analysis', about: 'What history says, depth, outlook and measuring', fn: side('analysis') },
      { label: 'Screener', about: 'Find markets by your own rules', fn: () => setPage('screener') },
      { label: 'Read-outs', about: 'Currency strength and seasons', fn: open('insights') },
      { label: 'Compare', about: 'Several markets on one chart', fn: open('compare') },
    ] },
    { name: 'My trading', items: [
      { label: 'Position size', about: 'How much to trade for your risk', fn: open('size') },
      { label: 'Trading plan', about: 'Your own rules and limits', fn: open('plan') },
      { label: 'Trade journal', about: 'Write up trades and ideas', fn: open('myjournal') },
      ...(IS_DEMO ? [] : [{ label: 'Holdings', about: 'Shares you own', fn: open('holdings') }, { label: 'Account growth', about: 'Your balance over time', fn: open('growth') }]),
      { label: 'Back-test', about: 'Try a rule on past prices', fn: open('backtest') },
      { label: 'AI track record', about: 'How its calls turned out', fn: open('record') },
      { label: 'Playbook', about: 'Strategies the AI knows', fn: open('playbook') },
    ] },
    { name: 'Boobook', items: [
      { label: 'Learn', about: 'New to trading? Start here', fn: () => setPage('learn') },
      { label: 'Settings', about: 'Trading, alerts, look and AI', fn: open('settings') },
      { label: 'Add-on library', about: 'Ready-made screens and themes', fn: open('library') },
      ...(IS_DEMO ? [] : [{ label: 'Set-up check', about: 'Test everything, and back up', fn: open('setup') }]),
      { label: 'Quick tour', about: 'Where things are', fn: open('tour') },
    ] },
  ];
  const commands: Command[] | undefined = phone ? undefined : more.flatMap((g) => g.items);

  const toggle = (on: boolean, label: string, title: string, fn: () => void) => (<button role="menuitemcheckbox" aria-checked={on} title={title} onClick={fn}><span className="tick">{on ? '✓' : ''}</span>{label}</button>);
  const chartTools = <>
        <TfButtons tf={panel.tf} />
        <Menu bare label={<span className="tf-plus">＋</span>} title="Add your own timeframe, such as 45m or 3h, and choose which buttons show">{(close) => <TfMenu close={close} />}</Menu>
        {ws.layout > 1 && <button className="only-phone" title="A phone shows one chart at a time. Tap to move to the next one." onClick={() => set({ active: (active + 1) % ws.layout, maxPane: null })}>Chart {active + 1}/{ws.layout} ▸</button>}
        <span className="not-phone"><Menu bare label={<><GridPic n={ws.layout} /><span>{ws.layout}</span></>} title="How many charts to show">{(close) => <div className="grid-pick">{LAYOUTS.map((n) => <button key={n} role="menuitemradio" aria-checked={ws.layout === n} className={ws.layout === n ? 'on' : ''} aria-label={`${n} chart${n > 1 ? 's' : ''}`} onClick={() => { setLayout(n); close(); }}><GridPic n={n} /><span>{n}</span></button>)}</div>}</Menu></span>
        <i className="tb-sep not-phone" aria-hidden="true" />
        <button onClick={() => setModal('indicators')} title="Add, remove or change indicators">Indicators</button>
        <Menu label={<><StylePic s={styleNow(ws)} /><span className="ct-name">{STYLES.find((x) => x.id === styleNow(ws))?.name}</span></>} title="Chart type: candles, bars, lines, Renko and more">{(close) => <ChartTypes close={close} />}</Menu>
        <button className={clean ? 'on' : ''} title="Hide everything on the charts except the candles and your own drawings. Press again to bring it all back. Nothing is deleted." onClick={() => set({ clean: !clean })}>{clean ? 'Clean: on' : 'Clean'}</button>
        <Menu label="View" title="What shows on the charts">{(close) => (<>
          {toggle(!!ws.logScale, 'Log price scale', 'Equal distances up the chart are equal per cent moves. Useful on monthly charts and anything that has risen a long way.', () => setWorkspace((w) => { w.logScale = !w.logScale; }))}
          {toggle(ws.linkSymbol, 'All charts show the same market', 'When on, changing the market changes every chart', () => setWorkspace((w) => { w.linkSymbol = !w.linkSymbol; if (w.linkSymbol) for (const p of w.panels) p.symbol = w.panels[active].symbol; }))}
          {toggle(ws.linkCrosshair, 'Crosshair moves on all charts', 'The crosshair moves on all charts together', () => setWorkspace((w) => { w.linkCrosshair = !w.linkCrosshair; }))}
          {toggle(!!ws.favStrip, 'Favourites across the top', 'Your favourite markets and their prices in a strip above the charts. The Markets button shows the same list at the side', () => setWorkspace((w) => { w.favStrip = !w.favStrip; }))}
          {toggle(ws.hoverBox !== false, 'Price box at the mouse', 'A small box beside the mouse with the candle under it: time, open, high, low, close and change', () => setWorkspace((w) => { w.hoverBox = w.hoverBox === false; }))}
          {toggle(ws.story !== false, 'The story of each chart', 'One line under each chart: which way it is going and since when, what is next to it, and what would change that', () => setWorkspace((w) => { w.story = w.story === false; }))}
          {toggle(ws.newsMarks !== false, 'Big news along the bottom', 'A small flag under the candles for each big economic announcement. Point at one to read it', () => setWorkspace((w) => { w.newsMarks = w.newsMarks === false; }))}
          {toggle(ws.showAiLayer, 'Show AI drawings', 'Show or hide everything the AI drew', () => setWorkspace((w) => { w.showAiLayer = !w.showAiLayer; }))}
          {!IS_DEMO && toggle(ws.showBotTrades, 'Show bot trades', "Show or hide the bot's open trades, waiting orders and recent fills (view only)", () => setWorkspace((w) => { w.showBotTrades = !w.showBotTrades; }))}
          <hr />
          <button role="menuitem" title="Remove every AI drawing on this market (ones you kept stay)" onClick={async () => { close(); if (await askConfirm(`Delete every AI drawing on ${panel.symbol}?`, 'Ones you chose to keep will stay.', 'Delete them', true)) clearAiDrawings(panel.symbol); }}><span className="tick" />Delete AI drawings…</button>
        </>)}</Menu>
  </>;
  const pageTabs = <>
        <button role="tab" aria-selected={!page && !desk} className={!page && !desk ? 'on' : ''} onClick={() => { if (phone) { goPhone('charts'); return; } setDash(false); showDesk(null); }}>{ICONS.analysis}Charts</button>
        <button role="tab" aria-selected={dash} className={dash ? 'on' : ''} title="Your account, every favourite market, open trades and coming news on one screen" onClick={() => setDash(true)}>{ICONS.dash}Dashboard</button>
        <button role="tab" aria-selected={page === 'analytics'} className={page === 'analytics' ? 'on' : ''} title="What is moving, how far a market has gone today, the nearest levels, what you could lose, and how your trades are going" onClick={() => setPage('analytics')}>{ICONS.analytics}Analytics</button>
        <button role="tab" aria-selected={page === 'company'} className={page === 'company' ? 'on' : ''} title="Understand a share: what it earns, how healthy it is, what it costs against its past and similar companies, and its own reports" onClick={() => setPage('company')}>{ICONS.company}Company</button>
        <button role="tab" aria-selected={page === 'screener'} className={page === 'screener' ? 'on' : ''} title="Find markets and shares by price, gains, trend, size and more" onClick={() => setPage('screener')}>{ICONS.find}Screener</button>
        {(!ws.hideLearn || page === 'learn') && <button role="tab" aria-selected={page === 'learn'} className={page === 'learn' ? 'on' : ''} title="New to trading? Thirty short lessons on real charts. Nothing in them can place a trade" onClick={() => setPage('learn')}>{ICONS.learn}Learn</button>}
        {(ws.desks || []).map((d) => (<button key={d.id} role="tab" aria-selected={!page && desk?.id === d.id} className={!page && desk?.id === d.id ? 'on' : ''} onClick={() => { setDash(false); setDeskOpen(true); showDesk(d.id); }}>{d.name}</button>))}
        <Menu label={phone ? '+ New workspace' : <>＋<span className="ws-word">{' Workspace'}</span></>} title="Build your own screen from widgets">{(close) => (<>
          {TEMPLATES.filter((t) => !t.market).map((t) => (<button key={t.id} role="menuitem" onClick={() => { close(); setDash(false); setDeskOpen(true); void newDesk(t.id); }}><span className="tick" /><span><b>{t.name}</b><br />{t.about}</span></button>))}
          <div className="menu-head">Ready-made for a market</div>
          {TEMPLATES.filter((t) => t.market).map((t) => (<button key={t.id} role="menuitem" onClick={() => { close(); setDash(false); setDeskOpen(true); void newDesk(t.id); }}><span className="tick" /><span><b>{t.name}</b><br />{t.about}</span></button>))}
        </>)}</Menu>
  </>;
  const chartBar = !phone && <div className="chartbar">{(!desk || desk.addons.some((a) => a.type === 'charts')) && <>{chartTools}<ReplayBar /></>}{!railOpen && <Ticker where="tabs" />}<span className="spacer" />{desk && <span className="ws-tools" ref={setSlot} />}</div>;
  return (
    <div className={`app${phone ? '' : ` term${ws.layout === 1 || maxed !== null ? ' one-chart' : ''}`}${sideOpen ? '' : ' side-closed'}${chartUp ? '' : ' ph-nochart'}${page === 'dash' || page === 'analytics' || page === 'company' || page === 'screener' || page === 'learn' || desk ? ' ph-tabs' : ''}`}>
      <DemoUi />
      <div className="topbar">
        <div className="tb-main">
          <span className="brand" title="Boobook"><i />Boobook</span>
          <SymbolSearch home={phone && !chartUp} onPick={phone ? () => goPhone('charts') : undefined} commands={commands} ask={phone ? undefined : (t) => { setAiView('chat'); side('ai')(); set({ askAi: t }); }} />
          {phone && page === 'markets' && botTrades?.balance !== undefined && <span className="ph-balance mono" title={botTrades.accountKind === 'live' ? 'Balance' : 'Practice balance'}>{botTrades.balance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {botTrades.currency || ''}</span>}
          <button className={`not-phone${railOpen ? ' on' : ''}`} title={railOpen ? 'Hide the markets column' : 'Show your favourites and every market beside the charts'} onClick={() => setRailOpen(!railOpen)}>★ Markets</button>
          <NoticeBell where="only-phone" />
        </div>
        {!phone && <div className="wsbar" role="tablist" aria-label="Pages">{pageTabs}</div>}{!phone && <TabsMore />}
        <div className="tb-strip">
        {phone && chartTools}
        <i className="tb-sep not-phone" aria-hidden="true" />
        <Menu label="Tools" title="Screener, holdings, journal, back-test, replay and help">{(close) => (<>
          <div className="menu-groups">
            <div className="menu-group" role="group" aria-label="Find">
              <b>Find</b>
              <button role="menuitem" title="Find which markets match rules you pick: new highs, strong trends, oversold, coiling and more" onClick={() => { close(); setPage('screener'); }}><span className="tick" />Screener: find set-ups</button>
              <button role="menuitem" title="Currency strength, how this market behaves through the year, and more" onClick={() => { close(); setModal('insights'); }}><span className="tick" />Market read-outs</button>
              <button role="menuitem" title="Several markets on one chart as per cent change, or one divided by another" onClick={() => { close(); setModal('compare'); }}><span className="tick" />Compare markets</button>
              <button role="menuitem" title="Test a trading rule on past candles of the selected chart, and compare it with random entries" onClick={() => { close(); setModal('backtest'); }}><span className="tick" />Back-test a strategy</button>
            </div>
            <div className="menu-group" role="group" aria-label="My money">
              <b>My money</b>
              <button role="menuitem" title="How many to buy or sell so a stop-out loses only what you chose to risk" onClick={() => { close(); setModal('size'); }}><span className="tick" />Position size</button>
              {!IS_DEMO && <button role="menuitem" title="The shares you own and what you paid: value, gain or loss and trend. Bring them in from your broker's file or type them in" onClick={() => { close(); setModal('holdings'); }}><span className="tick" />Holdings</button>}
              {!IS_DEMO && <button role="menuitem" title="Your account balance over time, the worst dip, month by month, and your own journal's results" onClick={() => { close(); setModal('growth'); }}><span className="tick" />Account growth</button>}
              <button role="menuitem" title="Your own rules: markets, hours, risk and daily limits. Every order from the chart is checked against them" onClick={() => { close(); setModal('plan'); }}><span className="tick" />Trading plan</button>
            </div>
            <div className="menu-group" role="group" aria-label="Review">
              <b>Review</b>
              <button role="menuitem" title="Write up a trade or an idea with a picture of the chart, and see which of your set-ups work" onClick={() => { close(); setModal('myjournal'); }}><span className="tick" />My trade journal</button>
              {!IS_DEMO && <button role="menuitem" title="Every bot trade, with the chart conditions when it opened and where the bot wins and loses (view only)" onClick={() => { close(); setModal('journal'); }}><span className="tick" />Bot trade journal</button>}
              <button role="menuitem" title="How the AI's calls have really turned out against random levels, live and in blind tests, with a page you can share" onClick={() => { close(); setModal('record'); }}><span className="tick" />AI track record</button>
              <button role="menuitem" title="The AI's strategy library, your own strategies, and what the AI remembers about you" onClick={() => { close(); setModal('playbook'); }}><span className="tick" />Playbook</button>
            </div>
            <div className="menu-group" role="group" aria-label="Set-up and help">
              <b>Set-up and help</b>
              <button role="menuitem" title="Ready-made workspaces, indicator sets, themes, share lists and more. Install with one click, or share your own" onClick={() => { close(); setModal('library'); }}><span className="tick" />Add-on library</button>
              {!IS_DEMO && <button role="menuitem" title="Test every part of your set-up and see in plain words what is not working. Also: back up or move everything in one file" onClick={() => { close(); setModal('setup'); }}><span className="tick" />Set-up check and backup</button>}
              <button role="menuitem" title="Every keyboard shortcut on one sheet (or press ?)" onClick={() => { close(); setModal('keys'); }}><span className="tick" />Keyboard shortcuts</button>
              <button role="menuitem" title="Short lessons for people new to trading, and a simple chart" onClick={() => { close(); setPage('learn'); }}><span className="tick" />Learn to trade</button>
              <button role="menuitem" title="A two-minute look at where things are" onClick={() => { close(); setModal('tour'); }}><span className="tick" />Quick tour</button>
            </div>
          </div>
          <hr />
          <ReplayStart close={close} />
        </>)}</Menu>
        {phone && <ReplayBar />}
        <span className="spacer" />
        {botTrades?.balance !== undefined && <span className="balance" title={IS_DEMO ? "A practice balance, so you can try the order ticket at real prices. No order is ever sent." : "The bot account's balance (closed trades only; open trades are not counted until they close). View only."}>{botTrades.accountKind === 'pretend' ? 'Practice balance' : botTrades.accountKind === 'live' ? 'Balance (LIVE)' : 'Balance (demo)'} <b className="mono">{botTrades.balance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></span>}
        <span className={`feed ${realHere(panel.symbol) ? (realUp ? 'live' : 'ctrader') : status.mode} ${realHere(panel.symbol) && !realUp ? 'down' : status.state}`} title={realHere(panel.symbol) ? 'Real live prices from Bitstamp' : status.late ? 'These prices are 15 to 20 minutes late. Your broker sends live ones only with a paid subscription.' : status.detail}><i />{realHere(panel.symbol) ? (realUp ? 'REAL PRICES' : 'PRICES STOPPED') : status.mode === 'mock' ? 'FAKE PRICES' : status.state === 'live' ? (status.late ? '20 MIN LATE' : 'Live') : `${FEED_NAME[status.mode] || status.name || 'cTrader'}: ${status.state}`}</span>
        <i className="tb-sep not-phone" aria-hidden="true" />
        <NoticeBell where="not-phone" />
        <button onClick={() => setModal('settings')} title="Settings" aria-label="Settings"><span className="tb-wide">Settings</span><span className="tb-narrow" aria-hidden="true">⚙</span></button>
        {!desk && <button className={`not-phone${sideOpen ? ' on' : ''}`} title={sideOpen ? 'Hide the side panel to give the charts more room' : 'Show the side panel: AI, scan, news, alerts and analysis'} aria-label={sideOpen ? 'Hide the side panel' : 'Show the side panel'} onClick={() => setSideOpen(!sideOpen)}><span className="tb-wide">{sideOpen ? 'Panel ▸' : '◂ Panel'}</span><span className="tb-narrow" aria-hidden="true">Panel</span></button>}
        </div>
      </div>
      {phone && <div className="wsbar" role="tablist" aria-label="Workspaces">{pageTabs}</div>}
      <Ticker where={railOpen ? 'phone' : 'narrow'} />
      <FeedBanner />
      {!phone && !page && (!desk || desk.addons.some((a) => a.type === 'charts')) && <QuoteBar symbol={panel.symbol} />}
      {desk && !page && chartBar}
      <div className="main">
        {railOpen && <div className="not-phone rail-wrap"><MarketsRail onClose={() => setRailOpen(false)} />{!phone && <div className="only-wide termcol"><NewsTables symbol={panel.symbol} /></div>}</div>}
        {(!desk || desk.addons.some((a) => a.type === 'charts')) && <div className="toolbar-v" title="Drawing tools">
          <button className={`only-phone${levelsOn ? ' on' : ''}`} aria-pressed={levelsOn} title="Show or hide support and resistance on every chart" onClick={flipLevels}><span className="glyph">≡</span>Levels</button>
          <button className="only-phone" title="Add, remove or change indicators" onClick={() => setModal('indicators')}><span className="glyph">ƒ</span>Indicators</button>
          {magnetButton('only-phone')}
          <span className="sep only-phone" />
          <button className={tool === 'cursor' ? 'on' : ''} title="Select and move drawings (key V)" onClick={() => set({ tool: 'cursor' })}>{ICONS.pointer}Select</button>
          {pinsOf(ws).map((id) => { const t = TOOLS.find((x) => x.id === id), m = TOOL[id]; return <button key={id} className={`${tool === id ? 'on' : ''}${id === 'long' ? ' t-buy' : id === 'short' ? ' t-sell' : ''}`} aria-label={t?.label ?? m.name} title={t ? `${t.tip} (key ${t.key.toUpperCase()})` : `${m.name}: ${m.tip}`} onClick={() => set({ tool: id })}>{ICONS[`t-${id}`] ?? <ToolPic id={id} />}{t?.label ?? m.name}</button>; })}
          <button className={tool !== 'cursor' && !pinsOf(ws).includes(tool as DrawingType) ? 'on' : ''} title="Every drawing tool, the eraser, and which ones sit on this bar (key D)" onClick={() => setModal('tools')}>{ICONS.more}All tools</button>
          <span className="sep" />
          {magnetButton('not-phone')}
          <button disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)">{ICONS.undo}Undo</button>
          <button disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Y)">{ICONS.redo}Redo</button>
        </div>}
        {phone && page === 'markets' && <PhoneMarkets onChart={() => goPhone('charts')} />}
        {phone && page === 'more' && <PhoneMore groups={more} />}
        {dash && <Dashboard onClose={() => setDash(false)} />}
        {page === 'analytics' && <AnalyticsPage key={anAt.n} start={anAt.view} onClose={closePage} />}
        {page === 'company' && <CompanyPage onClose={closePage} />}
        {page === 'screener' && <ScreenerPage onClose={closePage} onChart={() => (phone ? goPhone('charts') : (setPage(null), showDesk(null)))} />}
        {page === 'learn' && <LearnPage start={lessonAt} onStarted={() => setLesson('')} onClose={closePage} onCharts={() => (phone ? goPhone('charts') : (setPage(null), showDesk(null)))} onPlan={() => setModal('plan')} />}
        {desk ? <DeskView key={desk.id} desk={desk} slot={slot} charts={<div className="center"><SelectedBar /><ChartGrid /></div>} /> : (
        <div className="center-col">
          {!page && chartBar}
          <div className="center">
            <SelectedBar />
            <ChartGrid />
          </div>
          {(phone ? tradesSheet : tradesDock) && <div className={`trades-dock${tradesSheet ? ' sheet' : ''}`} style={{ height: dockH, '--dock': `${dockH}px` } as React.CSSProperties} onClick={(e) => { if (tradesSheet && (e.target as HTMLElement).closest('tr.pick') && !(e.target as HTMLElement).closest('button')) setTradesSheet(false); }}><div className="dock-grip" role="separator" aria-orientation="horizontal" title="Drag up or down to make the trades panel taller or shorter. Double-click to put it back." onPointerDown={dragDock} onDoubleClick={() => setDockH(DOCK_H)} /><OrdersPanel onHide={() => (tradesSheet ? setTradesSheet(false) : setTradesDock(false))} /></div>}
        </div>)}
        {sideOpen && !desk && (
          <div className="side" style={{ width: sideW }}>
            <div className="side-grip" title="Drag to make the panel wider or narrower" onPointerDown={dragSide} />
            <button className="side-close" onClick={() => setSideOpen(false)}>✕ Close panel</button>
            <button className="side-hide not-phone" title="Hide this panel (bring it back with Panel at the top right)" aria-label="Hide the side panel" onClick={() => setSideOpen(false)}>▸</button>
            <div className="tabs" role="tablist">
              {([...(phone ? [] : [['market', 'Market']] as const), ['ai', 'AI'], ['scan', 'Scan'], ['news', 'News'], ['alerts', 'Alerts'], ['drawings', 'Drawings'], ['analysis', 'Analysis']] as ['market' | 'ai' | 'scan' | 'news' | 'alerts' | 'drawings' | 'analysis', string][]).map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={`${tab === id ? 'on' : ''}`} onClick={() => setTab(id)}>{phone && ICONS[id]}{label}</button>
              ))}
            </div>
            {tab === 'ai' && (
              <div className="subtabs">
                <button className={aiView === 'chat' ? 'on' : ''} onClick={() => setAiView('chat')}>Chat</button>
                <button className={aiView === 'watch' ? 'on' : ''} title="The AI looks over your favourites by itself, sets its own alerts and lists the set-ups it finds" onClick={() => setAiView('watch')}>Watcher</button>
              </div>
            )}
            {tab === 'analysis' && (
              <div className="subtabs">
                <button className={analysisView === 'history' ? 'on' : ''} title="What price did after past moments like this one, with the counts" onClick={() => setAnalysisView('history')}>History</button>
                <button className={analysisView === 'happened' ? 'on' : ''} title="Pick a gap, a big day or a news release and see where price went after it, every past time" onClick={() => setAnalysisView('happened')}>After</button>
                <button className={analysisView === 'desk' ? 'on' : ''} title="Depth of market, key levels and a position size helper" onClick={() => setAnalysisView('desk')}>Depth</button>
                <button className={analysisView === 'outlook' ? 'on' : ''} title="What price did next after similar moments, and when this market moves" onClick={() => setAnalysisView('outlook')}>Outlook</button>
                <button className={analysisView === 'measure' ? 'on' : ''} title="Everything the measuring engine found on this chart" onClick={() => setAnalysisView('measure')}>Measure</button>
                <button className={analysisView === 'score' ? 'on' : ''} title="How the AI's past calls turned out" onClick={() => setAnalysisView('score')}>AI scores</button>
              </div>
            )}
            <div className="tabbody">
              {tab === 'market' && <MarketColumn symbol={panel.symbol} />}
              {tab === 'ai' && (aiView === 'chat' ? <AgentPanel /> : <WatcherPanel />)}
              {tab === 'scan' && <ScanPanel />}
              {tab === 'news' && <NewsPanel />}
              {tab === 'alerts' && <AlertsPanel />}
              {tab === 'drawings' && <DrawListPanel onPick={phone ? () => setSideOpen(false) : undefined} />}
              {tab === 'analysis' && (analysisView === 'history' ? <HistoryPanel /> : analysisView === 'happened' ? <HappenedPanel /> : analysisView === 'desk' ? <DeskPanel /> : analysisView === 'outlook' ? <OutlookPanel /> : analysisView === 'measure' ? <MeasurePanel /> : <ScorecardPanel />)}
            </div>
          </div>
        )}
      </div>
      <Suspense fallback={<div className="modal-back"><div className="modal"><div className="note">Opening…</div></div></div>}>
      {modal === 'settings' && <SettingsModal onClose={() => setModal(null)} onFeed={async (mode, confirm) => { const r = await send<{ ok?: boolean; error?: string }>('POST', '/api/feed', { mode, confirm }); if (!r.ok) toast(r.error || 'Could not switch feed'); }} />}
      {modal === 'tools' && <DrawToolsModal onClose={() => setModal(null)} />}
      {modal === 'indicators' && <IndicatorsModal onClose={() => setModal(null)} />}
      {modal === 'playbook' && <PlaybookModal onClose={() => setModal(null)} />}
      {modal === 'plan' && <PlanModal onClose={() => setModal(null)} />}
      {modal === 'backtest' && <BacktestModal onClose={() => setModal(null)} />}
      {modal === 'myjournal' && <MyJournalModal onClose={() => setModal(null)} />}
      {modal === 'holdings' && <HoldingsModal onClose={() => setModal(null)} />}
      {modal === 'growth' && <GrowthModal onClose={() => setModal(null)} />}
      {modal === 'size' && <SizeModal onClose={() => setModal(null)} />}
      {modal === 'keys' && <ShortcutsModal tools={TOOLS} onClose={() => setModal(null)} />}
      {modal === 'tour' && <TourModal onClose={() => { try { localStorage.setItem('boobook-tour', 'seen'); } catch { /* private browsing */ } setModal(null); }} />}
      {modal === 'compare' && <CompareModal onClose={() => setModal(null)} />}
      {modal === 'setup' && <SetupModal onClose={() => setModal(null)} />}
      {modal === 'insights' && <InsightsModal onClose={() => setModal(null)} />}
      {modal === 'library' && <LibraryModal onClose={() => setModal(null)} />}
      {modal === 'journal' && <JournalModal onClose={() => setModal(null)} />}
      {modal === 'record' && <TrackRecordModal onClose={() => setModal(null)} />}
      </Suspense>
      <StatusBar onTrades={desk ? undefined : () => (window.innerWidth <= 700 ? setTradesSheet((v) => !v) : setTradesDock((v) => !v))} tradesOpen={!desk && (window.innerWidth <= 700 ? tradesSheet : tradesDock)} />
      <PhoneNav on={phoneTab} go={goPhone} />
      <OrderDialog />
      <PlanFollower /><ContextMenu />
      <Dialog />
      <NoticePopups />
      <div className="toasts">{toasts.map((t) => <div key={t.id} className="toast">{t.text}</div>)}</div>
    </div>
  );
}

/** The charts, with dividers you can drag to make them bigger or smaller (double-click a divider to centre it). */
function ChartGrid() {
  const layout = useStore((s) => s.workspace.layout);
  const saved = useStore((s) => s.workspace.split);
  const maxPane = useStore((s) => s.maxPane);
  const [live, setLive] = useState<{ axis: 'x' | 'y'; at: number[] } | null>(null), [size, setSize] = useState({ w: 0, h: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const shown = maxPane !== null && maxPane < layout ? 1 : layout;
  useEffect(() => { if (maxPane !== null && maxPane >= layout) set({ maxPane: null }); }, [layout, maxPane]);
  useEffect(() => { const el = ref.current; if (!el) return; const seen = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight })); seen.observe(el); return () => seen.disconnect(); }, []);
  const [cols, rows] = gridFor(shown, size.w, size.h);
  const xs = live?.axis === 'x' ? live.at : dividers(cols, saved?.cols, saved?.x), ys = live?.axis === 'y' ? live.at : dividers(rows, saved?.rows, saved?.y);
  const drag = (axis: 'x' | 'y', i: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    const box = ref.current!.getBoundingClientRect(), from = axis === 'x' ? xs : ys;
    let cur = from;
    const move = (ev: PointerEvent) => { cur = moveDivider(from, i, axis === 'x' ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height); setLive({ axis, at: cur }); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setLive(null); if (cur !== from) setWorkspace((w) => { w.split = keepSplit(w.split, axis, cur); }); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const even = (axis: 'x' | 'y') => () => setWorkspace((w) => { w.split = keepSplit(w.split, axis, null); });
  return (
    <div className="grid" ref={ref} style={{ gridTemplate: `${tracks(ys)} / ${tracks(xs)}` }}>
      {Array.from({ length: layout }, (_, i) => <ChartPane key={i} index={i} />)}
      {xs.map((x, i) => <div key={`x${i}`} className="gutter gx" style={{ left: `${x * 100}%` }} title="Drag to resize. Double-click to make them even." onPointerDown={drag('x', i)} onDoubleClick={even('x')} />)}
      {ys.map((y, i) => <div key={`y${i}`} className="gutter gy" style={{ top: `${y * 100}%` }} title="Drag to resize. Double-click to make them even." onPointerDown={drag('y', i)} onDoubleClick={even('y')} />)}
    </div>
  );
}

/** The app's own yes/no and type-a-line boxes (in place of the browser's small grey ones). */
function Dialog() {
  const d = useStore((s) => s.dialog);
  const [v, setV] = useState('');
  const born = useRef(0);
  useEffect(() => { setV(d?.value ?? ''); born.current = Date.now(); }, [d]);
  useEffect(() => {
    if (!d) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); d.done(null); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [d]);
  if (!d) return null;
  const ok = () => d.done(d.kind === 'text' ? v : true);
  return (
    <div className="modal-back dialog-back" onMouseDown={(e) => { if (e.target === e.currentTarget && Date.now() - born.current > 500) d.done(null); /* the second half of a double click must not shut the box it just opened */ }}>
      <form className="modal dialog" role="dialog" aria-modal="true" aria-label={d.title} onSubmit={(e) => { e.preventDefault(); ok(); }}>
        <h2>{d.title}</h2>
        {d.text && <div className="dialog-text">{d.text}</div>}
        {d.kind === 'text' && <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} />}
        <div className="dialog-buttons">
          <button type="button" onClick={() => d.done(null)}>{d.noLabel || 'Cancel'}</button>
          <button type="submit" autoFocus={d.kind === 'confirm'} className={d.danger ? 'danger' : 'primary'}>{d.okLabel || 'OK'}</button>
        </div>
      </form>
    </div>
  );
}

/** The right-click menu. Closes on a click anywhere, Esc, scroll or resize. */
function ContextMenu() {
  const m = useStore((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => {
    if (!m) { setPos(null); return; }
    const b = ref.current?.getBoundingClientRect();
    setPos({ left: Math.max(6, Math.min(m.x, window.innerWidth - (b?.width ?? 280) - 6)), top: Math.max(6, Math.min(m.y, window.innerHeight - (b?.height ?? 300) - 6)) });
    const close = () => set({ menu: null }), born = Date.now();
    const down = (e: MouseEvent) => { if (Date.now() - born > 450 && !ref.current?.contains(e.target as Node)) close(); }; // on a phone the finger lifting after a hold must not close the menu it just opened
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key, true); window.addEventListener('resize', close); window.addEventListener('wheel', close, { passive: true });
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); window.removeEventListener('resize', close); window.removeEventListener('wheel', close); };
  }, [m]);
  if (!m) return null;
  return (
    <div ref={ref} className="menu-list ctx" role="menu" style={{ left: pos?.left ?? m.x, top: pos?.top ?? m.y, visibility: pos ? 'visible' : 'hidden' }} onContextMenu={(e) => e.preventDefault()}>
      {m.title && <div className="ctx-title">{m.title}</div>}
      {m.items.map((it, i) => it.sep ? <hr key={i} /> : (
        <button key={i} role="menuitem" disabled={it.disabled} className={it.danger ? 'danger-item' : ''} onClick={() => { set({ menu: null }); it.fn?.(); }}><span>{it.label}</span>{it.hint && <span className="ctx-hint">{it.hint}</span>}</button>
      ))}
    </div>
  );
}

/** The confirm box for a real order. It asks the server to check the order first; nothing is sent until the red or green send button is pressed. */
const PastLosses = later(() => import('./PastLosses'), 'PastLossesPart');
const TicketCheck = later(() => import('./BeforeTrade'), 'TicketCheck');
function OrderDialog() {
  const id = useStore((s) => s.orderFor);
  const d = useStore((s) => s.drawings.find((x) => x.id === s.orderFor));
  const here = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol || '');
  const kindNow = useStore((s) => s.botTrades?.accountKind);
  const riskPct = useStore((s) => s.riskPct);
  const balance = useStore((s) => s.botTrades?.balance);
  const [size, setSize] = useState('');
  const [check, setCheck] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(''); // why the last press of Send was turned down; stays until something on the ticket changes
  const myPlan = useStore((x) => x.plan);
  const [ticks, setTicks] = useState<string[]>([]);
  const ref = useRef(''), sending = useRef(false), [lost, setLost] = useState(''); // the ticket's own number, and what is known while an order's answer is missing
  const newRef = () => { ref.current = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; };
  // the ticket's own copy of the prices: started from the plan on the chart, or blank for a new order, then yours to type over
  const [f, setF] = useState<{ side: 'buy' | 'sell'; market: boolean; entry: string; stop: string; target: string } | null>(null);
  const [symbol, setTicketSymbol] = useState('');
  const m = useMoney(symbol), typed = useRef(false);
  const live = useStore((s) => s.prices[symbol]);
  useEffect(() => {
    setCheck(null); setTicks([]); setSize(''); typed.current = false; setLost(''); newRef();
    if (!id) { setF(null); setTicketSymbol(''); return; }
    const p = d ? planOf(d) : null;
    setTicketSymbol(d ? d.symbol : here);
    setF(d && p ? { side: d.type === 'long' ? 'buy' : 'sell', market: !!getState().orderNow, entry: String(p.entry), stop: String(p.stop), target: String(p.target) } : { side: 'buy', market: true, entry: '', stop: '', target: '' });
  }, [id]);
  useEffect(() => { // a price typed on the ticket moves the line on the chart too
    if (!d || !f || f.market || d.id !== id) return;
    const v = [f.entry, f.stop, f.target].map(Number), dir = f.side === 'buy' ? 1 : -1;
    if (v.every((x) => Number.isFinite(x) && x > 0) && (v[0] - v[1]) * dir > 0 && (v[2] - v[0]) * dir > 0 && v.some((x, i) => x !== d.points[i].price)) updateDrawing(d.id, { points: d.points.map((x, i) => ({ ...x, price: v[i] })) }, false);
  }, [f]);
  const at = f ? (f.market ? live : Number(f.entry)) : undefined, gap = f && at && Number(f.stop) > 0 ? Math.abs(at - Number(f.stop)) : 0;
  const room = f?.market ? 0.95 : 1; // a market order fills wherever price is when it lands, so leave a little room under the limit
  const suggest = sizeFor(balance !== undefined ? (balance * riskPct * room) / 100 : undefined, gap, m.rate, m.step);
  const fixedGap = f && !f.market ? gap : Number(gap.toPrecision(2)); // at the market the price moves all the time: do not change the size on every tick
  useEffect(() => { if (id && f && !typed.current) setSize(suggest ? String(suggest) : ''); }, [id, fixedGap, m.rate !== undefined, balance !== undefined]); // a size you typed is never overwritten
  const ready = !!f && Number(f.stop) > 0 && Number(f.target) > 0 && (f.market || Number(f.entry) > 0);
  const order = id && f && symbol ? { symbol, side: f.side, volume: Number(size), entry: f.market ? live ?? 0 : Number(f.entry), stopLoss: Number(f.stop), takeProfit: Number(f.target), market: f.market } : null;
  useEffect(() => { setRefused(''); }, [id, symbol, size, f]);
  const latest = useRef(order); latest.current = order;
  useEffect(() => { // dry run: the server checks it against the live price and your limits, and sends nothing
    if (!id || !order || !ready || lost || !(order.volume > 0)) { setCheck(null); return; }
    let on = true, t = 0; setCheck(null); // the old figures never stand beside new prices
    const ask = () => send<any>('POST', '/api/order', { order: latest.current, send: false }).then((r) => { if (on) setCheck(r); }).catch(() => { if (on) setCheck({ ok: false, error: 'The server is not answering, so this cannot be checked right now.' }); }).finally(() => { if (on) t = window.setTimeout(ask, 3000); }); // and is asked again while the ticket is open, because price moves
    t = window.setTimeout(ask, 300);
    return () => { on = false; clearTimeout(t); };
  }, [id, symbol, size, f, lost === '']);
  useEffect(() => {
    if (!id) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); set({ orderFor: null }); } };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [id]);
  const placed = (r: any) => { const st = r.sent.status; toast(`${(r.side || order?.side || '').toUpperCase()} ${r.volume ?? order?.volume} ${r.symbol || symbol}: ${st === 'filled' ? 'filled' : st === 'part-filled' ? 'only part of it was filled. Check the size in the trades panel' : 'accepted by the broker'}. It is in the trades panel under the charts.`); loadTrades(); set({ orderFor: null }); if (d && getState().drawings.some((x) => x.id === d.id)) removeDrawing(d.id); /* it is a real order now: the plan goes, so it cannot be sent twice */ };
  useEffect(() => { // the answer went missing: look on the account until it is clear what happened. Nothing can be sent again before then.
    if (!lost) return;
    let on = true, t = 0;
    const look = () => send<any>('POST', '/api/order/result', { ref: ref.current }).then((r) => {
      if (!on) return;
      if (r.ok && r.sent) placed(r);
      else if (r.unknown) { setLost(r.error); t = window.setTimeout(look, 4000); }
      else { if (!r.unseen) newRef(); setLost(''); toast(r.error || 'The order did not go through.'); }
    }).catch(() => { if (on) t = window.setTimeout(look, 4000); });
    t = window.setTimeout(look, 1500);
    return () => { on = false; clearTimeout(t); };
  }, [lost !== '']);
  if (!id || !f || !order) return null;
  const close = () => set({ orderFor: null });
  const go = async () => {
    if (sending.current) return; // two presses in the same instant are one
    sending.current = true; setBusy(true); // the kind of order goes along too: if price has moved so that it would now be another kind, the server refuses
    const r = await send<any>('POST', '/api/order', { order: { ...order, type: check.type }, send: true, confirm: 'send this order', ref: ref.current }).catch(() => ({ ok: false, unknown: true, error: 'No answer came back. Checking your account to see if the order went through…' }));
    sending.current = false; setBusy(false);
    if (r.ok && r.sent) placed(r);
    else if (r.unknown) setLost(r.error);
    else { newRef(); setRefused(r.error || 'The order was not sent.'); }
  };
  const acct = check?.accountKind ?? kindNow; // which account is shown from the start, not only once prices are typed
  const cannot = lost ? 'Checking your account…' : busy ? 'Sending…' : !(Number(f.stop) > 0) ? 'Type a stop first' : !(Number(f.target) > 0) ? 'Type a target first' : !f.market && !(Number(f.entry) > 0) ? 'Type an entry first' : !(Number(size) > 0) ? 'Type a size first' : !check ? 'Checking…' : !check.ok ? 'Cannot be sent' : '';
  const planBlocks = !!check?.ok && !!check.planCheck?.on && ((check.planCheck.enforce && check.planCheck.breaches.length > 0) || myPlan.checklist.some((c) => !ticks.includes(c)));
  const buy = order.side === 'buy', n = (x: number) => x.toLocaleString('en-AU', { maximumFractionDigits: 2 });
  const kind = check?.ok ? (check.type === 'market' ? 'Market order: fills now at the live price' : check.type === 'limit' ? 'Limit order: waits for price to come to your entry' : 'Stop order: waits for price to break through your entry') : '';
  return (
    <div className="modal-back dialog-back" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal dialog" role="dialog" aria-modal="true" aria-label="Place this trade">
        <h2>{buy ? 'BUY' : 'SELL'} {symbol} <span className="mono">{live ?? ''}</span></h2>
        <div className="order-acct">{acct === 'live' ? 'REAL MONEY ACCOUNT' : acct === 'demo' ? 'Demo account (not real money)' : acct === 'pretend' ? 'Practice account (nothing is sent anywhere)' : 'Checking the account…'}</div>
        {!d && <div className="scr-row"><button type="button" className={buy ? 'on' : ''} onClick={() => setF({ ...f, side: 'buy' })}>Buy</button><button type="button" className={!buy ? 'on' : ''} onClick={() => setF({ ...f, side: 'sell' })}>Sell</button></div>}
        <div className="scr-row"><button type="button" className={f.market ? 'on' : ''} title="Fill now at whatever the live price is" onClick={() => setF({ ...f, market: true })}>Now, at the market</button><button type="button" className={!f.market ? 'on' : ''} title="Wait until price reaches the entry you type" onClick={() => setF({ ...f, market: false, entry: f.entry || (live !== undefined ? String(live) : '') })}>At my price</button></div>
        {!f.market && <label className="setting">Entry<input type="number" inputMode="decimal" step="any" value={f.entry} onChange={(e) => setF({ ...f, entry: e.target.value })} /></label>}
        <label className="setting">Stop loss<input type="number" inputMode="decimal" step="any" placeholder={buy ? 'below the entry' : 'above the entry'} value={f.stop} onChange={(e) => setF({ ...f, stop: e.target.value })} /></label>
        <label className="setting">Take profit<input type="number" inputMode="decimal" step="any" placeholder={buy ? 'above the entry' : 'below the entry'} value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></label>
        <label className="setting">Size in units{Number(size) > 0 && m.lot && m.lot !== 1 ? ` (${sizeWords(Number(size), m.lot).replace(/ \(.*/, '')})` : ''}<input autoFocus={!matchMedia('(pointer: coarse)').matches /* on a phone the keyboard would cover the whole ticket */} type="number" inputMode="decimal" step="any" min="0" value={size} onChange={(e) => { typed.current = true; setSize(e.target.value); }} /></label>
        {suggest !== undefined && typed.current && String(suggest) !== size && <button type="button" className="linkish" onClick={() => { typed.current = false; setSize(String(suggest)); }}>Use {suggest}, which risks about {riskPct}% of the balance</button>}
        {check?.ok && <table className="bt-t order-sums"><tbody>
          {f.market && <tr><td>Entry</td><td>{f.market ? `about ${check.entry}` : check.entry}</td></tr>}
          {check?.ok && <tr><td>If the stop is hit</td><td>lose {check.riskPctOfBalance !== undefined ? <><b>{check.riskPctOfBalance.toFixed(2)}%</b> of balance, about </> : 'about '}{n(check.risk)}{check.currency ? ` ${check.currency}` : ''}</td></tr>}
          {check?.ok && <tr><td>If the target is hit</td><td>make {check.riskPctOfBalance !== undefined && check.risk > 0 ? <><b>{((check.riskPctOfBalance * check.reward) / check.risk).toFixed(2)}%</b> of balance, about </> : 'about '}{n(check.reward)}{check.currency ? ` ${check.currency}` : ''}</td></tr>}
        </tbody></table>}
        {kind && <div className="pc-state">{kind}.</div>}
        {ready && !lost && <Suspense fallback={null}><PastLosses symbol={order.symbol} side={order.side === 'buy' ? 'long' : 'short'} /><TicketCheck order={order} currency={check?.currency} /></Suspense>}
        {lost && <div className="err">{lost}</div>}
        {!lost && refused && <div className="err">Not sent: {refused}</div>}
        {!lost && check && !check.ok && check.error !== refused && <div className="err">{check.error}</div>}
        {check?.ok && check.planCheck?.on && (<>
          <b>Your trading plan</b>
          <PlanLines check={check.planCheck} />
          {check.planCheck.breaches.length > 0 && <div className="err">{check.planCheck.enforce ? 'Your plan refuses this trade. Change the trade, or change the plan under Tools, Trading plan.' : 'This trade breaks your plan. You can still send it, but you wrote those rules for a reason.'}</div>}
          {myPlan.checklist.map((c) => <label key={c} className="check"><input type="checkbox" checked={ticks.includes(c)} onChange={(e) => setTicks(e.target.checked ? [...ticks, c] : ticks.filter((x) => x !== c))} /> {c}</label>)}
        </>)}
        {!ready && <div className="note">Type a stop and a target. Boobook never sends an order without both.</div>}
        {!lost && !check && ready && Number(size) > 0 && <div className="note">Checking with the server…</div>}
        <div className="note">Money figures are in your account's own currency at the current exchange rate, and ignore spread, slippage and fees. {IS_DEMO ? 'This is a practice account: nothing is sent anywhere.' : "The stop and target go to the broker with the order."}</div>
        <div className="dialog-buttons">
          <button type="button" onClick={close}>Cancel</button>
          <button type="button" className={buy ? 'primary' : 'danger'} disabled={!!cannot || planBlocks} onClick={go} title={planBlocks ? 'Tick every line of your checklist first' : undefined}>{cannot || (planBlocks ? (check?.planCheck?.enforce && check.planCheck.breaches.length ? 'Your plan blocks this' : 'Tick the checklist first') : `Send ${buy ? 'BUY' : 'SELL'} ${order.volume} ${symbol}`)}</button>
        </div>
      </div>
    </div>
  );
}

/** A strip of your favourite markets with the live price and the change since yesterday's close. Click one to open it. */
function Ticker({ where }: { where: 'phone' | 'narrow' | 'tabs' }) {
  const shown = useStore((s) => !!s.workspace.favStrip);
  const list = useStore((s) => s.settings.watchlist);
  const prices = useStore((s) => s.prices);
  const prev = useStore((s) => s.prevClose);
  const symbols = useStore((s) => s.symbols);
  const current = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol);
  const closes = useShareCloses(list);
  if (!shown || !list.length) return null;
  return (
    <div className={`ticker ${where === 'tabs' ? 'in-tabs' : `phone-only-strip${where === 'narrow' ? ' narrow-strip' : ''}`}`} aria-label="Favourite markets, live">
      {list.slice(0, 30).map((sym) => {
        const p = prices[sym] ?? closes[sym]?.price, pc = prev[sym] ?? closes[sym]?.prev, digits = symbols.find((x) => x.name === sym)?.digits ?? 2;
        const ch = p !== undefined && pc ? ((p - pc) / pc) * 100 : null, dir = ch === null ? '' : ch >= 0 ? 'up' : 'down';
        return (
          <button key={sym} className={`tk ${dir}${sym === current ? ' on' : ''}`} title={`Open ${sym}. Right-click to buy, sell and more`} onClick={() => setSymbol(sym)} onContextMenu={(e) => marketMenu(e, sym)}>
            <b><MarketIcon name={sym} />{sym.replace(/^\$/, '')}</b>
            <span key={String(p)} className="mono tk-px">{p !== undefined ? p.toFixed(isShareSymbol(sym) ? shareDigits(p) : digits) : '…'}</span>
            {ch !== null && <span className="mono tk-ch">{ch >= 0 ? '▲' : '▼'} {Math.abs(ch).toFixed(2)}%</span>}
          </button>
        );
      })}
    </div>
  );
}

const SESSIONS: [string, string, number, number][] = [['Sydney', 'Australia/Sydney', 7, 16], ['Tokyo', 'Asia/Tokyo', 9, 18], ['London', 'Europe/London', 8, 17], ['New York', 'America/New_York', 8, 17]];
/** True while that city's usual trading day is on (its own clock, so daylight saving is handled; weekends are closed). */
export function sessionOpen(tz: string, from: number, to: number, now: Date): boolean {
  const ex = { 'Australia/Sydney': 'AU', 'Asia/Tokyo': 'JP', 'Europe/London': 'UK', 'America/New_York': 'US' }[tz]; if (ex && holidayOn(ex, now.getTime() / 1000)) return false;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const day = parts.find((x) => x.type === 'weekday')?.value, hour = Number(parts.find((x) => x.type === 'hour')?.value);
  return day !== 'Sat' && day !== 'Sun' && hour >= from && hour < to;
}

/** Changes how many charts show. The chart you were working on always stays on screen; going back to more charts puts every chart back in its place. */
let moved: { desk: string | null | undefined; order: number[] } | null = null;
function setLayout(n: Layout) {
  const { active, workspace } = getState(); let at = Math.min(active, workspace.layout - 1);
  setWorkspace((w) => {
    fitPanels({ layout: n, panels: w.panels });
    const show = (order: number[]) => { w.panels = order.map((i) => w.panels[i]).concat(w.panels.slice(order.length)); at = order.indexOf(at); };
    if (moved && moved.desk === w.desk && moved.order.length <= w.panels.length) { const was = moved.order; show(was.map((_, i) => was.indexOf(i))); }
    const all = w.panels.map((_, i) => i), order = n === 2 ? stackTwo(w.panels, at) : at >= n ? [at, ...all.slice(1, at), 0, ...all.slice(at + 1)] : null;
    if (order) show(order); moved = order && { desk: w.desk, order };
    w.layout = n;
  });
  set({ maxPane: null, active: at });
}

/** The strip along the bottom: connection, which trading sessions are open, open trades, AI runs and the clock. */
/** Height of the trades panel under the charts: its usual size, and the limits when it is dragged (the charts always keep some room). */
const DOCK_H = 220;
const clampDock = (h: number) => Math.round(Math.max(110, Math.min(h, Math.max(110, window.innerHeight - 500))));
/** The "Open trades" count on the bottom bar. On the Charts page it is a button that shows or hides the trades panel under the charts. */
function TradesItem({ onTrades, tradesOpen, children }: { onTrades?: () => void; tradesOpen?: boolean; children: React.ReactNode }) {
  return onTrades
    ? <button className={`sb-item sb-keep sb-btn ${tradesOpen ? 'on' : ''}`} title={tradesOpen ? 'Hide the open trades panel' : 'Show the open trades panel under the charts'} aria-pressed={!!tradesOpen} onClick={onTrades}>{children} <span aria-hidden>{tradesOpen ? '▾' : '▴'}</span></button>
    : <span className="sb-item sb-keep">{children}</span>;
}
function StatusBar({ onTrades, tradesOpen }: { onTrades?: () => void; tradesOpen?: boolean }) {
  const status = useStore((s) => s.status);
  const trades = useStore((s) => s.botTrades);
  const runs = useStore((s) => s.agent.runsToday);
  const maxRuns = useStore((s) => s.settings.ai.maxRunsPerDay);
  const tz = useStore((s) => s.settings.timezone);
  const alerts = useStore((s) => s.alerts.filter((a) => a.active).length);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(t); }, []);
  const pos = (trades?.positions || []).filter((p) => p.kind === 'position'), mine = pos.filter((p) => p.label === 'Boobook').length;
  const clock = new Intl.DateTimeFormat('en-AU', { timeZone: tz, weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(now);
  const live = status.mode !== 'mock' && status.state === 'live';
  const real = useStore((s) => realHere(s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol || ''));
  return (
    <div className="statusbar">
      <span className={`sb-item sb-feed ${live || real ? 'live' : status.mode === 'mock' ? 'mock' : 'bad'}`}><i />{real ? 'Real prices · Bitstamp' : status.mode === 'mock' ? 'Fake prices' : live ? `${FEED_NAME[status.mode] || status.name || 'cTrader'} live` : `${FEED_NAME[status.mode] || status.name || 'cTrader'} ${status.state}`}{trades?.accountKind && trades.accountKind !== 'pretend' ? ` · ${trades.accountKind}` : ''}</span>
      <span className="sb-item sb-sessions" title="Which of the world's main trading sessions are open right now">{SESSIONS.map(([name, z, a, b]) => (<span key={name} className={sessionOpen(z, a, b, now) ? 'open' : ''}><i />{name}</span>))}</span>
      {IS_DEMO ? <TradesItem onTrades={onTrades} tradesOpen={tradesOpen}>Open trades <b className="mono">{mine}</b></TradesItem> : <TradesItem onTrades={onTrades} tradesOpen={tradesOpen}>Open trades <b className="mono">{pos.length - mine}</b> other · <b className="mono">{mine}</b> mine</TradesItem>}
      <span className="sb-item sb-keep">Alerts <b className="mono">{alerts}</b></span>
      <span className="sb-item">AI runs <b className="mono">{runs}/{maxRuns}</b></span>
      <span className="spacer" />
      <span className="sb-item mono sb-clock">{clock}</span>
    </div>
  );
}

const ico = (d: string) => (<svg className="ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>);
/** Small line icons, drawn here so nothing is loaded from anywhere else. */
const ICONS: Record<string, React.ReactNode> = {
  drawings: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 13L10.5 4.5l2 2L4 15H2zM9 6l2 2" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>,
  't-hline': ico('M3 12h7M14 12h7M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4'),
  't-trend': ico('M7 17L17 7M5 17a2 2 0 1 0 0 4a2 2 0 1 0 0-4M19 3a2 2 0 1 0 0 4a2 2 0 1 0 0-4'),
  't-ray': ico('M6.500 17.500L20 4M20 11V4h-7M5 17a2 2 0 1 0 0 4a2 2 0 1 0 0-4'),
  't-channel': ico('M3 15L15 3M9 21L21 9'),
  't-rect': ico('M4 6h16v12H4z'),
  't-fib': ico('M4 4h16M4 9h16M4 14h16M4 20h16'),
  't-measure': ico('M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2'),
  't-text': ico('M5 6V4h14v2M12 4v16M9 20h6'),
  't-long': ico('M12 20V5M6 11l6-6 6 6'),
  't-short': ico('M12 4v15M6 13l6 6 6-6'),
  pointer: ico('M6 3l12 9-5.500 1L10 19z'),
  more: ico('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14v6M14 17h6'),
  undo: ico('M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3'),
  redo: ico('M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3'),
  find: ico('M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13M15.5 15.5L21 21M7.5 12l2-2.5 2 1.5 2.5-3'),
  company: ico('M4 21V6l8-3v18M12 9l8 3v9M2 21h20M7 9v0M7 13v0M7 17v0M16 15v0M16 18v0'),
  learn: ico('M12 6c-2-1.6-5-2-9-2v14c4 0 7 .4 9 2 2-1.6 5-2 9-2V4c-4 0-7 .4-9 2zM12 6v14'),
  analytics: ico('M3 21h18M5 17l4-6 4 3 6-9M16 5h3v3'),
  dash: ico('M3 3h8v10H3zM13 3h8v6h-8zM13 11h8v10h-8zM3 15h8v6H3z'),
  ai: ico('M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2zM19 3v4M17 5h4'),
  markets: ico('M3 17l5-6 4 3 6-8M14 6h4v4M3 21h18'),
  scan: ico('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4'),
  news: ico('M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5'),
  alerts: ico('M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6zM10 19a2 2 0 0 0 4 0'),
  analysis: ico('M4 20V10M10 20V4M16 20v-7M22 20H2'),
};
