// Reads a share trading file downloaded from a broker (CommSec, CMC Invest, or any table with the right columns) and works out what is
// still held and what was paid. It runs in the browser: the file itself is never sent or kept, only the holdings the person ticks.
// Nothing is guessed. A row that cannot be read is listed, and a share that was sold more than it was bought is marked as incomplete.

export type Field = 'date' | 'code' | 'side' | 'units' | 'price' | 'ref' | 'details';
export const FIELDS: { id: Field; name: string }[] = [
  { id: 'date', name: 'Trade date' }, { id: 'code', name: 'Share code' }, { id: 'side', name: 'Buy or sell' }, { id: 'units', name: 'Number of shares' }, { id: 'price', name: 'Price each' },
];
export interface Layout { /** what the file looks like */ from: string; /** the row with the headings; rows after it are read */ header: number; kind: 'trades' | 'ledger' | 'holdings'; cols: Partial<Record<Field, number>> }
export interface Trade { day: string; side: 'buy' | 'sell'; code: string; units: number; price: number; ref: string }
export interface Listed { code: string; qty: number; cost: number }
export interface Held { ticker: string; qty: number; cost: number; bought?: string; buys: number; sells: number; /** the file has more sold than bought, so its start is missing */ incomplete: boolean }
export interface FileRead { trades: Trade[]; /** from a list of holdings rather than trades */ held: Listed[]; /** rows that looked right but could not be read */ unread: string[]; /** rows left out because they are not a buy or a sell */ other: number }

export function parseCsv(text: string): string[][] {
  text = text.replace(/^\ufeff/, '');
  const head = text.slice(0, 3000), count = (c: string) => head.split(c).length, sep = [',', '\t', ';'].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  const endRow = () => { row.push(cell.trim()); cell = ''; rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; continue; }
    if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === sep) { row.push(cell.trim()); cell = ''; } else if (c === '\n') endRow(); else if (c === '\r') { if (text[i + 1] === '\n') i++; endRow(); } else cell += c;
  }
  if (cell || row.length) endRow();
  return rows.filter((r) => r.some(Boolean));
}

const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const NAMES: Record<Field, string[]> = {
  date: ['tradedate', 'date', 'transactiondate', 'dateoftrade', 'contractdate'],
  code: ['asxcode', 'code', 'security', 'securitycode', 'stockcode', 'ticker', 'symbol', 'stock', 'sharecode', 'instrument', 'instrumentcode'],
  side: ['buysell', 'side', 'ordertype', 'transactiontype', 'tradetype', 'type', 'action', 'bs', 'movementtype'],
  units: ['units', 'quantity', 'qty', 'shares', 'numberofshares', 'noofshares', 'availunits', 'unitsheld', 'holding'],
  price: ['averageprice', 'price', 'unitprice', 'avgprice', 'tradeprice', 'transactionprice', 'averagecost', 'avgcost', 'purchaseprice', 'costperunit', 'costbaseperunit', 'paideach'],
  ref: ['ordernumber', 'confirmationnumber', 'reference', 'contractnote', 'orderid', 'ref'],
  details: ['details'],
};
/** Finds the heading row and says which column is which. Null when no row looks like headings. */
export function findLayout(rows: string[][]): Layout | null {
  let best: Layout | null = null, score = 1;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const h = rows[i].map(flat), cols: Layout['cols'] = {};
    for (const f of Object.keys(NAMES) as Field[]) for (const n of NAMES[f]) { const at = h.indexOf(n); if (at >= 0) { cols[f] = at; break; } }
    const has = (...l: string[]) => l.every((x) => h.includes(x)), n = (['date', 'code', 'side', 'units', 'price', 'details'] as Field[]).filter((f) => cols[f] !== undefined).length;
    if (n <= score) continue; score = n;
    if (has('date', 'reference', 'details', 'debit', 'credit')) best = { from: 'CommSec account transactions', header: i, kind: 'ledger', cols: { date: cols.date, ref: cols.ref, details: cols.details } };
    else if (has('ordernumber', 'tradedate', 'buysell', 'security', 'units', 'averageprice')) best = { from: 'CommSec confirmations', header: i, kind: 'trades', cols };
    else if (has('asxcode', 'confirmationnumber', 'ordertype', 'tradedate', 'price', 'quantity')) best = { from: 'CMC Invest confirmations', header: i, kind: 'trades', cols };
    else if (has('code', 'movementtype', 'confirmationnumber', 'transactionprice') && cols.units === undefined) best = { from: 'nabtrade confirmations', header: i, kind: 'trades', cols };
    else best = { from: 'a layout Boobook has not seen before', header: i, kind: cols.side === undefined && cols.date === undefined ? 'holdings' : 'trades', cols };
  }
  return best;
}
/** What is still missing before the file can be read. */
export const lacking = (l: Layout): Field[] => (l.kind === 'ledger' ? [] : ((l.kind === 'holdings' ? ['code', 'units', 'price'] : ['date', 'code', 'side', 'units', 'price']) as Field[]).filter((f) => l.cols[f] === undefined));

