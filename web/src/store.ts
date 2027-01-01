// One shared state object for the whole screen, saved to the local server as it changes.
import { closeBefore } from '../../shared/profile';
import type { GradeShow } from './gradeshow';
import type { PastTrade } from '../../shared/history';
import { onPhone } from './phone';
import { openNotice, planMarket } from './plans';
import { IS_DEMO } from './backend';
import { forgetAll } from './remember';
import { addGroup, putInGroup } from '../../shared/watchlists';
import { useSyncExternalStore } from 'react';
import { notesFromServer } from './notes';
import { isShareSymbol } from '../../shared/sharelists';
import type { PlaybookEntry, Alert, BotTrades, Drawing, DrawingType, FeedStatus, Notice, Settings, SymbolInfo, Tf, Workspace } from '../../shared/types';
import { TF_SECONDS } from '../../shared/timeframes';
import { DEFAULT_PLAN, type TradingPlan } from '../../shared/plan';
import { get, onMessage, send, setSubs, fetchCandles } from './api';

export type PublicSettings = Omit<Settings, 'tokenFile'>;
/** 'erase' rubs out what you click; 'zoom' closes in on the stretch you mark. */
export type Tool = 'cursor' | 'erase' | 'zoom' | DrawingType;

export interface AgentMsg { kind: 'user' | 'text' | 'tool' | 'error' | 'info'; text: string }

export interface MenuItem { label?: string; hint?: string; fn?: () => void; sep?: boolean; disabled?: boolean; danger?: boolean }
export interface DialogReq { kind: 'confirm' | 'text'; title: string; text?: string; value?: string; okLabel?: string; danger?: boolean; noLabel?: string; done: (v: string | boolean | null) => void }
export interface State {
  ready: boolean;
  settings: PublicSettings;
  workspace: Workspace;
  drawings: Drawing[];
  alerts: Alert[];
  templates: Record<string, { indicators: Workspace['indicators']; layout: Workspace['layout']; tfs: Tf[] }>;
  status: FeedStatus;
  symbols: SymbolInfo[];
  linkUp: boolean;
  active: number; // active chart panel
  tool: Tool;
  /** The picture the Icon tool puts down. */
  icon: string;
  /** How many points of the drawing in hand are down. */
  drafted: number;
  /** words typed in the top box for the AI: put in its own box, never sent by themselves */
  askAi: string;
  selected: string | null; // selected drawing id
  gradeShow: GradeShow | null; // the checklist grade being shown on the charts, with what it was based on
  /** a strategy's signal picked in the list: its candle, entry and stop are drawn on the chart */
  fired: Fired | null;
  pastTrade: PastTrade | null; // the finished trade picked in the history: its entry and exit are drawn on the chart
  focusTrade: string | null; // the trade or waiting order picked in the trades panel: its entry, stop and target are highlighted on the charts
  crosshair: { time: number; price: number; from: number } | null;
  showMeasures: boolean;
  showOutlook: boolean;
  clean: boolean; // hide everything drawn over the candles except the user's own drawings
  maxPane: number | null; // one chart blown up to fill the space
  calendar: { title: string; currency: string; time: number; impact: string }[];
  agent: { busy: boolean; log: AgentMsg[]; runsToday: number };
  toasts: { id: number; text: string }[];
  notices: Notice[]; noticeSeen: number; popups: Notice[];
  /** A drawing picked in the list, for its chart to bring into view. */
  goTo: { id: string; symbol: string; n: number } | null;
  newsMarks: NewsMark[];
  dialog: DialogReq | null;
  /** The buy/sell plan drawing whose order box is open. */
  orderFor: string | null;
  /** the ticket opens set to fill at the market */ orderNow?: boolean;
  /** Percent of the balance risked per trade, used by the trade plan tool and the position size helper. */
  riskPct: number;
  menu: { x: number; y: number; title?: string; items: MenuItem[] } | null;
  botTrades: BotTrades | null;
  feedEpoch: number; // bumps when charts should refill from the server
  undo: Drawing[][];
  redo: Drawing[][];
  prices: Record<string, number>;
  /** today's highest and lowest price of each favourite */
  dayRange: Record<string, [number, number]>;
  prevClose: Record<string, number>;
  playbook: PlaybookEntry[];
  plan: TradingPlan;
  aiNotes: string[]; // previous day's close for each favourite
}

