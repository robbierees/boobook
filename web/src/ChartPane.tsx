import { marksFor } from './grademarks';
import { GradeBar, paintGrade } from './gradeshow';
import { MarketIcon } from './MarketIcon';
import { movePart, PARTS, type Side } from '../../shared/tradeplan';
import { flipPlan, openTicket, placePlan, planAlertsOn, togglePlanAlerts } from './plans';
import { useEffect, useRef, useState, useMemo } from 'react';
import { noteFor, saveNote } from './notes';
import { NoteTag, ShareTag } from './ShareBits';
import { isShareSymbol, shareDigits, shareName, tickerOf } from '../../shared/sharelists';
import { CandlestickSeries, HistogramSeries, LineSeries, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type LineWidth, type Logical, type UTCTimestamp } from 'lightweight-charts';
import { bricksFor, brickWords, boxFor, isBrick } from '../../shared/charttypes';
import { addSkin, candleItem, ownStyle, type SkinLook, type SkinSeries } from './skins';
import type { Candle, Drawing, Point, Tf } from '../../shared/types';
import { TF_SECONDS, closedOnly, mergeCandles, heikinAshi, showsOn } from '../../shared/timeframes';
import { formatTime, localDate, sessionsBetween } from '../../shared/sessions';
import { magnet, SNAPS, snapTo } from '../../shared/magnet';
import { RUNS, runsOn, TOUCHABLE } from '../../shared/lines';
import { TOOL, toolWord } from '../../shared/drawtools';
import { thin } from '../../shared/shapes';
import { flags, type Flag } from '../../shared/newsmarks';
import { CandleTimer } from './candleTimer';
import { PriceTag } from './backend';
import type { BoxOut, LevelOut, LineOut, MarkOut, SegmentOut } from '../../shared/indicators/api';
import { defaultParams, drawnOnce, wholeParams } from '../../shared/indicators/api';
import type { Analysis } from '../../shared/engine';
import type { Outlook } from '../../shared/engine/outlook';
import { fetchCandles, get, onMessage, send } from './api';
import { freshen, keepChart, lastChart } from './remember';
import { about, postOrder } from './TradeActions';
import { moneyNow, useMoney } from './money';
import { OWN_LABEL, canManage, isOwn } from '../../shared/orders';
import { PLUGINS } from './plugins';
import { currenciesFor } from '../../shared/markets';
import { StoryLine } from './StoryLine';
import { storyOf, type Story } from '../../shared/story';
import { crisp, hitTest, paintDrawing, spread, type View } from './draw';
import { registerChart } from './shots';
import { addDrawing, getState, set, setWorkspace, snapshotDrawings, updateDrawing, useStore, askText, askConfirm, keepAiDrawing, lineValueAt, openMenu, removeDrawing, runAgent, setAlerts, addPriceAlert, setSettings, toast, type MenuItem } from './store';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function visibleDrawings(all: Drawing[], symbol: string, tf: Tf, showAi: boolean, replay: boolean): Drawing[] {
  return all.filter((d) => d.symbol === symbol && !d.hidden && showsOn(d.showOn, tf) && (d.owner !== 'ai' || (showAi && !!d.replay === replay)));
}

// The higher-timeframe candles an indicator asks for are the same for every chart of one market, so the charts share
// one load for a minute. Four charts then ask the broker once, not four times, and the lines appear sooner.
const shared = new Map<string, { at: number; p: Promise<Candle[]> }>();
export function sharedCandles(symbol: string, tf: Tf, count: number, asof?: number): Promise<Candle[]> {
  const key = `${symbol}|${tf}|${count}|${asof ?? ''}`, hit = shared.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.p;
  if (shared.size > 60) shared.clear();
  const p = fetchCandles(symbol, tf, { count, asof });
  shared.set(key, { at: Date.now(), p });
  p.catch(() => { if (shared.get(key)?.p === p) shared.delete(key); });
  return p;
}

/** Charts at least this wide keep a strip clear at the right for the names of levels as well as trades. */
const GUTTER_FROM = 660;

