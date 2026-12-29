// The weekly digest: one Saturday phone message put together from what Boobook already knows. No AI run.
export interface DigestInput {
  movers: { symbol: string; weekPct: number }[];
  holdings: { currency: string; value: number; weekPct: number | null; best?: { ticker: string; weekPct: number }; worst?: { ticker: string; weekPct: number }; belowExit: string[] }[];
  scans: { name: string; matches: number; fresh: string[] }[];
  events: { day: string; currency: string; title: string }[];
  balance?: { now: number; weekChange: number; weekPct: number };
}
const sign = (n: number, d = 1) => `${n >= 0 ? '+' : '-'}${Math.abs(n).toFixed(d)}%`;
const money = (n: number) => Math.round(n).toLocaleString('en-AU');
/** Null when there is nothing at all to say. */
export function digestText(d: DigestInput): { title: string; body: string } | null {
  const lines: string[] = [];
  if (d.balance) lines.push(`Account: ${money(d.balance.now)} (${d.balance.weekChange >= 0 ? '+' : '-'}${money(Math.abs(d.balance.weekChange))}, ${sign(d.balance.weekPct, 2)} this week).`);
  const m = [...d.movers].sort((a, b) => b.weekPct - a.weekPct);
  if (m.length) {
    const up = m.filter((x) => x.weekPct > 0).slice(0, 3), down = m.filter((x) => x.weekPct < 0).slice(-3).reverse();
    lines.push(`Your markets: ${up.length ? `up ${up.map((x) => `${x.symbol} ${sign(x.weekPct)}`).join(', ')}` : 'none finished up'}${down.length ? `; down ${down.map((x) => `${x.symbol} ${sign(x.weekPct)}`).join(', ')}` : ''}.`);
  }
  for (const h of d.holdings) lines.push(`Holdings ${h.currency}: ${money(h.value)}${h.weekPct === null ? '' : ` (${sign(h.weekPct)} this week)`}${h.best ? `. Best ${h.best.ticker} ${sign(h.best.weekPct)}` : ''}${h.worst && h.worst.ticker !== h.best?.ticker ? `, worst ${h.worst.ticker} ${sign(h.worst.weekPct)}` : ''}${h.belowExit.length ? `. Below your exit: ${h.belowExit.join(', ')}` : ''}.`);
  for (const s of d.scans.slice(0, 4)) lines.push(`Scan "${s.name}": ${s.matches} matching${s.fresh.length ? `, new ${s.fresh.slice(0, 6).join(', ')}` : ''}.`);
  if (d.events.length) lines.push(`Next week, high impact: ${d.events.slice(0, 6).map((e) => `${e.day} ${e.currency} ${e.title}`).join('; ')}${d.events.length > 6 ? `; and ${d.events.length - 6} more` : ''}.`);
  if (!lines.length) return null;
  return { title: 'Boobook: your week', body: `${lines.join('\n')}\nInformation only, not advice.`.slice(0, 1800) };
}