let state = { goTo: null, newsMarks: [], dayRange: {}, notices: [], noticeSeen: 0, popups: [], ready: false, linkUp: false, active: 3, tool: 'cursor', icon: '⭐', drafted: 0, askAi: '', selected: null, focusTrade: null, pastTrade: null, fired: null, gradeShow: null, crosshair: null, showMeasures: false, showOutlook: false, clean: false, dialog: null, menu: null, orderFor: null, riskPct: Math.max(0.05, Math.min(10, Number(localStorage.getItem('cv.riskPct')) || 1)), maxPane: null, calendar: [], agent: { busy: false, log: [], runsToday: 0 }, toasts: [], prevClose: {}, playbook: [], plan: DEFAULT_PLAN, aiNotes: [], botTrades: null, feedEpoch: 0, undo: [], redo: [], prices: {} } as unknown as State;
const subs = new Set<() => void>();
export const getState = () => state;
export function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  const n = state.workspace?.panels?.length; if (n && state.active >= n) state.active = n - 1; // a saved layout with fewer charts than the one last clicked on used to leave a black screen
  for (const s of subs) s();
}
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => sel(state));
}

const timers: Record<string, number> = {};
function persist(key: 'settings' | 'workspace' | 'drawings' | 'templates' | 'playbook' | 'plan' | 'aiNotes') {
  clearTimeout(timers[key]);
  timers[key] = window.setTimeout(() => { send('PUT', `/api/state/${key}`, { value: (state as any)[key] }); }, 250);
}

export function setRiskPct(v: number) { if (!Number.isFinite(v) || v <= 0) return; const r = Math.min(10, v); localStorage.setItem('cv.riskPct', String(r)); set({ riskPct: r }); }
/** An in-app yes/no box. Resolves true when the user agrees. */
export function askConfirm(title: string, text?: string, okLabel = 'Yes', danger = false, noLabel?: string): Promise<boolean> {
  return new Promise((resolve) => set({ dialog: { kind: 'confirm', title, text, okLabel, danger, noLabel, done: (v) => { set({ dialog: null }); resolve(v === true); } } }));
}
/** Opens Settings, at one of its sections. */
export const openSettings = (section?: string) => { window.dispatchEvent(new CustomEvent('boobook-settings', { detail: section })); };
/** An in-app box that asks for a line of text. Resolves null when cancelled or left empty. */
export function askText(title: string, value = '', okLabel = 'Save'): Promise<string | null> {
  return new Promise((resolve) => set({ dialog: { kind: 'text', title, value, okLabel, done: (v) => { set({ dialog: null }); resolve(typeof v === 'string' && v.trim() ? v.trim() : null); } } }));
}
/** Opens the right-click menu at a screen position. */
export function openMenu(x: number, y: number, items: MenuItem[], title?: string) { set({ menu: { x, y, title, items } }); }
/** A phone shows one page at a time, so opening a market there has to bring the chart up too. */
const showOnPhone = () => { if (onPhone()) window.dispatchEvent(new CustomEvent('boobook-charts')); };
/** The right-click menu for a market name (used in the Markets, Favourites and Scan lists). */
export function marketMenu(e: { preventDefault(): void; clientX: number; clientY: number }, name: string) {
  e.preventDefault();
  const fav = state.settings.watchlist.includes(name), price = state.prices[name];
  const digits = state.symbols.find((x) => x.name === name)?.digits ?? 1;
  const trade = !state.workspace.replay?.active && state.symbols.some((x) => x.name === name), at = price !== undefined ? price.toFixed(digits) : undefined; // not for a share your broker does not have, and not in replay
  openMenu(e.clientX, e.clientY, [
    ...(trade ? [{ label: 'Buy…', hint: at, fn: () => { void planMarket(name, 'long'); } }, { label: 'Sell…', hint: at, fn: () => { void planMarket(name, 'short'); } }, { sep: true }] : []),
    { label: 'Open on the selected chart', fn: () => { setSymbol(name); showOnPhone(); } },
    { label: 'Open on its own in one big chart', fn: () => { setSymbol(name); set({ maxPane: state.active }); showOnPhone(); } },
    { sep: true },
    { label: fav ? '★ Remove from Favourites' : '☆ Add to Favourites', fn: () => setSettings((x) => { x.watchlist = fav ? x.watchlist.filter((y) => y !== name) : [...x.watchlist, name]; }) },
    { label: 'Put in a category…', hint: (state.settings.listGroups || []).find((g) => g.symbols.includes(name) && fav)?.name, fn: () => {
      const groups = state.settings.listGroups || [], now = fav ? groups.find((g) => g.symbols.includes(name))?.name : undefined, put = (to: string | null) => setSettings((x) => putInGroup(x, name, to));
      openMenu(e.clientX, e.clientY, [
        ...groups.map((g) => ({ label: g.name, hint: g.name === now ? '✓' : undefined, fn: () => put(g.name) })),
        ...(groups.length ? [{ sep: true }] : []),
        { label: 'New category…', fn: async () => { const n = await askText('Name the new category', '', 'Create'); if (n !== null) setSettings((x) => { try { putInGroup(x, name, addGroup(x, n)); } catch (err) { toast((err as Error).message); } }); } },
        ...(now ? [{ label: `Take out of ${now}`, fn: () => put(null) }] : []),
      ], `Put ${name.replace(/^\$/, '')} in`);
    } },
    { label: 'Alert at a price…', fn: async () => {
      const t = await askText(`Alert on ${name}: at what price?`, price !== undefined ? price.toFixed(digits) : '', 'Set alert');
      const v = Number(t); if (!t || !Number.isFinite(v)) return;
      addPriceAlert(name, v);
    } },
    { label: 'Copy the name', fn: () => { void navigator.clipboard?.writeText(name); toast(`Copied ${name}`); } },
  ], name);
}

