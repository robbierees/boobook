// Your own trade journal: one entry per trade or idea, with a note, a tag and a picture of the chart.
export type JournalSide = 'long' | 'short' | 'none';
export type JournalResult = 'idea' | 'open' | 'win' | 'loss' | 'even';
export interface JournalEntry {
  id: string; time: number; symbol: string; tf: string; side: JournalSide; result: JournalResult;
  /** the result in multiples of what was risked (2 = made twice the risk, -1 = lost the risk); optional */
  r: number | null;
  /** your own name for the set-up, e.g. "trend line retest" */
  setup: string; note: string;
  /** true when a chart picture is stored for this entry */
  shot: boolean;
  /** only on the try-it site, where there is no server to hold the picture */
  image?: string;
  /** set on entries the app filled in from the account */
  auto?: AutoFill;
}
export interface JournalBucket { name: string; trades: number; wins: number; losses: number; winPct: number | null; avgR: number | null; totalR: number | null }
export interface JournalStats { entries: number; overall: JournalBucket; bySetup: JournalBucket[]; bySymbol: JournalBucket[] }
export const JOURNAL_MAX = 2000;

const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max);
/** Tidies whatever the screen sent into a safe entry. Throws on nonsense. */
export function cleanEntry(raw: any, now: number): JournalEntry {
  if (!raw || typeof raw !== 'object') throw new Error('Not a journal entry');
  const id = /^[a-z0-9-]{6,40}$/i.test(String(raw.id)) ? String(raw.id) : '';
  if (!id) throw new Error('The entry has no id');
  const symbol = text(raw.symbol, 40);
  if (!symbol) throw new Error('Pick a market for the entry');
  const side: JournalSide = raw.side === 'long' || raw.side === 'short' ? raw.side : 'none';
  const result: JournalResult = ['idea', 'open', 'win', 'loss', 'even'].includes(raw.result) ? raw.result : 'idea';
  const r = raw.r === null || raw.r === undefined || raw.r === '' || !Number.isFinite(Number(raw.r)) ? null : Math.max(-100, Math.min(100, +Number(raw.r).toFixed(2)));
  const time = Number.isFinite(Number(raw.time)) && Number(raw.time) > 0 ? Math.floor(Number(raw.time)) : Math.floor(now);
  const auto = cleanAuto(raw.auto);
  return { id, time, symbol, tf: text(raw.tf, 4), side, result, r, setup: text(raw.setup, 60), note: text(raw.note, 2000), shot: !!raw.shot, ...(auto ? { auto } : {}) };
}

/** Changes only what the owner touched on an entry that is already there; everything else stays as it is now, not as their screen remembers it. */
export function patchEntry(had: JournalEntry, change: any): JournalEntry {
  const pick: Record<string, unknown> = {};
  for (const k of ['result', 'r', 'setup', 'note', 'side', 'tf'] as const) if (change && k in change) pick[k] = change[k];
  return cleanEntry({ ...had, ...pick }, had.time);
}
/** Keeps the list inside its limit. The oldest entries the app wrote by itself go first; anything with your own words or picture is never pushed out. */
export function trimJournal(entries: JournalEntry[], max = JOURNAL_MAX): { keep: JournalEntry[]; gone: JournalEntry[] } {
  let over = entries.length - max; if (over <= 0) return { keep: entries, gone: [] };
  const gone = new Set<JournalEntry>();
  for (const e of [...entries].sort((a, b) => a.time - b.time)) if (over > 0 && e.auto && (e.auto.done || e.auto.gone) && !e.note && !e.setup && !e.shot) { gone.add(e); over--; }
  return { keep: entries.filter((e) => !gone.has(e)), gone: [...gone] };
}

