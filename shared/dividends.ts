// Dividends for the shares you hold, from the share details Boobook already reads (the ASX's own company pages give the next ex-date and pay date).
import type { Holding } from './holdings';
import type { ShareDetails } from './sharedetails';
export type DividendState = 'ex-soon' | 'to-be-paid' | 'paid' | 'none';
export interface DividendRow {
  ticker: string; name: string; qty: number; state: DividendState;
  amount?: number; currency?: string; exDate?: string; payDate?: string; frankingPct?: number; yieldPct?: number;
  /** what the holding should receive: amount x shares, when you held before the ex-date */
  income?: number; entitled?: boolean; note?: string;
}
const dayAfter = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** One row per ticker held. `today` is YYYY-MM-DD in the user's timezone. */
export function dividendRows(list: Holding[], details: Record<string, ShareDetails | string>, today: string): DividendRow[] {
  const byTicker = new Map<string, Holding[]>();
  for (const h of list) byTicker.set(h.ticker, [...(byTicker.get(h.ticker) || []), h]);
  const rows: DividendRow[] = [];
  for (const [ticker, hs] of byTicker) {
    const d = details[ticker], qty = hs.reduce((a, h) => a + h.qty, 0);
    if (!d || typeof d === 'string') { rows.push({ ticker, name: '', qty, state: 'none', note: typeof d === 'string' ? d : 'No details for this share' }); continue; }
    const l = d.lastDividend;
    if (!l) { rows.push({ ticker, name: d.name, qty, state: 'none', yieldPct: d.yieldPct, note: 'No dividend on record' }); continue; }
    // you are entitled if you held the shares before the ex-date; with no buy date we assume you did
    const held = l.exDate ? hs.filter((h) => !h.bought || h.bought < l.exDate!).reduce((a, h) => a + h.qty, 0) : qty;
    const state: DividendState = l.exDate && l.exDate > today ? 'ex-soon' : l.payDate && l.payDate >= today ? 'to-be-paid' : 'paid';
    rows.push({ ticker, name: d.name, qty, state, amount: l.amount, currency: l.currency, exDate: l.exDate, payDate: l.payDate, frankingPct: l.frankingPct, yieldPct: d.yieldPct, entitled: held > 0, income: Number((held * l.amount).toFixed(2)),
      note: held < qty ? (held ? `Only the ${held} bought before the ex-date count.` : 'Bought on or after the ex-date, so this dividend is not yours.') : d.exchange === 'ASX' ? undefined : 'Only past dividends are known for this share: the free source does not give the next date.' });
  }
  const order: Record<DividendState, number> = { 'ex-soon': 0, 'to-be-paid': 1, paid: 2, none: 3 };
  return rows.sort((a, b) => order[a.state] - order[b.state] || (a.exDate || '').localeCompare(b.exDate || '') || a.ticker.localeCompare(b.ticker));
}
/** Phone reminders due today: the day before a share goes ex-dividend, and the day a dividend is paid. Each has a key so it is sent once. */
export function dividendReminders(rows: DividendRow[], today: string): { key: string; title: string; body: string }[] {
  const out: { key: string; title: string; body: string }[] = [], money = (r: DividendRow) => `${r.income?.toFixed(2)} ${r.currency || ''}`.trim();
  for (const r of rows) {
    if (!r.amount || !r.entitled) continue;
    if (r.exDate && dayAfter(today, 1) === r.exDate) out.push({ key: `div:${r.ticker}:${r.exDate}:ex`, title: `${r.ticker} goes ex-dividend tomorrow`, body: `${r.ticker} pays ${r.amount} ${r.currency || ''} a share${r.frankingPct !== undefined ? `, ${r.frankingPct}% franked` : ''}. You hold ${r.qty}, so about ${money(r)}${r.payDate ? `, paid ${r.payDate.split('-').reverse().join('/')}` : ''}. Shares sold today or earlier miss it. Information only.` });
    if (r.payDate === today) out.push({ key: `div:${r.ticker}:${r.payDate}:pay`, title: `${r.ticker} dividend is paid today`, body: `About ${money(r)} for your ${r.qty} ${r.ticker}. Information only.` });
  }
  return out;
}
