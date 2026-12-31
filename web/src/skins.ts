// How each chart type is drawn. The chart always keeps one candle series underneath (it sets the price scale and places
// every drawing). Types that are not candles are a second series, a "skin", on top of it, with the candles made invisible.
import { type LineWidth, AreaSeries, BarSeries, BaselineSeries, LineSeries, customSeriesDefaultOptions, type CustomData, type CustomSeriesOptions, type IChartApi, type ICustomSeriesPaneRenderer, type ICustomSeriesPaneView, type ISeriesApi, type PaneRendererCustomData, type SeriesType, type Time, type UTCTimestamp } from 'lightweight-charts';
import { hollowOf, isBrick, type Brick } from '../../shared/charttypes';
import type { Candle, ChartStyle } from '../../shared/types';

const OFF = 'rgba(0,0,0,0)';
export interface SkinLook { up: string; down: string; precision: number; box: number }
/** Types drawn by the candle series itself. */
export const ownStyle = (s: ChartStyle) => s === 'candles' || s === 'heikin' || s === 'hollow' || s === 'renko' || s === 'linebreak';

/** One candle as the candle series wants it: hollow candles carry their own colours. */
export function candleItem(style: ChartStyle, c: Candle, before: Candle | undefined, look: SkinLook) {
  const item = { time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close };
  if (style !== 'hollow') return item;
  const h = hollowOf(c, before), col = h.up ? look.up : look.down;
  return { ...item, color: h.hollow ? OFF : col, borderColor: col, wickColor: col };
}

type Item = CustomData<Time> & Candle & Partial<Brick> & { rel?: number };
type Draw = (ctx: CanvasRenderingContext2D, bars: { x: number; d: Item }[], y: (p: number) => number, gap: number, look: SkinLook, bottom: number) => void;

class Skin implements ICustomSeriesPaneView<Time, Item, CustomSeriesOptions> {
  private data: PaneRendererCustomData<Time, Item> | null = null;
  constructor(private paint: Draw, private look: SkinLook, private pad = 0) {}
  renderer(): ICustomSeriesPaneRenderer {
    return { draw: (target, price) => {
      const d = this.data, r = d?.visibleRange; if (!d || !r) return;
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        // one more on each side, so lines run off the edge and do not stop short of it
        const bars = d.bars.slice(Math.max(0, Math.floor(r.from) - 1), Math.ceil(r.to) + 1).map((b) => ({ x: b.x, d: b.originalData }));
        context.save(); this.paint(context as unknown as CanvasRenderingContext2D, bars, (p) => price(p) ?? -1000, d.barSpacing * d.conflationFactor, this.look, mediaSize.height); context.restore();
      });
    } };
  }
  update(data: PaneRendererCustomData<Time, Item>) { this.data = data; }
  priceValueBuilder(k: Item) { return [k.high + this.pad, k.low - this.pad, k.close]; }
  isWhitespace(k: unknown): k is never { return (k as Item).close === undefined; }
  defaultOptions() { return { ...customSeriesDefaultOptions }; }
}

/** Between the library's 1 and 2: it draws part sizes happily, only its types say whole ones. */
const FINE = 1.5 as LineWidth;
const line = (ctx: CanvasRenderingContext2D, pts: [number, number][], col: string, w: number) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };

/** Kagi: one line, across to the next turn and then up or down it. Thick in the rising colour, thin in the falling one. */
const drawKagi: Draw = (ctx, bars, y, _gap, k) => {
  ctx.lineCap = 'round'; let thick = false, last: { x: number; y: number } | null = null;
  const pen = (a: [number, number], b: [number, number]) => line(ctx, [a, b], thick ? k.up : k.down, thick ? 2.5 : 1.5);
  for (const { x, d } of bars) {
    thick = !!d.thick; const a = y(d.open), b = y(d.close);
    if (last) pen([last.x, last.y], [x, a]);
    if (d.mark !== undefined) { const m = y(d.mark); pen([x, a], [x, m]); thick = !thick; pen([x, m], [x, b]); } else pen([x, a], [x, b]);
    last = { x, y: b };
  }
};
/** Point and figure: an X for every box risen, an O for every box fallen. */
const drawPnf: Draw = (ctx, bars, y, gap, k) => {
  const w = Math.max(1, gap * 0.42);
  for (const { x, d } of bars) {
    const n = Math.round((d.high - d.low) / k.box), h = Math.abs(y(d.low) - y(d.low + k.box)) * 0.44;
    ctx.strokeStyle = d.up ? k.up : k.down; ctx.lineWidth = Math.min(2, Math.max(1, w / 3));
    if (h < 1.5 || w < 1.5) { line(ctx, [[x, y(d.low - k.box / 2)], [x, y(d.high + k.box / 2)]], d.up ? k.up : k.down, Math.max(1, w * 1.6)); continue; } // too small to tell apart: a plain column
    ctx.beginPath();
    for (let i = 0; i <= n; i++) { const c = y(d.low + i * k.box); if (d.up) { ctx.moveTo(x - w, c - h); ctx.lineTo(x + w, c + h); ctx.moveTo(x + w, c - h); ctx.lineTo(x - w, c + h); } else { ctx.moveTo(x + w, c); ctx.ellipse(x, c, w, h, 0, 0, Math.PI * 2); } }
    ctx.stroke();
  }
};
const drawHlc: Draw = (ctx, bars, y, _g, k) => {
  if (bars.length < 2) return; const at = (f: 'high' | 'low' | 'close') => bars.map(({ x, d }): [number, number] => [x, y(d[f])]), h = at('high'), l = at('low'), c = at('close');
  const fill = (a: [number, number][], b: [number, number][], col: string) => { ctx.fillStyle = col; ctx.globalAlpha = 0.22; ctx.beginPath(); a.forEach(([x, q], i) => (i ? ctx.lineTo(x, q) : ctx.moveTo(x, q))); for (let i = b.length - 1; i >= 0; i--) ctx.lineTo(...b[i]); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; };
  fill(h, c, k.up); fill(c, l, k.down); line(ctx, h, k.up, 1); line(ctx, l, k.down, 1); line(ctx, c, '#ffffff', 2);
};
const drawHighLow: Draw = (ctx, bars, y, gap, k) => {
  const w = Math.max(1, gap * 0.8), room = gap > 46; ctx.font = '600 11px Inter, Segoe UI, Boobook Sans, sans-serif'; ctx.textAlign = 'center';
  for (const { x, d } of bars) {
    const a = y(d.high), b = y(d.low); ctx.fillStyle = d.close >= d.open ? k.up : k.down; ctx.fillRect(x - w / 2, a, w, Math.max(1, b - a));
    if (room) { ctx.fillStyle = '#ffffff'; ctx.fillText(d.high.toFixed(k.precision), x, a - 4); ctx.fillText(d.low.toFixed(k.precision), x, b + 13); }
  }
};
/** Columns stand on the bottom of the chart, not on zero, so the ups and downs can be seen. */
const drawColumns: Draw = (ctx, bars, y, gap, k, bottom) => {
  const w = Math.max(1, gap * 0.8); bars.forEach(({ x, d }, i) => { const b = bars[i - 1]?.d, a = y(d.close); ctx.fillStyle = (b ? d.close >= b.close : d.close >= d.open) ? k.up : k.down; ctx.fillRect(x - w / 2, a, w, Math.max(0, bottom - a)); });
};
const drawVolume: Draw = (ctx, bars, y, gap, k) => {
  const most = Math.max(1, ...bars.map((b) => b.d.volume || 0));
  for (const { x, d } of bars) {
    const w = Math.max(1, gap * (0.15 + 0.8 * Math.sqrt((d.volume || 0) / most))), a = y(Math.max(d.open, d.close)), b = y(Math.min(d.open, d.close)); // the root, so quiet candles can still be seen
    ctx.fillStyle = d.close >= d.open ? k.up : k.down; ctx.fillRect(x - 0.5, y(d.high), 1, Math.max(1, y(d.low) - y(d.high))); ctx.fillRect(x - w / 2, a, w, Math.max(1, b - a));
  }
};