// ---------- in-app notifications ----------
/** The market a notice is about: its title starts with the name. */
export function noticeSymbol(n: Notice, symbols: { name: string }[]): string | undefined {
  return symbols.filter((s) => n.title === s.name || n.title.startsWith(`${s.name} `) || n.title.startsWith(`${s.name}:`)).sort((a, b) => b.name.length - a.name.length)[0]?.name;
}
export function closePopup(id?: string) { set({ popups: id ? state.popups.filter((x) => x.id !== id) : [] }); }
export function addNotice(n: Notice) {
  if (state.notices.some((x) => x.id === n.id)) return;
  set({ notices: [n, ...state.notices].slice(0, 100) });
  if (n.urgent) beep();
  if (!state.settings.noticePopups) return;
  set({ popups: [n, ...state.popups].slice(0, 20) });
  if (!n.urgent) setTimeout(() => closePopup(n.id), 15000);
}
export function loadNotices() { return get<{ list: Notice[]; seenAt: number }>('/api/notices').then((d) => { if (!IS_DEMO) set({ notices: d.list, noticeSeen: d.seenAt }); }).catch(() => undefined); }
/** A phone message was tapped: the address carries its id (or a cookie does, when the sign-in page came first). */
function openTapped() {
  const url = new URL(location.href), id = url.searchParams.get('n') || document.cookie.match(/(?:^|; )bb_open=([0-9a-f-]{36})/)?.[1]; if (!id || IS_DEMO) return;
  document.cookie = 'bb_open=; Path=/; Max-Age=0'; url.searchParams.delete('n'); history.replaceState(null, '', url.pathname + url.search + url.hash);
  const n = state.notices.find((x) => x.id === id);
  if (n) { void openNotice(n); if ((n.see?.length ?? 0) > 1) toast(`That message has ${n.see!.length} events. The first is open; the rest are under the bell.`); } else toast('That message is no longer in the list, so there is nothing to open.');
}
export function seeNotices() { set({ noticeSeen: Math.max(Date.now(), state.notices[0]?.time ?? 0) }); void send('POST', '/api/notices/seen', {}).catch(() => undefined); }
export function clearNotices() { set({ notices: [], popups: [] }); void send('POST', '/api/notices/clear', {}).catch(() => undefined); }

export function toast(text: string) {
  const id = Date.now() + Math.random();
  set({ toasts: [...state.toasts, { id, text }] });
  setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== id) }), 8000);
}

