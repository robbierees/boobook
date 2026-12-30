// The owner's trading plan: their own rules, written once, then checked against every order placed by hand
// from the chart BEFORE it is sent. Plain rules, no AI. The AI can read the plan but can never change it.
export interface TradingPlan {
  on: boolean;               // the plan is in use
  enforce: boolean;          // true = an order that breaks the plan is refused; false = it only warns
  markets: string[];         // markets I trade (empty = any)
  from: string; to: string;  // trading hours, HH:MM (both empty = any time)
  tz: string;                // the timezone those hours are in
  days: number[];            // days I trade: 1 = Monday ... 7 = Sunday
  riskPct: number;           // most I risk on one trade, % of balance
  minRR: number;             // smallest reward-to-risk I accept (0 = no rule)
  maxTradesPerDay: number;   // 0 = no rule
  maxDailyLossPct: number;   // stop for the day once the account is down this much (0 = no rule)
  stopAfterLosses: number;   // stop for the day after this many losing trades in a row (0 = no rule)
  setups: string[];          // the setups I take
  checklist: string[];       // things to tick off before every trade
  rules: string;             // anything else, in my own words
}
export const DEFAULT_PLAN: TradingPlan = {
  on: false, enforce: false, markets: [], from: '', to: '', tz: 'Australia/Brisbane', days: [1, 2, 3, 4, 5],
  riskPct: 1, minRR: 1.5, maxTradesPerDay: 3, maxDailyLossPct: 3, stopAfterLosses: 2, setups: [],
  checklist: ['The higher timeframe agrees with this trade', 'The stop is beyond a real level, not a round guess', 'No high-impact news is due in the next 30 minutes', 'I am calm, and this is not a revenge trade'],
  rules: '',
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const list = (v: unknown, max: number, len: number): string[] => (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => (x as string).trim().slice(0, len)).slice(0, max);
const clamp = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
/** Whatever is saved comes back as a complete, sane plan. */
export function cleanPlan(v: any): TradingPlan {
  const d = DEFAULT_PLAN, x = v && typeof v === 'object' ? v : {};
  let tz = typeof x.tz === 'string' ? x.tz : d.tz;
  try { new Intl.DateTimeFormat('en-AU', { timeZone: tz }); } catch { tz = d.tz; }
  const from = HHMM.test(x.from) ? x.from : '', to = HHMM.test(x.to) ? x.to : '';
  return {
    on: !!x.on, enforce: !!x.enforce, markets: list(x.markets, 60, 40), from: from && to ? from : '', to: from && to ? to : '', tz,
    days: [...new Set((Array.isArray(x.days) ? x.days : d.days).map(Number).filter((n: number) => n >= 1 && n <= 7))].sort() as number[],
    riskPct: clamp(x.riskPct, 0.05, 10, d.riskPct), minRR: clamp(x.minRR, 0, 20, d.minRR), maxTradesPerDay: Math.round(clamp(x.maxTradesPerDay, 0, 50, d.maxTradesPerDay)),
    maxDailyLossPct: clamp(x.maxDailyLossPct, 0, 50, d.maxDailyLossPct), stopAfterLosses: Math.round(clamp(x.stopAfterLosses, 0, 20, d.stopAfterLosses)),
    setups: list(x.setups, 40, 80), checklist: list(x.checklist ?? d.checklist, 20, 160), rules: typeof x.rules === 'string' ? x.rules.slice(0, 6000) : '',
  };
}

/** Weekday (1 = Monday) and minutes past midnight at `time` (seconds) in a timezone. */
export function localClock(time: number, tz: string): { day: number; minutes: number; date: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(time * 1000)).map((x) => [x.type, x.value]));
  return { day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday) + 1, minutes: Number(p.hour) * 60 + Number(p.minute), date: `${p.year}-${p.month}-${p.day}` };
}
const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const DAY = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** How today has gone so far. `lossPct` is how far the account, open trades included, is below where it started the day (0 if it is up).
 *  `openCounted` is false when an open trade could not be priced, so only closed trades are in it. */
