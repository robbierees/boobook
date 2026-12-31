// The sums behind a row on the phone's markets page.
export type Quote = { bid: number; ask: number };
/** Per cent change from the last finished day's close. Null when either is missing. */
export const dayChange = (price?: number, before?: number): number | null => (price !== undefined && before ? ((price - before) / before) * 100 : null);
/** The gap between Buy and Sell, in price, never shown as less than nothing. */
export const spreadWords = (q: Quote, digits: number) => Math.max(0, q.ask - q.bid).toFixed(digits);
/** A line through the closes in a box 100 wide and 30 high, highest at the top. Empty when there is nothing to draw. */
export function sparkPath(v: number[]): string {
  const c = v.filter(Number.isFinite); if (c.length < 2) return '';
  const hi = Math.max(...c), lo = Math.min(...c), span = hi - lo;
  return c.map((p, i) => `${i ? 'L' : 'M'}${((i / (c.length - 1)) * 100).toFixed(1)} ${(span ? 28 - ((p - lo) / span) * 26 : 15).toFixed(1)}`).join('');
}
/** What the depth ladder needs: the size waiting on each side, the buyers' share in whole per cent, the biggest single order and the deeper side's total (never nought, so bars can be divided by them). */
export function ladderSums(bids: { size: number }[], asks: { size: number }[]) {
  const sum = (l: { size: number }[]) => l.reduce((t, x) => t + x.size, 0), buy = sum(bids), sell = sum(asks);
  return { buy, sell, buyPct: buy + sell > 0 ? Math.round((buy / (buy + sell)) * 100) : 50, most: Math.max(1e-9, ...bids.map((x) => x.size), ...asks.map((x) => x.size)), deep: Math.max(1e-9, buy, sell) };
}
