// Account growth: the balance over time (recorded by the server from the broker's own figure), drawdown and monthly results,
// and a second curve from your own trade journal in R (multiples of what was risked).
export interface BalancePoint { t: number; b: number }
export interface GrowthMonth { month: string; start: number; end: number; change: number; changePct: number }
export interface GrowthStats {
  points: number; from: number; to: number; start: number; now: number; change: number; changePct: number;
  peak: number; currentDrawdownPct: number; maxDrawdownPct: number; maxDrawdownAt: number; months: GrowthMonth[];
}
const pct = (a: number, b: number) => (b ? Number((((a - b) / b) * 100).toFixed(2)) : 0);
/** Should this reading be written down? Yes when the balance changed, or when the last note is more than a day old. */
export const worthNoting = (last: BalancePoint | undefined, balance: number, now: number): boolean => !last || Math.abs(last.b - balance) > 0.004 || now - last.t >= 86400;
export function growthStats(series: BalancePoint[], tz = 'Australia/Brisbane'): GrowthStats | null {
  const s = series.filter((p) => Number.isFinite(p.b) && p.t > 0).sort((a, b) => a.t - b.t);
  if (!s.length) return null;
  let peak = s[0].b, maxDd = 0, maxAt = s[0].t;
  for (const p of s) { if (p.b > peak) peak = p.b; const dd = peak > 0 ? ((peak - p.b) / peak) * 100 : 0; if (dd > maxDd) { maxDd = dd; maxAt = p.t; } }
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' });
  const months: GrowthMonth[] = [];
  let prevEnd = s[0].b;
  for (const p of s) {
    const m = fmt.format(new Date(p.t * 1000)).slice(0, 7), cur = months[months.length - 1];
    if (!cur || cur.month !== m) { if (cur) prevEnd = cur.end; months.push({ month: m, start: prevEnd, end: p.b, change: 0, changePct: 0 }); }
    else cur.end = p.b;
  }
  for (const m of months) { m.change = Number((m.end - m.start).toFixed(2)); m.changePct = pct(m.end, m.start); }
  const first = s[0], last = s[s.length - 1];
  return { points: s.length, from: first.t, to: last.t, start: first.b, now: last.b, change: Number((last.b - first.b).toFixed(2)), changePct: pct(last.b, first.b), peak, currentDrawdownPct: Number((peak > 0 ? ((peak - last.b) / peak) * 100 : 0).toFixed(2)), maxDrawdownPct: Number(maxDd.toFixed(2)), maxDrawdownAt: maxAt, months };
}
/** Running total of R from journal entries that have a result, oldest first. */
export function rCurve(entries: { time: number; r: number | null }[]): { time: number; value: number }[] {
  let sum = 0; const out: { time: number; value: number }[] = [];
  for (const e of [...entries].filter((x) => typeof x.r === 'number' && Number.isFinite(x.r)).sort((a, b) => a.time - b.time)) { sum += e.r!; const t = out.length && e.time <= out[out.length - 1].time ? out[out.length - 1].time + 1 : e.time; out.push({ time: t, value: Number(sum.toFixed(2)) }); }
  return out;
}
