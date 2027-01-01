// Which ASX shares go ex-dividend next. Read once a trading day from Yahoo's page for each share that pays: about 360 small requests over a couple of minutes.
// Checked on 1 January 2027 against company announcements: New Hope (28 January, 15c), Qualitas Real Estate Income (6 January, 1.1692c) and Argo (8 January, 10c) matched on date and amount.
// Funds (ETFs) have no dates in this source, so they are not listed.
import { ETFS } from '../shared/cheap';
import { against, sameDate, type DivRow } from '../shared/divs';
import { paidFrom } from './shares';
import { HEAD, newPass } from './yahoo';

const num = (v: any): number | undefined => (typeof v?.raw === 'number' && Number.isFinite(v.raw) && v.raw > 0 ? v.raw : undefined);
const dayOf = (v: any): string | undefined => { const n = num(v); return n ? new Date(n * 1000).toISOString().slice(0, 10) : undefined; };
/** One share's next ex-date and amount out of its page, or null when nothing is coming. */
export function comingFrom(body: any, today: string): { ex: string; amount?: number } | null {
  const r = body?.quoteSummary?.result?.[0], ex = dayOf(r?.calendarEvents?.exDividendDate) ?? dayOf(r?.summaryDetail?.exDividendDate); if (!ex || ex < today) return null;
  const k = r?.defaultKeyStatistics, amount = num(k?.lastDividendValue); return { ex, ...(amount && sameDate(ex, dayOf(k?.lastDividendDate)) ? { amount } : {}) };
}
export async function readDividends(all: { ticker: string; name: string; sector?: string; price: number; yieldPct?: number; turnover?: number }[], today: string, fetchImpl: typeof fetch = fetch, gapMs = 450): Promise<{ rows: DivRow[]; asked: number }> {
  const pay = all.filter((b) => b.sector !== ETFS && b.yieldPct && (b.turnover ?? 0) >= 50_000), pass = await newPass(fetchImpl, Date.now()), crumb = encodeURIComponent(pass.crumb), rows: DivRow[] = []; let next = 0, bad = 0, asked = 0;
  const wait = () => new Promise((r) => setTimeout(r, gapMs));
  await Promise.all([0, 1].map(async () => {
    while (next < pay.length && bad < 12) {
      const b = pay[next++]; await wait();
      try {
        const r = await fetchImpl(`https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(b.ticker)}?modules=calendarEvents,summaryDetail,defaultKeyStatistics&crumb=${crumb}`, { headers: { ...HEAD, cookie: pass.cookie }, signal: AbortSignal.timeout(15000) });
        if (r.status === 429) { bad = 12; break; } if (!r.ok) { bad++; continue; }
        const c = comingFrom(await r.json(), today); asked++; if (!c) continue;
        await wait(); const h = await fetchImpl(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(b.ticker)}?range=3y&interval=1mo&events=div`, { headers: HEAD, signal: AbortSignal.timeout(15000) });
        rows.push({ ticker: b.ticker, name: b.name, price: b.price, ...c, ...(c.amount ? { pct: +((100 * c.amount) / b.price).toFixed(2) } : {}), ...(h.ok ? against(c.amount, c.ex, paidFrom(await h.json())) : {}) });
      } catch { bad++; }
    }
  }));
  if (bad >= 12) throw new Error('the price service asked us to slow down'); // half a calendar would look like a whole one
  return { rows: rows.sort((a, b) => a.ex.localeCompare(b.ex) || (b.pct ?? 0) - (a.pct ?? 0)), asked };
}
