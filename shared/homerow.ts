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
