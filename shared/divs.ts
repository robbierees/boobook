// Shares about to go ex-dividend: who pays what, and whether the payment looks like the ones before it.
export interface DivRow { ticker: string; name: string; /** the first day a buyer misses out, YYYY-MM-DD */ ex: string; /** dollars a share, when the source gives it for this date */ amount?: number; /** % of the price */ pct?: number; price: number; /** far from what the share has paid in the last two years: a one-off or part of a takeover, so it may change or not happen */ odd?: boolean; usual?: number }
export interface DivList { at: number; note?: string; /** the first read of the day is under way */ reading?: boolean; /** how many shares that pay were asked about */ asked?: number; rows: DivRow[] }
const DAY = 86400000, ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** The amount belongs to the date only when the source stamps both with the same day, give or take one (it stamps coming ones a day early). */
export const sameDate = (ex: string, paid?: string) => !!paid && Math.abs(ms(ex) - ms(paid)) <= DAY;
/** The middle payment of the two years before `ex`, and whether `amount` is nothing like any of them. With no payments to go by nothing is said. */
export function against(amount: number | undefined, ex: string, past: { day: string; amount: number }[]): { usual?: number; odd?: boolean } {
  const was = past.filter((p) => p.amount > 0 && ms(p.day) < ms(ex) - 3 * DAY && ms(p.day) > ms(ex) - 740 * DAY).map((p) => p.amount).sort((a, b) => a - b); if (!was.length) return {};
  const usual = was[was.length >> 1]; return { usual, ...(amount && (amount > was[was.length - 1] * 1.4 || amount < was[0] * 0.6) ? { odd: true } : {}) };
}
export const centsWords = (v: number) => (v < 1 ? `${+(v * 100).toFixed(2)}c` : `$${v.toFixed(2)}`);
