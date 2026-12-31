// Indicator alerts: plain rules checked on CLOSED candles only, so an alert can never fire on a candle that later changes.
import { ema, rsi } from './indicators/math';

export type IndicatorCond = 'rsi_above' | 'rsi_below' | 'ema_cross_up' | 'ema_cross_down' | 'macd_cross_up' | 'macd_cross_down' | 'price_above_ema' | 'price_below_ema';
export const COND_LABEL: Record<IndicatorCond, string> = {
  rsi_above: 'RSI (14) crosses above', rsi_below: 'RSI (14) crosses below',
  ema_cross_up: 'EMA 20 crosses above EMA 50', ema_cross_down: 'EMA 20 crosses below EMA 50',
  macd_cross_up: 'MACD crosses above its signal', macd_cross_down: 'MACD crosses below its signal',
  price_above_ema: 'A candle closes above the EMA of length', price_below_ema: 'A candle closes below the EMA of length',
};
/** Conditions that need a number from the user, with its default. */
export const COND_VALUE: Partial<Record<IndicatorCond, number>> = { rsi_above: 70, rsi_below: 30, price_above_ema: 50, price_below_ema: 50 };

const crossed = (a0: number, b0: number, a1: number, b1: number, up: boolean) => [a0, b0, a1, b1].every(Number.isFinite) && (up ? a0 <= b0 && a1 > b1 : a0 >= b0 && a1 < b1);

/** True when the rule became true on the LAST candle given (pass closed candles only). */
export function indicatorHit(cond: IndicatorCond, closes: number[], value?: number): boolean {
  const n = closes.length; if (n < 3) return false;
  const i = n - 1, v = value ?? COND_VALUE[cond] ?? 0;
  if (cond === 'rsi_above' || cond === 'rsi_below') { const r = rsi(closes, 14); return crossed(r[i - 1], v, r[i], v, cond === 'rsi_above'); }
  if (cond === 'ema_cross_up' || cond === 'ema_cross_down') { const a = ema(closes, 20), b = ema(closes, 50); return crossed(a[i - 1], b[i - 1], a[i], b[i], cond === 'ema_cross_up'); }
  if (cond === 'price_above_ema' || cond === 'price_below_ema') { const e = ema(closes, Math.max(2, Math.round(v))); return crossed(closes[i - 1], e[i - 1], closes[i], e[i], cond === 'price_above_ema'); }
  const f = ema(closes, 12), s = ema(closes, 26), m = closes.map((_, k) => f[k] - s[k]);
  const st = m.findIndex(Number.isFinite); if (st < 0) return false;
  const sig = new Array<number>(n).fill(NaN); ema(m.slice(st), 9).forEach((x, k) => { sig[st + k] = x; });
  return crossed(m[i - 1], sig[i - 1], m[i], sig[i], cond === 'macd_cross_up');
}

export function condText(cond: IndicatorCond, value?: number): string {
  return COND_VALUE[cond] !== undefined ? `${COND_LABEL[cond]} ${value ?? COND_VALUE[cond]}` : COND_LABEL[cond];
}

// ---- alerts on ANY indicator: on one of its lines, levels, zones or signals
import type { IndicatorOutput } from './indicators/api';
export type IndPart = 'line' | 'level' | 'zone' | 'signal';
export type IndOp = 'price_above' | 'price_below' | 'above' | 'below' | 'over' | 'under' | 'enter' | 'new';
export interface IndRule {
  plugin: string; /** the indicator's name as the owner reads it */ name: string; params: Record<string, number | string | boolean>;
  part: IndPart; /** which line, level or zone, by its label; empty = any of them */ key: string; op: IndOp;
  /** for 'above' and 'below' */ value?: number; /** the other line, for 'over' and 'under' */ other?: string;
}
export interface MoveRule { pct: number; /** minutes to look back over; 0 = since the last daily close */ mins: number; dir: 'up' | 'down' | 'either' }

export interface IndChoices { lines: { name: string; title: string; onPrice: boolean; last?: number }[]; levels: { name: string; price: number }[]; zones: string[]; signals: string[] }
/**
 * An indicator's lines as a trader sees them. Some draw one line as many short stretches (green while up, red while down), each with
 * its own name; those that share a title and do not run side by side are one line here. Lines that do run side by side stay apart.
 */