export function ChartPane({ index }: { index: number }) {
  const panel = useStore((s) => s.workspace.panels[index]);
  const replay = useStore((s) => s.workspace.replay);
  const allIndicators = useStore((s) => s.workspace.indicators);
  const cleanMode = useStore((s) => s.clean);
  const focusTrade = useStore((s) => s.focusTrade);
  const [story, setStory] = useState<Story | null>(null), storyOn = useStore((s) => s.workspace.story !== false && !s.clean);
  const goTo = useStore((s) => s.goTo), newsMarks = useStore((s) => s.newsMarks), newsOn = useStore((s) => s.workspace.newsMarks), flagsRef = useRef<Flag[]>([]), went = useRef(0);
  useEffect(() => { dirty.current++; }, [newsMarks, newsOn]);
  const pastTrade = useStore((s) => s.pastTrade), fired = useStore((s) => s.fired);
  const gradeShow = useStore((s) => (s.gradeShow?.symbol === panel.symbol && !s.workspace.replay?.active ? s.gradeShow : null));
  // the words go above one chart only: the fastest one showing this market
  const gradeHere = useStore((s) => { if (s.gradeShow?.symbol !== panel.symbol || s.workspace.replay?.active) return false; const list = s.workspace.panels.slice(0, s.workspace.layout); let best = -1; const own = list.findIndex((p) => p.symbol === panel.symbol && p.tf === s.gradeShow!.tf); if (own >= 0) return own === index; list.forEach((p, i) => { if (p.symbol === panel.symbol && (best < 0 || TF_SECONDS[p.tf] < TF_SECONDS[list[best].tf])) best = i; }); return best === index; });
  const indicators = useMemo(() => (cleanMode ? [] : allIndicators), [cleanMode, allIndicators]);
  const clean = useStore((s) => s.clean);
  const maxPane = useStore((s) => s.maxPane);
  const showAi = useStore((s) => s.workspace.showAiLayer) && !clean;
  const showBot = useStore((s) => s.workspace.showBotTrades) && !clean;
  const botTrades = useStore((s) => s.botTrades);
  const linkCrosshair = useStore((s) => s.workspace.linkCrosshair);
  const settings = useStore((s) => s.settings);
  const feedEpoch = useStore((s) => s.feedEpoch);
  const active = useStore((s) => s.active === index);
  const drawings = useStore((s) => s.drawings);
  const selected = useStore((s) => s.selected);
  const tool = useStore((s) => s.tool);
  const showMeasures = useStore((s) => s.showMeasures);
  const showOutlook = useStore((s) => s.showOutlook);
  const calendar = useStore((s) => s.calendar);
  const [clock, setClock] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => { const t = window.setInterval(() => setClock(Math.floor(Date.now() / 60000)), 30000); return () => window.clearInterval(t); }, []);
  const outlookRef = useRef<Outlook | null>(null);
  const crosshair = useStore((s) => s.crosshair);
  const isShare = isShareSymbol(panel.symbol);
  const [shareDp, setShareDp] = useState(2); // a penny share needs more decimals than a dear one
  const digits = useStore((s) => (isShareSymbol(panel.symbol) ? shareDp : s.symbols.find((x) => x.name === panel.symbol)?.digits ?? 1));

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const ohlcRef = useRef<HTMLSpanElement>(null);
  const underRef = useRef<number | null>(null); // the candle time under the crosshair
  const hoverBox = useStore((s) => s.workspace.hoverBox !== false);
  const magnetOn = useStore((s) => s.workspace.magnet !== false);
  /** The pinned read-out in the chart's header. Written straight to the page, so moving the mouse does not redraw the whole pane. */
  const [strip, setStrip] = useState<'none' | 'some' | 'full'>('none'), stripRef = useRef(strip); stripRef.current = strip; // wide enough for a clear strip at the right for the names of levels and trades
  useEffect(() => { const el = wrapRef.current; if (!el) return; const see = new ResizeObserver(() => setStrip(el.clientWidth >= GUTTER_FROM ? 'full' : el.clientWidth >= 420 ? 'some' : 'none')); see.observe(el); return () => see.disconnect(); }, []);
  /** Empty places to leave after the newest candle when 140 candles are shown, so the names at the right have their own room. */
  const ahead = () => { const w = (wrapRef.current?.clientWidth ?? 0) - 62, clear = w + 62 >= GUTTER_FROM ? 150 : w + 62 >= 420 ? 96 : 0; return clear ? Math.max(6, Math.ceil((140 * clear) / (w - clear))) : 6; };
  function writeOhlc() {
    const el = ohlcRef.current, c = candlesRef.current; if (!el || !c.length) return;
    let i = c.length - 1;
    if (underRef.current !== null) { let lo = 0, hi = c.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m].time <= underRef.current) lo = m; else hi = m - 1; } i = lo; }
    const k = c[i], n = (x: number) => x.toFixed(live.current.digits);
    el.innerHTML = `<span></span><span><i>O</i>${n(k.open)}<i>H</i>${n(k.high)}<i>L</i>${n(k.low)}<i>C</i>${n(k.close)}</span>`; // numbers only
  }
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  /** What is drawn, one entry for each place along the chart: the candles, or on a Renko, Kagi, line break, point and figure or range chart the bricks made from them. */
  const candlesRef = useRef<Candle[]>([]);
  /** The real candles, always. Loading, live prices, the countdown and buy and sell plans use these. */
  const rawRef = useRef<Candle[]>([]);
  const timerRef = useRef<CandleTimer | null>(null);
  const tickAt = useRef(0); // when a live price for this chart last came in
  const indSeries = useRef(new Map<string, ISeriesApi<'Line'> | ISeriesApi<'Histogram'>>());
  const subSig = useRef('');
  const levelsRef = useRef<LevelOut[]>([]);
  const aim = useRef<Point | null>(null);
  const boxesRef = useRef<BoxOut[]>([]);
  const cleanRef = useRef(false);
  cleanRef.current = clean;
  const segmentsRef = useRef<SegmentOut[]>([]);
  const marksRef = useRef<MarkOut[]>([]);
  const [catching, setCatching] = useState(false); // showing remembered candles while the new ones load
  const loadedKey = useRef(''); // which market and timeframe the candles in memory belong to
  const otherRef = useRef(new Map<string, { at: number; count?: number; data: Candle[]; symbol?: string }>());
  const measuresRef = useRef<Analysis | null>(null);
  const viewKey = useRef('');
  const loadingMore = useRef(false);
  const exhausted = useRef(false);
  const dirty = useRef(0);
  const stroke = useRef<{ x: number; y: number }[]>([]); // the pen line being drawn freehand, in pixels
  const tap = useRef<{ x: number; y: number; id: string | null } | null>(null); // a finger came down here: a tap picks the drawing, a drag moves the chart
  const maybe = useRef<{ x: number; y: number; own: { id: string; which: 'stop' | 'target'; price: number; other: number | undefined; what: string } } | null>(null); // a finger on a stop or target line, not yet known to be moving it
  const rubbing = useRef(false); // the eraser is held down
  const draft = useRef<{ type: Drawing['type'] | 'zoom'; points: Point[]; hover: Point | null } | null>(null);
  const drag = useRef<{ id: string; point: number | null; start: Point; orig: Point[] } | null>(null);
  /** A stop or target line of one of the owner's own trades being dragged. Nothing is sent until the confirm box is accepted. */
  const tradeDrag = useRef<{ id: string; which: 'stop' | 'target'; price: number; orig: number; other: number | undefined; what: string; held: boolean } | null>(null);
  const riskMoneyNow = () => { const z = getState(), b = z.botTrades?.balance; return b !== undefined ? (b * z.riskPct) / 100 : undefined; };
  useMoney(useStore((z) => z.drawings.some((d) => (d.type === 'long' || d.type === 'short') && d.symbol === panel.symbol)) ? panel.symbol : ''); // only while a buy or sell plan is on this chart
  useStore((z) => z.riskPct); // repaint trade plans when the risk setting changes
  const style = useStore((z) => z.workspace.chartStyle ?? (z.workspace.heikin ? 'heikin' : 'candles'));
  const logScale = useStore((z) => !!z.workspace.logScale);
  const brick = useStore((z) => z.workspace.brick);
  const bricky = isBrick(style);
  const styleRef = useRef(style); styleRef.current = style;
  // Every type but plain, hollow and smoothed candles, Renko and line break is drawn by a second series on top, with the candles made invisible: the candles still set the price scale and place every drawing.
  const [made, setMade] = useState(0); // goes up when the chart has been built, so the chart type and scale are put on it even when it is new
  const skinRef = useRef<SkinSeries | null>(null);
  const liveLine = useRef<IPriceLine | null>(null); // on a chart built from price, where price is right now
  const boxRef = useRef<{ key: string; box: number }>({ key: '', box: 0 }); // held while the chart is open, so bricks already drawn keep their size
  const [brickNote, setBrickNote] = useState('');
  const look = (): SkinLook => { const c = live.current.settings.colors; return { up: c.up, down: c.down, precision: live.current.digits, box: boxRef.current.box || 1 }; };
  const shownItem = (cs: Candle[], i: number) => candleItem(styleRef.current, cs[i], cs[i - 1], look());
  /** The baseline type splits at the middle of the prices on screen. */
  const middle = () => { const r = chartRef.current?.timeScale().getVisibleLogicalRange(); if (!r || !skinRef.current?.base) return; let hi = -Infinity, lo = Infinity; for (const k of candlesRef.current.slice(Math.max(0, Math.floor(r.from)), Math.max(0, Math.ceil(r.to) + 1))) { hi = Math.max(hi, k.close); lo = Math.min(lo, k.close); } skinRef.current.base((hi + lo) / 2); };
  const showAll = (cs: Candle[]) => { const own = styleRef.current === 'heikin' ? heikinAshi(cs) : cs; seriesRef.current?.setData(own.map((_, i) => shownItem(own, i))); skinRef.current?.set(cs); middle(); };
  /** Takes in new real candles and works out what to draw from them. Returns how many places were added in front. */
  const putCandles = (raw: Candle[]) => {
    const st = styleRef.current; rawRef.current = raw;
    if (!isBrick(st) || !raw.length) { candlesRef.current = raw; showAll(raw); setBrickNote(''); return; }
    const L = live.current, done = L.replay?.active ? raw : closedOnly(raw, L.panel.tf, Date.now() / 1000), o = getState().workspace.brick ?? {}, key = `${viewKey.current}|${st}|${JSON.stringify(o)}`;
    if (boxRef.current.key !== key) { boxRef.current = { key, box: boxFor(done, L.digits, o) }; if (st === 'pnf') remake(); } // the X and O size is part of how the series is made
    const opt = { ...o, box: boxRef.current.box };
    candlesRef.current = bricksFor(st, done, L.digits, opt); showAll(candlesRef.current);
    setBrickNote(brickWords(st, done, L.digits, opt)); liveLine.current?.applyOptions({ price: raw[raw.length - 1].close });
  };
  function remake() { const chart = chartRef.current; if (!chart) return; if (skinRef.current) chart.removeSeries(skinRef.current.series); skinRef.current = addSkin(chart, styleRef.current, look()); }
  useEffect(() => {
    const chart = chartRef.current, series = seriesRef.current; if (!chart || !series) return;
    const c = live.current.settings.colors, own = ownStyle(style), off = 'rgba(0,0,0,0)', price = own && !bricky;
    remake();
    if (liveLine.current) { series.removePriceLine(liveLine.current); liveLine.current = null; }
    if (bricky) liveLine.current = series.createPriceLine({ price: rawRef.current[rawRef.current.length - 1]?.close ?? 0, color: '#ffffff', lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: '' });
    series.applyOptions({ upColor: own ? c.up : off, downColor: own ? c.down : off, wickUpColor: own ? c.up : off, wickDownColor: own ? c.down : off, borderVisible: style === 'hollow', borderUpColor: c.up, borderDownColor: c.down, lastValueVisible: price, priceLineVisible: price });
    const was = candlesRef.current.length; boxRef.current.key = ''; putCandles(rawRef.current); dirty.current++;
    if (candlesRef.current.length !== was) { const n = candlesRef.current.length; chart.priceScale('right').applyOptions({ autoScale: true }); chart.timeScale().setVisibleLogicalRange({ from: n - 140, to: n + ahead() }); }
    setVer((v) => v + 1); // indicators are worked out from what is drawn, as on other charting sites
  }, [style, brick, settings.colors, digits, made]);
  useEffect(() => { chartRef.current?.priceScale('right').applyOptions({ mode: logScale ? 1 : 0 }); dirty.current++; }, [logScale, made]);
  // a message was opened: fit the prices and go to the newest candles, whatever the chart was doing before
  useEffect(() => {
    const fit = () => { const ch = chartRef.current, n = candlesRef.current.length; if (!ch || !n) return; ch.priceScale('right').applyOptions({ autoScale: true }); ch.timeScale().setVisibleLogicalRange({ from: n - 140, to: n + ahead() }); };
    window.addEventListener('boobook-fit', fit); return () => window.removeEventListener('boobook-fit', fit);
  }, []);
  // picking a trade in the trades panel: go back to automatic price scaling so its stop and target come into view straight away
  useEffect(() => { try { seriesRef.current?.priceScale().applyOptions({ autoScale: true }); } catch { /* chart not built yet */ } }, [focusTrade]);
  const live = useRef({ panel, replay, settings, tool, showAi, showBot, botTrades, showMeasures, selected, drawings, digits, index, active, hoverBox, magnetOn, focusTrade, pastTrade, fired, gradeShow });
  live.current = { panel, replay, settings, tool, showAi, showBot, botTrades, showMeasures, selected, drawings, digits, index, active, hoverBox, magnetOn, focusTrade, pastTrade, fired, gradeShow };
  const [ver, setVer] = useState(0);
  const [err, setErr] = useState('');
  const [last, setLast] = useState<Candle | null>(null);
  const verTimer = useRef(0);
  const bumpVerSoon = () => { if (!verTimer.current) verTimer.current = window.setTimeout(() => { verTimer.current = 0; setVer((v) => v + 1); }, 1500); };
  dirty.current++;

  // ---- time <-> screen helpers (work for any time, including times between or beyond candles)
  const timeToLogical = (time: number): number | null => {
    const c = candlesRef.current, n = c.length;
    if (!n) return null;
    const s = TF_SECONDS[live.current.panel.tf];
    if (time <= c[0].time) return (time - c[0].time) / s;
    if (time >= c[n - 1].time) return n - 1 + (time - c[n - 1].time) / s;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m].time <= time) lo = m; else hi = m - 1; }
    return lo + Math.min(1, (time - c[lo].time) / (c[lo + 1].time - c[lo].time));
  };
  /** The drawings on this chart now. Plans stay when the rest of yours are hidden: they are trades you are about to make. */
  const seenNow = () => { const L = live.current, hide = getState().workspace.hideDrawings; return visibleDrawings(L.drawings, L.panel.symbol, L.panel.tf, L.showAi, !!L.replay?.active).filter((d) => !hide || d.owner !== 'user' || d.type === 'long' || d.type === 'short'); };
  const view = (): View => {
    const chart = chartRef.current!, series = seriesRef.current!;
    const size = chart.paneSize(0);
    return {
      digits: live.current.digits, candles: candlesRef.current,
      // the chart library only places whole candle numbers, so a time between two candles is placed by hand between them
      x: (t) => {
        const l = timeToLogical(t); if (l === null) return null;
        const ts = chart.timeScale(), lo = Math.floor(l);
        const a = ts.logicalToCoordinate(lo as Logical); if (a === null || lo === l) return a;
        const b = ts.logicalToCoordinate((lo + 1) as Logical);
        return b === null ? a : a + (b - a) * (l - lo);
      },
      y: (p) => series.priceToCoordinate(p),
      w: size.width, h: size.height,
      tf: live.current.panel.tf,
      bars: (from, to) => { const a = timeToLogical(from), b = timeToLogical(to); return a === null || b === null ? null : Math.round(b - a); },
    };
  };
  const pointAt = (x: number, y: number): Point | null => {
    const chart = chartRef.current, series = seriesRef.current, c = candlesRef.current;
    if (!chart || !series || !c.length) return null;
    const l = chart.timeScale().coordinateToLogical(x), price = series.coordinateToPrice(y);
    if (l === null || price === null) return null;
    const i = Math.round(l), s = TF_SECONDS[live.current.panel.tf];
    const time = i < 0 ? c[0].time + i * s : i >= c.length ? c[c.length - 1].time + (i - (c.length - 1)) * s : c[i].time;
    const m = 10 ** live.current.digits;
    return { time, price: Math.round(price * m) / m };
  };

  // ---- create the chart once
  useEffect(() => {
    const el = wrapRef.current!;
    const tz = () => live.current.settings.timezone;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { color: settings.colors.bg }, textColor: '#ffffff', fontFamily: 'Boobook Sans, Segoe UI, sans-serif', fontSize: 13, attributionLogo: false, panes: { separatorColor: '#444444' } },
      grid: { vertLines: { color: settings.colors.grid, visible: settings.showGrid }, horzLines: { color: settings.colors.grid, visible: settings.showGrid } },
      crosshair: { mode: 0 },
      trackingMode: { exitMode: 0 }, // holding a finger still shows the crosshair; lifting it goes back to moving the chart
      rightPriceScale: { borderVisible: false },
      timeScale: {
        borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 6,
        tickMarkFormatter: (time: number, type: number) => {
          const p = localDate(tz(), time);
          if (type === 0) return String(p.y);
          if (type === 1) return MONTHS[p.m - 1];
          if (type === 2) return `${p.d} ${MONTHS[p.m - 1]}`;
          return `${String(p.h).padStart(2, '0')}:${String(p.min).padStart(2, '0')}`;
        },
      },
      localization: { timeFormatter: (time: number) => formatTime(time, tz()) + ' Bris' },
    });
    const series = chart.addSeries(CandlestickSeries, { upColor: settings.colors.up, downColor: settings.colors.down, borderVisible: false, wickUpColor: settings.colors.up, wickDownColor: settings.colors.down });
    chartRef.current = chart; seriesRef.current = series;
    const timer = new CandleTimer(() => { const L = live.current, c = rawRef.current; return { price: isBrick(styleRef.current) ? c[c.length - 1]?.close : undefined, on: L.settings.showTimer !== false && !L.replay?.active && !isShareSymbol(L.panel.symbol) && loadedKey.current === viewKey.current, symbol: L.panel.symbol, tf: L.panel.tf, last: c[c.length - 1]?.time, tickAt: tickAt.current }; });
    series.attachPrimitive(timer); timerRef.current = timer;
    setMade((n) => n + 1);
    // When a trade is picked in the trades panel, stretch the price scale so its entry, stop and target are all on screen.
    series.applyOptions({ autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } | null; margins?: unknown } | null) => {
      const base = orig(), L = live.current;
      const t = L.focusTrade && L.showBot && !L.replay?.active ? L.botTrades?.positions.find((x) => x.id === L.focusTrade && x.symbol === L.panel.symbol) : undefined;
      if (!base || !base.priceRange) return base;
      const lv = t ? [t.price, t.stopLoss, t.takeProfit].filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : [];
      // plans made on this chart are kept in view too, unless they are so far off that the candles would be squashed; while one is dragged the scale holds still
      const { minValue: lo, maxValue: hi } = base.priceRange, room = hi - lo;
      for (const d of L.drawings) if ((d.type === 'long' || d.type === 'short') && d.owner === 'user' && d.symbol === L.panel.symbol && d.createdTf === L.panel.tf) { const at = (drag.current?.id === d.id ? drag.current.orig : d.points).map((x) => x.price); if (Math.max(...at) <= hi + room && Math.min(...at) >= lo - room) lv.push(...at); }
      if (L.fired && L.fired.symbol === L.panel.symbol && L.fired.tf === L.panel.tf && !L.replay?.active) for (const y of [L.fired.entry, L.fired.stop, ...(L.fired.target === undefined ? [] : [L.fired.target])]) if (y <= hi + room && y >= lo - room) lv.push(y);
      if (L.gradeShow?.side) for (const m of marksFor(L.gradeShow.side.marks, L.panel.tf)) if (m.kind !== 'break' && m.top <= hi + room && m.bottom >= lo - room) lv.push(m.top, m.bottom);
      const found = getState().goTo; if (found && found.id === L.selected) { const d = L.drawings.find((x) => x.id === found.id && x.symbol === L.panel.symbol); for (const q of d && drag.current?.id !== d.id ? d.points : []) if (q.price <= hi + room * 2 && q.price >= lo - room * 2) lv.push(q.price); } // one picked in the list is kept in view
      if (!lv.length) return base;
      return { ...base, priceRange: { minValue: Math.min(base.priceRange.minValue, ...lv), maxValue: Math.max(base.priceRange.maxValue, ...lv) } };
    } } as never);
    const unregisterShot = registerChart(index, chart, () => canvasRef.current);

    // on a phone a workspace is one long page, so an up or down swipe on a chart scrolls the page. A tablet shows the whole desk at once, so there the finger moves the chart
    if (el.closest('.addon') && matchMedia('(pointer: coarse)').matches && getComputedStyle(el).touchAction !== 'none') chart.applyOptions({ handleScroll: { vertTouchDrag: false } });
    chart.subscribeCrosshairMove((p) => {
      timer.cross(p.point && !(p.paneIndex) ? Math.round(p.point.y) : null); // the crosshair shows the time left too, on every linked chart
      const under = p.point && p.time !== undefined ? p.time as number : null;
      if (under !== underRef.current) { underRef.current = under; writeOhlc(); }
      // the price box beside the mouse: the candle under it, in plain numbers
      const tip = tipRef.current;
      if (tip && (p.sourceEvent || !p.point)) { // a price tick redraws the crosshair with no mouse event: leave the box as it is
        const L = live.current, c = p.sourceEvent && p.point && p.time !== undefined && L.hoverBox && L.tool === 'cursor' && !el.style.cursor && !matchMedia('(pointer: coarse)').matches ? candlesRef.current : null; // not over a plan or a trade line: the box would cover its figures
        let i = -1;
        if (c) { let lo = 0, hi = c.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m].time <= (p.time as number)) lo = m; else hi = m - 1; } if (c.length && c[lo].time === p.time) i = lo; }
        // a news flag says what came out, on touch screens too
        const h0 = chart.paneSize(0).height, flag = p.sourceEvent && p.point && !p.paneIndex && p.point.y > h0 - 22 ? flagsRef.current.find((f) => Math.abs(f.x - p.point!.x) <= Math.max(10, f.w / 2)) : undefined;
        if (flag && p.point) {
          tip.textContent = flag.events.slice(0, 6).map((e) => `${formatTime(e.time, tz())}  ${e.currency}\n${e.title}${e.forecast ? `\nForecast ${e.forecast}` : ''}${e.previous ? `${e.forecast ? '   ' : '\n'}Previous ${e.previous}` : ''}`).join('\n\n');
          tip.style.borderColor = '#ffb020'; tip.style.display = 'block';
          tip.style.left = `${Math.max(0, Math.min(p.point.x + 12, chart.paneSize(0).width - tip.offsetWidth))}px`; tip.style.top = `${Math.max(0, h0 - 26 - tip.offsetHeight)}px`;
        } else if (!c || i < 0 || !p.point) tip.style.display = 'none';
        else {
          const k = c[i], prev = i > 0 ? c[i - 1].close : k.open, ch = k.close - prev, n = (x: number) => x.toFixed(L.digits);
          tip.textContent = `${formatTime(k.time, tz())}\nO ${n(k.open)}   H ${n(k.high)}\nL ${n(k.low)}   C ${n(k.close)}\n${ch >= 0 ? '+' : ''}${n(ch)}  (${ch >= 0 ? '+' : ''}${prev ? ((ch / prev) * 100).toFixed(2) : '0.00'}%)   range ${n(k.high - k.low)}`;
          tip.style.borderColor = ch >= 0 ? '#4ade80' : '#ff7b7b';
          tip.style.display = 'block';
          const size = chart.paneSize(0), w = tip.offsetWidth, h = tip.offsetHeight;
          tip.style.left = `${p.point.x + 16 + w > size.width ? Math.max(0, p.point.x - 16 - w) : p.point.x + 16}px`;
          tip.style.top = `${p.point.y + 16 + h > size.height ? Math.max(0, p.point.y - 16 - h) : p.point.y + 16}px`;
        }
      }
      if (!p.point && getState().crosshair?.from === index) { set({ crosshair: null }); return; } // the mouse has left: the linked charts let go of the crosshair too
      if (!p.sourceEvent) return; // only publish movements made by the mouse on THIS chart
      if (p.time !== undefined && p.point) {
        const price = series.coordinateToPrice(p.point.y);
        if (price !== null) set({ crosshair: { time: p.time as number, price, from: index } });
      } else if (getState().crosshair?.from === index) set({ crosshair: null });
    });
    let alive = true;
    const fillBack = () => {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!r || r.from > 30 || loadingMore.current || exhausted.current || !rawRef.current.length || (isBrick(styleRef.current) && rawRef.current.length > 8000) || loadedKey.current !== viewKey.current) return; // the last test: the candles in memory are still the old market's or timeframe's
      const { panel: p, replay: rp } = live.current;
      const key = viewKey.current, before = rawRef.current[0].time; let got = false;
      loadingMore.current = true;
      fetchCandles(p.symbol, p.tf, { to: before, count: 500, asof: rp?.active ? rp.cursor : undefined })
        .then((older) => {
          if (viewKey.current !== key || rawRef.current[0]?.time !== before) return; // it no longer joins on to what is showing
          if (!older.length || older[0].time >= rawRef.current[0].time) { exhausted.current = true; return; }
          const had = candlesRef.current.length, was = chart.timeScale().getVisibleLogicalRange();
          putCandles(mergeCandles(older, rawRef.current));
          const added = candlesRef.current.length - had;
          if (was) chart.timeScale().setVisibleLogicalRange({ from: was.from + added, to: was.to + added }); // the same candles stay in view
          setVer((v) => v + 1); got = true;
        })
        .catch(() => undefined)
        .finally(() => { setTimeout(() => { loadingMore.current = false; if (got && alive) fillBack(); }, 300); }); // and again if there is still empty room, as when many candles make few bricks
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => { middle(); fillBack(); });


    // overlay painting loop: repaints only when something moved
    let raf = 0, lastSig = '';
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const cv = canvasRef.current; if (!cv) return;
      const r = chart.timeScale().getVisibleLogicalRange();
      const size = chart.paneSize(0);
      const c = candlesRef.current;
      const ref = c.length ? c[c.length - 1].close : 0;
      const sig = `${r?.from},${r?.to},${series.priceToCoordinate(ref)},${series.priceToCoordinate(ref * 1.01)},${size.width},${size.height},${el.clientWidth},${el.clientHeight},${dirty.current}`;
      if (sig === lastSig) return;
      lastSig = sig;
      paint();
    };
    raf = requestAnimationFrame(loop);

    // ---- mouse: drawing tools, selecting and dragging
    const local = (e: PointerEvent) => { const b = el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    const inPane = (x: number, y: number) => { const s = chart.paneSize(0); return x >= 0 && y >= 0 && x <= s.width && y <= s.height; };
    const shown = seenNow;
    /** The stop or target line of one of your own trades under the pointer, if trading is on. The bot's lines can never be picked up. */
    const ownLineAt = (x: number, y: number, reach = 1) => {
      const L = live.current;
      if (!L.settings.trading?.enabled || !L.showBot || !L.botTrades || L.replay?.active || L.tool !== 'cursor' || !inPane(x, y)) return null;
      let best: { id: string; which: 'stop' | 'target'; price: number; other: number | undefined; what: string } | null = null, gap = 7 * reach;
      for (const p of L.botTrades.positions) {
        if (!canManage(p.label, L.settings.trading) || p.symbol !== L.panel.symbol || p.stopLoss === undefined) continue; // with no stop, a change would be refused: set one from the trades panel first
        const what = `${p.side.toUpperCase()} ${p.volume} ${p.symbol} at ${p.price}`;
        for (const [which, price, other] of [['stop', p.stopLoss, p.takeProfit], ['target', p.takeProfit, p.stopLoss]] as const) {
          if (price === undefined) continue;
          const ly = series.priceToCoordinate(price); if (ly === null) continue;
          const g = Math.abs(ly - y); if (g < gap) { gap = g; best = { id: p.id, which, price, other, what }; }
        }
      }
      return best;
    };
    const here = () => { const L = live.current; return { symbol: L.panel.symbol, tf: L.panel.tf, digits: L.digits, candles: rawRef.current }; };
    /** The point under the pointer, pulled on to a nearby high, low or level when the magnet is on. */
    const snapped = (type: string, pt: Point | null, x: number, y: number, touchy: boolean): Point | null => (pt && live.current.magnetOn && SNAPS.includes(type) ? magnet(pt, x, y, candlesRef.current, levelsRef.current.map((l) => l.price), view(), touchy ? 26 : 14, snapTo(styleRef.current)) : pt);
    /** A freehand point goes exactly where the pen is, between candles too. */
    const freeAt = (x: number, y: number): Point | null => {
      const p = pointAt(x, y), v = view(); if (!p) return null; const at = v.x(p.time), price = series.coordinateToPrice(y); if (at === null || price === null) return p;
      const gap = chart.timeScale().options().barSpacing, i = candlesRef.current.findIndex((k) => k.time === p.time), c = candlesRef.current, s = TF_SECONDS[live.current.panel.tf], next = x >= at ? (c[i + 1]?.time ?? p.time + s) - p.time : p.time - (c[i - 1]?.time ?? p.time - s);
      return { time: Math.round(p.time + ((x - at) / gap) * (i < 0 ? s : next)), price: Number(price) };
    };
    const dropDraft = () => { draft.current = null; stroke.current = []; if (getState().drafted) set({ drafted: 0 }); dirty.current++; };
    /** Turns the points clicked so far into a drawing. */
    const finishDraft = () => {
      const d = draft.current, L = live.current; if (!d || d.type === 'zoom' || d.points.length < (TOOL[d.type].n === 0 ? 2 : 1)) { dropDraft(); return; }
      const type = d.type, meta = TOOL[type], look = getState().workspace.penStyle?.[type] ?? {}, keep = meta.n === -1 || !!getState().workspace.keepTool;
      const make = (text?: string) => {
        const id = `u-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        addDrawing({ id, owner: 'user', symbol: L.panel.symbol, type, points: d.points, text, createdTf: L.panel.tf, ...look, ...(type === 'measure' ? { showOn: [L.panel.tf] } : {}), createdAt: Math.floor(Date.now() / 1000) });
        set(keep ? { selected: null } : { tool: 'cursor', selected: id });
      };
      dropDraft();
      if (getState().workspace.hideDrawings) setWorkspace((w) => { w.hideDrawings = false; }); // or the new one would not be seen
      if (type === 'icon') make(getState().icon);
      else if (meta.words) { set({ tool: 'cursor' }); void askText(meta.words).then((t) => { if (t) make(t); }); }
      else make();
    };
    const finishKey = (e: Event) => { if (draft.current && (e as CustomEvent).detail !== 'drop') finishDraft(); else dropDraft(); };
    window.addEventListener('boobook-draft', finishKey);
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const { x, y } = local(e);
      if (getState().active !== index) set({ active: index });
      if (!inPane(x, y)) return;
      const L = live.current;
      const reach = e.pointerType === 'touch' ? 2.5 : 1; // fingers are less exact than a mouse
      const own = tradeDrag.current ? null : ownLineAt(x, y, reach);
      if (own && e.pointerType === 'touch') maybe.current = { x, y, own }; // picked up only if the finger goes up or down: a sideways drag that starts on the line still moves the chart
      else if (own) { // pick up a stop or target line of your own trade
        e.stopPropagation(); e.preventDefault();
        tradeDrag.current = { ...own, orig: own.price, held: true };
        el.setPointerCapture(e.pointerId); dirty.current++;
        return;
      }
      if (L.tool !== 'cursor') {
        e.stopPropagation(); e.preventDefault();
        if (L.tool === 'erase') { const h = hitTest(shown(), view(), x, y, reach), d = h && L.drawings.find((z) => z.id === h.id); if (d?.locked) toast('That drawing is locked'); else if (d) removeDrawing(d.id); rubbing.current = true; return; }
        const type = L.tool, meta = type === 'zoom' ? null : TOOL[type], free = meta?.n === -1;
        const pt = free ? freeAt(x, y) : snapped(type, pointAt(x, y), x, y, e.pointerType === 'touch'); if (!pt) return;
        const d = draft.current && draft.current.type === type ? draft.current : (draft.current = { type, points: [], hover: null });
        if (free) { d.points = [pt]; stroke.current = [{ x, y }]; el.setPointerCapture(e.pointerId); dirty.current++; return; }
        const near = (q: Point | undefined) => { const v = view(), qx = q && v.x(q.time), qy = q && v.y(q.price); return typeof qx === 'number' && typeof qy === 'number' && Math.hypot(qx - x, qy - y) < 8 * reach; };
        if (meta?.n === 0 && d.points.length > 1) { // a second click on the last point finishes; a click on the first one closes the shape
          if (near(d.points[d.points.length - 1])) { finishDraft(); return; }
          if (type === 'poly' && d.points.length > 2 && near(d.points[0])) { d.points.push({ ...d.points[0] }); finishDraft(); return; }
        }
        d.points.push(pt); set({ drafted: d.points.length });
        if (type === 'zoom') {
          if (d.points.length > 1) { const [p, q] = d.points.map((k) => timeToLogical(k.time) ?? 0); dropDraft(); set({ tool: 'cursor' }); if (Math.abs(p - q) >= 1) { chart.timeScale().setVisibleLogicalRange({ from: Math.min(p, q) - 0.5, to: Math.max(p, q) + 0.5 }); chart.priceScale('right').applyOptions({ autoScale: true }); } }
        } else if (meta!.n > 0 && d.points.length >= meta!.n) {
          if (type === 'long' || type === 'short') { dropDraft(); placePlan(type, { ...here(), price: pt.price, time: pt.time }); } // one click is a finished plan
          else finishDraft();
        }
        dirty.current++;
        return;
      }
      const hit = hitTest(shown(), view(), x, y, reach);
      // a finger covers a lot of the chart, so the first tap only picks a drawing out; once it is picked, a drag moves it. Any other drag moves the chart
      if (e.pointerType === 'touch' && (own || (hit ? hit.id : null) !== getState().selected)) { tap.current = { x, y, id: hit ? hit.id : null }; return; }
      if (!hit) { if (getState().selected) set({ selected: null }); return; }
      set({ selected: hit.id });
      const d = L.drawings.find((z) => z.id === hit.id)!;
      e.stopPropagation(); e.preventDefault();
      if (d.owner !== 'user' || d.locked) return; // AI drawings and locked ones can be selected but not dragged
      const pt = pointAt(x, y); if (!pt) return;
      snapshotDrawings();
      drag.current = { id: d.id, point: hit.point, start: pt, orig: d.points.map((p) => ({ ...p })) };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const { x, y } = local(e);
      if (tap.current && Math.hypot(x - tap.current.x, y - tap.current.y) > 10) tap.current = null;
      const m = maybe.current;
      if (m && Math.hypot(x - m.x, y - m.y) > 8) { maybe.current = null; if (Math.abs(y - m.y) > 1.5 * Math.abs(x - m.x)) { tradeDrag.current = { ...m.own, orig: m.own.price, held: true }; try { el.setPointerCapture(e.pointerId); } catch { /* the finger has gone */ } dirty.current++; } }
      const td = tradeDrag.current;
      if (td?.held) {
        e.stopPropagation();
        const price = series.coordinateToPrice(y);
        if (price !== null) { td.price = Number(Number(price).toFixed(live.current.digits)); dirty.current++; }
        return;
      }
      const over = !td && !drag.current && live.current.tool === 'cursor' && inPane(x, y) ? hitTest(shown().filter((z) => z.type === 'long' || z.type === 'short'), view(), x, y) : null;
      el.style.cursor = !td && !drag.current && ownLineAt(x, y) ? 'ns-resize' : over ? (over.point === null ? 'move' : 'ns-resize') : '';
      if (rubbing.current && live.current.tool === 'erase' && e.buttons) { const h = hitTest(shown(), view(), x, y), d = h && getState().drawings.find((z) => z.id === h.id); if (d && !d.locked) removeDrawing(d.id); return; }
      if (stroke.current.length && draft.current) { // the pen is down
        e.stopPropagation(); const last = stroke.current[stroke.current.length - 1], pt = freeAt(x, y);
        if (pt && Math.hypot(x - last.x, y - last.y) >= 2 && stroke.current.length < 4000) { stroke.current.push({ x, y }); draft.current.points.push(pt); dirty.current++; }
        return;
      }
      if (!draft.current && live.current.tool !== 'cursor' && e.pointerType !== 'touch') { // before the first click: a ring where it would land
        const p = pointAt(x, y), q = inPane(x, y) ? snapped(live.current.tool, p, x, y, false) : null, next = q && q !== p ? q : null;
        if (next?.time !== aim.current?.time || next?.price !== aim.current?.price) { aim.current = next; dirty.current++; }
      } else if (aim.current) { aim.current = null; dirty.current++; }
      if (draft.current) { draft.current.hover = snapped(draft.current.type, pointAt(x, y), x, y, e.pointerType === 'touch'); dirty.current++; }
      const g = drag.current;
      if (g) {
        e.stopPropagation();
        const pt = pointAt(x, y); if (!pt) return;
        const dt = pt.time - g.start.time, dp = pt.price - g.start.price, d = getState().drawings.find((z) => z.id === g.id);
        if (d && (d.type === 'long' || d.type === 'short') && g.point !== null) { updateDrawing(g.id, { points: movePart(d.type, g.orig, PARTS[g.point], g.orig[g.point].price + dp, live.current.digits) }, false); return; } // the stop and entry carry the target along; see shared/tradeplan.ts
        const pts = g.orig.map((p, i) => (g.point === i ? pt : g.point === null ? { time: p.time + dt, price: p.price + dp } : p)); // an end goes where the pointer is, so nights and weekends cannot push it off
        if (d && g.point !== null && pts[g.point]) pts[g.point] = snapped(d.type, pt, x, y, e.pointerType === 'touch')!; // one end being moved snaps; a whole line being slid does not
        updateDrawing(g.id, { points: pts }, false);
      }
    };
    const up = (e: PointerEvent) => {
      rubbing.current = false; maybe.current = null;
      const tapped = tap.current; tap.current = null; if (tapped && e.type === 'pointerup' && getState().selected !== tapped.id) set({ selected: tapped.id });
      if (stroke.current.length) {
        try { el.releasePointerCapture(e.pointerId); } catch { /* fine */ }
        const d = draft.current, keep = thin(stroke.current); if (d && keep.length > 1) { d.points = keep.map((i) => d.points[i]); finishDraft(); } else dropDraft();
        return;
      }
      const td = tradeDrag.current;
      if (td?.held) {
        td.held = false; try { el.releasePointerCapture(e.pointerId); } catch { /* fine */ }
        const done = () => { tradeDrag.current = null; dirty.current++; };
        if (td.price === td.orig) { done(); return; }
        // the line stays where it was dropped while the confirm box is open; it snaps back if you cancel or the server refuses
        void askConfirm(`Move the ${td.which} to ${td.price}?`, `${td.what}\nThe ${td.which} moves from ${td.orig} to ${td.price}. ${(() => { const t = live.current.botTrades?.positions.find((x) => x.id === td.id); return t ? `If it is hit: ${about(t, td.price).replace(', ', '') || 'the trade closes there'}.` : ''; })()}`, 'Send the change').then(async (yes) => {
          if (!yes) { done(); return; }
          const r = await postOrder('/api/order/amend', { id: td.id, ...(td.which === 'stop' ? { stopLoss: td.price, seenStop: td.orig } : { takeProfit: td.price }) });
          toast(r.ok ? `${td.which === 'stop' ? 'Stop' : 'Target'} moved to ${td.price}` : `${r.unknown ? 'Not sure' : 'Not changed'}: ${r.error}`);
          if (r.ok) setTimeout(done, 1500); else done(); // give the fresh trade list a moment to arrive so the line does not jump back first
        });
        return;
      }
      if (drag.current) { drag.current = null; dirty.current++; try { el.releasePointerCapture(e.pointerId); } catch { /* fine */ } } };
    // ---- right-click: a menu for the price and anything under the pointer
    const context = (e: MouseEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
      if (getState().active !== index) set({ active: index });
      const L = live.current, st = getState(), sym = L.panel.symbol;
      const newId = () => `u-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const items: MenuItem[] = [];
      const pt = inPane(x, y) ? pointAt(x, y) : null;
      const hit = inPane(x, y) ? hitTest(shown(), view(), x, y, matchMedia('(pointer: coarse)').matches ? 2.5 : 1) : null;
      const d = hit ? L.drawings.find((z) => z.id === hit.id) : undefined;
      if (d) {
        set({ selected: d.id });
        if ((d.type === 'long' || d.type === 'short') && d.owner === 'user') { // everything you would do with a plan, and nothing else
          const buy = d.type === 'long', on = planAlertsOn(st.alerts, d.id), off = !L.settings.trading?.enabled;
          openMenu(e.clientX, e.clientY, [
            ...(L.replay?.active ? [] : [{ label: off ? 'Send this trade… (switch trading on first)' : `Send this ${buy ? 'buy' : 'sell'}…`, fn: () => openTicket(d.id) }, ...(off ? [] : [{ label: `${buy ? 'Buy' : 'Sell'} now at the market…`, fn: () => openTicket(d.id, true) }]), { sep: true }]),
            { label: `Switch to a ${buy ? 'sell' : 'buy'}`, fn: () => flipPlan(d.id) },
            ...(L.replay?.active ? [] : [{ label: on ? 'Stop the alerts on this plan' : 'Alert me at all three prices', fn: () => togglePlanAlerts(d.id) }]),
            { label: 'Delete this plan', hint: 'Del', danger: true, fn: () => removeDrawing(d.id) },
          ], `${buy ? 'Buy' : 'Sell'} plan, ${sym}`);
          return;
        }
        if (TOUCHABLE.includes(d.type)) items.push({ label: d.type === 'channel' ? 'Alert when price touches either side' : TOOL[d.type].levels ? 'Alert when price touches a level' : 'Alert when price touches this line', fn: () => {
          if (lineValueAt(d, Math.floor(Date.now() / 1000)) === null) { toast(d.type in RUNS ? 'It stops before now. Turn on “Carry on to the right” first' : 'This line does not reach the current time, so it cannot be touched'); return; }
          setAlerts([...getState().alerts, { id: `a-${Date.now().toString(36)}`, symbol: d.symbol, kind: 'drawing', drawingId: d.id, active: true, note: d.label || toolWord(d.type) }]); toast('Alert set on this line');
        } });
        if (d.owner === 'user' && d.type in RUNS) items.push({ label: runsOn(d) ? 'Stop it at the last click' : 'Carry on to the right', fn: () => updateDrawing(d.id, { run: !runsOn(d) }) });
        if (d.owner === 'user' && TOOL[d.type].words) items.push({ label: 'Edit the text…', fn: () => { void askText(TOOL[d.type].words!, d.text || '').then((t) => { if (t) updateDrawing(d.id, { text: t }); }); } });
        if (d.owner === 'ai') items.push({ label: 'Keep this AI drawing as mine', fn: () => keepAiDrawing(d.id) });
        if (d.owner === 'user') items.push({ label: 'Make a copy', fn: () => { const off = d.points[0].price * 0.002; addDrawing({ ...d, id: newId(), points: d.points.map((p) => ({ ...p, price: p.price + off })) }); } });
        if (d.owner === 'user') items.push({ label: d.locked ? 'Unlock it' : 'Lock it in place', fn: () => updateDrawing(d.id, { locked: !d.locked }) });
        items.push({ label: 'Delete this drawing', hint: 'Del', danger: true, fn: () => removeDrawing(d.id) }, { sep: true });
      }
      if (pt) {
        const price = Number(pt.price.toFixed(L.digits)), txt = price.toFixed(L.digits);
        if (!L.replay?.active) {
          const now = st.prices[sym], cs = rawRef.current, last = cs[cs.length - 1]?.time ?? pt.time, go = (side: Side, at: number, time: number, market: boolean) => { const id = placePlan(side, { ...here(), price: at, time }); if (L.settings.trading?.enabled) openTicket(id, market); };
          const why = (buy: boolean) => (now === undefined ? '' : price > now ? (buy ? 'if price rises to it' : 'when price rises to it') : (buy ? 'when price falls to it' : 'if price falls to it'));
          items.push({ label: `Buy at ${txt}…`, hint: why(true), fn: () => go('long', price, pt.time, false) }, { label: `Sell at ${txt}…`, hint: why(false), fn: () => go('short', price, pt.time, false) });
          if (now !== undefined) items.push({ label: 'Buy now…', hint: now.toFixed(L.digits), fn: () => go('long', now, last, true) }, { label: 'Sell now…', hint: now.toFixed(L.digits), fn: () => go('short', now, last, true) });
          items.push({ sep: true });
        }
        if (!L.replay?.active) items.push({ label: `Alert at ${txt}`, fn: () => { addPriceAlert(sym, price); } });
        items.push(
          { label: `Horizontal line at ${txt}`, fn: () => { const id = newId(); addDrawing({ id, owner: 'user', symbol: sym, type: 'hline', points: [{ time: pt.time, price }], createdTf: L.panel.tf, createdAt: Math.floor(Date.now() / 1000) }); set({ selected: id }); } },
          { label: 'Text note here…', fn: () => { void askText('Text to show on the chart').then((t) => { if (t) addDrawing({ id: newId(), owner: 'user', symbol: sym, type: 'text', points: [{ time: pt.time, price }], text: t, createdTf: L.panel.tf, createdAt: Math.floor(Date.now() / 1000) }); }); } },
          { label: `Copy price ${txt}`, fn: () => { void navigator.clipboard?.writeText(txt); toast(`Copied ${txt}`); } },
          { sep: true },
          { label: 'Draw a trend line', hint: 'T', fn: () => set({ tool: 'trend' }) },
          { label: 'Draw a box', hint: 'B', fn: () => set({ tool: 'rect' }) },
          { label: 'Measure with a fib', hint: 'F', fn: () => set({ tool: 'fib' }) },
          { label: 'Measure with the ruler', hint: 'M', fn: () => set({ tool: 'measure' }) },
          ...(L.replay?.active ? [{ label: 'Plan a buy here', hint: 'L', fn: () => { placePlan('long', { ...here(), price, time: pt.time }); } }, { label: 'Plan a sell here', hint: 'S', fn: () => { placePlan('short', { ...here(), price, time: pt.time }); } }] : []),
          { sep: true },
        );
      }
      const fav = st.settings.watchlist.includes(sym);
      items.push(
        { label: st.maxPane === index ? 'Back to all charts' : 'Make this chart full size', fn: () => set({ maxPane: st.maxPane === index ? null : index }) },
        { label: 'Go to the latest candle', fn: () => { chart.timeScale().scrollToRealTime(); chart.priceScale('right').applyOptions({ autoScale: true }); } },
        { label: st.clean ? 'Show everything again' : 'Clean: hide everything but candles', fn: () => set({ clean: !st.clean }) },
        { label: fav ? `★ Remove ${sym} from Favourites` : `☆ Add ${sym} to Favourites`, fn: () => setSettings((z) => { z.watchlist = fav ? z.watchlist.filter((n) => n !== sym) : [...z.watchlist, sym]; }) },
      );
      if (!L.replay?.active) items.push({ sep: true }, { label: 'Ask the AI to analyse this market', fn: () => { void runAgent('', true, false); toast('The AI is analysing. Open the AI tab to follow it.'); } });
      if (!L.replay?.active) items.push({ label: noteFor(sym) ? 'Change your note on this market…' : 'Add a note on this market…', fn: () => { void askText(`Your note on ${sym.replace(/^\$/, '')} (leave blank to clear)`, noteFor(sym), 'Save').then((t) => { if (t !== null) saveNote(sym, t).catch((err) => toast(String(err.message))); }); } });
      openMenu(e.clientX, e.clientY, items, `${sym} ${L.panel.tf}`);
    };
    el.addEventListener('contextmenu', context);
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointermove', move, true);
    el.addEventListener('pointerup', up, true);
    el.addEventListener('pointercancel', up, true);
    // on a touch screen the chart library listens for touches itself, so while a finger is drawing or dragging a line it must not also scroll the chart
    const busy = () => stroke.current.length > 0 || !!drag.current || !!tradeDrag.current?.held || live.current.tool !== 'cursor';
    const touch = (e: TouchEvent) => { if (busy()) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); } };
    el.addEventListener('touchstart', touch, { capture: true, passive: false });
    el.addEventListener('touchmove', touch, { capture: true, passive: false });

    return () => {
      el.removeEventListener('contextmenu', context); window.removeEventListener('boobook-draft', finishKey);
      cancelAnimationFrame(raf);
      el.removeEventListener('pointerdown', down, true); el.removeEventListener('pointermove', move, true); el.removeEventListener('pointerup', up, true); el.removeEventListener('pointercancel', up, true);
      el.removeEventListener('touchstart', touch, true); el.removeEventListener('touchmove', touch, true);
      alive = false; unregisterShot(); timer.detached(); timerRef.current = null; /* the chart library does not stop it, and it would go on counting for a chart that is gone */ chart.remove(); chartRef.current = null; seriesRef.current = null; skinRef.current = null; liveLine.current = null; indSeries.current.clear(); subSig.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // the user's own waiting price alerts: a thin dotted line with a tag on the price scale. The AI's are left off so the chart stays clean
  const bells = useStore((s) => (s.workspace.replay?.active ? '' : s.alerts.filter((a) => a.active && a.kind === 'price' && a.owner !== 'ai' && !a.planPart && a.symbol === panel.symbol && a.price !== undefined).map((a) => a.price).join()));
  useEffect(() => {
    const series = seriesRef.current; if (!series || !bells) return;
    const lines = bells.split(',').map((p) => series.createPriceLine({ price: +p, color: '#ffffff', lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: 'Alert' }));
    return () => { for (const l of lines) try { series.removePriceLine(l); } catch { /* the chart was rebuilt */ } };
  }, [bells]);

  // colours / precision follow settings
  useEffect(() => {
    const c = settings.colors;
    chartRef.current?.applyOptions({ layout: { background: { color: c.bg } }, grid: { vertLines: { color: c.grid, visible: live.current.settings.showGrid }, horzLines: { color: c.grid, visible: live.current.settings.showGrid } } });
    seriesRef.current?.applyOptions({ priceFormat: { type: 'price', precision: digits, minMove: 1 / 10 ** digits } });
  }, [settings.colors, digits]);

  // ---- load candles (new symbol / timeframe / replay moment / reconnect refill)
  const replayActive = !!replay?.active, cursor = replay?.active ? replay.cursor : 0;
  useEffect(() => {
    const series = seriesRef.current, chart = chartRef.current; if (!series || !chart) return;
    const key = `${panel.symbol}|${panel.tf}|${replayActive}`;
    const fresh = viewKey.current !== key;
    if (fresh) {
      viewKey.current = key; tickAt.current = 0; exhausted.current = false; otherRef.current.clear(); measuresRef.current = null;
      // a new market or timeframe: take the old one's indicator lines, boxes and levels off at once, so they are never
      // left sitting on the new chart at the wrong prices while the new ones are worked out
      setStory(null); levelsRef.current = []; boxesRef.current = []; segmentsRef.current = []; marksRef.current = [];
      for (const sr of indSeries.current.values()) sr.setData([]);
      putCandles([]); // and the old market's candles, so the new name never sits above the old market's prices
      dirty.current++;
    }
    const memKey = `${getState().settings.feedMode}|${panel.symbol}|${panel.tf}`;
    const showEnd = () => { if (viewKey.current === key && chartRef.current === chart) chart.timeScale().setVisibleLogicalRange({ from: candlesRef.current.length - 140, to: candlesRef.current.length + ahead() }); };
    const seen = fresh && !replayActive ? lastChart(memKey, TF_SECONDS[panel.tf]) : null;
    let fromMemory = !!seen;
    if (seen) { // this chart was open a little while ago: show it at once, and put the up-to-date candles over it when they come
      loadedKey.current = key; putCandles(seen); setLast(seen[seen.length - 1]); setErr('');
      chart.priceScale('right').applyOptions({ autoScale: true }); showEnd(); setTimeout(() => { if (fromMemory) showEnd(); }, 350); setVer((v) => v + 1);
    }
    if (fresh && !seen) setLast(null); // nor may the old market's last price stay in the heading under the new name while a slow broker answers
    setCatching(!!seen);
    let cancelled = false;
    fetchCandles(panel.symbol, panel.tf, { count: 600, asof: replayActive ? cursor : undefined, live: true })
      .then((data) => {
        if (cancelled) return;
        setErr('');
        // "fresh" must be judged against the candles really in memory: if the market changed and this load was restarted
        // before the first one came back, the candles in memory are still the old market's and must not be merged in
        const fresh = loadedKey.current !== key;
        loadedKey.current = key;
        const keepOlder = !fresh && rawRef.current.length ? rawRef.current.filter((c) => data.length && c.time < data[0].time) : [];
        const was = candlesRef.current.length, view = fromMemory ? chart.timeScale().getVisibleLogicalRange() : null;
        const merged = fromMemory ? freshen(rawRef.current, data, mergeCandles) : replayActive ? mergeCandles(keepOlder, data) : fresh ? data : mergeCandles(rawRef.current, data); // refill after a gap keeps what we had and adds what was missed
        if (isShareSymbol(panel.symbol) && merged.length) setShareDp(shareDigits(merged[merged.length - 1].close));
        putCandles(merged); const now = candlesRef.current.length;
        setLast(merged[merged.length - 1] || null);
        if (fresh) {
          const toEnd = showEnd;
          chart.priceScale('right').applyOptions({ autoScale: true }); // a scale squashed by hand on the last market must not carry over
          toEnd();
          setTimeout(toEnd, 350); // again once the pane has settled, in case the layout was still resizing
        }
        if (view && Math.abs(view.to - (was + ahead())) < 3) chart.timeScale().setVisibleLogicalRange({ from: now - (was - view.from), to: now + ahead() }); // still at the newest candle: stay there
        if (!fromMemory) otherRef.current.clear();
        fromMemory = false; setCatching(false);
        setVer((v) => v + 1);
      })
      .catch((e) => { if (!cancelled) { setErr(String(e.message || e)); if (loadedKey.current !== key) { loadedKey.current = key; putCandles([]); setLast(null); } } });
    return () => { cancelled = true; if (!replayActive && !fromMemory && loadedKey.current === key) keepChart(memKey, rawRef.current); };
  }, [panel.symbol, panel.tf, replayActive, cursor, feedEpoch]);

  const pastSeen = useRef('');
  useEffect(() => { // a finished trade picked in the history: bring it into the middle of the chart once its candles are there
    if (!pastTrade) { pastSeen.current = ''; return; }
    if (!active || pastTrade.symbol !== panel.symbol || pastSeen.current === pastTrade.id || loadedKey.current !== viewKey.current || !candlesRef.current.length) return;
    const t = window.setTimeout(() => {
      const c = candlesRef.current, chart = chartRef.current; if (!chart || !c.length) return;
      const at = (time: number) => { let i = c.findIndex((x) => x.time > time); if (i < 0) i = c.length; return Math.max(0, i - 1); }, a = at(pastTrade.opened ?? pastTrade.closed), b = at(pastTrade.closed), room = Math.max(35, b - a);
      pastSeen.current = pastTrade.id; chart.priceScale('right').applyOptions({ autoScale: true }); chart.timeScale().setVisibleLogicalRange({ from: a - room, to: b + room });
    }, 600); // after a newly opened market has settled at its latest candle
    return () => clearTimeout(t);
  }, [pastTrade, active, panel.symbol, panel.tf, ver]);
  // a drawing picked in the list: bring it into view, once
  useEffect(() => {
    if (!goTo || !active || goTo.symbol !== panel.symbol || went.current === goTo.n || loadedKey.current !== viewKey.current || !candlesRef.current.length) return;
    const chart = chartRef.current, c = candlesRef.current, d = getState().drawings.find((x) => x.id === goTo.id); if (!chart || !d) return;
    went.current = goTo.n;
    const at = (time: number) => { let i = c.findIndex((x) => x.time > time); if (i < 0) i = c.length; return Math.max(0, i - 1); }, times = d.points.map((p) => p.time), a = at(Math.min(...times)), b = at(Math.max(...times));
    const r = chart.timeScale().getVisibleLogicalRange(), long = TOOL[d.type].n === 1 && d.type !== 'vline' && d.type !== 'text'; // a level runs on to today: the newest candles are the place to see it
    if (long) chart.timeScale().scrollToRealTime();
    else if (!r || a < r.from || b > r.to) { const room = Math.max(35, b - a); chart.timeScale().setVisibleLogicalRange({ from: a - room, to: b + room }); }
    chart.priceScale('right').applyOptions({ autoScale: true });
    if (Math.max(...times) < c[0].time) toast('It was drawn further back than this chart has loaded. Scroll left to reach it');
  }, [goTo, active, panel.symbol, panel.tf, ver]);

  const firedSeen = useRef('');
  useEffect(() => { // a strategy's signal: zoom in until its candle, entry and stop are easy to see, once its candles are there
    if (!fired) { firedSeen.current = ''; return; }
    if (fired.symbol !== panel.symbol || fired.tf !== panel.tf || firedSeen.current === fired.key || loadedKey.current !== viewKey.current || !candlesRef.current.length) return;
    const t = window.setTimeout(() => { 
      const show = () => { const c = candlesRef.current, chart = chartRef.current, at = c.findIndex((x) => x.time === fired.time); if (!chart || at < 0) return; firedSeen.current = fired.key; chart.priceScale('right').applyOptions({ autoScale: true }); chart.timeScale().setVisibleLogicalRange({ from: at - 45, to: c.length + 14 }); };
      show();
      // a chart that is still loading jumps back to its usual 140 candles: zoom in again, but only from exactly that view, so nobody's own scrolling is undone
      for (const ms of [500, 1200, 2500, 4000]) setTimeout(() => { const r = chartRef.current?.timeScale().getVisibleLogicalRange(), n = candlesRef.current.length; if (r && live.current.fired?.key === fired.key && firedSeen.current === fired.key && Math.abs(r.to - (n + 6)) < 1.5 && Math.abs(r.to - r.from - 146) < 3) show(); }, ms);
    }, 700);
    return () => clearTimeout(t);
  }, [fired, panel.symbol, panel.tf, ver]);

  // ---- live candle
  useEffect(() => onMessage((m) => {
    if (m.t !== 'bar' || m.symbol !== panel.symbol || m.tf !== panel.tf || live.current.replay?.active) return;
    const c = rawRef.current, bar = m.bar as Candle, series = seriesRef.current;
    tickAt.current = Date.now();
    if (!series || !c.length || bar.time < c[c.length - 1].time) return;
    const isNew = bar.time !== c[c.length - 1].time; // a candle we did not have yet: today's candle arriving, or a new one starting
    if (isNew) c.push(bar); else c[c.length - 1] = bar;
    if (isBrick(styleRef.current)) { // a brick needs a finished candle; until then only the live price line moves
      if (isNew) { const chart = chartRef.current, was = candlesRef.current.length, r = chart?.timeScale().getVisibleLogicalRange(); putCandles(c); const n = candlesRef.current.length; if (r && r.to >= was) chart!.timeScale().setVisibleLogicalRange({ from: r.from + n - was, to: r.to + n - was }); }
      else liveLine.current?.applyOptions({ price: bar.close });
    } else {
      const own = styleRef.current === 'heikin' ? heikinAshi(c) : c; series.update(shownItem(own, own.length - 1));
      skinRef.current?.update(bar);
    }
    setLast(bar);
    dirty.current++;
    if (isNew) { if (verTimer.current) { window.clearTimeout(verTimer.current); verTimer.current = 0; } setVer((v) => v + 1); } // indicators catch up at once, not after the usual pause
    else bumpVerSoon();
  }), [panel.symbol, panel.tf]);

  // ---- indicators
  useEffect(() => {
    const chart = chartRef.current, candles = candlesRef.current; if (!chart) return;
    let cancelled = false;
    const key = viewKey.current;
    if (loadedKey.current !== key) return; // the new market's candles are still loading: wait for them, never draw from the old market's
    const on = drawnOnce(indicators.filter((i) => PLUGINS[i.plugin])); // extra copies of the levels or of our own set are not drawn again
    (async () => {
      const need = new Map<Tf, number>();
      for (const i of on) for (const t of PLUGINS[i.plugin].needs?.({ ...defaultParams(PLUGINS[i.plugin]), ...i.params }, panel.tf) || []) need.set(t, Math.max(need.get(t) || 0, PLUGINS[i.plugin].needsCount || (t === 'D' || t === 'W' ? 400 : 1500)));
      for (const [t, count] of need) {
        const hit = otherRef.current.get(t);
        if (hit && hit.symbol === panel.symbol && Date.now() - hit.at < 60000 && (hit.count || 0) >= count) continue;
        let data: Candle[] = [];
        try { data = await sharedCandles(panel.symbol, t, count, replayActive ? cursor : undefined); } catch { /* drawn without this timeframe */ }
        // the market or timeframe changed while this was loading: these candles belong to the old chart, so they must not be kept
        // (a run that was only overtaken by a newer one on the SAME chart still keeps what it loaded, or a busy market would never finish)
        if (viewKey.current !== key) return;
        otherRef.current.set(t, { at: Date.now(), count, data, symbol: panel.symbol });
      }
      if (cancelled || viewKey.current !== key || !chartRef.current) return;
      const wanted = new Map<string, { color: string; pane: number; points: LineOut['points']; dashed?: boolean; bars?: LineOut['bars']; guides?: number[]; title: string }>();
      const levels: LevelOut[] = [];
      const boxes: BoxOut[] = [];
      const segments: SegmentOut[] = [];
      const marks: MarkOut[] = [];
      const subIds: string[] = [];
      for (const i of on) {
        const plugin = PLUGINS[i.plugin];
        let out;
        try {
          out = plugin.compute({ symbol: panel.symbol, tf: panel.tf, candles, params: wholeParams(plugin, { ...defaultParams(plugin), ...i.params }), other: (t) => otherRef.current.get(t)?.data || [], session: { tz: settings.sessionTimezone, open: settings.sessionOpen, close: settings.sessionClose } });
        } catch { continue; }
        let pane = 0;
        if (out.lines?.some((l) => l.pane === 'sub')) { subIds.push(i.id); pane = subIds.length; }
        for (const l of out.lines || []) wanted.set(`${i.id}:${l.name}`, { color: l.color, pane: l.pane === 'sub' ? pane : 0, points: l.points, dashed: l.dashed, bars: l.bars, guides: out.guides, title: l.title ?? l.name });
        levels.push(...(out.levels || []));
        boxes.push(...(out.boxes || []));
        segments.push(...(out.segments || []));
        marks.push(...(out.marks || []));
      }
      levelsRef.current = levels;
      const real = rawRef.current, end = real[real.length - 1];
      setStory(end ? storyOf(closedOnly(real, panel.tf, replayActive && cursor ? cursor : Date.now() / 1000), panel.tf, end.close, levels.filter((l) => l.label && / (support|resistance)$/.test(l.label) && (l.to === undefined || l.to > end.time)).map((l) => ({ price: l.price, name: l.label })), live.current.digits, live.current.settings.timezone) : null);
      boxesRef.current = boxes;
      segmentsRef.current = segments;
      marksRef.current = marks;
      const sig = subIds.join(',');
      if (sig !== subSig.current) { for (const s of indSeries.current.values()) chart.removeSeries(s); indSeries.current.clear(); subSig.current = sig; }
      for (const [k, s] of indSeries.current) if (!wanted.has(k)) { chart.removeSeries(s); indSeries.current.delete(k); }
      for (const [k, w] of wanted) {
        let s = indSeries.current.get(k);
        if (!s) {
          const fixed = w.bars;
          s = fixed ? chart.addSeries(HistogramSeries, { color: w.color, base: 0, priceLineVisible: false, lastValueVisible: w.pane > 0, title: w.title, priceFormat: { type: 'price', precision: 0, minMove: 1 }, autoscaleInfoProvider: () => ({ priceRange: { minValue: fixed[0], maxValue: fixed[1] } }) }, w.pane)
            : chart.addSeries(LineSeries, { color: w.color, lineWidth: 1.5 as LineWidth, lineStyle: w.dashed ? 2 : 0, priceLineVisible: false, lastValueVisible: w.pane > 0, crosshairMarkerVisible: false, title: w.pane > 0 ? w.title : '' }, w.pane);
          if (w.pane > 0) for (const g of w.guides || []) s.createPriceLine({ price: g, color: '#888888', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' });
          indSeries.current.set(k, s);
        } else s.applyOptions({ color: w.color });
        const places = isBrick(styleRef.current) ? new Set(candles.map((k) => k.time)) : null; // on a price-built chart a point between bricks would open a gap in it
        s.setData((places ? w.points.filter((p) => places.has(p.time)) : w.points).map((p) => ({ time: p.time as UTCTimestamp, value: p.value, ...(w.bars && p.color ? { color: p.color } : {}) })));
      }
      const panes = chart.panes();
      for (let p = 1; p < panes.length; p++) panes[p].setHeight(Math.max(70, Math.round((wrapRef.current?.clientHeight || 400) * 0.18)));
      dirty.current++;
    })();
    return () => { cancelled = true; };
  }, [indicators, ver, panel.symbol, panel.tf, settings.sessionTimezone, settings.sessionOpen, settings.sessionClose]);

  // ---- measuring-engine overlay (optional)
  useEffect(() => {
    if (!showMeasures) { measuresRef.current = null; dirty.current++; return; }
    let cancelled = false;
    get<Analysis>(`/api/measure?symbol=${encodeURIComponent(panel.symbol)}&tf=${panel.tf}${replayActive ? `&asof=${cursor}` : ''}`)
      .then((a) => { if (!cancelled) { measuresRef.current = a; dirty.current++; } }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [showMeasures, ver, panel.symbol, panel.tf]);

  // ---- "what happened after similar past moments" cone (optional)
  // leave room to the right for the cone. Only when the switch changes: setting this moves the chart back to the latest candle, so doing it on every price update would undo any scroll back through history
  useEffect(() => { chartRef.current?.timeScale().applyOptions(showOutlook ? { rightOffsetPixels: undefined, rightOffset: 26 } : strip !== 'none' ? { rightOffsetPixels: strip === 'full' ? 150 : 96 } : { rightOffsetPixels: undefined, rightOffset: 6 }); }, [showOutlook, strip]);
  useEffect(() => {
    if (!showOutlook) { outlookRef.current = null; dirty.current++; return; }
    let cancelled = false;
    get<{ outlook: Outlook | null }>(`/api/outlook?symbol=${encodeURIComponent(panel.symbol)}&tf=${panel.tf}${replayActive ? `&asof=${cursor}` : ''}`)
      .then((a) => { if (!cancelled) { outlookRef.current = a.outlook; dirty.current++; } }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [showOutlook, ver, panel.symbol, panel.tf]);

  // ---- linked crosshair
  useEffect(() => {
    const chart = chartRef.current, series = seriesRef.current; if (!chart || !series) return;
    // a chart that is not on screen (a phone shows one at a time) has no size, and the chart library throws if asked to place a crosshair on it
    if (!wrapRef.current?.offsetParent) return;
    try {
      if (!crosshair || !linkCrosshair) { if (!crosshair || crosshair.from !== index) { chart.clearCrosshairPosition(); timerRef.current?.cross(null); } return; }
      if (crosshair.from === index) return;
      const c = candlesRef.current; if (!c.length) return;
      let lo = 0, hi = c.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m].time <= crosshair.time) lo = m; else hi = m - 1; }
      if (c[lo].time > crosshair.time) { chart.clearCrosshairPosition(); timerRef.current?.cross(null); return; }
      chart.setCrosshairPosition(crosshair.price, c[lo].time as UTCTimestamp, series);
    } catch { /* a linked crosshair is a nicety: never let it take the screen down */ }
  }, [crosshair, linkCrosshair]);

  useEffect(() => { if (draft.current?.type !== tool) { draft.current = null; stroke.current = []; if (getState().drafted) set({ drafted: 0 }); } dirty.current++; }, [tool]);

  // ---- paint the overlay
  function paint() {
    const cv = canvasRef.current, chart = chartRef.current, el = wrapRef.current;
    if (!cv || !chart || !el || !seriesRef.current) return;
    const L = live.current;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(el.clientWidth * dpr) || cv.height !== Math.round(el.clientHeight * dpr)) { cv.width = Math.round(el.clientWidth * dpr); cv.height = Math.round(el.clientHeight * dpr); }
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, el.clientWidth, el.clientHeight);
    const c = candlesRef.current; if (!c.length) return;
    const v = view();
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, v.w, v.h); ctx.clip();
    ctx.font = '500 13px Boobook Sans, Segoe UI, sans-serif';
    const S = L.settings, tfSec = TF_SECONDS[L.panel.tf];

    // cash-session open / close lines
    if (S.showSession && !cleanRef.current && tfSec <= 3600) {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (r) {
        const i0 = Math.max(0, Math.floor(r.from)), i1 = Math.min(c.length - 1, Math.ceil(r.to));
        if (i1 >= i0) {
          const sess = sessionsBetween(c[i0].time, c[i1].time + tfSec * 20, S.sessionTimezone, S.sessionOpen, S.sessionClose);
          ctx.strokeStyle = S.colors.session; ctx.fillStyle = '#ffffff'; ctx.lineWidth = 1;
          for (const s of sess.slice(-40)) {
            const xo = v.x(s.open), xc = v.x(s.close);
            const roomy = xo !== null && xc !== null && Math.abs(xc - xo) > 120; // only label when the lines are far enough apart to read
            for (const [t, x, name] of [[s.open, xo, 'ASX open'], [s.close, xc, 'ASX close']] as const) {
              if (x === null || x < 0 || x > v.w) continue;
              ctx.setLineDash(name === 'ASX open' ? [] : [4, 4]);
              ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, v.h); ctx.stroke();
              ctx.setLineDash([]);
              if (roomy) ctx.fillText(`${name} ${formatTime(t, S.timezone, false)}`, x + 3, 12);
            }
          }
        }
      }
    }
    // indicator line segments (automatic trend lines)
    let run: { x: number; y: number; slope: number } | null = null, ended: number | null = null; // where the line being drawn first comes into view: its name goes there
    const tagsWanted: { x: number; y: number; slope: number; text: string; under?: boolean }[] = []; // written after the price labels, so neither sits on the other
    for (const g of cleanRef.current ? [] : segmentsRef.current) {
      const xa = v.x(g.from.time), ya = v.y(g.from.price), xb = v.x(g.to.time), yb = v.y(g.to.price);
      if (xa === null || ya === null || xb === null || yb === null || xb === xa) continue;
      const slope = (yb - ya) / (xb - xa), xe = g.extend ? v.w : xb, ye = ya + slope * (xe - xa);
      if (ended !== xa || g.alone) run = null; ended = xb; if (!run && xe > 4) { const x = Math.max(4, xa); run = { x, y: ya + slope * (x - xa), slope }; }
      ctx.strokeStyle = g.color; ctx.lineWidth = g.width ?? 1.25;
      if (g.dashed) { ctx.setLineDash([9, 6]); ctx.lineDashOffset = xa * Math.hypot(1, slope); } // carried on from piece to piece, so many short pieces still read as one dashed line
      ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(xe, ye); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
      ctx.fillStyle = g.color; if (!g.noDots) for (const [x, y] of [[xa, ya], [xb, yb]]) { ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill(); }
      if (g.label && run && !tagsWanted.some((q) => q.text === g.label && Math.abs(q.y - run!.y) < 1)) tagsWanted.push({ ...run, text: g.label, under: g.under }); // once, even when the same line is saved twice
    }
    // indicator marks (candlestick patterns, counts): an arrow on the candle, with its text when there is room
    if (!cleanRef.current && marksRef.current.length) {
      const sp = chart.timeScale().options().barSpacing, used: { x: number; y: number }[] = [];
      ctx.font = '500 11px Boobook Sans, Segoe UI, sans-serif';
      for (const m of marksRef.current) {
        const x = v.x(m.time), y0 = v.y(m.price); if (x === null || y0 === null || x < 0 || x > v.w) continue;
        const d = m.above ? -1 : 1, y = y0 + d * 6;
        ctx.fillStyle = m.color; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 4, y + d * 6); ctx.lineTo(x + 4, y + d * 6); ctx.closePath(); ctx.fill();
        if (sp < 5) continue; // zoomed far out: arrows only
        const w = ctx.measureText(m.text).width; let ty = y + d * 9 + (m.above ? 0 : 9);
        while (used.some((u) => Math.abs(u.x - x) < w + 4 && Math.abs(u.y - ty) < 12)) ty += d * 12; // stack texts that would overlap
        used.push({ x, y: ty });
        ctx.fillStyle = '#ffffff'; ctx.fillText(m.text, x - w / 2, ty);
      }
      ctx.font = '500 13px Boobook Sans, Segoe UI, sans-serif';
    }
    // indicator boxes (fair value gaps, order blocks)
    for (const b of cleanRef.current ? [] : boxesRef.current) {
      const y1 = v.y(b.top), y2 = v.y(b.bottom); if (y1 === null || y2 === null) continue;
      const x1 = Math.max(0, v.x(b.from) ?? 0), x2 = Math.min(v.w, b.to !== undefined ? v.x(b.to) ?? v.w : v.w);
      if (x2 <= x1) continue;
      const h = Math.max(2, y2 - y1);
      ctx.globalAlpha = b.faded ? 0.09 : 0.24; ctx.fillStyle = b.color; ctx.fillRect(x1, y1, x2 - x1, h);
      ctx.strokeStyle = b.color; ctx.lineWidth = 1;
      if (b.border) { ctx.globalAlpha = b.faded ? 0.6 : 1; if (b.dashed) ctx.setLineDash([6, 4]); ctx.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 1, h - 1); ctx.setLineDash([]); }
      if (b.midline && h > 5) { ctx.globalAlpha = b.faded ? 0.5 : 0.9; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(x1, y1 + h / 2); ctx.lineTo(x2, y1 + h / 2); ctx.stroke(); ctx.setLineDash([]); }
      ctx.globalAlpha = 1;
      if (x2 - x1 > ctx.measureText(b.label).width + 10) { ctx.fillStyle = '#ffffff'; ctx.fillText(b.label, x1 + 4, h >= 14 ? y1 + 12 : y1 - 3); } // label sits at the start of the box, clear of the price labels on the right
    }
    // while a grade is being explained, only what it is about is labelled: the usual level lines step aside on that chart
    const explaining = !!L.gradeShow?.side && marksFor(L.gradeShow.side.marks, L.panel.tf).length > 0;
    // indicator levels (previous day/week, first hour, gap)
    const levelLabels: { y: number; x1: number; x2: number; txt: string; color: string }[] = [];
    for (const lv of explaining ? [] : levelsRef.current) {
      const y = v.y(lv.price); if (y === null) continue;
      const x1 = Math.max(0, v.x(lv.from) ?? 0), x2 = Math.min(v.w, lv.to !== undefined ? v.x(lv.to) ?? v.w : v.w);
      if (x2 < 0 || x1 > v.w || x2 <= x1) continue;
      ctx.strokeStyle = lv.color; ctx.lineWidth = lv.width ?? (lv.solid ? 1.5 : 1); ctx.setLineDash(lv.solid ? [] : [2, 3]);
      const yl = crisp(y, ctx.lineWidth); ctx.beginPath(); ctx.moveTo(x1, yl); ctx.lineTo(x2, yl); ctx.stroke(); ctx.setLineDash([]);
      const current = lv.to === undefined || lv.to > c[c.length - 1].time; // only the newest of each level gets a text label, older ones stay as plain lines
      if (current && lv.label) levelLabels.push({ y, x1, x2: Math.min(x2, v.w), color: lv.color, txt: `${lv.label} ${lv.price.toFixed(L.digits)}` });
    }
    // labels: at the left end of their line, clear of the newest candles and of the stop and target labels, and ones that sit on top of each other share a line
    levelLabels.sort((a, b) => a.y - b.y);
    const placed: typeof levelLabels = [];
    for (const l of levelLabels) { const last = placed[placed.length - 1]; if (last && l.y - last.y < 15 && Math.abs(l.x1 - last.x1) < 40) last.txt += ` · ${l.txt}`; else placed.push({ ...l }); }
    // every label gets a dark plate, so candles and lines never run through the words
    const plates: { x: number; y: number; w: number }[] = [];
    const write = (text: string, x: number, y: number, w: number) => { plates.push({ x, y, w }); ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillRect(x - 3, y - 11, w + 6, 14); ctx.fillStyle = '#ffffff'; ctx.fillText(text, x, y); };
    const edge = stripRef.current === 'full' ? placed.filter((l) => l.y >= 0 && l.y <= v.h && l.x2 >= v.w - 1) : [], edgeTags = edge.map((l) => ({ text: l.txt, y: l.y, color: l.color }));
    for (const l of placed) {
      if (l.y > v.h || l.y < 0 || edge.includes(l)) continue; // its line is off the chart: half a label helps nobody
      const w = ctx.measureText(l.txt).width; write(l.txt, Math.max(3, Math.min(l.x1 + 4, v.w - w - 4)), l.y < 14 ? l.y + 13 : l.y - 4, w);
    }
    for (const t of tagsWanted) {
      const w = ctx.measureText(t.text).width, x0 = Math.max(4, t.x), away = t.under || t.slope < 0 ? [14, -6] : [-6, 14];
      const free = (x: number, y: number) => y > 11 && y < v.h - 2 && !plates.some((q) => Math.abs(q.y - y) < 14 && x < q.x + q.w + 7 && x + w + 7 > q.x);
      // beside the line where it comes into view if there is room, on its other side if not, then further along it
      for (let x = x0, k = 0; k < 60 && x < v.w - w - 6; k++, x += 12) {
        const y = t.y + t.slope * (x - x0), at = away.find((d) => free(x, y + d));
        if (at !== undefined) { write(t.text, x, y + at, w); break; }
      }
    }
    // measuring engine overlay
    const M = measuresRef.current;
    if (L.showMeasures && M && M.tf === L.panel.tf) {
      for (const m of M.measures) {
        if (m.type === 'zone' && m.top !== undefined && m.bottom !== undefined) {
          const y1 = v.y(m.top), y2 = v.y(m.bottom), x1 = v.x(m.anchors[0].time);
          if (y1 !== null && y2 !== null && x1 !== null) { ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(x1, y1, v.w - x1, Math.max(2, y2 - y1)); ctx.fillStyle = '#ffffff'; ctx.fillText(`${m.subtype} zone ${m.score}`, Math.max(x1 + 3, 3), y1 - 2); }
        } else if (m.type === 'trendline') {
          const a = m.anchors[0], b = m.anchors[1], xa = v.x(a.time), ya = v.y(a.price), xb = v.x(b.time), yb = v.y(b.price);
          if (xa !== null && ya !== null && xb !== null && yb !== null && xb !== xa) { const sl = (yb - ya) / (xb - xa); ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xa, ya); ctx.lineTo(v.w, ya + sl * (v.w - xa)); ctx.stroke(); }
        }
      }
      ctx.fillStyle = '#ffffff';
      for (const s of M.swings) {
        const x = v.x(s.time), y = v.y(s.price); if (x === null || y === null) continue;
        const d = s.kind === 'high' ? -1 : 1;
        ctx.beginPath(); ctx.moveTo(x, y + d * 4); ctx.lineTo(x - 4, y + d * 11); ctx.lineTo(x + 4, y + d * 11); ctx.closePath(); ctx.fill();
      }
    }
    // typical path after similar past moments: shaded middle half and a dashed middle line
    const O = outlookRef.current;
    if (O && O.tf === L.panel.tf && O.cone.length) {
      const s = TF_SECONDS[O.tf], t0 = O.lastTime, x0 = v.x(t0), y0 = v.y(O.lastClose);
      const pt = (step: number, price: number) => { const x = v.x(t0 + step * s), y = v.y(price); return x === null || y === null ? null : [x, y] as const; };
      const upper = O.cone.map((k) => pt(k.step, k.p75)), lower = O.cone.map((k) => pt(k.step, k.p25)), mid = O.cone.map((k) => pt(k.step, k.p50));
      if (x0 !== null && y0 !== null && ![...upper, ...lower, ...mid].includes(null)) {
        ctx.beginPath(); ctx.moveTo(x0, y0); for (const p of upper) ctx.lineTo(p![0], p![1]); for (const p of [...lower].reverse()) ctx.lineTo(p![0], p![1]); ctx.closePath();
        ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x0, y0); for (const p of mid) ctx.lineTo(p![0], p![1]); ctx.setLineDash([5, 4]); ctx.strokeStyle = '#ffffff'; ctx.stroke(); ctx.setLineDash([]);
        const end = upper[upper.length - 1]!; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'right'; ctx.fillText(`past look-alikes (${O.sample})`, end[0], end[1] - 5); ctx.textAlign = 'left';
      }
    }
    // the bot's trades (view only): entry, stop and target of open positions and waiting orders, plus recent fills
    if (L.showBot && L.botTrades && !L.replay?.active) {
      const BUY = '#4ade80', SELL = '#ff7b7b', ENTRY = '#ffffff';
      let thick = false;
      const hl = (price: number, from: number, color: string, dash: number[], text: string) => {
        const y = v.y(price); if (y === null) return;
        const x1 = Math.max(0, v.x(from) ?? 0); if (x1 > v.w) return;
        ctx.strokeStyle = color; ctx.lineWidth = thick ? 2 : 1.25; ctx.setLineDash(dash);
        const yl = crisp(y, ctx.lineWidth); ctx.beginPath(); ctx.moveTo(x1, yl); ctx.lineTo(v.w, yl); ctx.stroke(); ctx.setLineDash([]);
        if (y > -4 && y < v.h + 18) tradeTags.push({ text, y, color });
      };
      const tradeTags: { text: string; y: number; color: string }[] = []; // painted after all the lines, moved apart where they would cover each other
      for (const p of L.botTrades.positions) {
        if (p.symbol !== L.panel.symbol) continue;
        const picked = p.id === L.focusTrade;
        if (picked) {   // the trade picked in the trades panel: shade the risk and the reward, and say how far each is
          const ye = v.y(p.price), x1 = Math.max(0, v.x(p.openedAt) ?? 0);
          const band = (to: number | undefined, fill: string) => { const y = to === undefined ? null : v.y(to); if (ye === null || y === null || x1 > v.w) return; ctx.fillStyle = fill; ctx.fillRect(x1, Math.min(ye, y), v.w - x1, Math.abs(y - ye)); };
          band(p.stopLoss, 'rgba(255,123,123,0.16)'); band(p.takeProfit, 'rgba(74,222,128,0.16)');
        }
        const who = p.label === 'Boobook' ? 'MY' : 'OTHER'; // placed by hand from Boobook = yours; anything else was placed somewhere else (a bot, the broker's app)
        const what = p.kind === 'position' ? `${who} ${p.side === 'buy' ? 'LONG' : 'SHORT'}` : `${who} ${(p.orderType || 'order').toUpperCase()} ${p.side.toUpperCase()} (waiting)`;
        thick = picked;
        const now = getState().prices[p.symbol] ?? candlesRef.current[candlesRef.current.length - 1]?.close; // how far price has to go from here, not from the entry
        const away = (to: number) => picked && now !== undefined ? ` (${Math.abs(to - now).toFixed(L.digits)} away${about(p, to)})` : '';
        hl(p.price, p.openedAt, ENTRY, p.kind === 'position' ? [] : [2, 4], picked ? `${what} ${p.volume} @ ${p.price.toFixed(L.digits)}` : p.kind === 'position' ? what : `${who} ${(p.orderType || 'order').toUpperCase()}`);
        const td = tradeDrag.current && tradeDrag.current.id === p.id ? tradeDrag.current : null; // a line being dragged shows where it would go
        const sl = td?.which === 'stop' ? td.price : p.stopLoss, tp = td?.which === 'target' ? td.price : p.takeProfit;
        const hint = who === 'MY' && L.settings.trading?.enabled ? ' ↕' : ''; // your own lines can be dragged
        if (sl !== undefined) hl(sl, p.openedAt, SELL, td?.which === 'stop' ? [2, 3] : [6, 4], !picked && !td ? `Stop${hint}` : `${who} ${p.trailing ? 'trailing ' : ''}stop ${sl.toFixed(L.digits)}${td?.which === 'stop' ? ` (was ${td.orig.toFixed(L.digits)})` : away(sl) + hint}`);
        if (tp !== undefined) hl(tp, p.openedAt, BUY, td?.which === 'target' ? [2, 3] : [6, 4], !picked && !td ? `Target${hint}` : `${who} target ${tp.toFixed(L.digits)}${td?.which === 'target' ? ` (was ${td.orig.toFixed(L.digits)})` : away(tp) + hint}`);
        thick = false;
      }
      edgeTags.push(...tradeTags);
      for (const d of L.botTrades.deals) {
        if (d.symbol !== L.panel.symbol || d.positionId === L.pastTrade?.id) continue;
        const x = v.x(d.time), y = v.y(d.price); if (x === null || y === null || x < 0 || x > v.w) continue;
        const up = d.side === 'buy' ? 1 : -1; // buys point up from below the price, sells point down from above
        ctx.fillStyle = d.side === 'buy' ? BUY : SELL; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, y + up * 3); ctx.lineTo(x - 5, y + up * 12); ctx.lineTo(x + 5, y + up * 12); ctx.closePath(); ctx.fill(); ctx.stroke();
        if (d.positionId === L.focusTrade) ctx.fillStyle = '#ffffff', ctx.fillText(d.closing ? 'exit' : 'entry', x - 12, y + up * 14 + (up > 0 ? 12 : -4));
      }
    }
    // names of levels and trades, in one column beside the price scale so nothing covers the candles or another name
    spread(edgeTags.map((t) => t.y), 18, v.h - 9).forEach((y, i) => {
      const { text, color } = edgeTags[i], tw = ctx.measureText(text).width;
      ctx.fillStyle = '#000000'; ctx.fillRect(v.w - tw - 15, y - 9, tw + 15, 18); ctx.fillStyle = color; ctx.fillRect(v.w - tw - 13, y - 7, 3, 14);
      ctx.fillStyle = '#ffffff'; ctx.fillText(text, v.w - tw - 5, y + 4.5);
    });
    // a finished trade picked in the history: entry, exit, the move between them and what it made
    const past = L.pastTrade;
    if (past && past.symbol === L.panel.symbol && !L.replay?.active && candlesRef.current.length) {
      const c = candlesRef.current, on = (time: number) => { let i = c.length - 1; while (i > 0 && c[i].time > time) i--; return v.x(c[i].time); }; // the candle it happened in, whatever the timeframe
      const buy = past.side === 'long', made = past.net ?? (past.exit - past.entry) * (buy ? 1 : -1), good = made >= 0, tint = good ? '#4ade80' : '#ff7b7b', xo = past.opened && past.opened >= c[0].time ? on(past.opened) : null, xc = past.closed >= c[0].time ? on(past.closed) : null, ye = v.y(past.entry), yx = v.y(past.exit);
      const arrow = (x: number, y: number, up: number, words: string) => {
        ctx.fillStyle = up > 0 ? '#4ade80' : '#ff7b7b'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y + up * 3); ctx.lineTo(x - 7, y + up * 16); ctx.lineTo(x + 7, y + up * 16); ctx.closePath(); ctx.fill(); ctx.stroke();
        const w = ctx.measureText(words).width, tx = Math.max(4, Math.min(x - w / 2, v.w - w - 6)), ty = y + (up > 0 ? 31 : -21); ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.fillRect(tx - 3, ty - 12, w + 6, 16); ctx.fillStyle = '#ffffff'; ctx.fillText(words, tx, ty);
      };
      if (xo !== null && xc !== null && ye !== null && yx !== null) { ctx.strokeStyle = tint; ctx.lineWidth = 1.5; ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.moveTo(xo, ye); ctx.lineTo(xc, yx); ctx.stroke(); ctx.setLineDash([]); }
      if (xo !== null && ye !== null) arrow(xo, ye, buy ? 1 : -1, `${buy ? 'Bought' : 'Sold'} ${past.entry.toFixed(L.digits)}`);
      if (xc !== null && yx !== null) arrow(xc, yx, buy ? -1 : 1, `Closed ${past.exit.toFixed(L.digits)}${past.pct !== undefined ? `  ${past.pct > 0 ? '+' : ''}${past.pct.toFixed(2)}%` : ''}`);
    }
    // where a strategy fired: its candle, its entry and its stop
    const fd = L.fired;
    if (fd && fd.symbol === L.panel.symbol && fd.tf === L.panel.tf && !L.replay?.active) {
      const x = v.x(fd.time), k = candlesRef.current.find((q) => q.time === fd.time), ye = v.y(fd.entry), ys = v.y(fd.stop), from = Math.max(0, x ?? 0);
      const tip = k ? v.y(fd.long ? k.low : k.high) : null, clear = tip === null ? null : fd.long ? tip + 34 : tip - 24; // the words for the stop stay clear of the arrow
      const line = (y: number | null, col: string, words: string) => {
        if (y === null) return; ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.moveTo(from, crisp(y, 1.5)); ctx.lineTo(v.w, crisp(y, 1.5)); ctx.stroke(); ctx.setLineDash([]);
        const w = ctx.measureText(words).width, tx = Math.max(4, Math.min(from + 8, v.w - w - 8)), stop = col === '#ff7b7b', usual = y + ((ye ?? 0) <= (ys ?? 0) === stop ? 16 : -7), ty = stop && clear !== null ? (fd.long ? Math.max(usual, clear) : Math.min(usual, clear)) : usual; ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.fillRect(tx - 3, ty - 12, w + 6, 16); ctx.fillStyle = '#ffffff'; ctx.fillText(words, tx, ty);
      };
      if (k && x !== null) { const up = fd.long ? 1 : -1, y = v.y(fd.long ? k.low : k.high); if (y !== null) { ctx.fillStyle = fd.long ? '#4ade80' : '#ff7b7b'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y + up * 4); ctx.lineTo(x - 8, y + up * 19); ctx.lineTo(x + 8, y + up * 19); ctx.closePath(); ctx.fill(); ctx.stroke(); } }
      line(ye, '#4ade80', `${fd.name}: ${fd.long ? 'buy' : 'sell'} ${fd.entry.toFixed(L.digits)}`); line(ys, '#ff7b7b', `Wrong at ${fd.stop.toFixed(L.digits)}`); if (fd.target !== undefined) line(v.y(fd.target), '#7fb0ff', `Target ${fd.target.toFixed(L.digits)}`);
    }
    // big announcements: a small flag along the bottom, under the candle each one came out in
    flagsRef.current = [];
    if (!cleanRef.current && !L.replay?.active && getState().workspace.newsMarks !== false && L.panel.tf !== 'W' && L.panel.tf !== 'M' && !isBrick(styleRef.current)) {
      const ccy = currenciesFor(L.panel.symbol), last = c[c.length - 1].time;
      const at = (time: number) => { if (time < c[0].time) return null; if (time >= last + tfSec) return v.x(time); let lo = 0, hi = c.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m].time <= time) lo = m; else hi = m - 1; } return v.x(c[lo].time); };
      ctx.font = '500 12px Boobook Sans, Segoe UI, sans-serif';
      flagsRef.current = flags(getState().newsMarks.filter((e) => ccy.includes(e.currency)), at, v.w, (t) => ctx.measureText(t).width);
      for (const f of flagsRef.current) {
        const x = Math.max(1, Math.min(f.x - f.w / 2, v.w - f.w - 1));
        ctx.fillStyle = 'rgba(0,0,0,0.88)'; ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x, v.h - 19, f.w, 17, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.fillText(f.label, x + 6, v.h - 6);
      }
      ctx.font = '500 13px Boobook Sans, Segoe UI, sans-serif';
    }
    if (L.gradeShow) paintGrade(ctx, L.gradeShow, v, c[c.length - 1].time, L.digits); // what a checklist grade was based on
    // drawings
    for (const d of seenNow()) {
      paintDrawing(ctx, d, v, d.color || (d.owner === 'ai' ? S.colors.ai : S.colors.user), d.id === L.selected, L.digits, riskMoneyNow(), { ...moneyNow(L.panel.symbol), balance: getState().botTrades?.balance });
    }
    // where the magnet would put the first point
    if (aim.current && !draft.current && live.current.tool !== 'cursor') { const x = v.x(aim.current.time), y = v.y(aim.current.price); if (x !== null && y !== null) { ctx.setLineDash([]); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.stroke(); } }
    // the shape being drawn right now
    const dr = draft.current;
    if (dr && dr.points.length) {
      const pts = dr.hover ? [...dr.points, dr.hover] : dr.points;
      const look = dr.type === 'zoom' ? {} : getState().workspace.penStyle?.[dr.type] ?? {};
      paintDrawing(ctx, { id: 'draft', owner: 'user', symbol: L.panel.symbol, type: dr.type === 'zoom' ? 'rect' : dr.type, points: pts, createdTf: L.panel.tf, ...look, ...(dr.type !== 'zoom' && TOOL[dr.type].words ? { text: '…' } : {}) }, v, look.color || S.colors.user, true, L.digits);
    }
    ctx.restore();
  }

  useEffect(() => { writeOhlc(); }, [last, digits]); // eslint-disable-line react-hooks/exhaustive-deps
  const chg = last ? last.close - last.open : 0;
  const prevClose = useStore((z) => z.prevClose[panel.symbol]);
  const dayChg = last && prevClose && !replayActive ? ((last.close - prevClose) / prevClose) * 100 : null;
  const [over, setOver] = useState(false);
  // news guard: a high-impact release for this market's currency within the next 3 hours (or the last 15 minutes)
  const guard = (() => {
    if (replayActive) return null;
    const ccy = currenciesFor(panel.symbol), now = clock * 60;
    const e = calendar.filter((x) => x.impact === 'High' && ccy.includes(x.currency) && x.time > now - 900 && x.time < now + 3 * 3600).sort((a, b) => a.time - b.time)[0];
    return e ? { currency: e.currency, title: e.title, mins: Math.round((e.time - now) / 60) } : null;
  })();
  return (
    <div className={`pane${active ? ' active' : ''}${over ? ' drop' : ''}`} style={maxPane !== null && maxPane !== index ? { display: 'none' } : undefined}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('text/x-chart')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); const from = Number(e.dataTransfer.getData('text/x-chart')); if (Number.isInteger(from) && from !== index) { e.preventDefault(); setWorkspace((w) => { const t = w.panels[from]; w.panels[from] = w.panels[index]; w.panels[index] = t; }); set({ active: index }); } }}>
      <div className="pane-head" draggable title="Drag onto another chart to swap them. Double-click to make this chart full size." onDragStart={(e) => { e.dataTransfer.setData('text/x-chart', String(index)); e.dataTransfer.effectAllowed = 'move'; }} onDoubleClick={() => set({ maxPane: maxPane === index ? null : index, active: index })}>
        <button className="pane-max" aria-label="Full size" title={maxPane === index ? 'Back to all charts' : 'Make this chart full size'} onClick={() => set({ maxPane: maxPane === index ? null : index, active: index })}>{maxPane === index ? '▣ All charts' : '⤢'}</button>
        <b className="sym"><MarketIcon name={panel.symbol} />{replayActive ? `${panel.symbol} (replay)` : panel.symbol}</b> <span className="tf">{panel.tf}</span>{catching && <span className="catching">Updating…</span>}
        {isShare && <ShareTag symbol={panel.symbol} />}
        <PriceTag symbol={panel.symbol} />
        {!replayActive && <NoteTag symbol={panel.symbol} />}
        {last && <span key={last.close} className={`mono px ${(dayChg ?? chg) >= 0 ? 'up' : 'down'}`}>{last.close.toFixed(digits)}</span>}
        {last && dayChg !== null && <span className={`mono chg ${dayChg >= 0 ? 'up' : 'down'}`} title="Change since yesterday's close">{dayChg >= 0 ? '▲' : '▼'} {Math.abs(dayChg).toFixed(2)}%</span>}
        {brickNote && <span className="brick-note" title="This chart is built from price, not time, from finished candles. The dotted line is the price now. Indicators on it are worked out from the bricks. Change the size in the chart type menu.">{brickNote}</span>}
        {last && <span ref={ohlcRef} className="mono ohlc" title="Open, high, low and close of the candle under the crosshair, or the latest one" />}
        {err ? <span className="err"> {err}</span> : !last && <span className="loading-note"> Loading candles…</span>}
        {guard && <span className={`guard${guard.mins <= 15 ? ' soon' : ''}`} title="A high-impact economic release for this market's currency. Prices can jump around it.">⚠ {guard.currency} {guard.title} {guard.mins > 0 ? `in ${guard.mins >= 60 ? `${Math.floor(guard.mins / 60)} h ${guard.mins % 60} min` : `${guard.mins} min`}` : guard.mins === 0 ? 'now' : `${-guard.mins} min ago`}</span>}
      </div>
      {gradeHere && <GradeBar digits={digits} />}
      {story && storyOn && !gradeHere && <StoryLine s={story} />}
      <div className="pane-chart" data-mark={replayActive ? panel.tf : `${panel.symbol} · ${panel.tf}`} ref={wrapRef} style={{ cursor: tool === 'cursor' ? undefined : 'crosshair' }}>
        <canvas ref={canvasRef} className="overlay" />
        <div ref={tipRef} className="hover-box" aria-hidden="true" />
      </div>
    </div>
  );
}
