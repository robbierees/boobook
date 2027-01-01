// Ready-made workspaces for one kind of market each. Plain data: which widgets, where, and how big, on the 12-column grid
// (12 rows to one screen height). To add your own, copy an entry and change the boxes. Everything can be moved afterwards.
import type { AddOnType, Tf } from './types';
import { SECTIONS, sectionOf, type Section } from './markets';

/** One widget in a template: type, left column, top row, width, height, and any choices it starts with. */
export type TemplateBox = [type: AddOnType, x: number, y: number, w: number, h: number, opt?: Record<string, string>];
export interface MarketTemplate {
  id: string; name: string; about: string;
  /** When set, the new workspace's charts open on a market in this section: see `openOn`. */
  section?: Section;
  /** The usual market for this template, by the names brokers commonly use, best first. */
  prefer?: string[];
  /** When set, the workspace opens with this many charts, one on each timeframe. */
  tfs?: Tf[];
  /** It is about ASX shares, so it opens on one: see `openShare`. */
  shares?: boolean;
  /** The fund it opens on when the free share prices are on. */
  fund?: string;
  boxes: TemplateBox[];
}

export const MARKET_TEMPLATES: MarketTemplate[] = [
  { id: 'm-forex', name: 'Forex', about: 'Charts, currency strength, key levels, sessions clock, news coming up, spread, central banks, bond yields and positioning', section: 'Forex', prefer: ['EURUSD', 'AUDUSD'], tfs: ['4h', '15m'],
    boxes: [['charts', 0, 0, 8, 7], ['strength', 8, 0, 4, 7, { tf: '4h' }], ['levels', 0, 7, 3, 5], ['sessions', 3, 7, 3, 5], ['calendar', 6, 7, 4, 5], ['costs', 10, 7, 2, 2], ['range', 10, 9, 2, 3], ['banks', 0, 12, 6, 7], ['yields', 6, 12, 6, 7], ['cot', 0, 19, 6, 5], ['best', 6, 19, 6, 5]] },
  { id: 'm-indices', name: 'Indices', about: 'Charts, key levels, range used, volatility and the fear index, the overnight handover, news coming up, market mood and special days', section: 'Indices', prefer: ['AUS200', 'US500', 'SPX500'], tfs: ['1h', '5m'],
    boxes: [['charts', 0, 0, 8, 7], ['levels', 8, 0, 4, 5], ['range', 8, 5, 4, 3], ['vol', 8, 8, 4, 4], ['handover', 0, 7, 5, 5], ['calendar', 5, 7, 3, 5], ['mood', 0, 12, 8, 7, { list: 'shares-asx' }], ['days', 8, 12, 4, 7]] },
  { id: 'm-metals', name: 'Gold and metals', about: 'Charts, key levels, range used, volatility, positioning, news coming up, bond yields and seasons', section: 'Metals', prefer: ['XAUUSD', 'GOLD'], tfs: ['4h', '15m'],
    boxes: [['charts', 0, 0, 8, 7], ['levels', 8, 0, 4, 5], ['range', 8, 5, 4, 3], ['vol', 8, 8, 4, 4], ['cot', 0, 7, 4, 5], ['calendar', 4, 7, 4, 5], ['yields', 0, 12, 6, 7], ['seasons', 6, 12, 6, 7]] },
  { id: 'm-energy', name: 'Oil and energy', about: 'Charts, key levels, range used, volatility, positioning, stock reports coming up, seasons and what happened before', section: 'Energy', prefer: ['SpotCrude', 'XTIUSD', 'USOIL', 'WTI', 'SpotBrent', 'XBRUSD'], tfs: ['4h', '1h'],
    boxes: [['charts', 0, 0, 8, 7], ['levels', 8, 0, 4, 5], ['range', 8, 5, 4, 3], ['vol', 8, 8, 4, 4], ['cot', 0, 7, 4, 5], ['calendar', 4, 7, 4, 5], ['seasons', 0, 12, 6, 7], ['happened', 6, 12, 6, 7]] },
  { id: 'm-crypto', name: 'Crypto', about: 'Charts, key levels, range used, volatility, biggest crypto movers and positioning', section: 'Crypto', prefer: ['BTCUSD', 'BTCUSDT'], tfs: ['D', '4h'],
    boxes: [['charts', 0, 0, 8, 7], ['levels', 8, 0, 4, 5], ['range', 8, 5, 4, 3], ['vol', 8, 8, 4, 4], ['movers', 0, 7, 4, 5, { list: 'Crypto' }], ['cot', 4, 7, 4, 5]] },
  { id: 'm-asx', name: 'ASX shares', about: 'The market in one look, every ASX share beside its chart, before the open, dividends coming up and announcements', shares: true, tfs: ['D'],
    boxes: [['asxday', 0, 0, 12, 5], ['charts', 0, 5, 7, 7], ['asxall', 7, 5, 5, 7], ['beforeopen', 0, 12, 8, 12], ['divs', 8, 12, 4, 8], ['anns', 8, 20, 4, 4]] },
  { id: 'm-small', name: 'Small caps and miners', about: 'A chart beside every ASX share under $1, your results tracker, announcements, before the open and metal prices', shares: true, tfs: ['D'],
    boxes: [['charts', 0, 0, 7, 7], ['asxall', 7, 0, 5, 7, { band: '3' }], ['tracker', 0, 7, 7, 5], ['anns', 7, 7, 5, 5], ['beforeopen', 0, 12, 8, 12], ['movers', 8, 12, 4, 5, { list: 'Metals' }], ['calendar', 8, 17, 4, 7]] },
  { id: 'm-etf', name: 'ASX ETFs', about: 'Every ETF on the ASX by what it holds, with returns and a comparison, beside a weekly chart', fund: '$VAS.AX', prefer: ['AUS200'], tfs: ['W'],
    boxes: [['asxetfs', 0, 0, 7, 12], ['charts', 7, 0, 5, 12]] },
];