function bucket(name: string, list: JournalEntry[]): JournalBucket {
  const done = list.filter((e) => e.result === 'win' || e.result === 'loss' || e.result === 'even'), wins = done.filter((e) => e.result === 'win').length, losses = done.filter((e) => e.result === 'loss').length;
  const rs = done.map((e) => e.r).filter((v): v is number => v !== null), total = rs.reduce((a, b) => a + b, 0);
  return { name, trades: done.length, wins, losses, winPct: wins + losses ? Math.round((100 * wins) / (wins + losses)) : null, avgR: rs.length ? +(total / rs.length).toFixed(2) : null, totalR: rs.length ? +total.toFixed(2) : null };
}
/** Win rate and average result, overall and by set-up and market. Ideas and open trades are not counted. */
export function journalStats(entries: JournalEntry[]): JournalStats {
  const group = (key: (e: JournalEntry) => string) => {
    const m = new Map<string, JournalEntry[]>();
    for (const e of entries) { const k = key(e) || '(no tag)'; m.set(k, [...(m.get(k) || []), e]); }
    return [...m].map(([k, v]) => bucket(k, v)).filter((b) => b.trades > 0).sort((a, b) => b.trades - a.trades);
  };
  return { entries: entries.length, overall: bucket('All finished trades', entries), bySetup: group((e) => e.setup.toLowerCase()), bySymbol: group((e) => e.symbol) };
}

// ---- the journal that fills itself in: one entry per position on the account, opened, updated and closed from the broker's own records
import type { BotTrades } from './types';
export interface AutoFill {
  /** which account and position it came from */ account: string; pos: string;
  entry: number; size: number; /** the first stop the trade had: what was risked */ stop?: number; /** the trade was already running when that stop was first seen, so it may have been moved: no R is worked out from it */ stopLate?: boolean;
  /** closing fills so far, by the broker's deal number */ exits: Record<string, { size: number; price: number; profit?: number; time?: number }>; /** the target it had when first seen */ target?: number; /** the furthest it went for and against the entry while it was open, in multiples of the risk */ best?: number; worst?: number; /** the candles could not show it: not asked for again */ unseen?: boolean;
  exit?: number; profit?: number; currency?: string;
  /** the result has been filled in; nothing here changes after that */ done?: boolean;
  /** the position is gone and the broker has not said at what price */ gone?: boolean;
}
const fin = (v: unknown) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));
function cleanAuto(a: any): AutoFill | undefined {
  if (!a || typeof a !== 'object' || fin(a.entry) === undefined || fin(a.size) === undefined) return undefined;
  const exits: AutoFill['exits'] = {};
  for (const [k, x] of Object.entries(a.exits && typeof a.exits === 'object' ? a.exits : {}).slice(0, 60) as [string, any][]) if (fin(x?.size) !== undefined && fin(x?.price) !== undefined) exits[text(k, 30)] = { size: fin(x.size)!, price: fin(x.price)!, ...(fin(x.profit) !== undefined ? { profit: fin(x.profit) } : {}), ...(fin(x.time) !== undefined ? { time: fin(x.time) } : {}) };
  return { account: text(a.account, 24), pos: text(a.pos, 30), entry: fin(a.entry)!, size: fin(a.size)!, exits, ...(fin(a.stop) !== undefined ? { stop: fin(a.stop) } : {}), ...(fin(a.exit) !== undefined ? { exit: fin(a.exit) } : {}), ...(fin(a.profit) !== undefined ? { profit: fin(a.profit) } : {}), ...(a.currency ? { currency: text(a.currency, 6) } : {}), ...(a.done ? { done: true } : {}), ...(a.gone ? { gone: true } : {}), ...(a.stopLate ? { stopLate: true } : {}), ...(a.unseen ? { unseen: true } : {}), ...(fin(a.target) !== undefined ? { target: fin(a.target) } : {}), ...(fin(a.best) !== undefined ? { best: fin(a.best) } : {}), ...(fin(a.worst) !== undefined ? { worst: fin(a.worst) } : {}) };
}

/**
 * The entries to add or change so the journal matches the account. `since` = when filling was first switched on: trades that were
 * already finished by then are left out. `skip` = entries the owner deleted, which never come back. What the owner wrote is never touched.
 */
