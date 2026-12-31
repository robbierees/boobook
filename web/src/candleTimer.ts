// The countdown under the price on the price scale: how long until the candle on this chart closes.
import type { ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
import { candleCloses, timeLeft } from '../../shared/timer';
import type { Tf } from '../../shared/types';

export interface TimerFacts { on: boolean; symbol: string; tf: Tf; /** start of the newest candle */ last: number | undefined; /** when a live price last came in (ms) */ tickAt: number }
/** With no price for this long the market is taken to be shut, and a countdown would mean nothing. */
const QUIET_MS = 5 * 60000;

export class CandleTimer implements ISeriesPrimitive<Time> {
  private series: ISeriesApi<'Candlestick'> | null = null;
  private timer = 0;
  private text = ''; private y = -1000;
  constructor(private facts: () => TimerFacts) {}
  attached(p: SeriesAttachedParameter<Time>) {
    this.series = p.series as ISeriesApi<'Candlestick'>;
    this.timer = window.setInterval(() => { const was = this.text; this.updateAllViews(); if (this.text !== was) p.requestUpdate(); }, 250); // four looks a second so no second is skipped; it only repaints when the text changes
  }
  detached() { window.clearInterval(this.timer); this.series = null; }
  updateAllViews() {
    const f = this.facts(), now = Date.now();
    this.text = '';
    if (!f.on || !f.last || now - f.tickAt > QUIET_MS || !this.series) return;
    const bar = this.series.dataByIndex(Number.MAX_SAFE_INTEGER, -1) as { close?: number } | null, y = bar?.close === undefined ? null : this.series.priceToCoordinate(bar.close);
    if (y === null) return;
    this.y = y + 20; // straight under the price label
    this.text = timeLeft(candleCloses(f.last, f.tf, now / 1000, f.symbol) - now / 1000);
  }
  private view = { coordinate: () => this.y, text: () => this.text, textColor: () => '#ffffff', backColor: () => '#1d2b4f', visible: () => !!this.text, tickVisible: () => false };
  private views = [this.view];
  priceAxisViews() { return this.views; }
}