/** Starting points for any market. `lite` is used where some of the widgets are not offered (the try-it site). */
export const GENERAL_TEMPLATES: (MarketTemplate & { lite?: TemplateBox[] })[] = [
  { id: 'trading', name: 'Trading desk', about: 'For trading inside the day: two charts, who is waiting to trade, your orders and position size', tfs: ['1h', '5m'],
    boxes: [['charts', 0, 0, 8, 8], ['depth', 8, 0, 4, 7], ['orders', 0, 8, 8, 4], ['size', 8, 7, 4, 5]] },
  { id: 'topdown', name: 'Top-down', about: 'One market on four charts, weekly to 15 minute, with the checklist and key levels', tfs: ['W', 'D', '4h', '15m'],
    boxes: [['charts', 0, 0, 9, 12], ['checklist', 9, 0, 3, 7], ['levels', 9, 7, 3, 5]] },
  { id: 'swing', name: 'Swing trading', about: 'For holding days or weeks: weekly and daily charts, matches for your checklist, the checklist, positioning, seasons, screener and what moves together', tfs: ['W', 'D'],
    boxes: [['charts', 0, 0, 8, 7], ['best', 8, 0, 4, 5], ['checklist', 8, 5, 4, 7], ['cot', 0, 7, 4, 5], ['seasons', 4, 7, 4, 5], ['screener', 0, 12, 8, 8], ['corr', 8, 12, 4, 8]] },
  { id: 'news', name: 'News desk', about: 'Charts, news coming up, results against forecasts, headlines, central banks and bond yields', tfs: ['1h', '5m'],
    boxes: [['charts', 0, 0, 8, 7], ['calendar', 8, 0, 4, 7], ['results', 0, 7, 8, 5], ['headlines', 8, 7, 4, 5], ['banks', 0, 12, 6, 7], ['yields', 6, 12, 6, 7]],
    lite: [['charts', 0, 0, 8, 12], ['calendar', 8, 0, 4, 6], ['headlines', 8, 6, 4, 6], ['banks', 0, 12, 6, 7], ['yields', 6, 12, 6, 7]] },
  { id: 'overview', name: 'Market overview', about: 'What happened overnight, the mood, biggest moves, news coming up, matches for your checklist, trend scan and currency strength', 
    boxes: [['handover', 0, 0, 6, 7], ['mood', 6, 0, 6, 7, { list: 'shares-asx' }], ['movers', 0, 7, 3, 5, { list: 'Indices' }], ['calendar', 3, 7, 3, 5], ['best', 6, 7, 3, 5], ['days', 9, 7, 3, 5], ['scan', 0, 12, 6, 7], ['strength', 6, 12, 6, 7]],
    lite: [['mood', 0, 0, 6, 7, { list: 'Crypto' }], ['strength', 6, 0, 6, 7], ['movers', 0, 7, 3, 5, { list: 'Crypto' }], ['calendar', 3, 7, 5, 5], ['headlines', 8, 7, 4, 5], ['scan', 0, 12, 6, 7], ['banks', 6, 12, 6, 7]] },
  { id: 'blank', name: 'Blank', about: 'Start empty and add what you want', boxes: [] },
];

