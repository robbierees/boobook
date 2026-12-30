// Buy and sell plans on the chart: putting one down in one go, sending it, and alerts that move with it.
import { newPlan, flip, PARTS, type Side } from '../../shared/tradeplan';
import { TF_SECONDS } from '../../shared/timeframes';
import { type Alert, type Candle, type Tf } from '../../shared/types';
import { fetchCandles } from './api';
import { addDrawing, getState, openSettings, set, setAlerts, setSymbol, toast, updateDrawing } from './store';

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