// ---- workspace
export function setWorkspace(fn: (w: Workspace) => void) {
  const w = structuredClone(state.workspace);
  fn(w);
  set({ workspace: w });
  persist('workspace');
  syncSubs();
}
export function setSymbol(symbol: string, panel = state.active) {
  setWorkspace((w) => {
    if (w.linkSymbol) for (const p of w.panels) p.symbol = symbol; else w.panels[panel].symbol = symbol;
    if (isShareSymbol(symbol)) for (const p of w.panels) if (p.symbol === symbol && p.tf !== 'D' && p.tf !== 'W' && p.tf !== 'M') p.tf = 'D'; // share charts only have daily, weekly and monthly candles
  });
}
/** Show one trade on the charts: open its market, make sure trade lines are on, and highlight its entry, stop and target. Picking it again un-highlights it. */
export function showTrade(p: { id: string; symbol: string }) {
  if (state.focusTrade === p.id) { set({ focusTrade: null }); return; }
  set({ pastTrade: null });
  setSymbol(p.symbol);
  if (!state.workspace.showBotTrades) setWorkspace((w) => { w.showBotTrades = true; });
  set({ focusTrade: p.id, clean: false });
}
/** Shows a finished trade on the chart in use: entry, exit and what it made. It opens on the fastest of 15m, 1h, 4h and D that reaches back to it, unless the chart is already on one that fast. */
export function showPast(t: PastTrade) {
  if (state.pastTrade?.id === t.id) { set({ pastTrade: null }); return; }
  const age = Date.now() / 1000 - (t.opened ?? t.closed), reach = (tf: Tf) => TF_SECONDS[tf] * 480, tf = state.workspace.panels[state.active].tf;
  setSymbol(t.symbol);
  const best = (['15m', '1h', '4h', 'D'] as Tf[]).find((x) => reach(x) >= age) ?? 'D'; if (reach(tf) < age || TF_SECONDS[tf] > TF_SECONDS[best]) setTf(best);
  set({ pastTrade: t, fired: null, focusTrade: null, clean: false }); window.dispatchEvent(new Event('boobook-charts'));
}
/** Shows where a strategy fired, on the chart it fired on. Picking it again takes it off. */
export interface Fired { key: string; symbol: string; tf: Tf; time: number; long: boolean; entry: number; stop: number; target?: number; name: string }
export function showFired(f: Fired) {
  if (state.fired?.key === f.key) { set({ fired: null }); return; }
  setSymbol(f.symbol); setTf(f.tf); set({ fired: f, pastTrade: null, gradeShow: null, clean: false }); window.dispatchEvent(new Event('boobook-charts'));
}
export function setTf(tf: Tf, panel = state.active) { setWorkspace((w) => { w.panels[panel].tf = tf; }); }
export function setSettings(fn: (s: PublicSettings) => void) {
  const s = structuredClone(state.settings); fn(s); const favChanged = s.watchlist.join() !== state.settings.watchlist.join(); set({ settings: s }); persist('settings'); if (favChanged) { syncSubs(); loadFavourites(); }
}
export function syncSubs() {
  const w = state.workspace;
  if (w.replay?.active) { setSubs([]); return; }
  const seen = new Set<string>(); const list: { symbol: string; tf: Tf }[] = [];
  for (const p of w.panels.slice(0, w.layout)) { const k = `${p.symbol}|${p.tf}`; if (!seen.has(k)) { seen.add(k); list.push({ symbol: p.symbol, tf: p.tf }); } }
  // every favourite also gets a live daily candle, so the Favourites list always has a price
  for (const symbol of state.settings.watchlist.slice(0, 30)) { const k = `${symbol}|D`; if (!seen.has(k) && state.symbols.some((x) => x.name === symbol)) { seen.add(k); list.push({ symbol, tf: 'D' }); } }
  // so does every market with an open trade or waiting order, so the dashboard can show where price is
  for (const symbol of tradeSymbols()) { const k = `${symbol}|D`; if (!seen.has(k) && list.length < 48 && state.symbols.some((x) => x.name === symbol)) { seen.add(k); list.push({ symbol, tf: 'D' }); } }
  setSubs(list);
}
const tradeSymbols = () => [...new Set((state.botTrades?.positions || []).map((p) => p.symbol))].slice(0, 12);

