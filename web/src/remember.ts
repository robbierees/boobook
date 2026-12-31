// What this screen has already been shown, so going back to a workspace paints at once and then brings itself up to date.
// In memory only: closing the page forgets it all.
import type { Candle } from '../../shared/types';

const MAX_ANSWERS = 120, MAX_CHARTS = 48, KEEP = 1500;
const answers = new Map<string, { at: number; v: unknown }>();
const charts = new Map<string, { at: number; data: Candle[] }>();
const put = <T>(m: Map<string, T>, k: string, v: T, max: number) => { m.delete(k); m.set(k, v); while (m.size > max) m.delete(m.keys().next().value!); };

/** Depth, quotes and candles change too fast or are kept elsewhere; the start-up answer is large and only wanted once. */
const SKIP = /^\/api\/(candles|depth|quotes|boot|symbols|trades|money|backup|setup)\b/;
export function keepAnswer(url: string, v: unknown, now = Date.now()) { if (!SKIP.test(url)) put(answers, url, { at: now, v }, MAX_ANSWERS); }
/** The last answer to exactly this question, if it is recent. It names its market, so it is never another market's. */
export function lastAnswer<T>(url: string | null, secs = 300, now = Date.now()): T | null { const h = url ? answers.get(url) : undefined; return h && now - h.at < secs * 1000 ? (h.v as T) : null; }

/** `key` holds the price source, the market and the timeframe. */
export function keepChart(key: string, data: Candle[], now = Date.now()) { if (data.length) put(charts, key, { at: now, data: data.slice(-KEEP) }, MAX_CHARTS); }
/** Candles from the last half hour (or the last two candles' worth on longer timeframes). Older than that, wait for the real ones. */
export function lastChart(key: string, tfSecs: number, now = Date.now()): Candle[] | null { const h = charts.get(key); return h && now - h.at < Math.min(6 * 3600, Math.max(1800, 2 * tfSecs)) * 1000 ? h.data.slice() : null; }
export function forgetAll() { answers.clear(); charts.clear(); }

/** Puts fresh candles over remembered ones. When they no longer touch, the remembered ones go, so a chart never has a hole in it. */
export function freshen(old: Candle[], fresh: Candle[], merge: (a: Candle[], b: Candle[]) => Candle[]): Candle[] { return !fresh.length ? old : !old.length || fresh[0].time > old[old.length - 1].time ? fresh : merge(old, fresh); }