export function fillJournal(entries: JournalEntry[], t: BotTrades, since: number, skip: ReadonlySet<string> = new Set()): JournalEntry[] {
  const account = t.account || t.accountKind || 'demo', open = new Map(t.positions.filter((p) => p.kind === 'position').map((p) => [p.id, p])), changed: JournalEntry[] = [];
  const closings = new Map<string, typeof t.deals>();
  for (const d of t.deals) if (d.closing && d.entryPrice !== undefined) closings.set(d.positionId, [...(closings.get(d.positionId) || []), d]);
  const byPos = new Map(entries.filter((e) => e.auto?.account === account).map((e) => [e.auto!.pos, e]));
  const idOf = (pos: string) => `t-${account}-${pos}`.replace(/[^a-z0-9-]/gi, '');
  for (const pos of new Set([...open.keys(), ...closings.keys(), ...byPos.keys()])) {
    const p = open.get(pos), outs = closings.get(pos) || [], had = byPos.get(pos);
    if (had?.auto?.done || (!had && skip.has(idOf(pos)))) continue;
    if (!had && !p && !outs.some((d) => d.time >= since)) continue;
    const first = outs[0];
    if (!had && !p && !first) continue;
    const e: JournalEntry = had ? structuredClone(had) : {
      id: idOf(pos), time: p ? p.openedAt : Math.min(...(t.deals.filter((d) => d.positionId === pos && !d.closing).map((d) => d.time)), first.time), symbol: p ? p.symbol : first.symbol, tf: '',
      side: p ? (p.side === 'buy' ? 'long' : 'short') : first.side === 'sell' ? 'long' : 'short', result: 'open', r: null, setup: '', note: '', shot: false,
      auto: { account, pos, entry: p ? p.price : first.entryPrice!, size: p ? p.volume : 0, exits: {} },
    };
    const a = e.auto!, before = JSON.stringify(had ?? null);
    if (p && a.stop === undefined && p.stopLoss !== undefined) { a.stop = p.stopLoss; if (t.at - p.openedAt > 180) a.stopLate = true; }
    if (a.stop !== undefined && !a.stopLate && e.time < since - 180) a.stopLate = true; // it was running before the journal was switched on
    if (p && a.target === undefined && p.takeProfit !== undefined) a.target = p.takeProfit;
    for (const d of outs) a.exits[d.id] = { size: d.volume, price: d.price, time: d.time, ...(d.profit !== undefined ? { profit: d.profit } : {}) };
    const x = Object.values(a.exits), closed = x.reduce((s, v) => s + v.size, 0);
    const opened = t.deals.filter((d) => d.positionId === pos && !d.closing).reduce((s, d) => s + d.volume, 0);
    a.size = Math.max(a.size, Number(((p?.volume || 0) + closed).toFixed(8)), Number(opened.toFixed(8))); // the whole size, before any part of it was closed
    if (x.length) {
      a.exit = Number((x.reduce((s, v) => s + v.price * v.size, 0) / closed).toFixed(6));
      if (x.every((v) => v.profit !== undefined)) { a.profit = Number(x.reduce((s, v) => s + v.profit!, 0).toFixed(2)); if (t.currency) a.currency = t.currency; }
    }
    delete a.gone;
    if (!p && x.length && closed >= a.size * 0.999999) { // only finished when every part of it is accounted for
      a.done = true;
      const move = (a.exit! - a.entry) * (e.side === 'long' ? 1 : -1), risk = a.stop !== undefined && !a.stopLate ? (a.entry - a.stop) * (e.side === 'long' ? 1 : -1) : 0;
      const r = risk > 0 ? move / risk : null;
      if (e.result === 'open') e.result = r !== null && Math.abs(r) < 0.1 ? 'even' : move > 0 ? 'win' : move < 0 ? 'loss' : 'even';
      if (e.r === null && r !== null) e.r = Number(Math.max(-100, Math.min(100, r)).toFixed(2));
    } else if (!p && !t.dealsMissing) a.gone = true;
    if (JSON.stringify(e) !== before) changed.push(e);
  }
  return changed;
}