function seenLines(out: IndicatorOutput): Map<string, { title: string; onPrice: boolean; at: Map<number, number>; last: number; lastTime: number }> {
  const byTitle = new Map<string, NonNullable<IndicatorOutput['lines']>>(), res: ReturnType<typeof seenLines> = new Map();
  for (const l of out.lines || []) if (l.points.length) byTitle.set(l.title ?? l.name, [...(byTitle.get(l.title ?? l.name) || []), l]);
  for (const [title, ls] of byTitle) {
    const all = ls.reduce((n, l) => n + l.points.length, 0), times = new Set(ls.flatMap((l) => l.points.map((p) => p.time)));
    const join = all - times.size <= ls.length; // stretches may share the candle where one hands over to the next
    for (const [key, part] of join ? [[title, [...ls].sort((a, b) => a.points[0].time - b.points[0].time)] as const] : ls.map((l) => [l.name, [l]] as const)) {
      const at = new Map<number, number>(); for (const l of part) for (const p of l.points) at.set(p.time, p.value);
      const end = part[part.length - 1].points, p = end[end.length - 1];
      res.set(key, { title: join ? title : key, onPrice: part[0].pane === 'main', at, last: p.value, lastTime: p.time });
    }
  }
  return res;
}
/** Things that happen at a moment: small marks on a candle, and finished pieces with a name (a break of structure, a divergence, a pattern). */
const events = (o: IndicatorOutput) => [...(o.marks || []).map((m) => ({ id: m.time, time: m.time, text: m.text })), ...(o.segments || []).filter((s) => s.label && !s.extend).map((s) => ({ id: s.from.time, time: s.to.time, text: s.label }))];
/** Everything in an indicator's output that an alert can be set on. */
export function indChoices(out: IndicatorOutput, /** the latest candle's time */ latest = Infinity): IndChoices {
  const uniq = (a: string[]) => [...new Set(a.filter(Boolean))].slice(0, 40), levels = new Map<string, number>();
  const lines = [...seenLines(out)].map(([name, l]) => ({ name, title: l.title, onPrice: l.onPrice, last: l.last, t: l.lastTime })), newest = Math.max(0, ...lines.map((l) => l.t));
  const running = lines.filter((l) => l.t === newest).map(({ t: _t, ...l }) => l); // a line that stopped in the past can never be crossed again
  for (const l of out.levels || []) if ((l.to === undefined || l.to >= latest) && l.label) levels.set(l.label, l.price);
  return { lines: running.slice(0, 40), levels: [...levels].slice(-40).map(([name, price]) => ({ name, price })), zones: uniq((out.boxes || []).map((b) => b.label)), signals: uniq(events(out).map((m) => m.text)) };
}

/**
 * Did the rule become true on the last of these FINISHED candles? `now` is the indicator worked out on all of them, `before` on all
 * but the last, so a signal that is confirmed a few candles late still counts at the moment it first appears.
 */
export function indHit(r: IndRule, candles: { time: number; close: number }[], now: IndicatorOutput, before: IndicatorOutput): boolean {
  const n = candles.length; if (n < 3) return false;
  const a = candles[n - 2], b = candles[n - 1];
  const seen = r.part === 'line' ? seenLines(now) : null, at = (name: string, t: number) => seen!.get(name)?.at.get(t) ?? NaN;
  if (r.part === 'line') {
    const x0 = at(r.key, a.time), x1 = at(r.key, b.time);
    if (r.op === 'price_above' || r.op === 'price_below') return crossed(a.close, x0, b.close, x1, r.op === 'price_above');
    if (r.op === 'above' || r.op === 'below') return r.value !== undefined && crossed(x0, r.value, x1, r.value, r.op === 'above');
    if ((r.op === 'over' || r.op === 'under') && r.other) return crossed(x0, at(r.other, a.time), x1, at(r.other, b.time), r.op === 'over');
    return false;
  }
  if (r.part === 'level') return (now.levels || []).some((l) => (l.to === undefined || l.to >= b.time) && (!r.key || l.label === r.key) && l.from <= b.time && (r.op === 'price_above' || r.op === 'price_below') && crossed(a.close, l.price, b.close, l.price, r.op === 'price_above'));
  if (r.part === 'zone') {
    const mine = (o: IndicatorOutput) => (o.boxes || []).filter((z) => !r.key || z.label === r.key);
    if (r.op === 'new') { const had = new Set(mine(before).map((z) => `${z.from}|${z.label}`)); return mine(now).some((z) => !had.has(`${z.from}|${z.label}`)); }
    const inside = (z: { top: number; bottom: number }, p: number) => p <= z.top && p >= z.bottom;
    return mine(now).some((z) => z.from < b.time && (z.to === undefined || z.to >= b.time) && inside(z, b.close) && !inside(z, a.close));
  }
  const mine = (o: IndicatorOutput) => events(o).filter((m) => !r.key || m.text === r.key), had = new Set(mine(before).map((m) => `${m.id}|${m.text}`)); // a piece is known by where it starts, so one that keeps stretching to the newest candle is not news again
  return mine(now).some((m) => !had.has(`${m.id}|${m.text}`) && m.time >= candles[Math.max(0, n - 30)].time); // an old signal that only reappears is not news
}