/** The charts a template opens with: its own timeframes, all on one market. Shares from the free source have no candles under a day. */
export function templateCharts<P extends { symbol: string; tf: Tf }>(panels: P[], open: string | null, tfs: Tf[] | undefined): { panels: P[]; layout: number } | null {
  if (!tfs?.length) return null;
  const market = open ?? panels[0]?.symbol ?? '', share = market.startsWith('$'), long = (t: Tf) => t === 'D' || t === 'W' || t === 'M', use = share ? [...new Set(tfs.map((t) => (long(t) ? t : 'D' as Tf)))] : tfs;
  return { layout: use.length, panels: Array.from({ length: Math.max(panels.length, use.length) }, (_, i) => { const p = panels[i] ?? panels[panels.length - 1]; return { ...p, symbol: market, tf: use[i] ?? (share && !long(p.tf) ? 'D' as Tf : p.tf) }; }) };
}
/** The share an ASX template opens on: the first one you have starred, then BHP at your broker, then BHP from the free source, then the index. */
export function openShare(favourites: string[], symbols: { name: string }[], free: boolean): string | null {
  const has = new Set(symbols.map((s) => s.name)), fav = favourites.find((n) => (/\.AU(-\d+)?$/i.test(n) && has.has(n)) || (free && /^\$.+\.AX$/i.test(n)));
  return fav ?? (has.has('BHP.AU') ? 'BHP.AU' : free ? '$BHP.AX' : has.has('AUS200') ? 'AUS200' : null);
}

/**
 * The market a template's charts should open on, or null to leave the charts as they are. In order: your first favourite
 * in the template's section; the usual market for it, if your broker has one by that name; the broker's first market in
 * the section that is not a share (a silver miner's share is not "metals").
 */
export function openOn(t: Pick<MarketTemplate, 'section' | 'prefer'>, favourites: string[], symbols: { name: string; description?: string }[]): string | null {
  const descr = new Map(symbols.map((x) => [x.name, x.description || ''])), share = (n: string) => n.includes('.') || n.startsWith('$');
  const inSection = (n: string) => !!t.section && !share(n) && sectionOf(n, descr.get(n)) === t.section;
  const fav = favourites.find(inSection); if (fav) return fav;
  const upper = new Map(symbols.map((x) => [x.name.toUpperCase(), x.name]));
  for (const p of t.prefer ?? []) { const hit = upper.get(p.toUpperCase()); if (hit) return hit; }
  return symbols.find((x) => inSection(x.name))?.name ?? null;
}

const NAME_HINTS: [RegExp, Section][] = [
  [/crypto|bitcoin|\bbtc\b|coins?\b/i, 'Crypto'], [/gold|silver|metal/i, 'Metals'], [/\boil\b|energy|\bgas\b/i, 'Energy'],
  [/\bfx\b|forex|currenc/i, 'Forex'], [/indices|index|indexes/i, 'Indices'], [/shares?|stocks?|\basx\b|miners?|equit/i, 'Shares and other'],
];
/**
 * The kind of market a workspace is about, or null for any. What you chose for it wins ('' means you chose "any");
 * otherwise it is read from the workspace's name, so one called "FX" is about forex without being told.
 */
export function deskMarket(desk: { name: string; section?: string } | null | undefined): Section | null {
  if (!desk) return null;
  if (desk.section !== undefined) return (SECTIONS as readonly string[]).includes(desk.section) ? (desk.section as Section) : null;
  return NAME_HINTS.find(([re]) => re.test(desk.name))?.[1] ?? null;
}