let tradeSymsSeen = '';
/** the newest daily candle seen for each market, so the change today is always measured from the right close */
const newestDay = new Map<string, { time: number; close: number }>();
let favBusy = false, favAgain = false, favTimer = 0;
/** Fetches the previous day's close (and a starting price) for each favourite. `fresh` re-reads them all. */
export async function loadFavourites(fresh = false) {
  if (!favTimer) favTimer = window.setInterval(() => loadFavourites(true), 15 * 60 * 1000); // picks up the new day
  if (favBusy) { favAgain = true; return; } favBusy = true; favAgain = false; // asked again while busy: go round once more at the end
  try {
    if (fresh) state.prevClose = {};
    // markets with an open trade get a starting price too, so a closed market still shows its last price
    for (const symbol of [...new Set([...state.settings.watchlist.slice(0, 30), ...tradeSymbols()])]) {
      if (state.prevClose[symbol] !== undefined || (!isShareSymbol(symbol) && !state.symbols.some((x) => x.name === symbol))) continue;
      try {
        const c = await fetchCandles(symbol, 'D', { count: 3 });
        if (c.length) set({ dayRange: { ...state.dayRange, [symbol]: [c[c.length - 1].high, c[c.length - 1].low] } });
        const seen = newestDay.get(symbol), end = c[c.length - 1], from = closeBefore(c, seen?.time); if (end && !(seen && seen.time > end.time)) newestDay.set(symbol, { time: end.time, close: end.close });
        if (c.length >= 2) set({ prevClose: { ...state.prevClose, [symbol]: from! }, prices: state.prices[symbol] === undefined ? { ...state.prices, [symbol]: c[c.length - 1].close } : state.prices });
        else set({ prevClose: { ...state.prevClose, [symbol]: 0 } });
      } catch { /* try again next round */ }
    }
    // the server only learns a market's decimal places when its candles are first asked for, so read the list again now
    get<SymbolInfo[]>('/api/symbols').then((symbols) => set({ symbols })).catch(() => { /* keep the list we have */ });
  } finally { favBusy = false; if (favAgain) void loadFavourites(); }
}

// ---- drawings (with undo / redo for the user's own changes)
function commitDrawings(next: Drawing[], track = true) {
  if (track) set({ undo: [...state.undo.slice(-99), state.drawings], redo: [] });
  set({ drawings: next });
  persist('drawings');
}
/** Swaps every drawing whose id starts with `prefix` for these, as one step. */
export function replaceDrawings(prefix: string, next: Drawing[]) { commitDrawings([...state.drawings.filter((d) => !d.id.startsWith(prefix)), ...next]); }
/** Several drawings changed at once, as one undo step. */
export const setDrawings = (next: Drawing[]) => commitDrawings(next);
export function addDrawing(d: Drawing) { commitDrawings([...state.drawings, d]); }
export function updateDrawing(id: string, patch: Partial<Drawing>, track = true) {
  commitDrawings(state.drawings.map((d) => (d.id === id ? { ...d, ...patch } : d)), track);
}
/** Record the current drawings as an undo step (used at the start of a drag). */
/** Removes every drawing of yours on a market, except locked ones and plans. One undo brings them all back. */
export function clearMine(symbol: string): number {
  const gone = state.drawings.filter((d) => d.owner === 'user' && d.symbol === symbol && !d.locked && d.type !== 'long' && d.type !== 'short');
  if (gone.length) commitDrawings(state.drawings.filter((d) => !gone.includes(d)));
  return gone.length;
}
export function snapshotDrawings() { set({ undo: [...state.undo.slice(-99), state.drawings], redo: [] }); }
export function removeDrawing(id: string) {
  const d = state.drawings.find((x) => x.id === id);
  commitDrawings(state.drawings.filter((x) => x.id !== id && !(d && d.owner === 'ai' && x.owner === 'ai' && d.measureId && x.measureId === d.measureId && x.createdAt === d.createdAt)));
  if (state.selected === id) set({ selected: null });
}
export function keepAiDrawing(id: string) { // "keep this one": it becomes yours, the AI can no longer touch it
  const d = state.drawings.find((x) => x.id === id);
  if (!d) return;
  commitDrawings(state.drawings.map((x) => (x.owner === 'ai' && (x.id === id || (d.measureId && x.measureId === d.measureId && x.createdAt === d.createdAt)) ? { ...x, owner: 'user' as const, origin: 'ai' as const, replay: undefined } : x)));
}
export function clearAiDrawings(symbol: string) {
  const replay = !!state.workspace.replay?.active;
  commitDrawings(state.drawings.filter((d) => !(d.owner === 'ai' && d.symbol === symbol && !!d.replay === replay)));
}
export function undo() {
  if (!state.undo.length) return;
  const prev = state.undo[state.undo.length - 1];
  // undo only ever rewinds the user's drawings; AI-layer drawings stay as they are now
  const ai = state.drawings.filter((d) => d.owner === 'ai');
  const next = [...prev.filter((d) => d.owner !== 'ai'), ...ai];
  set({ undo: state.undo.slice(0, -1), redo: [...state.redo, state.drawings], drawings: next, selected: null });
  persist('drawings');
}
export function redo() {
  if (!state.redo.length) return;
  const nxt = state.redo[state.redo.length - 1];
  const ai = state.drawings.filter((d) => d.owner === 'ai');
  set({ redo: state.redo.slice(0, -1), undo: [...state.undo, state.drawings], drawings: [...nxt.filter((d) => d.owner !== 'ai'), ...ai], selected: null });
  persist('drawings');
}