export interface PlanDay { tradesToday: number; lossPct: number; lossesInRow: number; openCounted?: boolean }
/** The trade being considered. Leave a field out and its rule is not checked. */
export interface PlanTrade { symbol?: string; riskPct?: number; rr?: number }
export interface PlanCheck { on: boolean; enforce: boolean; breaches: string[]; passed: string[] }

/** Check a trade (or just "may I trade right now?") against the plan. Every line is a plain sentence. */
export function checkPlan(plan: TradingPlan, time: number, day: PlanDay, trade: PlanTrade = {}): PlanCheck {
  const breaches: string[] = [], passed: string[] = [];
  const rule = (ok: boolean, good: string, bad: string) => (ok ? passed : breaches).push(ok ? good : bad);
  if (!plan.on) return { on: false, enforce: false, breaches, passed };
  const now = localClock(time, plan.tz);
  if (trade.symbol !== undefined && plan.markets.length) rule(plan.markets.some((m) => m.toUpperCase() === trade.symbol!.toUpperCase()), `${trade.symbol} is on your list of markets`, `${trade.symbol} is not on your list of markets (${plan.markets.join(', ')})`);
  if (plan.days.length < 7) rule(plan.days.includes(now.day), `${DAY[now.day]} is one of your trading days`, `${DAY[now.day]} is not one of your trading days`);
  if (plan.from && plan.to) {
    const a = mins(plan.from), b = mins(plan.to), inside = a <= b ? now.minutes >= a && now.minutes < b : now.minutes >= a || now.minutes < b; // a window may run past midnight
    rule(inside, `Inside your trading hours (${plan.from} to ${plan.to})`, `Outside your trading hours (${plan.from} to ${plan.to}, ${plan.tz.split('/').pop()!.replace('_', ' ')} time)`);
  }
  if (trade.riskPct !== undefined) rule(trade.riskPct <= plan.riskPct + 1e-9, `Risk ${trade.riskPct.toFixed(2)}% is within your ${plan.riskPct}% a trade`, `Risk ${trade.riskPct.toFixed(2)}% is more than your ${plan.riskPct}% a trade`);
  if (trade.rr !== undefined && plan.minRR > 0) rule(trade.rr >= plan.minRR - 1e-9, `Reward is ${trade.rr.toFixed(1)} times the risk (your minimum is ${plan.minRR})`, `Reward is only ${trade.rr.toFixed(1)} times the risk (your minimum is ${plan.minRR})`);
  if (plan.maxTradesPerDay > 0) rule(day.tradesToday < plan.maxTradesPerDay, `${day.tradesToday} of ${plan.maxTradesPerDay} trades used today`, `You have already taken ${day.tradesToday} trades today (your limit is ${plan.maxTradesPerDay})`);
  const openNote = day.openCounted === false ? ', closed trades only: an open trade could not be priced' : '';
  if (plan.maxDailyLossPct > 0) rule(day.lossPct < plan.maxDailyLossPct, day.lossPct > 0 ? `Account is down ${day.lossPct.toFixed(2)}% today (your limit is ${plan.maxDailyLossPct}%${openNote})` : `Account is not down today${openNote}`, `Account is down ${day.lossPct.toFixed(2)}% today: your daily loss limit is ${plan.maxDailyLossPct}%. Stop for the day`);
  if (plan.stopAfterLosses > 0) rule(day.lossesInRow < plan.stopAfterLosses, day.lossesInRow ? `${day.lossesInRow} losing trade${day.lossesInRow > 1 ? 's' : ''} in a row today` : 'No losing run today', `${day.lossesInRow} losing trades in a row today: your plan says stop after ${plan.stopAfterLosses}`);
  return { on: true, enforce: plan.enforce, breaches, passed };
}

/** Losing trades in a row at the end of today's closed trades. */
export function losingRun(closed: { time: number; side: 'buy' | 'sell'; price: number; entryPrice?: number }[], date: string, tz: string): number {
  let run = 0;
  for (const d of [...closed].sort((a, b) => a.time - b.time)) {
    if (d.entryPrice === undefined || localClock(d.time, tz).date !== date) continue;
    const gain = d.side === 'sell' ? d.price - d.entryPrice : d.entryPrice - d.price; // the closing deal of a buy is a sell
    run = gain < 0 ? run + 1 : 0;
  }
  return run;
}
