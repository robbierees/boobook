// The beginner's chart: a real market, taught one idea at a time. Six steps, each with something to do on the chart, and every answer
// measured from that market's own finished days with the same rules as the full charts.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CandlestickSeries, createChart, LineSeries, type IChartApi, type ISeriesApi, type ISeriesPrimitive, type SeriesAttachedParameter, type Time, type UTCTimestamp } from 'lightweight-charts';
import type { Candle } from '../../shared/types';
import { candleWords } from '../../shared/course';
import { ABOUT, joined, market, type MarketId } from '../../shared/coursedata';
import { readMarket, type MarketRead } from '../../shared/coursechart';
import { closedOnly } from '../../shared/timeframes';
import { fetchCandles } from './api';
import { Waiting } from './analyticsKit';
import { IS_DEMO } from './backend';
import { MarketIcon } from './MarketIcon';
import { setSymbol, useStore } from './store';

interface Scene { bands: { lo: number; hi: number; color: string; name: string }[]; lines: { at: number; color: string; name: string }[]; turns: { time: number; price: number; name: string; high: boolean }[]; pick: Candle | null }
const EMPTY: Scene = { bands: [], lines: [], turns: [], pick: null };
/** Everything written on the chart: bands, levels with their names, the turning points and the candle being read. */
class Words implements ISeriesPrimitive<Time> {
  scene = EMPTY; private at: SeriesAttachedParameter<Time> | null = null;
  attached(p: SeriesAttachedParameter<Time>) { this.at = p; } detached() { this.at = null; }
  show(s: Scene) { this.scene = s; this.at?.requestUpdate(); }
  updateAllViews() { /* drawn fresh each time */ }
  private layer = (zOrder: 'bottom' | 'top', paint: (c: CanvasRenderingContext2D, w: number) => void) => ({ zOrder: () => zOrder, renderer: () => ({ draw: (t: { useMediaCoordinateSpace: (f: (s: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => void) => void }) => t.useMediaCoordinateSpace(({ context: c, mediaSize: m }) => paint(c, m.width)) }) });
  private views = [this.layer('bottom', (c, w) => this.under(c, w)), this.layer('top', (c, w) => this.paint(c, w))]; // bands behind the candles, words in front
  paneViews() { return this.views; }
  private spans(): { b: Scene['bands'][number]; top: number; h: number }[] { const a = this.at; return a ? this.scene.bands.flatMap((b) => { const p = a.series.priceToCoordinate(b.hi), q = a.series.priceToCoordinate(b.lo); if (p === null || q === null) return []; const h = Math.max(8, q - p); return [{ b, top: (p + q) / 2 - h / 2, h }]; }) : []; }
  private under(c: CanvasRenderingContext2D, w: number) { for (const { b, top, h } of this.spans()) { c.globalAlpha = 0.32; c.fillStyle = b.color; c.fillRect(0, top, w, h); c.globalAlpha = 1; } }
  private paint(c: CanvasRenderingContext2D, w: number) {
    const a = this.at; if (!a) return; const y = (p: number) => a.series.priceToCoordinate(p), x = (t: number) => a.chart.timeScale().timeToCoordinate(t as UTCTimestamp), s = this.scene;
    c.font = '600 14px "Boobook Sans", "Segoe UI", sans-serif'; c.lineJoin = 'round';
    const say = (t: string, px: number, py: number, align: CanvasTextAlign = 'left') => { c.textAlign = align; c.lineWidth = 4; c.strokeStyle = '#000'; c.strokeText(t, px, py); c.fillStyle = '#fff'; c.fillText(t, px, py); };
    const tag = (t: string, px: number, py: number, color: string, right = false) => { const wide = c.measureText(t).width + 16, x0 = right ? px - wide : px; c.fillStyle = '#0a0d13'; c.fillRect(x0, py - 11, wide, 22); c.fillStyle = color; c.fillRect(x0, py - 11, 3, 22); c.textAlign = 'left'; c.fillStyle = '#fff'; c.fillText(t, x0 + 9, py + 5); };
    for (const { b, top, h } of this.spans()) tag(b.name, 8, top + h / 2, b.color);
    for (const l of s.lines) { const p = y(l.at); if (p === null) continue; c.strokeStyle = l.color; c.lineWidth = 1.5; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(0, p); c.lineTo(w, p); c.stroke(); c.setLineDash([]); tag(l.name, w - 8, p, l.color, true); }
    const pts = s.turns.map((t) => ({ ...t, x: x(t.time), y: y(t.price) })).filter((t): t is typeof t & { x: NonNullable<typeof t.x>; y: NonNullable<typeof t.y> } => t.x !== null && t.y !== null);
    if (pts.length > 1) { c.strokeStyle = '#ffb020'; c.lineWidth = 2; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.stroke(); }
    for (const p of pts) { c.fillStyle = '#ffb020'; c.beginPath(); c.arc(p.x, p.y, 4, 0, 7); c.fill(); const half = c.measureText(p.name).width / 2; say(p.name, Math.max(half + 4, Math.min(w - half - 4, p.x)), p.high ? p.y - 11 : p.y + 22, 'center'); }
    if (s.pick) { const px = x(s.pick.time), h = y(s.pick.high), l = y(s.pick.low); if (px !== null && h !== null && l !== null) { c.strokeStyle = '#ffb020'; c.lineWidth = 2; c.strokeRect(px - 9, h - 6, 18, l - h + 12); const left = px > w - 130; say(`High ${this.px(s.pick.high)}`, px + (left ? -15 : 15), h + 2, left ? 'right' : 'left'); say(`Low ${this.px(s.pick.low)}`, px + (left ? -15 : 15), l + 8, left ? 'right' : 'left'); } }
  }
  px: (n: number) => string = String;
}

const STEPS = ['Read a candle', 'Which way?', 'Support and resistance', 'The average', 'Where you are wrong', 'Put it together'];
/** The real markets that come with the course, used until real prices are connected: practice prices have no place in a lesson. */
const KEPT: Record<string, MarketId> = { Bitcoin: 'btc', Ether: 'eth', 'EUR/USD': 'eur' }, MON = 4 * 86400;
const keptWeeks = (k: Candle[]) => joined(k.map((c) => ({ ...c, time: c.time - MON })), 7 * 86400).slice(0, -1).map((c) => ({ ...c, time: c.time + MON }));
export function BasicChart({ onCharts }: { onCharts: () => void }) {
  const favs = useStore((s) => s.settings.watchlist), here = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol), tz = useStore((s) => s.settings.timezone), symbols = useStore((s) => s.symbols);
  const kept = useStore((s) => s.settings.feedMode === 'mock') || IS_DEMO, list = kept ? Object.keys(KEPT) : [...new Set([here, ...favs])].filter((x): x is string => !!x && !x.startsWith('$')).slice(0, 8), [sym, setSym] = useState(list[0] || ''), [d, setD] = useState<{ sym: string; r?: MarketRead | null; error?: string } | null>(null);
  const digits = kept ? ABOUT[KEPT[sym]].digits : symbols.find((x) => x.name === sym)?.digits ?? 2, [step, setStep] = useState(0), [met, setMet] = useState<number[]>([]), [pick, setPick] = useState<Candle | null>(null), [said, setSaid] = useState<string | null>(null), [side, setSide] = useState<'buy' | 'sell' | null>(null), [tap, setTap] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null), chart = useRef<{ api: IChartApi; candles: ISeriesApi<'Candlestick'>; avg: ISeriesApi<'Line'>; words: Words } | null>(null), click = useRef<(time: number | undefined, price: number | null) => void>(() => undefined);
  const r = d && d.sym === sym ? d.r : undefined, px = (n: number) => n.toFixed(digits), far = (p: number) => `${Math.abs(100 * (p / r!.now - 1)).toFixed(1)}%`, done = (n: number) => setMet((m) => (m.includes(n) ? m : [...m, n])), ok = met.includes(step);
  useEffect(() => {
    if (!sym) return; let live = true; setPick(null); setStep(0); setMet([]); setSaid(null); setSide(null); setTap(null);
    if (kept) { const k = market(KEPT[sym]); setD({ sym, r: readMarket(k.slice(-400), keptWeeks(k.slice(-(KEPT[sym] === 'eur' ? 1040 : 1456))), digits, 'UTC') }); return; }
    Promise.all([fetchCandles(sym, 'D', { count: 400 }), fetchCandles(sym, 'W', { count: 208 })]).then(([a, b]) => { const t = Date.now() / 1000; if (live) setD({ sym, r: readMarket(closedOnly(a, 'D', t), closedOnly(b, 'W', t), digits, tz) }); }).catch((e) => { if (live) setD({ sym, error: (e as Error).message }); });
    return () => { live = false; };
  }, [sym]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = box.current; if (!el || !r) return;
    const api = createChart(el, { autoSize: true, layout: { background: { color: '#000000' }, textColor: '#ffffff', fontFamily: 'Boobook Sans, Segoe UI, sans-serif', fontSize: 14, attributionLogo: false }, grid: { vertLines: { visible: false }, horzLines: { color: '#14181f' } }, rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.12 } }, timeScale: { borderVisible: false, rightOffset: 4, minBarSpacing: 2 }, crosshair: { mode: 0, vertLine: { color: '#8a93a6', labelBackgroundColor: '#2458d6' }, horzLine: { color: '#8a93a6', labelBackgroundColor: '#2458d6' } }, localization: { locale: 'en-AU' }, handleScroll: { vertTouchDrag: false } });
    const candles = api.addSeries(CandlestickSeries, { upColor: '#2962ff', borderUpColor: '#2962ff', wickUpColor: '#2962ff', downColor: '#ffffff', borderDownColor: '#ffffff', wickDownColor: '#ffffff', priceLineVisible: false, priceFormat: { type: 'price', precision: digits, minMove: 1 / 10 ** digits } }), avg = api.addSeries(LineSeries, { color: '#ffb020', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }), words = new Words();
    words.px = px; candles.attachPrimitive(words); candles.setData(r.days.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })));
    api.timeScale().setVisibleLogicalRange({ from: r.days.length - (el.clientWidth < 600 ? 45 : r.view) - 0.5, to: r.days.length + 3 });
    api.subscribeClick((p) => click.current(p.time as number | undefined, p.point ? candles.coordinateToPrice(p.point.y) : null)); chart.current = { api, candles, avg, words };
    return () => { chart.current = null; api.remove(); };
  }, [r]); // eslint-disable-line react-hooks/exhaustive-deps
  click.current = (time, price) => {
    if (!r) return; const c = r.days.find((x) => x.time === time);
    if (step === 2 && !ok) { if (price !== null) { setTap(price); if ([r.up, r.dn].some((l) => l && Math.abs(l - price) <= r.usual)) done(2); } return; }
    if (c) { setPick(c); if (step === 0 && r.biggest.includes(c.time)) done(0); }
  };
  useEffect(() => {
    const c = chart.current; if (!c || !r) return; const levels = met.includes(2), dn = r.dn, up = r.up;
    c.avg.setData(met.includes(3) || step === 3 ? r.avg.map((v, i) => ({ time: r.days[i].time as UTCTimestamp, value: v })) : []);
    const stop = side === 'buy' ? r.buyStop : side === 'sell' ? r.sellStop : null;
    c.words.show({
      bands: levels && step !== 1 ? [...(up ? [{ lo: up - r.zone, hi: up + r.zone, color: '#ff5c6c', name: `Resistance ${px(up)}` }] : []), ...(dn ? [{ lo: dn - r.zone, hi: dn + r.zone, color: '#35d08a', name: `Support ${px(dn)}` }] : [])] : [],
      lines: [...(step === 2 && !ok && tap !== null ? [{ at: tap, color: '#ffffff', name: 'You tapped here' }] : []), ...(step === 4 && side ? [{ at: r.now, color: '#ffffff', name: `${side === 'buy' ? 'Bought' : 'Sold'} ${px(r.now)}` }, ...(stop ? [{ at: stop, color: '#ff5c6c', name: `Wrong here ${px(stop)}` }] : [])] : [])],
      turns: step === 1 && met.includes(1) ? r.turns : [], pick: step === 0 || step === 5 ? pick : null,
    });
    c.candles.applyOptions({ autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => { const v = base(); if (!v?.priceRange) return v; const extra = [...(levels ? [up, dn] : []), ...(step === 4 ? [stop] : [])].filter((n): n is number => !!n); return { ...v, priceRange: { minValue: Math.min(v.priceRange.minValue, ...extra), maxValue: Math.max(v.priceRange.maxValue, ...extra) } }; } });
  }, [r, step, met, pick, side, tap]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (n: number) => { setStep(n); setSaid(null); setPick(null); setTap(null); }, WAY = { up: 'Up', down: 'Down', flat: 'Sideways' } as const;
  let guide: ReactNode = null;
  if (r) {
    const choose = (opts: string[], right: string) => <div className="ln-btns">{opts.map((o) => <button key={o} disabled={ok} className={ok && o === right ? 'right' : said === o && o !== right ? 'wrong' : ''} onClick={() => { setSaid(o); if (o === right) done(step); }}>{o}</button>)}</div>;
    const last = r.avg[r.avg.length - 1], above = r.now >= last ? 'Above it' : 'Below it', stop = side === 'buy' ? r.buyStop : r.sellStop;
    guide = [
      <><p>Each candle is one day. Blue closed higher than it opened, white closed lower. The thin lines show how far price went and came back.</p><div className={`ln-task${ok ? ' met' : ''}`}><b>{ok ? '✓ Done' : 'Try this'}</b><span>Tap the biggest candle you can see, top to bottom.</span></div>{pick ? <div className="ln-read" aria-live="polite"><b>{new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format((pick.time + 43200) * 1000)}</b><span>{candleWords(pick, r.days[r.days.indexOf(pick) - 1], r.usual)}</span>{!ok && <small>There is a bigger one. Measure from the top of the thin line to the bottom.</small>}</div> : null}{ok && <p>That was one of the biggest days on screen. Big candles mean a lot of people suddenly agreed. Tap any other candle to read it too.</p>}</>,
      <><p>Step back and look at the last three months or so as one picture. Are the highs and lows climbing, falling, or going nowhere?</p>{choose(['Up', 'Sideways', 'Down'], WAY[r.way])}<p aria-live="polite">{ok ? <>{said && said !== WAY[r.way] ? '' : 'That matches the rule. '}The orange line joins the main turning points. {r.way === 'up' ? 'Price and its recent average are both above the longer average, so the rule calls it rising.' : r.way === 'down' ? 'Price and its recent average are both below the longer average, so the rule calls it falling.' : 'The signs do not agree with each other, so the rule calls it sideways.'} {r.head}. It says what has happened, not what comes next.</> : said ? 'Fair try, but the rule used on the full charts disagrees. Look at the newest candles more than the old ones.' : ''}</p></>,
      r.up || r.dn ? <><p>Support is an area where price stopped falling. Resistance is an area where it stopped rising. Look for a height where price turned more than once. Older turns count too, so drag the chart sideways if you like.</p><div className={`ln-task${ok ? ' met' : ''}`}><b>{ok ? '✓ Done' : 'Try this'}</b><span>Tap the chart at the height of support or resistance.</span></div>{ok ? <p aria-live="polite">{r.up ? `The nearest resistance is ${px(r.up)}, ${far(r.up)} above price. ` : 'There is no clear resistance above price. '}{r.dn ? `The nearest support is ${px(r.dn)}, ${far(r.dn)} below. ` : 'There is no clear support below price. '}Treat them as areas, not exact numbers. What matters is where the day closes, not just a touch.</p> : <>{tap !== null && <p aria-live="polite">Not one of the main ones. Look for a height where price turned around and moved well away.</p>}<div className="ln-btns"><button onClick={() => done(2)}>Show me</button></div></>}</> : <><p>This market has no clear support or resistance near it at the moment. That happens, and it is a good reason to be careful. Try another market to see one.</p><div className="ln-btns"><button onClick={() => done(2)}>I see</button></div></>,
      <><p>The orange line is the average price over about the last 50 days, with recent days counting more. It smooths out the noise.</p>{choose(['Above it', 'Below it'], above)}<p aria-live="polite">{ok ? `Price is ${far(last)} ${r.now >= last ? 'above' : 'below'} its average. Well above a rising line is a strong market. Crossing back and forth means it is going nowhere. The line is always late, because it is made from the past.` : said ? 'Look at the very last candle on the right.' : 'Where is price now?'}</p></>,
      <><p>Before any trade, know the price that proves you wrong. Pick a side to see where that would be here. This is practice, not a suggestion to trade.</p><div className="ln-btns"><button className={side === 'buy' ? 'on' : ''} onClick={() => { setSide('buy'); done(4); }}>If I had bought</button><button className={side === 'sell' ? 'on' : ''} onClick={() => { setSide('sell'); done(4); }}>If I had sold</button></div>{side && <p aria-live="polite">{stop ? <>You would be wrong {side === 'buy' ? 'below support' : 'above resistance'}, at about {px(stop)}. That is {far(stop)} away. To lose no more than 1% of a $10,000 account, the whole trade could be worth about ${(Math.round(100 / Math.abs(stop / r.now - 1) / 100) * 100).toLocaleString('en-AU')}. <b>The further away the stop, the smaller the trade.</b></> : `There is no clear ${side === 'buy' ? 'support below' : 'resistance above'} to hide a stop behind. If you cannot say where you are wrong, leave it alone.`}</p>}</>,
      <><ul className="ln-notes"><li><b>1</b><span>Direction: <b>{r.way === 'flat' ? 'sideways' : r.way === 'up' ? 'up' : 'down'}</b></span></li><li><b>2</b><span>{r.up ? `Resistance ${px(r.up)}, ${far(r.up)} above` : 'No clear resistance above'}</span></li><li><b>3</b><span>{r.dn ? `Support ${px(r.dn)}, ${far(r.dn)} below` : 'No clear support below'}</span></li><li><b>4</b><span>Price is {far(last)} {r.now >= last ? 'above' : 'below'} its average</span></li><li><b>5</b><span>A usual day moves {((100 * r.usual) / r.now).toFixed(1)}%</span></li></ul><p>{r.way === 'flat' ? 'A sideways market in the middle of nowhere is usually one to leave alone.' : r.near ? `Price is close to ${r.near}. This is where people watch the daily close to see who wins.` : 'Price is not near support or resistance. Many traders would simply wait.'}</p><p>That is a full read of a chart. Repeat it on three more markets.</p><div className="ln-btns"><button onClick={() => { if (!kept) setSymbol(sym); onCharts(); }}>{kept ? 'Open the full charts' : `Open ${sym} on the full charts`}</button></div></>,
    ][step];
  }
  return <div className="lc">
    <div className="lc-bar">{list.map((x) => <button key={x} className={x === sym ? 'on' : ''} aria-pressed={x === sym} onClick={() => setSym(x)}>{!kept && <MarketIcon name={x} />}{x}</button>)}{kept && r && <span>Real prices from Bitstamp, up to {new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(r.days[r.days.length - 1].time * 1000)}</span>}</div>
    {!d || d.sym !== sym ? <div className="ln-body"><Waiting /></div> : d.error || !r ? <p className="ln-body">{d.error ? `The prices could not be read just now: ${d.error}` : 'There are not enough finished days for this market yet. Pick another one.'}</p> : <div className="lc-main">
      <div className="lc-chart" ref={box} role="img" aria-label={`${sym}, one candle for each finished day`} />
      <aside className="lc-guide"><div className="lc-steps">{STEPS.map((n, i) => <button key={n} title={n} aria-label={`Step ${i + 1}: ${n}`} className={`${i === step ? 'on' : ''}${met.includes(i) ? ' did' : ''}`} onClick={() => go(i)}>{met.includes(i) && i !== step ? '✓' : i + 1}</button>)}</div>
        <h2>{STEPS[step]}</h2><div className="lc-say">{guide}</div>
        <div className="ln-nav">{step > 0 && <button onClick={() => go(step - 1)}>Back</button>}<span className="spacer" />{step < 5 && <button className={ok ? 'ln-go' : ''} onClick={() => go(step + 1)}>{ok ? 'Next' : 'Skip'}</button>}</div></aside>
    </div>}
  </div>;
}