type Bar = { time: number; open: number; high: number; low: number; close: number };
export interface Move { pct: number; from: number; to: number }
const pct = (from: number, to: number): Move => ({ pct: from > 0 ? ((to - from) / from) * 100 : 0, from, to });
/** The furthest the latest candles went above and below a starting price (yesterday's close). */
export const moveSince = (ref: number, recent: Bar[]): Move[] => (recent.length ? [pct(ref, Math.max(...recent.map((c) => c.high))), pct(ref, Math.min(...recent.map((c) => c.low)))] : []);
/**
 * The biggest rise and fall that ended in the newest three one-minute candles and took `mins` minutes or less. A jump over a night or a weekend is
 * not counted: only candles inside the window are looked at. `after`: ignore everything up to here (the alert already fired on it).
 */
export function moveIn(candles: Bar[], mins: number, after = -Infinity): Move[] {
  let up: Move | null = null, down: Move | null = null;
  for (let k = Math.max(0, candles.length - 3); k < candles.length; k++) {
    const end = candles[k]; if (end.time <= after) continue;
    let lo = end.open, hi = end.open; // inside one candle nobody knows which came first, its high or its low
    for (let i = k - 1; i >= 0 && candles[i].time >= end.time - mins * 60 && candles[i].time > after; i--) { lo = Math.min(lo, candles[i].low); hi = Math.max(hi, candles[i].high); }
    const u = pct(lo, end.high), d = pct(hi, end.low); if (!up || u.pct > up.pct) up = u; if (!down || d.pct < down.pct) down = d;
  }
  return up && down ? [up, down] : [];
}
export const moveHit = (m: MoveRule, pct: number) => Math.abs(pct) >= m.pct && (m.dir === 'either' || (m.dir === 'up' ? pct > 0 : pct < 0));

const WINDOW_NAME: Record<number, string> = { 0: 'since the last daily close', 15: 'in 15 minutes', 60: 'in an hour', 240: 'in 4 hours' };
export const moveText = (m: MoveRule) => `moves ${m.dir === 'either' ? '' : `${m.dir} `}${m.pct}% ${WINDOW_NAME[m.mins] || `in ${m.mins} minutes`}`;
export function indText(r: IndRule): string {
  const what = `${r.name}${r.key ? `: ${r.key}` : ''}`;
  switch (r.op) {
    case 'price_above': return `closes above ${what}`; case 'price_below': return `closes below ${what}`;
    case 'above': return `${what} rises above ${r.value}`; case 'below': return `${what} falls below ${r.value}`;
    case 'over': return `${what} crosses above ${r.other}`; case 'under': return `${what} crosses below ${r.other}`;
    case 'enter': return `closes inside a ${what} zone`; default: return r.part === 'zone' ? `new ${what} zone` : `new signal from ${what}`;
  }
}
/** Any alert that is checked by the server, in plain words. */
/** How often an alert may go off: minutes of rest, and the words for it. '' = once. */
export const AGAIN: [string, string][] = [['', 'Once, then it stops'], ['1', 'Every time, at most once a minute'], ['15', 'Every time, at most every 15 minutes'], ['60', 'Every time, at most once an hour'], ['1440', 'Every time, at most once a day']];
export const ENDS: [string, string][] = [['', 'No end'], ['day', 'End of today'], ['week', 'End of Friday'], ['30', 'In 30 days']];
/** When an alert set now ends (Unix seconds): midnight tonight, midnight after Friday, or so many days. Days are the owner's own. */
export function endOf(what: string, tz: string, now = Date.now()): number | undefined {
  if (what === '30') return Math.floor(now / 1000) + 30 * 86400; if (what !== 'day' && what !== 'week') return undefined;
  const at = (ms: number) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(ms).reduce((o, p) => ({ ...o, [p.type]: p.value }), {} as Record<string, string>);
  const p = at(now), day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), gone = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second), ahead = what === 'day' ? 1 : ((5 - day + 7) % 7) + 1;
  let end = Math.floor(now / 1000) - gone + ahead * 86400; const h = Number(at(end * 1000).hour); if (h) end += (h > 12 ? 24 - h : -h) * 3600; // the clocks changed on the way
  return end;
}
export const againWords = (mins: number | undefined) => (!mins ? '' : mins >= 1440 ? 'repeats, once a day at most' : mins >= 60 ? 'repeats, once an hour at most' : mins === 1 ? 'repeats' : `repeats, every ${mins} min at most`);

export function alertText(a: { tf?: string; cond?: IndicatorCond; value?: number; ind?: IndRule; move?: MoveRule }): string {
  return a.move ? moveText(a.move) : `${a.tf}: ${a.ind ? indText(a.ind) : a.cond ? condText(a.cond, a.value) : 'indicator'}`;
}
