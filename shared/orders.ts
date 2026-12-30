// Order checks for trades placed BY HAND from a buy/sell plan on the chart. Plain rules, no AI.
// Nothing here talks to the broker: it decides whether an order is allowed and what kind it is.
export const OWN_LABEL = 'Boobook';
/** Trades placed before the app was renamed carry the old name. They are still ours. */
export const isOwn = (label: unknown): boolean => label === OWN_LABEL || label === 'ChartView';

export interface OrderRequest { symbol: string; side: 'buy' | 'sell'; volume: number; entry: number; stopLoss: number; takeProfit: number; /** fill now at the live price, whatever `entry` says */ market?: boolean; /** the kind of order the owner was shown; refused if it would now be another kind */ type?: 'market' | 'limit' | 'stop' }
/**
 * May this trade be closed, cancelled or have its stop and target changed from Boobook? Its own trades always (while trading
 * is on). Trades placed somewhere else (a bot, or the broker's own app) only when `others` is switched on in Settings.
 */
export const canManage = (label: unknown, cfg: { others?: boolean } | undefined): boolean => isOwn(label) || !!cfg?.others;
export const NOT_OURS = 'This trade was placed outside Boobook. To close or change it here, switch on "Let me close or change trades placed outside Boobook" in Settings, Trading.';

export interface TradingCfg { enabled: boolean; maxRiskPct: number; maxOpen: number; /** also manage trades placed outside Boobook */ others?: boolean }
export interface VolumeRules { /** units in one lot, when the broker says */ lot?: number; min?: number; max?: number; step?: number; digits: number; /** set when the broker takes no new trades in this market right now (closing and changing still work) */ noNew?: string }
/** What to change on a trade. Anything left out stays exactly as the broker has it at that moment. */
export interface AmendChange { stopLoss?: number; takeProfit?: number; trailing?: boolean }
/** Reads a change off a request. A price that is not a real number is kept as NaN so the checks refuse it, rather than being taken as "leave it". */
export const amendOf = (b: any): AmendChange => ({ ...(b?.stopLoss == null ? {} : { stopLoss: Number(b.stopLoss) }), ...(b?.takeProfit == null ? {} : { takeProfit: Number(b.takeProfit) }), ...(typeof b?.trailing === 'boolean' ? { trailing: b.trailing } : {}) });
/** The message left for the broker but no clear answer came back: it may or may not have gone through. Never treat this as "failed". */
export class OrderUnknown extends Error { readonly unknown = true; }
export const isUnknown = (e: unknown): boolean => !!(e as { unknown?: boolean })?.unknown;
export interface OrderPlan {
  ok: true; type: 'market' | 'limit' | 'stop'; symbol: string; side: 'buy' | 'sell'; volume: number;
  entry: number; stopLoss: number; takeProfit: number; risk: number; reward: number; riskPctOfBalance?: number;
  /** Decimal places of the market's price, so distances can be sent in the broker's units. */
  digitsHint?: number;
}
export type OrderCheck = OrderPlan | { ok: false; error: string };

const bad = (error: string): OrderCheck => ({ ok: false, error });

export const NO_RATE = "The exchange rate between this market's currency and your account's is not available right now, so the risk limit cannot be checked. Try again in a moment.";

export function planOrder(req: OrderRequest, quote: { bid: number; ask: number }, o: { cfg: TradingCfg; rules: VolumeRules; balance?: number; openCount: number; /** what 1.0 of price on one unit is worth in the account's currency; leave out when unknown and the order is refused */ rate?: number }): OrderCheck {
  if (!o.cfg.enabled) return bad('Trading from the chart is switched off. Turn it on in Settings first.');
  const nums = [req.volume, req.market ? 1 : req.entry, req.stopLoss, req.takeProfit, quote.bid, quote.ask];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return bad('The order has a missing or impossible number.');
  if (req.side !== 'buy' && req.side !== 'sell') return bad('The order must be a buy or a sell.');
  if (quote.ask < quote.bid) return bad('The live price looks wrong right now. Try again in a moment.');
  if (o.rules.noNew) return bad(o.rules.noNew);
  if (o.openCount >= o.cfg.maxOpen) return bad(`You already have ${o.openCount} trades open from Boobook. The limit in Settings is ${o.cfg.maxOpen}.`);
  const r = (x: number) => Number(x.toFixed(o.rules.digits)), buy = req.side === 'buy';
  const ref = buy ? quote.ask : quote.bid, tick = 10 ** -o.rules.digits;
  const near = Math.max((quote.ask - quote.bid) * 1.5, tick * 2);
  let type: OrderPlan['type'], entry = r(req.entry);
  if (req.market === true || Math.abs(entry - ref) <= near) { type = 'market'; entry = r(ref); }
  else if (buy) type = entry < ref ? 'limit' : 'stop';
  else type = entry > ref ? 'limit' : 'stop';
  const sl = r(req.stopLoss), tp = r(req.takeProfit);
  if (buy ? !(sl < entry && tp > entry) : !(sl > entry && tp < entry)) return bad(buy ? 'For a buy the stop must be below the entry and the target above it.' : 'For a sell the stop must be above the entry and the target below it.');
  if (Math.abs(entry - sl) < tick * 2) return bad('The stop is too close to the entry.');
  if (Math.abs(entry - sl) <= quote.ask - quote.bid + tick / 2) return bad(`The stop is inside the gap between the buy and sell price (${r(quote.ask - quote.bid)}), so it could be hit straight away. Put it further from the entry.`);
  if (req.type && req.type !== type) return bad(`Price has moved, so this would now be a ${type} order, not the ${req.type} order you were shown. Nothing was sent. Check it and send again.`);
  const { min, max, step } = o.rules;
  if (min !== undefined && req.volume < min - 1e-9) return bad(`The smallest size for ${req.symbol} is ${min}.`);
  if (max !== undefined && req.volume > max + 1e-9) return bad(`The largest size for ${req.symbol} is ${max}.`);
  if (step) { const k = req.volume / step; if (Math.abs(k - Math.round(k)) > 1e-6) return bad(`Size for ${req.symbol} must go in steps of ${step}.`); }
  if (!(o.rate !== undefined && Number.isFinite(o.rate) && o.rate > 0)) return bad(NO_RATE);
  const risk = Math.abs(entry - sl) * req.volume * o.rate, reward = Math.abs(tp - entry) * req.volume * o.rate; // in the account's own currency
  let riskPctOfBalance: number | undefined;
  if (o.balance !== undefined && o.balance > 0) {
    riskPctOfBalance = (risk / o.balance) * 100;
    if (riskPctOfBalance > o.cfg.maxRiskPct + 1e-9) return bad(`This risks about ${riskPctOfBalance.toFixed(2)}% of the balance. Your limit in Settings is ${o.cfg.maxRiskPct}%. Use a smaller size or a closer stop.`);
  } else return bad('The account balance is not known yet, so the risk limit cannot be checked. Try again in a moment.');
  return { ok: true, type, symbol: req.symbol, side: req.side, volume: req.volume, entry, stopLoss: sl, takeProfit: tp, risk, reward, riskPctOfBalance, digitsHint: o.rules.digits };
}

