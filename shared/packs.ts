// The add-on library: "packs" that install with one click.
// A pack is settings only, never code: a workspace layout, a set of indicators, a colour theme, a share list,
// a screener set-up or playbook notes. Everything in a pack is checked against fixed lists here before it is
// shown or installed, so a pack from a stranger can not run anything on your computer.
import { TFS as ALL_TFS, type AddOnType, type Theme, type Tf } from './types';
import { SCREEN_RULES } from './screener';
import { cleanTicker } from './sharelists';

export const ADDON_TYPES = ['charts', 'favourites', 'markets', 'depth', 'scan', 'screener', 'strength', 'seasons', 'mood', 'economy', 'briefs', 'news', 'alerts', 'drawings', 'ai', 'history', 'outlook', 'measure', 'heat', 'trades', 'calendar', 'headlines', 'account', 'scores', 'orders', 'watcher', 'best', 'checklist', 'aipic', 'looks', 'sessions', 'levels', 'range', 'plan', 'size', 'minichart', 'movers', 'journal', 'notes', 'corr', 'vol', 'hours', 'costs', 'cot', 'earnings', 'anns', 'tracker', 'paper', 'happened', 'banks', 'yields', 'results', 'days', 'handover', 'beforeopen', 'asxall', 'asxetfs', 'asxday', 'divs'] as const satisfies readonly AddOnType[];
type Missing = Exclude<AddOnType, (typeof ADDON_TYPES)[number]>;
const _everyAddOnListed: Missing extends never ? true : never = true; void _everyAddOnListed; // a new add-on type must be added above

export type PackKind = 'workspace' | 'indicators' | 'theme' | 'shares' | 'screener' | 'playbook';
export const KIND_NAMES: Record<PackKind, string> = { workspace: 'Workspaces', indicators: 'Indicator sets', theme: 'Themes', shares: 'Share lists', screener: 'Screener set-ups', playbook: 'Playbook notes' };
export interface PackParts {
  workspace?: { name: string; addons: { type: AddOnType; w: number; h: number }[] };
  /** Indicator add-on ids, with any settings that differ from that indicator's own defaults. */
  indicators?: { plugin: string; params?: Record<string, number | string | boolean> }[];
  theme?: Theme;
  /** Tickers as Yahoo Finance writes them, for "My share list". */
  shares?: string[];
  screener?: { universe?: string; tf: Tf; rules: string[]; match: 'all' | 'any' };
  playbook?: { title: string; body: string }[];
}
export interface Pack { boobook_pack: 1; id: string; name: string; about: string; author: string; parts: PackParts; /** set by the app, never read from a file */ from?: 'built-in' | 'community' | 'file' }

const HEX = /^#[0-9a-f]{6}$/i, WIDTHS = [3, 4, 6, 8, 12], TFS: Tf[] = ALL_TFS;
const text = (v: unknown, max: number): string => String(typeof v === 'string' || typeof v === 'number' ? v : '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, '').trim().slice(0, max);
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);