// ---- alerts
/** Shows the change at once and sends the server only what is different, straight away. */
export function setAlerts(next: Alert[]) {
  const old = state.alerts; next = next.map((a) => (old.some((x) => x.id === a.id) || a.owner || a.planPart ? a : { ...a, ...newAlertWay() })); // a new one goes off and ends the way you last chose
  const put = next.filter((a) => !old.includes(a)), drop = old.filter((a) => !next.some((b) => b.id === a.id)).map((a) => a.id);
  set({ alerts: next });
  if (put.length || drop.length) void send<{ alerts?: Alert[] }>('POST', '/api/alerts', { put, drop }).then((r) => { if (r.alerts) set({ alerts: r.alerts }); }).catch(() => toast('The alert could not be saved: the server is not answering. Try again in a moment.'));
}
/** Whether a new alert would make sense, or why not. */
export function priceAlertProblem(symbol: string, price: number): string {
  const now = state.prices[symbol] ?? state.prevClose[symbol];
  if (!Number.isFinite(price) || price <= 0) return 'Type a price above zero first';
  if (now === undefined) return '';
  if (price === now) return `Price is at ${now} right now, so this would go off straight away`;
  return Math.abs(price - now) / now > 0.5 ? `${price} is more than 50% away from the price now (${now}). Check the number` : '';
}
/** Adds a price alert, or says why not. True when it was added. */
export function addPriceAlert(symbol: string, price: number, note?: string): boolean {
  const no = priceAlertProblem(symbol, price); if (no) { toast(no); return false; }
  const now = state.prices[symbol] ?? state.prevClose[symbol], dir = now === undefined ? undefined : price > now ? 'up' as const : 'down' as const;
  setAlerts([...state.alerts, { id: `a-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, symbol, kind: 'price', price, active: true, ...(dir ? { dir } : {}), ...(note ? { note } : {}) }]);
  toast(`Alert set: ${symbol} ${dir === 'up' ? 'rises to' : dir === 'down' ? 'falls to' : 'reaches'} ${price}`); return true;
}
export const rearm = (id: string) => setAlerts(state.alerts.map((x) => (x.id === id ? { ...x, active: true, triggeredAt: undefined, hitAt: undefined, armedAt: Date.now(), seen: undefined, expired: undefined, ...(x.until !== undefined && x.until * 1000 <= Date.now() ? { until: undefined } : {}) } : x)));
/** How new alerts behave: once or again and again, and when they end. Kept on this device. */
export function alertWay(): { again: string; ends: string } { try { const v = JSON.parse(localStorage.getItem('boobook-alert-way') || '{}'); return { again: String(v.again || ''), ends: String(v.ends || '') }; } catch { return { again: '', ends: '' }; } }
export function keepAlertWay(v: { again: string; ends: string }) { try { localStorage.setItem('boobook-alert-way', JSON.stringify(v)); } catch { /* private browsing */ } }
function newAlertWay(): Partial<Alert> { const v = alertWay(), until = endOf(v.ends, state.settings.timezone); return { ...(Number(v.again) > 0 ? { again: Number(v.again) } : {}), ...(until ? { until } : {}) }; }
export function setPlaybook(next: PlaybookEntry[]) { set({ playbook: next }); persist('playbook'); }
export function setPlan(next: TradingPlan) { set({ plan: next }); persist('plan'); }
export function setAiNotes(next: string[]) { set({ aiNotes: next }); persist('aiNotes'); }
export function setTemplates(next: State['templates']) { set({ templates: next }); persist('templates'); }

let audio: AudioContext | null = null;
export function beep() {
  if (!state.settings.alertSound) return;
  try {
    audio = audio || new AudioContext();
    const t0 = audio.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880; o.type = 'sine';
      g.gain.setValueAtTime(state.settings.alertVolume, t0 + i * 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.25 + 0.2);
      o.connect(g).connect(audio.destination); o.start(t0 + i * 0.25); o.stop(t0 + i * 0.25 + 0.2);
    }
  } catch { /* sound not available */ }
}

export { lineValueAt } from '../../shared/lines';
import { lineValueAt } from '../../shared/lines';
import { alertText, endOf } from '../../shared/alerts';
import type { NewsMark } from '../../shared/newsmarks';

// ---- replay
export function startReplay(cursor: number) { setWorkspace((w) => { w.replay = { active: true, cursor }; }); set({ feedEpoch: state.feedEpoch + 1, selected: null }); }
export function stepReplay(bars: number) {
  const w = state.workspace; if (!w.replay?.active) return;
  const tf = w.panels[state.active].tf;
  const next = Math.min(Math.floor(Date.now() / 1000), w.replay.cursor + bars * TF_SECONDS[tf]);
  setWorkspace((x) => { x.replay = { active: true, cursor: next }; });
}
export function stopReplay() { setWorkspace((w) => { w.replay = null; }); set({ feedEpoch: state.feedEpoch + 1 }); }

// ---- agent
export async function runAgent(prompt: string, analyse: boolean, allowMore: boolean) {
  const r = await send<{ ok: boolean; error?: string }>('POST', '/api/agent/run', { prompt, analyse, allowMore });
  if (!r.ok) set({ agent: { ...state.agent, log: [...state.agent.log, { kind: 'error', text: r.error || 'Could not start' }] } });
}

let tradesTimer = 0;
/** Re-reads the bot's positions, orders and fills (read-only). */
export function loadTrades() {
  get<BotTrades>('/api/trades').then((t) => {
    set({ botTrades: t });
    const now = tradeSymbols().join();
    if (now !== tradeSymsSeen) { // compared with what was last acted on, not with the store, which can be filled from elsewhere
      tradeSymsSeen = now;
      syncSubs(); void loadFavourites();
      // the server learns a market's decimal places once it is streaming, so read the list again shortly after
      window.setTimeout(() => { get<SymbolInfo[]>('/api/symbols').then((symbols) => set({ symbols })).catch(() => { /* keep the list we have */ }); }, 6000);
    }
  }).catch(() => set({ botTrades: null }));
  if (!tradesTimer) tradesTimer = window.setInterval(loadTrades, 30000);
}

let calTimer = 0;
/** This week's economic calendar, for the news warning on charts. */
export function loadCalendar() {
  get<{ calendar?: State['calendar'] }>('/api/news').then((d) => set({ calendar: d.calendar || [] })).catch(() => undefined);
  get<{ list?: NewsMark[] }>('/api/newsmarks').then((d) => set({ newsMarks: d.list || [] })).catch(() => undefined);
  if (!calTimer) calTimer = window.setInterval(loadCalendar, 10 * 60 * 1000);
}

export async function boot() {
  const b = await get<any>('/api/boot');
  set({ ready: true, settings: b.settings, workspace: b.workspace, drawings: b.drawings, alerts: b.alerts, templates: b.templates || {}, playbook: b.playbook || [], plan: b.plan || DEFAULT_PLAN, aiNotes: b.aiNotes || [], status: b.status, symbols: b.symbols, agent: { busy: b.agentBusy, log: [], runsToday: b.runsToday } });
  syncSubs();
  loadTrades();
  loadCalendar();
  loadFavourites();
  void loadNotices().then(openTapped);
  onMessage((m) => {
    if (m.t === 'status') set({ status: m.status });
    else if (m.t === 'link') { if (m.up && !state.linkUp) loadNotices(); set({ linkUp: m.up }); }
    else if (m.t === 'notice') addNotice(m.n);
    else if (m.t === 'notices') set({ notices: m.list, noticeSeen: m.seenAt, ...(m.list.length ? {} : { popups: [] }) });
    else if (m.t === 'notes') notesFromServer(m.notes);
    else if (m.t === 'state') {
      if (m.key === 'workspace') { set({ workspace: m.value }); syncSubs(); }
      else if (m.key === 'settings') { const modeChanged = m.value.feedMode !== state.settings.feedMode; set({ settings: m.value }); syncSubs(); if (modeChanged) { forgetAll(); get<SymbolInfo[]>('/api/symbols').then((symbols) => { set({ symbols }); syncSubs(); loadFavourites(true); }); loadTrades(); } else loadFavourites(); }
      else {
        if (m.key === 'alerts') for (const a of m.value as Alert[]) { // on the try-it site there is no server to send a notice, so it is made here
          const old = state.alerts.find((x) => x.id === a.id);
          if (IS_DEMO && a.triggeredAt && old?.active && a.triggeredAt !== old.triggeredAt) { const say = (a.kind === 'price' || a.kind === 'drawing' ? `ALERT ${a.symbol}: price ${a.kind === 'price' ? 'reached' : 'touched your line at'} ${a.hitAt ?? a.price ?? ''}${a.note ? ` - ${a.note}` : ''}` : `ALERT ${a.symbol} ${alertText(a)}`); addNotice({ id: `${a.id}-${a.triggeredAt}`, time: Date.now(), title: `${a.symbol} alert`, body: say.replace(/^ALERT /, ''), urgent: true }); }
        }
        set({ [m.key]: m.value } as any);
      }
    } else if (m.t === 'trades') loadTrades();
    else if (m.t === 'reconnected') { loadTrades(); set({ feedEpoch: state.feedEpoch + 1 }); get<SymbolInfo[]>('/api/symbols').then((symbols) => { set({ symbols }); syncSubs(); loadFavourites(true); }).catch(() => undefined); }
    else if (m.t === 'bar') {
      const prev = state.prices[m.symbol];
      if (prev !== m.bar.close) { state.prices = { ...state.prices, [m.symbol]: m.bar.close }; }
      if (m.tf === 'D') { const n = newestDay.get(m.symbol); if (n && m.bar.time > n.time) state.prevClose = { ...state.prevClose, [m.symbol]: n.close }; if (!n || m.bar.time >= n.time) newestDay.set(m.symbol, { time: m.bar.time, close: m.bar.close }); }
      if (m.tf === 'D') { const r = state.dayRange[m.symbol]; if (r?.[0] !== m.bar.high || r?.[1] !== m.bar.low) state.dayRange = { ...state.dayRange, [m.symbol]: [m.bar.high, m.bar.low] }; }
    } else if (m.t === 'agent') {
      const ev = m.ev; const a = state.agent; const log = [...a.log];
      if (ev.kind === 'start') { log.push({ kind: 'user', text: ev.user }); set({ agent: { busy: true, log, runsToday: ev.runsToday } }); }
      else if (ev.kind === 'text') { log.push({ kind: 'text', text: ev.text }); set({ agent: { ...a, log } }); }
      else if (ev.kind === 'tool') { log.push({ kind: 'tool', text: ev.name === 'WebSearch' && ev.input?.query ? `Searched the web for “${String(ev.input.query).slice(0, 80)}”` : ev.name === 'WebFetch' && ev.input?.url ? `Read ${String(ev.input.url).replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0]}` : ev.name === 'add_drawing' && ev.input?.label ? `Drew “${String(ev.input.label).slice(0, 80)}”${ev.input.timeframe ? ` on the ${ev.input.timeframe} chart` : ''}` : String(ev.name) }); set({ agent: { ...a, log } }); }
      else if (ev.kind === 'setup' && !ev.setup?.sent) toast(`AI set-up: ${ev.setup?.symbol} ${ev.setup?.direction}. See AI, Watcher.`);
      else if (ev.kind === 'error') { log.push({ kind: 'error', text: ev.text }); set({ agent: { ...a, log } }); }
      else if (ev.kind === 'done') set({ agent: { ...a, busy: false, runsToday: ev.runsToday } });
    }
  });
}