const num = (s: string | undefined): number => { const x = String(s ?? '').replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1').replace(/^(AUD|USD)/i, ''); return /^-?(\d+\.?\d*|\.\d+)$/.test(x) ? Number(x) : NaN; };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** A date as YYYY-MM-DD, or '' if it is not one. Day first, the Australian way, unless the file proves otherwise. */
export function dayOf(s: string, monthFirst = false): string {
  const t = String(s || '').trim(), iso = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]|$)/), au = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:\s|$)/), word = t.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s,]+(\d{4}|\d{2})(?:\s|$)/); let y = 0, m = 0, d = 0;
  if (iso) [y, m, d] = [+iso[1], +iso[2], +iso[3]]; else if (au) { [d, m, y] = [+au[1], +au[2], +au[3]]; if (monthFirst) [d, m] = [m, d]; } else if (word) [d, m, y] = [+word[1], MONTHS.indexOf(word[2].toLowerCase()) + 1, +word[3]];
  if (!m || !d) return ''; if (y < 100) y += 2000;
  const at = new Date(Date.UTC(y, m - 1, d)); if (y < 1980 || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** The share code in a cell: the whole cell, one in brackets, or one before a dash. A company name alone is not a code. */
export function codeOf(s: string): string {
  const t = String(s || '').trim().toUpperCase(), x = t.match(/^(?:ASX:\s*)?([A-Z0-9]{1,6})(?:\.(?:ASX|AX|AU))?$/) || t.match(/\(([A-Z0-9]{2,6})(?:\.(?:ASX|AX))?\)/) || t.match(/^([A-Z0-9]{2,6})(?:\.(?:ASX|AX))?\s+[-–]\s/);
  return x && /[A-Z]/.test(x[1]) ? x[1] : '';
}
const sideOf = (s: string): Trade['side'] | '' => (/^(b|buy|bought|purchase)\b/i.test(s.trim()) ? 'buy' : /^(s|sell|sold|sale)\b/i.test(s.trim()) ? 'sell' : '');

export function readFile(rows: string[][], l: Layout): FileRead {
  const out: FileRead = { trades: [], held: [], unread: [], other: 0 }, body = rows.slice(l.header + 1), at = (r: string[], f: Field) => (l.cols[f] === undefined ? '' : r[l.cols[f]!] ?? '');
  const parts = body.flatMap((r) => { const x = at(r, 'date').match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/); return x ? [[+x[1], +x[2]]] : []; }), monthFirst = parts.some((x) => x[1] > 12) && !parts.some((x) => x[0] > 12);
  for (const r of body) {
    const bad = () => { out.unread.push(r.filter(Boolean).join(', ').slice(0, 140)); };
    if (l.kind === 'holdings') {
      const name = at(r, 'code'), code = codeOf(name), qty = num(at(r, 'units')), cost = num(at(r, 'price'));
      if (!name || /^total/i.test(name)) out.other++; else if (!code || !(qty > 0) || !(cost >= 0)) bad(); else out.held.push({ code, qty, cost }); continue;
    }
    const day = dayOf(at(r, 'date'), monthFirst);
    if (l.kind === 'ledger') {
      const text = at(r, 'details'), x = text.match(/^([BS])\s+([\d,]+(?:\.\d+)?)\s+([A-Z0-9]{2,6})\s+@\s+\$?([\d,]*\.?\d+)/i); if (!x) { if (/^[BS]\s+[\d,]+\s/i.test(text)) bad(); else out.other++; continue; }
      const units = num(x[2]), price = num(x[4]); if (!day || !(units > 0) || !(price >= 0)) bad(); else out.trades.push({ day, side: x[1].toUpperCase() === 'B' ? 'buy' : 'sell', code: x[3].toUpperCase(), units, price, ref: at(r, 'ref') }); continue;
    }
    const side = sideOf(at(r, 'side')); if (!side) { out.other++; continue; }
    const code = codeOf(at(r, 'code')), units = Math.abs(num(at(r, 'units'))), price = num(at(r, 'price'));
    if (!day || !code || !(units > 0) || !(price >= 0)) bad(); else out.trades.push({ day, side, code, units, price, ref: at(r, 'ref') });
  }
  return out;
}

