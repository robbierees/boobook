// Past losses first: before a trade, which finished trades like this one lost, and is there a losing run going on now.
// Plain counting. The limits are fixed here in advance, so a warning is never made up afterwards to suit a result.
import type { Trend } from './engine/scan';

/** One finished trade. `won` null = came out even. */
export interface PastTrade { symbol: string; section: string; side: 'long' | 'short'; at: number; won: boolean | null; /** made or lost, per cent of the balance now */ pct?: number; /** the daily trend when it was opened */ trendD?: Trend }
export type TrendSide = 'with' | 'against' | 'flat';
export interface LossGroup { key: 'market' | 'kind' | 'trend'; n: number; lost: number; warn: boolean; text: string }
export interface PastLosses {
  symbol: string; side: 'long' | 'short'; trades: number;
  /** losing trades in a row, up to the latest one */ run: number; runAt?: number; runWarn: boolean;
  groups: LossGroup[]; /** trades like this one that lost, closest match first */ losses: PastTrade[];
  paper?: { n: number; lost: number; days: number; warn: boolean; text: string };
  /** the warnings alone, in plain words; empty when there is nothing to warn about */ warnings: string[]; note?: string; /** only trades opened since this moment are counted */ from?: number;
}
export const LOSS_RULES = { /** a group this small says nothing */ least: 3, /** warn when at least this share lost */ share: 0.75, /** losses in a row */ run: 3, /** an old run is no longer a run */ runDays: 7, paperLeast: 20, paperShare: 0.8, show: 5 } as const;

export const trendSide = (side: 'long' | 'short', t: Trend | undefined): TrendSide | undefined => (!t ? undefined : t === 'flat' ? 'flat' : (t === 'up') === (side === 'long') ? 'with' : 'against');
const doing = (s: 'long' | 'short') => (s === 'long' ? 'buys' : 'sells');
const said = (lost: number, n: number) => (lost === n ? `lost all ${n}` : lost === 0 ? `lost none of ${n}` : `lost ${lost} of ${n}`);
const TREND: Record<TrendSide, string> = { with: 'with the daily trend', against: 'against the daily trend', flat: 'with no clear daily trend' };

export function pastLosses(x: { symbol: string; section: string; side: 'long' | 'short'; trendD?: Trend; now: number; /** from the trading plan, when it is in use */ runLimit?: number }, trades: PastTrade[], paper: PastTrade[] = []): PastLosses {
  const done = [...trades].filter((t) => t.at <= x.now).sort((a, b) => a.at - b.at), now = trendSide(x.side, x.trendD), groups: LossGroup[] = [], lists: PastTrade[][] = [];
  const add = (key: LossGroup['key'], list: PastTrade[], what: string) => {
    const lost = list.filter((t) => t.won === false).length; if (!list.length) return;
    if (lists.some((l) => l.length === list.length && l.every((t) => list.includes(t)))) return; lists.push(list); // the very same trades again would only look like more proof
    groups.push({ key, n: list.length, lost, warn: list.length >= LOSS_RULES.least && lost / list.length >= LOSS_RULES.share, text: `${what}: ${said(lost, list.length)}` });
  };
  const same = (t: PastTrade) => t.side === x.side, market = done.filter((t) => same(t) && t.symbol === x.symbol), kind = done.filter((t) => same(t) && t.section === x.section), trend = now ? done.filter((t) => trendSide(t.side, t.trendD) === now) : [];
  add('market', market, `${x.symbol} ${doing(x.side)}`);
  if (kind.length > market.length) add('kind', kind, `All ${x.section === 'Shares and other' ? 'share' : x.section.toLowerCase()} ${doing(x.side)}`);
  if (now) add('trend', trend, `Trades ${TREND[now]}, like this one`);
  let run = 0; for (let i = done.length - 1; i >= 0 && done[i].won === false; i--) run++;
  const runAt = run ? done[done.length - 1].at : undefined, runWarn = run >= (x.runLimit || LOSS_RULES.run) && x.now - runAt! <= LOSS_RULES.runDays * 86400;
  const like = (t: PastTrade) => (same(t) && t.symbol === x.symbol ? 4 : 0) + (now && trendSide(t.side, t.trendD) === now ? 2 : 0) + (same(t) && t.section === x.section ? 1 : 0);
  const losses = done.filter((t) => t.won === false && like(t) > 0).sort((a, b) => like(b) - like(a) || (a.pct ?? 0) - (b.pct ?? 0) || b.at - a.at).slice(0, LOSS_RULES.show);
  const tried = paper.filter((t) => t.side === x.side && t.section === x.section && t.at <= x.now), pLost = tried.filter((t) => t.won === false).length, days = new Set(tried.map((t) => Math.floor(t.at / 86400))).size;
  const pWarn = tried.length >= LOSS_RULES.paperLeast && pLost / tried.length >= LOSS_RULES.paperShare, pText = `Paper trades, ${x.section === 'Shares and other' ? 'share' : x.section.toLowerCase()} ${doing(x.side)}: ${said(pLost, tried.length)}, over ${days} ${days === 1 ? 'day' : 'days'}`;
  const warnings = [...(runWarn ? [`${run} losing ${run === 1 ? 'trade' : 'trades'} in a row on this account. A break is allowed.`] : []), ...groups.filter((g) => g.warn).map((g) => `${g.text}.`), ...(pWarn ? [`${pText}.`] : [])];
  return { symbol: x.symbol, side: x.side, trades: done.length, run, ...(runAt ? { runAt } : {}), runWarn, groups, losses, ...(tried.length ? { paper: { n: tried.length, lost: pLost, days, warn: pWarn, text: pText } } : {}), warnings, ...(done.length ? {} : { note: 'No finished trades on this account yet.' }) };
}
