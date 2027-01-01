// Buy and sell plans on the chart: putting one down in one go, sending it, and alerts that move with it.
import { newPlan, flip, planNow, PARTS, type Side } from '../../shared/tradeplan';
import { TF_SECONDS } from '../../shared/timeframes';
import { TFS, type Alert, type Candle, type Notice, type NoticeSee, type Tf } from '../../shared/types';
import { fetchCandles } from './api';
import { addDrawing, getState, noticeSymbol, openSettings, replaceDrawings, set, setAlerts, setSymbol, setTf, toast, updateDrawing } from './store';

const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** Puts a finished plan on the chart and selects it. */
export function placePlan(side: Side, o: { symbol: string; tf: Tf; price: number; time: number; candles: Candle[]; digits: number }): string {
  const id = `u-${tag()}`;
  addDrawing({ id, owner: 'user', symbol: o.symbol, type: side, points: newPlan(side, o.price, o.time, o.candles, TF_SECONDS[o.tf], o.digits), createdTf: o.tf, createdAt: Math.floor(Date.now() / 1000) });
  set({ tool: 'cursor', selected: id }); return id;
}
/** Opens the order ticket for a plan. Nothing is sent from here: the ticket has its own send button. With trading off it goes to the switch instead. */
export function openTicket(id: string, now = false) {
  if (!getState().settings.trading?.enabled) { toast('Trading is switched off. Switch it on here, then send the plan from the chart.'); openSettings('Trading'); return; }
  set({ orderFor: id, orderNow: now });
}
/** Buy or sell from a market's name anywhere in the app: brings its chart up with a finished plan at the price now. With trading on, the ticket opens too. */
export async function planMarket(symbol: string, side: Side) {
  setSymbol(symbol); window.dispatchEvent(new CustomEvent('boobook-charts'));
  const s = getState(), tf = s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)].tf;
  let candles: Candle[] = [];
  try { candles = await fetchCandles(symbol, tf, { count: 300, live: true }); } catch { /* said below */ }
  const last = candles[candles.length - 1], now = getState(), price = now.prices[symbol] ?? last?.close;
  if (!last || price === undefined) { toast(`No price for ${symbol} yet. Try again in a moment.`); return; }
  const id = placePlan(side, { symbol, tf, price, time: last.time, candles, digits: now.symbols.find((x) => x.name === symbol)?.digits ?? 2 });
  if (now.settings.trading?.enabled) openTicket(id, true);
}
/** A tap on a chart event: its market and timeframe come up with the level and the candle marked. The marks from the event opened before are taken away. */
function openEvent(e: NoticeSee) {
  const s0 = getState(), at = s0.workspace.panels.slice(0, s0.workspace.layout).findIndex((p) => p.tf === e.tf);
  if (at >= 0) set({ active: at }); else setTf(e.tf);
  setSymbol(e.symbol); window.dispatchEvent(new CustomEvent('boobook-charts'));
  const now = Math.floor(Date.now() / 1000), showOn = TFS.filter((t) => TF_SECONDS[t] <= TF_SECONDS[e.tf]);
  replaceDrawings('u-see-', e.marks.map((m, i) => ({ id: `u-see-${now}-${i}`, owner: 'user' as const, symbol: e.symbol, createdTf: e.tf, showOn, createdAt: now, ...m })));
  set({ tool: 'cursor', selected: null, clean: false });
  window.dispatchEvent(new CustomEvent('boobook-fit'));
}
/** A tap on a message: its market comes up and, for a set-up, on its entry chart with the entry, stop and target drawn. Nothing is ever sent from here. */
export async function openNotice(n: Notice, which = 0) {
  if (n.page === 'beforeopen') { window.dispatchEvent(new Event('boobook-beforeopen')); return; }
  if (n.see?.length) { openEvent(n.see[Math.min(which, n.see.length - 1)]); return; }
  const symbol = n.go?.symbol ?? noticeSymbol(n, getState().symbols); if (!symbol) return;
  const go = n.go, s0 = getState();
  if (go) { // use its entry chart if that is already on screen, or turn the current one into it
    const want = go.tf ?? '15m';
    const at = s0.workspace.panels.slice(0, s0.workspace.layout).findIndex((p) => p.tf === want);
    if (at >= 0) set({ active: at }); else setTf(want);
  }
  setSymbol(symbol); window.dispatchEvent(new CustomEvent('boobook-charts'));
  if (!go) return;
  const id = `u-n-${n.id}`, s = getState(), tf = s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)].tf;
  let candles: Candle[] = [];
  try { candles = await fetchCandles(symbol, tf, { count: 300, live: true }); } catch { /* said below */ }
  const last = candles[candles.length - 1]; if (!last) { toast(`No price for ${symbol} yet, so the plan could not be drawn. Tap the message again in a moment.`); return; }
  const digits = getState().symbols.find((x) => x.name === symbol)?.digits ?? 2, r = (v: number) => +v.toFixed(digits), dir = go.side === 'long' ? 1 : -1;
  const points = newPlan(go.side, go.entry, last.time, candles, TF_SECONDS[tf], digits).map((p, i) => ({ ...p, price: r(i === 0 ? go.entry : i === 1 ? go.stop : go.target ?? go.entry + dir * 2 * Math.abs(go.entry - go.stop)) }));
  if (!getState().drawings.some((d) => d.id === id)) addDrawing({ id, owner: 'user', symbol, type: go.side, points, createdTf: tf, createdAt: Math.floor(Date.now() / 1000) });
  set({ tool: 'cursor', selected: id });
  const price = getState().prices[symbol] ?? last.close, was = planNow(go.side, points, price).kind;
  if (was === 'past-stop' || was === 'past-target') toast(`Too late for this one: price has already gone past the ${was === 'past-stop' ? 'stop' : 'target'}.`);
}
export function flipPlan(id: string) { const d = getState().drawings.find((x) => x.id === id); if (d) updateDrawing(id, flip(d)); }