/** Checks a new stop and target for a trade that is already placed. `ref` is the live price for an open position, or the order's own price while it is still waiting. */
export function checkAmend(t: { side: 'buy' | 'sell'; volume: number; price: number; kind: 'position' | 'order'; stopLoss?: number; takeProfit?: number }, stopLoss: number, /** leave out only for a trade that has no target */ takeProfit: number | undefined, quote: { bid: number; ask: number }, o: { cfg: TradingCfg; digits: number; rate?: number; balance?: number }): { ok: true; stopLoss: number; takeProfit?: number; risk: number } | { ok: false; error: string } {
  if (!o.cfg.enabled) return { ok: false, error: 'Trading from the chart is switched off. Turn it on in Settings first.' };
  const noTarget = takeProfit === undefined && t.takeProfit === undefined;
  if (![stopLoss, noTarget ? 1 : takeProfit, quote.bid, quote.ask].every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return { ok: false, error: noTarget ? 'Type a stop price.' : 'Type both a stop and a target price. A target can be moved but not removed here.' };
  const r = (x: number) => Number(x.toFixed(o.digits)), sl = r(stopLoss), tp = noTarget ? undefined : r(takeProfit!), buy = t.side === 'buy';
  const ref = t.kind === 'order' ? t.price : buy ? quote.bid : quote.ask; // a buy is closed at the bid, a sell at the ask
  if (buy ? !(sl < ref && (tp === undefined || tp > ref)) : !(sl > ref && (tp === undefined || tp < ref))) return { ok: false, error: `${buy ? 'For a buy the stop must be below and the target above' : 'For a sell the stop must be above and the target below'} ${t.kind === 'order' ? "the order's entry price" : 'the current price'} (${r(ref)}).` };
  const away = Math.max(0, (t.price - sl) * (buy ? 1 : -1)); // a stop past the entry locks in profit: no risk
  const risk = away * t.volume * (o.rate ?? 1);
  // Moving a stop closer (or leaving it) only ever lowers the risk, so that is never refused.
  const tighter = t.stopLoss !== undefined && away <= Math.max(0, (t.price - t.stopLoss) * (buy ? 1 : -1)) + 1e-9;
  if (risk > 0 && !tighter) {
    if (!(o.rate !== undefined && Number.isFinite(o.rate) && o.rate > 0)) return { ok: false, error: NO_RATE };
    if (!(o.balance !== undefined && o.balance > 0)) return { ok: false, error: 'The account balance is not known yet, so the risk limit cannot be checked.' };
    const pct = (risk / o.balance) * 100;
    if (pct > o.cfg.maxRiskPct + 1e-9) return { ok: false, error: `That stop would risk about ${pct.toFixed(2)}% of the balance. Your limit in Settings is ${o.cfg.maxRiskPct}%.` };
  }
  return { ok: true, stopLoss: sl, takeProfit: tp, risk };
}

/** Half of a trade's size in the broker's steps, rounded down. Undefined when either half would be smaller than the broker allows. */
export function halfSize(volume: number, rules: Pick<VolumeRules, 'min' | 'step'>): number | undefined {
  const step = rules.step && rules.step > 0 ? rules.step : 0.01, min = Math.max(rules.min ?? 0, step);
  const half = Number((Math.floor(volume / 2 / step + 1e-9) * step).toFixed(8));
  return half >= min - 1e-9 && volume - half >= min - 1e-9 ? half : undefined;
}
/** Moving the stop to the entry price: possible only once price is past the entry, and pointless if the stop is already there or better. */
export function canBreakEven(t: { side: 'buy' | 'sell'; kind: 'position' | 'order'; price: number; stopLoss?: number }, price: number | undefined): boolean {
  const dir = t.side === 'buy' ? 1 : -1;
  return t.kind === 'position' && price !== undefined && (price - t.price) * dir > 0 && (t.stopLoss === undefined || (t.price - t.stopLoss) * dir > 0);
}
