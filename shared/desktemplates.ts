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
  boxes: TemplateBox[];
}

export const MARKET_TEMPLATES: MarketTemplate[] = [
  { id: 'm-forex', name: 'Forex', about: 'Charts, currency strength, central banks, bond yields, sessions clock, spread, news coming up and positioning', section: 'Forex', prefer: ['EURUSD', 'AUDUSD'],
    boxes: [['charts', 0, 0, 7, 7], ['strength', 7, 0, 5, 7], ['sessions', 0, 7, 3, 5], ['costs', 3, 7, 2, 5], ['calendar', 5, 7, 3, 5], ['cot', 8, 7, 4, 5], ['banks', 0, 12, 6, 7], ['yields', 6, 12, 6, 7]] },
  { id: 'm-indices', name: 'Indices', about: 'Charts, key levels, volatility and the fear index, range used, market mood, news coming up, the overnight handover and special days', section: 'Indices', prefer: ['US500', 'SPX500', 'AUS200'],
    boxes: [['charts', 0, 0, 8, 7], ['levels', 8, 0, 4, 5], ['vol', 8, 5, 4, 4], ['range', 8, 9, 4, 3], ['mood', 0, 7, 4, 5], ['calendar', 4, 7, 4, 5], ['handover', 0, 12, 8, 7], ['days', 8, 12, 4, 7]] },
  { id: 'm-metals', name: 'Gold and metals', about: 'Charts, positioning, volatility, range used, seasons and headlines', section: 'Metals', prefer: ['XAUUSD', 'GOLD'],
    boxes: [['charts', 0, 0, 8, 7], ['cot', 8, 0, 4, 5], ['vol', 8, 5, 4, 4], ['range', 8, 9, 4, 3], ['seasons', 0, 7, 5, 5], ['headlines', 5, 7, 3, 5]] },
  { id: 'm-energy', name: 'Oil and energy', about: 'Charts, positioning, volatility, range used, seasons and headlines', section: 'Energy', prefer: ['SpotCrude', 'XTIUSD', 'USOIL', 'WTI', 'SpotBrent', 'XBRUSD'],
    boxes: [['charts', 0, 0, 8, 7], ['cot', 8, 0, 4, 5], ['vol', 8, 5, 4, 4], ['range', 8, 9, 4, 3], ['seasons', 0, 7, 5, 5], ['headlines', 5, 7, 3, 5]] },
  { id: 'm-crypto', name: 'Crypto', about: 'Charts, biggest crypto movers, volatility, range used, key levels and headlines', section: 'Crypto', prefer: ['BTCUSD'],
    boxes: [['charts', 0, 0, 8, 7], ['movers', 8, 0, 4, 5, { list: 'Crypto' }], ['vol', 8, 5, 4, 4], ['range', 8, 9, 4, 3], ['levels', 0, 7, 4, 5], ['headlines', 4, 7, 4, 5]] },
  { id: 'm-asx', name: 'ASX shares', about: 'The market in one look, a daily and an hourly chart, every ASX share, dividends coming up, announcements and your results tracker', prefer: ['AUS200'], tfs: ['D', '1h'],
    boxes: [['asxday', 0, 0, 12, 5], ['charts', 0, 5, 12, 7], ['asxall', 0, 12, 8, 9], ['divs', 8, 12, 4, 9], ['tracker', 0, 21, 8, 3], ['anns', 8, 21, 4, 3]] },
  { id: 'm-etf', name: 'ASX ETFs', about: 'Every ETF on the ASX by what it holds, with returns and a comparison, beside the charts', prefer: ['AUS200'],
    boxes: [['asxetfs', 0, 0, 7, 12], ['charts', 7, 0, 5, 12]] },
];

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