const mine = (a: Alert, id: string) => a.drawingId === id && !!a.planPart;
export const planAlertsOn = (alerts: Alert[], id: string) => alerts.some((a) => a.active && mine(a, id));
const side = (symbol: string, price: number) => { const now = getState().prices[symbol]; return now === undefined ? {} : { dir: price > now ? 'up' as const : 'down' as const }; };
/** One switch for all three prices. */
export function togglePlanAlerts(id: string) {
  const s = getState(), d = s.drawings.find((x) => x.id === id); if (!d || d.points.length < 3) return;
  if (planAlertsOn(s.alerts, id)) { setAlerts(s.alerts.filter((a) => !mine(a, id))); toast('Alerts for this plan are off'); return; }
  setAlerts([...s.alerts.filter((a) => !mine(a, id)), ...PARTS.map((part, i): Alert => ({ id: `a-${tag()}${i}`, symbol: d.symbol, kind: 'price', price: d.points[i].price, drawingId: id, planPart: part as Alert['planPart'], note: `plan ${part}`, active: true, ...side(d.symbol, d.points[i].price) }))]);
  toast('You will be told when price reaches the entry, the stop or the target. The alerts move with the plan.');
}
/** Keeps the alerts on their lines after a plan is moved, and takes them away with it. */
export function followPlans() {
  const s = getState(); if (!s.ready) return; let changed = false;
  const next = s.alerts.flatMap((a): Alert[] => {
    if (!a.planPart || !a.active) return [a];
    const d = s.drawings.find((x) => x.id === a.drawingId), price = d?.points[PARTS.indexOf(a.planPart)]?.price;
    if (price === undefined) { changed = true; return []; } if (price === a.price) return [a];
    changed = true; return [{ ...a, price, ...side(a.symbol, price) }];
  });
  if (changed) setAlerts(next);
}