/** Checks one pack from anywhere. Returns the safe pack, or throws a plain-English reason. Unknown fields are dropped. */
export function cleanPack(raw: unknown): Pack {
  const r = raw as any;
  if (!r || typeof r !== 'object' || r.boobook_pack !== 1) throw new Error('This is not a Boobook pack file');
  const id = text(r.id, 41).toLowerCase(), name = text(r.name, 60);
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(id)) throw new Error('The pack id must be 3 to 41 lower-case letters, numbers or dashes');
  if (!name) throw new Error('The pack has no name');
  const p = r.parts && typeof r.parts === 'object' ? r.parts : {}, parts: PackParts = {};
  if (p.workspace) {
    const addons = list(p.workspace.addons, 12).map((a: any) => ({ type: a?.type as AddOnType, w: WIDTHS.includes(a?.w) ? a.w : 4, h: Math.max(1, Math.min(4, Math.round(Number(a?.h)) || 2)) })).filter((a) => (ADDON_TYPES as readonly string[]).includes(a.type));
    const oneChart = addons.filter((a, i) => a.type !== 'charts' || addons.findIndex((x) => x.type === 'charts') === i);
    if (oneChart.length) parts.workspace = { name: text(p.workspace.name, 30) || name.slice(0, 30), addons: oneChart };
  }
  if (p.indicators) {
    const inds = list(p.indicators, 12).map((i: any) => {
      const plugin = text(i?.plugin, 40), params: Record<string, number | string | boolean> = {};
      for (const [k, v] of Object.entries(i?.params && typeof i.params === 'object' ? i.params : {}).slice(0, 30)) {
        if (!/^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(k)) continue;
        if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) params[k] = v; else if (typeof v === 'string') params[k] = text(v, 40);
      }
      return { plugin, ...(Object.keys(params).length ? { params } : {}) };
    }).filter((i) => /^[a-z0-9][a-z0-9-]{1,39}$/.test(i.plugin));
    if (inds.length) parts.indicators = inds;
  }
  if (p.theme && typeof p.theme === 'object') {
    const t = p.theme, keys = ['primary', 'highlight', 'up', 'down', 'tint', 'accent'] as const;
    if (keys.every((k) => typeof t[k] === 'string' && HEX.test(t[k]))) parts.theme = Object.fromEntries(keys.map((k) => [k, t[k].toLowerCase()])) as unknown as Theme;
  }
  if (p.shares) { const s = [...new Set(list(p.shares, 100).map((t) => cleanTicker(String(t))).filter((t): t is string => !!t))]; if (s.length) parts.shares = s; }
  if (p.screener && typeof p.screener === 'object') {
    const rules = list(p.screener.rules, 8).map(String).filter((x) => SCREEN_RULES.some((q) => q.id === x));
    if (rules.length && TFS.includes(p.screener.tf)) parts.screener = { tf: p.screener.tf, rules, match: p.screener.match === 'any' ? 'any' : 'all', ...(typeof p.screener.universe === 'string' && /^[A-Za-z][A-Za-z -]{1,30}$/.test(p.screener.universe) ? { universe: p.screener.universe } : {}) };
  }
  if (p.playbook) { const e = list(p.playbook, 5).map((x: any) => ({ title: text(x?.title, 80), body: text(x?.body, 4000) })).filter((x) => x.title && x.body); if (e.length) parts.playbook = e; }
  if (!Object.keys(parts).length) throw new Error('The pack has nothing in it that Boobook can install');
  return { boobook_pack: 1, id, name, about: text(r.about, 240), author: text(r.author, 40) || 'Unknown', parts };
}
/** Checks a whole library file ({ packs: [...] }). Bad packs are left out and named. */
export function cleanLibrary(raw: unknown, max = 200): { packs: Pack[]; problems: string[] } {
  const packs: Pack[] = [], problems: string[] = [], seen = new Set<string>();
  for (const [i, x] of list((raw as any)?.packs, max).entries()) {
    try { const p = cleanPack(x); if (seen.has(p.id)) throw new Error('same id as an earlier pack'); seen.add(p.id); packs.push(p); }
    catch (e) { problems.push(`Pack ${i + 1}${typeof (x as any)?.name === 'string' ? ` (${text((x as any).name, 30)})` : ''}: ${(e as Error).message}`); }
  }
  return { packs, problems: problems.slice(0, 10) };
}
export const packKinds = (p: Pack): PackKind[] => (Object.keys(KIND_NAMES) as PackKind[]).filter((k) => p.parts[k]);
/** What installing a pack adds, in plain words, one line per part. */
export function packAdds(p: Pack, addonName: (t: AddOnType) => string = (t) => t, indicatorName: (id: string) => string = (id) => id): string[] {
  const o: string[] = [], x = p.parts;
  if (x.workspace) o.push(`A workspace called "${x.workspace.name}": ${x.workspace.addons.map((a) => addonName(a.type)).join(', ')}`);
  if (x.indicators) o.push(`${x.indicators.length} indicator${x.indicators.length > 1 ? 's' : ''} on your charts: ${x.indicators.map((i) => indicatorName(i.plugin) + (i.params && typeof i.params.period === 'number' ? ` ${i.params.period}` : '')).join(', ')}`);
  if (x.theme) o.push('A colour theme (text stays white)');
  if (x.shares) o.push(`${x.shares.length} tickers added to My share list: ${x.shares.slice(0, 8).join(', ')}${x.shares.length > 8 ? '…' : ''}`);
  if (x.screener) o.push(`A screener set-up on ${x.screener.tf}: ${x.screener.rules.map((r) => SCREEN_RULES.find((q) => q.id === r)?.name || r).join(x.screener.match === 'any' ? ' or ' : ' and ')}`);
  if (x.playbook) o.push(`${x.playbook.length} playbook note${x.playbook.length > 1 ? 's' : ''} the AI will read: ${x.playbook.map((e) => e.title).join(', ')}`);
  return o;
}

