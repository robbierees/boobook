// What a chart event message says, and what is drawn when it is opened. Plain code: the words and the drawing come
// from the same measured numbers, so a message can always be checked against the chart.
import type { DrawingType, NoticeSee, Point, Tf } from './types';
import type { Measure } from './engine/index';
import type { RealLevel } from './engine/reallevels';

export interface EventMark { type: DrawingType; points: Point[]; label?: string; color?: string; text?: string }
const LONG: Partial<Record<Tf, string>> = { '1m': '1-minute', '5m': '5-minute', '15m': '15-minute', '30m': '30-minute', '1h': '1-hour', '2h': '2-hour', '4h': '4-hour', D: 'daily', W: 'weekly', M: 'monthly' };
export const tfWords = (tf: Tf) => LONG[tf] ?? tf;
const UP = '#4ade80', DOWN = '#ff7b7b', LEVEL = '#ffd166';

/** The lines and boxes that show a measured result. `at` is the candle it happened on, `end` the newest candle. */
export function marksOf(m: Measure, at: { time: number; close: number }, end: number): EventMark[] {
  const A = m.anchors, two = (i: number, j: number) => (A[i] && A[j] ? [{ time: A[i].time, price: A[i].price }, { time: A[j].time, price: A[j].price }] : null);
  const line = (type: DrawingType, p: Point[] | null, label?: string): EventMark[] => (p ? [{ type, points: p, color: LEVEL, ...(label ? { label } : {}) }] : []);
  switch (m.type) {
    case 'breakout': case 'retest': case 'zone': case 'fvg': case 'order-block': case 'range': {
      if (m.top === undefined || m.bottom === undefined || !A.length) return [];
      const name = m.type === 'breakout' || m.type === 'retest' ? `Broken ${m.direction === 'up' ? 'resistance' : 'support'}, turned price back ${m.touches} times` : m.type === 'fvg' ? 'Fair value gap' : m.type === 'order-block' ? 'Order block' : m.type === 'range' ? 'Range' : `Level, tested ${m.touches} times`;
      return [{ type: 'rect', points: [{ time: A[0].time, price: m.top }, { time: end, price: m.bottom }], label: name, color: LEVEL }];
    }
    case 'trendline': return line('ray', two(0, 1), `Trend line, ${m.touches} touches`);
    case 'double-top': case 'double-bottom': return [...line('trend', two(0, 2), m.type === 'double-top' ? 'Double top' : 'Double bottom'), ...(A[1] ? line('trend', [{ time: A[1].time, price: A[1].price }, { time: end, price: A[1].price }], 'Trigger line') : [])];
    case 'head-shoulders': case 'inverse-head-shoulders': return line('ray', two(1, 3), 'Neckline');
    case 'triangle': case 'wedge': return [...line('ray', two(0, 1), m.type === 'triangle' ? 'Triangle' : 'Wedge'), ...line('ray', two(2, 3))];
    case 'flag': return [...line('trend', two(0, 1), 'Flag pole'), ...(A[1] && at.time > A[1].time ? line('trend', [{ time: A[1].time, price: A[1].price }, { time: at.time, price: A[1].price }], 'Flag edge') : [])];
    default: return line('hline', [{ time: at.time, price: m.level }]);
  }
}

export interface EventFacts { tf: Tf; kind: string; direction: 'up' | 'down' | 'neutral'; text: string; time: number; price: number; close?: number; top?: number; bottom?: number; touches?: number; wrong?: number; why?: string; marks?: EventMark[] }
type Trends = Partial<Record<Tf, 'up' | 'down' | 'flat'>>;

/** Worth a message: a close through real (4-hour or 1-hour) support or resistance, or out of a chart pattern, going the way of the 4-hour trend with the 1-hour not against it. */
const SENT = ['level-break', 'pattern-break'];
export const withTrend = (e: Pick<EventFacts, 'direction' | 'kind'>, t: Trends) => SENT.includes(e.kind) && e.direction !== 'neutral' && t['4h'] === e.direction && t['1h'] !== (e.direction === 'up' ? 'down' : 'up');

/** A 15-minute close through a real level, as an event. */
export function levelEvent(b: { level: RealLevel; direction: 'up' | 'down' }, candle: { time: number; close: number }, pad: number): EventFacts {
  const up = b.direction === 'up', l = b.level;
  return { tf: '15m', kind: 'level-break', direction: b.direction, text: `Broke ${up ? 'above resistance' : 'below support'}`, time: candle.time, price: l.price, close: candle.close, top: l.top, bottom: l.bottom, touches: l.turns, wrong: up ? l.bottom - pad : l.top + pad, why: tfWords(l.tf),
    marks: [{ type: 'hline', points: [{ time: l.since, price: l.price }], color: LEVEL, label: `${l.tf} ${up ? 'resistance' : 'support'}, now broken` }] };
}

/** The message, in three short lines: what happened, what was broken, what proves it wrong. */
export function eventWords(e: EventFacts, digits: number): string {
  const n = (v: number) => v.toFixed(digits), up = e.direction === 'up', out: string[] = [];
  out.push(`${tfWords(e.tf)[0].toUpperCase()}${tfWords(e.tf).slice(1)} candle closed at ${n(e.close ?? e.price)}, ${up ? 'above' : 'below'} ${n(e.price)}.`);
  if (e.kind === 'level-break') out.push(`That was ${e.why} ${up ? 'resistance' : 'support'}. Price had turned there ${e.touches} times.`);
  if (e.wrong !== undefined && Number.isFinite(e.wrong)) out.push(`Wrong if it closes back ${up ? 'below' : 'above'} ${n(e.wrong)}.`);
  return out.join('\n');
}
export const eventTitle = (symbol: string, e: Pick<EventFacts, 'text' | 'kind' | 'price'>, digits: number) => (e.kind === 'level-break' ? `${symbol} ${e.text.replace(/ (resistance|support)$/, '').toLowerCase()} ${e.price.toFixed(digits)}` : `${symbol} ${e.text.toLowerCase()}`);

/** What a tap on the message draws: the level or the pattern, and an arrow on the candle that broke it. */
export function seeOf(symbol: string, e: EventFacts, digits: number): NoticeSee {
  const down = e.direction === 'down';
  return { symbol, tf: e.tf, title: eventTitle(symbol, e, digits), marks: [...(e.marks ?? []), { type: 'text', points: [{ time: e.time, price: e.close ?? e.price }], text: down ? '\u25bc' : '\u25b2', color: down ? DOWN : UP }] };
}
