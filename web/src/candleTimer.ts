// The countdown on the price scale, under the current price and under the crosshair's price: how long until the candle on this chart closes.
import type { ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { candleCloses, crossLabel, timeLeft } from '../../shared/timer';
import type { Tf } from '../../shared/types';

export interface TimerFacts { on: boolean; /** the live price, when the newest thing drawn is not at it */ price?: number; symbol: string; tf: Tf; /** start of the newest candle */ last: number | undefined; /** when a live price last came in (ms) */ tickAt: number }
/** With no price for this long the market is taken to be shut, and a countdown would mean nothing. */
const QUIET_MS = 5 * 60000;

export class CandleTimer implements ISeriesPrimitive<Time> {
  private series: ISeriesApi<'Candlestick'> | null = null;
  private timer = 0;
  private text = ''; private y = -1000; private crossAt: number | null = null; private crossY: number | undefined; private repaint: () => void = () => undefined;
  constructor(private facts: () => TimerFacts) {}
  attached(p: SeriesAttachedParameter<Time>) {
    this.series = p.series as ISeriesApi<'Candlestick'>; this.repaint = p.requestUpdate;
    this.timer = window.setInterval(() => { const was = this.text; this.updateAllViews(); if (this.text !== was) p.requestUpdate(); }, 250); // four looks a second so no second is skipped; it only repaints when the text changes
  }
  detached() { window.clearInterval(this.timer); this.series = null; this.repaint = () => undefined; }
  /** Where the crosshair is on this chart, in pixels from the top, or null when it is not on it. */
  cross(y: number | null) { if (y === this.crossAt) return; this.crossAt = y; if (this.text) this.repaint(); }
  updateAllViews() {
    const f = this.facts(), now = Date.now();
    this.text = ''; this.crossY = undefined;
    if (!f.on || !f.last || now - f.tickAt > QUIET_MS || !this.series) return;
    const bar = this.series.dataByIndex(Number.MAX_SAFE_INTEGER, -1) as { close?: number } | null, at = f.price ?? bar?.close, y = at === undefined ? null : this.series.priceToCoordinate(at);
    if (y === null) return;
    this.y = y + 20; // straight under the price label
    this.text = timeLeft(candleCloses(f.last, f.tf, now / 1000, f.symbol) - now / 1000);
    this.crossY = this.crossAt === null ? undefined : crossLabel(this.crossAt, y, this.series.getPane().getHeight());
  }
  private view = { coordinate: () => this.y, text: () => this.text, textColor: () => '#ffffff', backColor: () => '#1d2b4f', visible: () => !!this.text, tickVisible: () => false };
  private crossView = { coordinate: () => -100000, fixedCoordinate: () => this.crossY, text: () => this.text, textColor: () => '#ffffff', backColor: () => '#1d2b4f', visible: () => !!this.text && this.crossY !== undefined, tickVisible: () => false };
  private views = [this.view, this.crossView];
  priceAxisViews() { return this.views; }
}