const B = (id: string, name: string, about: string, parts: PackParts): Pack => ({ boobook_pack: 1, id, name, about, author: 'Boobook', parts });
/** Packs that ship with the app, so the library is never empty and works with no internet. */
export const BUILT_IN_PACKS: Pack[] = [
  B('morning-routine', 'Morning routine', 'One screen to read before the open: account, the AI\'s briefing, news coming up, market mood and currency strength.', { workspace: { name: 'Morning routine', addons: [{ type: 'account', w: 12, h: 1 }, { type: 'briefs', w: 4, h: 3 }, { type: 'calendar', w: 4, h: 3 }, { type: 'mood', w: 4, h: 3 }, { type: 'strength', w: 6, h: 2 }, { type: 'headlines', w: 6, h: 2 }] } }),
  B('trend-follower-desk', 'Trend follower desk', 'Charts beside the screener, with mood, rotation and seasons underneath. Comes with the weekly trend scan set-up.', { workspace: { name: 'Trend follower', addons: [{ type: 'charts', w: 8, h: 3 }, { type: 'screener', w: 4, h: 3 }, { type: 'mood', w: 6, h: 3 }, { type: 'seasons', w: 6, h: 3 }] }, screener: { tf: 'W' as Tf, rules: ['high-20', 'strong-run', 'above-200'], match: 'all' } }),
  B('forex-desk', 'Forex desk', 'Charts, currency strength, news coming up, depth and your orders on one screen.', { workspace: { name: 'Forex desk', addons: [{ type: 'charts', w: 8, h: 3 }, { type: 'strength', w: 4, h: 2 }, { type: 'calendar', w: 4, h: 2 }, { type: 'depth', w: 4, h: 3 }, { type: 'orders', w: 8, h: 2 }] } }),
  B('ai-copilot', 'AI co-pilot', 'Charts with the AI chat, the AI watcher, your alerts and the AI\'s scorecard beside them.', { workspace: { name: 'AI co-pilot', addons: [{ type: 'charts', w: 8, h: 4 }, { type: 'ai', w: 4, h: 4 }, { type: 'watcher', w: 4, h: 3 }, { type: 'alerts', w: 4, h: 3 }, { type: 'scores', w: 4, h: 3 }] } }),
  B('trend-following-set', 'Trend following indicators', 'A long trend filter, a band breakout for starts and ends, a chandelier exit for the stop and the 0 to 100 trend score.', { indicators: [{ plugin: 'trend-filter' }, { plugin: 'band-breakout' }, { plugin: 'chandelier' }, { plugin: 'trend-score' }] }),
  B('smart-money-set', 'Smart money indicators', 'Fair value gaps and order blocks, market structure, liquidity pools, premium and discount, and the session kill zones.', { indicators: [{ plugin: 'smc' }, { plugin: 'structure' }, { plugin: 'liquidity' }, { plugin: 'premium-discount' }, { plugin: 'killzones' }] }),
  B('clean-day-trading-set', 'Clean day-trading indicators', 'Just the lines most day traders watch: 20 and 50 averages, session VWAP, yesterday\'s and last week\'s high and low, and the first-hour range.', { indicators: [{ plugin: 'ema', params: { period: 20 } }, { plugin: 'ema', params: { period: 50, color: '#4fc3f7' } }, { plugin: 'vwap' }, { plugin: 'prev-levels' }, { plugin: 'first-hour' }] }),
  B('momentum-set', 'Momentum indicators', 'RSI, MACD and the squeeze: is the move speeding up, slowing down or coiling.', { indicators: [{ plugin: 'rsi' }, { plugin: 'macd' }, { plugin: 'squeeze' }] }),
  B('theme-ocean', 'Ocean theme', 'Deep teal with soft green and coral candles.', { theme: { primary: '#0e7490', highlight: '#67e8f9', up: '#34d399', down: '#fb7185', tint: '#062a33', accent: '#fde047' } }),
  B('theme-ember', 'Ember theme', 'Warm orange on black with green and red candles.', { theme: { primary: '#c2410c', highlight: '#fdba74', up: '#4ade80', down: '#f87171', tint: '#2b1206', accent: '#fde68a' } }),
  B('shares-asx-banks-miners', 'ASX banks and miners', 'The big four banks, Macquarie and the large miners and energy names, for My share list.', { shares: ['CBA.AX', 'NAB.AX', 'WBC.AX', 'ANZ.AX', 'MQG.AX', 'BHP.AX', 'RIO.AX', 'FMG.AX', 'S32.AX', 'NST.AX', 'EVN.AX', 'WDS.AX', 'STO.AX', 'MIN.AX', 'PLS.AX'] }),
  B('shares-us-tech', 'US tech leaders', 'Fifteen of the largest US technology and chip companies, for My share list.', { shares: ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', 'TSLA', 'AVGO', 'AMD', 'ORCL', 'CRM', 'ADBE', 'NFLX', 'QCOM', 'PLTR'] }),
  B('screen-pullback', 'Pullback in an up-trend', 'Screener set-up: markets above their 200 average whose RSI has dropped low. A dip inside a bigger up-trend.', { screener: { tf: 'D' as Tf, rules: ['above-200', 'rsi-low'], match: 'all' } }),
  B('screen-coiling', 'Coiling before a move', 'Screener set-up: markets in a squeeze, where the range has gone quiet. Often comes before a bigger move, in either direction.', { screener: { tf: 'D' as Tf, rules: ['squeeze'], match: 'all' } }),
  B('playbook-weekly-trend', 'Weekly trend-following rules', 'Plain rules for following trends on weekly charts, as a playbook note the AI checks your ideas against.', { playbook: [{ title: 'Weekly trend following', body: 'Only look at weekly candles that have finished.\n\nBuy idea: the market is above its 200-day average, has risen 30% or more over the last 20 weeks, and closes the week at a new 20-week high.\n\nStop: a trailing stop under the market (for example a chandelier exit, or a fixed percentage under the highest weekly close). Move it up only, never down.\n\nExit: the weekly close is under the trailing stop. No profit target.\n\nSize: risk the same small share of the account on every position, measured from entry to the first stop.\n\nSkip: markets under their 200-day average, and anything you could not sell easily.\n\nThis is a description of a method, not advice. Test it on your own markets with the back-tester first.' }] }),
];