export interface SkinSeries { series: ISeriesApi<SeriesType>; set: (c: Candle[]) => void; update: (c: Candle) => void; /** the baseline moves to the middle of what is on screen */ base?: (middle: number) => void }
export function addSkin(chart: IChartApi, style: ChartStyle, k: SkinLook): SkinSeries | null {
  const priceFormat = { type: 'price' as const, precision: k.precision, minMove: 1 / 10 ** k.precision }, t = (c: Candle) => c.time as UTCTimestamp;
  const quiet = isBrick(style) ? { lastValueVisible: false, priceLineVisible: false } : {}; // the live price has its own line there
  let series: ISeriesApi<SeriesType>, item: (c: Candle) => unknown = (c) => ({ time: t(c), value: c.close }), base: SkinSeries['base'];
  const custom = (d: Draw, pad = 0) => { series = chart.addCustomSeries(new Skin(d, k, pad), { ...quiet, priceFormat, color: k.up }) as unknown as ISeriesApi<SeriesType>; item = (c) => ({ ...c, time: t(c) }); };
  switch (style) {
    case 'bars': case 'range': series = chart.addSeries(BarSeries, { upColor: k.up, downColor: k.down, thinBars: false, priceFormat, ...quiet }) as ISeriesApi<SeriesType>; item = (c) => ({ time: t(c), open: c.open, high: c.high, low: c.low, close: c.close }); break;
    case 'line': series = chart.addSeries(LineSeries, { color: k.up, lineWidth: FINE, priceFormat }) as ISeriesApi<SeriesType>; break;
    case 'markers': series = chart.addSeries(LineSeries, { color: k.up, lineWidth: FINE, pointMarkersVisible: true, pointMarkersRadius: 3, priceFormat }) as ISeriesApi<SeriesType>; break;
    case 'step': series = chart.addSeries(LineSeries, { color: k.up, lineWidth: FINE, lineType: 1, priceFormat }) as ISeriesApi<SeriesType>; break;
    case 'area': series = chart.addSeries(AreaSeries, { lineColor: k.up, lineWidth: FINE, topColor: `${k.up}66`, bottomColor: `${k.up}05`, priceFormat }) as ISeriesApi<SeriesType>; break;
    case 'baseline': {
      const s = chart.addSeries(BaselineSeries, { topLineColor: k.up, topFillColor1: `${k.up}55`, topFillColor2: `${k.up}08`, bottomLineColor: k.down, bottomFillColor1: `${k.down}08`, bottomFillColor2: `${k.down}55`, lineWidth: FINE, priceFormat });
      series = s as ISeriesApi<SeriesType>; let was = NaN; base = (price) => { if (Number.isFinite(price) && price !== was) { was = price; s.applyOptions({ baseValue: { type: 'price', price } }); } }; break;
    }
    case 'columns': custom(drawColumns); break;
    case 'hlc': custom(drawHlc); break;
    case 'highlow': custom(drawHighLow); break;
    case 'volume': custom(drawVolume); break;
    case 'kagi': custom(drawKagi); break;
    case 'pnf': custom(drawPnf, k.box / 2); break;
    default: return null;
  }
  return { series: series!, base, set: (c) => series!.setData(c.map((x) => item(x)) as never), update: (c) => series!.update(item(c) as never) };
}