/** Puts several files together. CommSec gives a year at a time, so files can overlap: a trade in two files is counted once, and the same trade twice in ONE file is two trades. */
export function joinFiles(files: FileRead[]): Trade[] {
  const most = new Map<string, { t: Trade; n: number }>();
  for (const f of files) {
    const here = new Map<string, { t: Trade; n: number }>();
    for (const t of f.trades) { const k = [t.day, t.side, t.code, t.units, t.price, t.ref].join('|'), x = here.get(k); if (x) x.n++; else here.set(k, { t, n: 1 }); }
    for (const [k, x] of here) if ((most.get(k)?.n ?? 0) < x.n) most.set(k, x);
  }
  return [...most.values()].flatMap(({ t, n }) => Array.from({ length: n }, () => t));
}
const tidy = (v: number, dp: number) => Number(v.toFixed(dp));
/** What is still held: buys add up, and a sale leaves the average paid for the rest unchanged. Brokerage is left out. */
export function heldFrom(trades: Trade[], listed: Listed[], market: 'asx' | 'us'): { held: Held[]; gone: string[] } {
  const by = new Map<string, Held>(), get = (c: string) => { let h = by.get(c); if (!h) { h = { ticker: market === 'asx' ? `${c}.AX` : c, qty: 0, cost: 0, buys: 0, sells: 0, incomplete: false }; by.set(c, h); } return h; };
  for (const t of [...trades].sort((a, b) => a.day.localeCompare(b.day) || (a.side === b.side ? 0 : a.side === 'buy' ? -1 : 1))) {
    const h = get(t.code);
    if (t.side === 'buy') { if (!h.qty) h.bought = t.day; h.cost = (h.qty * h.cost + t.units * t.price) / (h.qty + t.units); h.qty = tidy(h.qty + t.units, 6); h.buys++; continue; }
    h.sells++; if (t.units > h.qty + 1e-6) { h.incomplete = true; h.qty = 0; } else h.qty = tidy(h.qty - t.units, 6);
    if (!h.qty) { h.cost = 0; h.bought = undefined; }
  }
  for (const x of listed) { const h = get(x.code); h.cost = (h.qty * h.cost + x.qty * x.cost) / (h.qty + x.qty); h.qty = tidy(h.qty + x.qty, 6); }
  const all = [...by.values()].map((h) => ({ ...h, cost: tidy(h.cost, 4) })).sort((a, b) => a.ticker.localeCompare(b.ticker));
  return { held: all.filter((h) => h.qty > 0 || h.incomplete), gone: all.filter((h) => !h.qty && !h.incomplete).map((h) => h.ticker) };
}
