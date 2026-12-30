// Turning a price move into the account's own money. A move of 1.0 in US500 on one unit is worth 1 US dollar; on an
// Australian dollar account that has to be converted before it can be compared with the balance.

/** One currency pair the broker lists: 1 `base` costs the pair's price in `quote`. Any ids will do, as long as they match. */
export interface Pair { symbol: string; base: string; quote: string }
export interface Leg { symbol: string; /** true = divide by the price instead of multiplying */ invert: boolean }
/** What 1.0 of price movement on one unit is worth in the account's currency. */
export interface MoneyRate { rate: number; from?: string; to?: string }

const forexName = (s: string) => /^[A-Z]{3}[_/]?[A-Z]{3}$/.test(s);

/** The three letters most pairs use for a currency id. A vote, because an index can look like a pair (HKTECH is not "HKT" in "ECH"). */
export function currencyName(pairs: Pair[], id: string): string | undefined {
  const votes = new Map<string, number>();
  for (const p of pairs) {
    if (!/^[A-Z]{6}$/.test(p.symbol)) continue;
    const n = p.base === id ? p.symbol.slice(0, 3) : p.quote === id ? p.symbol.slice(3) : '';
    if (n) votes.set(n, (votes.get(n) || 0) + 1);
  }
  const best = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  return best.length && (best.length === 1 || best[0][1] > best[1][1]) ? best[0][0] : undefined;
}

/** The pairs to go through to turn `from` into `to`: none when they are the same, one, or two. Null when the broker has no route. */
export function conversionLegs(pairs: Pair[], from: string, to: string): Leg[] | null {
  if (!from || !to) return null;
  if (from === to) return [];
  const fx = pairs.filter((p) => forexName(p.symbol) && p.base !== p.quote);
  const leg = (a: string, b: string): Leg | null => {
    const straight = fx.find((p) => p.base === a && p.quote === b); if (straight) return { symbol: straight.symbol, invert: false };
    const back = fx.find((p) => p.base === b && p.quote === a); return back ? { symbol: back.symbol, invert: true } : null;
  };
  const one = leg(from, to); if (one) return [one];
  const uses = new Map<string, number>(); // the most-traded currency first (the US dollar at every broker), so the route is a liquid one
  for (const p of fx) for (const c of [p.base, p.quote]) uses.set(c, (uses.get(c) || 0) + 1);
  for (const [mid] of [...uses.entries()].sort((a, b) => b[1] - a[1])) {
    if (mid === from || mid === to) continue;
    const a = leg(from, mid), b = a && leg(mid, to);
    if (a && b) return [a, b];
  }
  return null;
}

/** Multiplies the legs together using each pair's middle price. Throws when a price is missing or impossible. */
export async function rateOf(legs: Leg[], mid: (symbol: string) => Promise<number>): Promise<number> {
  let rate = 1;
  for (const l of legs) { const p = await mid(l.symbol); if (!(Number.isFinite(p) && p > 0)) throw new Error(`No price for ${l.symbol}`); rate = l.invert ? rate / p : rate * p; }
  return rate;
}

/** Units to trade so that hitting the stop loses about `riskMoney`, rounded DOWN to the broker's step. Undefined when it cannot be worked out. */
export function sizeFor(riskMoney: number | undefined, stopDistance: number, rate: number | undefined, step = 0.1): number | undefined {
  if (riskMoney === undefined || rate === undefined || !(riskMoney > 0) || !(stopDistance > 0) || !(rate > 0) || !(step > 0)) return undefined;
  return Number((Math.floor(riskMoney / (stopDistance * rate) / step + 1e-9) * step).toFixed(6));
}

/** Profit (+) or loss (-) of an open trade right now, in the account's currency: a buy is closed at the bid, a sell at the ask. */
export const openProfitOf = (t: { side: 'buy' | 'sell'; volume: number; price: number }, q: { bid: number; ask: number }, rate: number): number =>
  (t.side === 'buy' ? q.bid - t.price : t.price - q.ask) * t.volume * rate;
