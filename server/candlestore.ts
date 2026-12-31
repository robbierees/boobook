// The app's memory of past prices: a year or more of finished candles for the main markets, kept on this server and topped
// up once a day. It is what the checklist and the models are tested on. Read only: it asks for candles and nothing else,
// it always waits behind anything a person is looking at, and it never asks for the same candle twice.
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { isShareSymbol } from '../shared/sharelists';
import { sectionOf } from '../shared/markets';
import { TF_SECONDS } from '../shared/timeframes';
import type { Candle, SymbolInfo, Tf } from '../shared/types';
import type { App } from './app';
import { DATA, log, saveCache } from './store';

type Row = [time: number, open: number, high: number, low: number, close: number, volume: number];
const DAY = 86400;
/** How far back each timeframe is kept, in days. The slow ones start earlier so the first graded day already has its trend. */
export const STORE_DAYS: Partial<Record<Tf, number>> = { '15m': 380, '1h': 440, '4h': 560, D: 1100, W: 2200 };
const TFS = ['W', 'D', '4h', '1h', '15m'] as Tf[], MOST = 60;
const MAJOR = new Set(['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF']);

/** The markets worth remembering: favourites, the 28 main currency pairs, the main indices, metals and energy, and four coins. */
export function storeMarkets(all: SymbolInfo[], favourites: string[]): string[] {
  const names = new Set(all.map((s) => s.name)), out = new Set(favourites.filter((s) => names.has(s) && !isShareSymbol(s)));
  const by: Record<string, number> = {};
  for (const s of all) {
    const kind = sectionOf(s.name, s.description), n = s.name.toUpperCase();
    const want = kind === 'Forex' ? n.length === 6 && MAJOR.has(n.slice(0, 3)) && MAJOR.has(n.slice(3)) : kind === 'Metals' ? /^X(AU|AG|PT|PD|CU)USD$/.test(n) : kind === 'Crypto' ? /^(BTC|ETH|SOL|XRP)USD$/.test(n) : kind === 'Indices' ? !/[-_]/.test(n) && !/VIX|USDX/.test(n) : kind === 'Energy' ? !/[-_]/.test(n) : false;
    if (want && (by[kind] = (by[kind] || 0) + 1) <= (kind === 'Forex' ? 28 : kind === 'Indices' ? 16 : 5)) out.add(s.name);
  }
  return [...out].slice(0, MOST);
}

export class CandleStore {
  private timer: ReturnType<typeof setTimeout> | null = null; private halt = false;
  /** Told when every market is up to date. */
  onDone: (() => void) | null = null;
  state = { markets: 0, done: 0, candles: 0, at: 0, problem: '' };
  constructor(private app: App, private dir = path.join(DATA, 'candlestore'), private clock = () => Date.now() / 1000, private sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {}
  private file(symbol: string, tf: Tf) { return path.join(this.dir, `${symbol.replace(/[^\w.-]/g, '_')}.${tf}.json.gz`); }
  /** The markets that have candles kept. */
  held(): string[] { try { return fs.readdirSync(this.dir).filter((f) => f.endsWith('.15m.json.gz')).map((f) => f.slice(0, -12)); } catch { return []; } }
  read(symbol: string, tf: Tf): Candle[] {
    try { return (JSON.parse(gunzipSync(fs.readFileSync(this.file(symbol, tf))).toString()) as Row[]).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume })); } catch { return []; }
  }
  private write(symbol: string, tf: Tf, bars: Candle[]) {
    fs.mkdirSync(this.dir, { recursive: true });
    const f = this.file(symbol, tf), tmp = `${f}.tmp`; fs.writeFileSync(tmp, gzipSync(JSON.stringify(bars.map((c): Row => [c.time, c.open, c.high, c.low, c.close, c.volume])))); fs.renameSync(tmp, f);
  }
  /** Brings one market and timeframe up to date. Only finished candles are kept. */
  async top(symbol: string, tf: Tf): Promise<number> {
    const now = this.clock(), dur = TF_SECONDS[tf], had = this.read(symbol, tf), from = had.length ? had[had.length - 1].time : now - STORE_DAYS[tf]! * DAY, got: Candle[][] = [];
    if (had.length && now < from + 2 * dur) return had.length;
    for (let to = Math.floor(now - dur) + 1, k = 0; k < 60 && to > from; k++) { // newest first, back to what is already kept
      const need = Math.max(5, Math.min(1000, Math.ceil((to - from) / dur) + 5)), bars = (await this.app.feed.history(symbol, tf, to, need, 'soon')).filter((c) => c.time < to && c.time + dur <= now);
      if (!bars.length) break;
      got.unshift(bars); to = bars[0].time; await this.sleep(150);
    }
    const seen = new Map<number, Candle>(); for (const c of [...had, ...got.flat()]) if (c.time >= now - STORE_DAYS[tf]! * DAY && !(had.length && c.time < had[0].time)) seen.set(c.time, c);
    const all = [...seen.values()].sort((a, b) => a.time - b.time); if (all.length) this.write(symbol, tf, all);
    return all.length;
  }
  async pass(): Promise<void> {
    const listed = await this.app.feed.symbols(), list = storeMarkets(listed, this.app.settings.watchlist);
    saveCache('candlestore-sections', Object.fromEntries(listed.filter((s) => list.includes(s.name)).map((s) => [s.name, sectionOf(s.name, s.description)])));
    this.state = { markets: list.length, done: 0, candles: 0, at: 0, problem: '' };
    for (const s of list) {
      for (const tf of TFS) { if (this.halt) return; try { this.state.candles += await this.top(s, tf); } catch (e) { this.state.problem = `${s} ${tf}: ${(e as Error).message}`; } }
      this.state.done++;
    }
    this.onDone?.();
    this.state.at = Math.floor(this.clock()); log(`candlestore: ${this.state.done} markets, ${this.state.candles} candles${this.state.problem ? `, last problem ${this.state.problem}` : ''}`);
  }
  /** Starts two minutes after the app, then once a day. Only on a broker connection with real prices. */
  start() {
    this.halt = false; if (this.timer) return;
    const go = async () => { let next = DAY * 1000; try { if (this.app.settings.feedMode === 'ctrader' && this.app.feed.status().state === 'live') await this.pass(); else next = 10 * 60000; } catch (e) { log(`candlestore: ${(e as Error).message}`); next = 10 * 60000; } if (!this.halt) { this.timer = setTimeout(() => void go(), next); this.timer.unref?.(); } };
    this.timer = setTimeout(() => void go(), 120000); this.timer.unref?.();
  }
  stop() { this.halt = true; if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
