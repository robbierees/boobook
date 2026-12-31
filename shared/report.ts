// Reads the main figures out of a company report. Works from where each word sits on the page, so a number stays with the
// line it is printed beside. A figure is only given as checked when the statement's own sums work: cash in and out must add
// up to the change in cash, and what is owned less what is owed must equal the owners' share. Otherwise the page is shown
// and no figure is given.
export interface Word { x: number; y: number; w: number; h: number; s: string }
export interface Page { n: number; words: Word[] }
export interface Row { y: number; label: string; nums: { v: number; right: number }[] }
export interface Pick { what: string; key: 'opCash' | 'capex' | 'assets' | 'liabilities' | 'equity' | 'cash' | 'debt'; page: number; values: [number, number | null] }
export interface Reading { unit: number; currency?: string; years: [number, number | null] | null; picks: Pick[]; pages: { cash?: number; balance?: number; profit?: number }; notes: string[] }

const NUM = /^\(?-?[$€£]?\d{1,3}(?:,\d{3})*(?:\.\d+)?\)?$|^\(?-?\d+(?:\.\d+)?\)?$/, DASH = /^[-–—]$/;
const value = (s: string) => { const t = s.replace(/[$€£,\s]/g, ''); return DASH.test(s) ? 0 : (/^\(|^-/.test(t) ? -1 : 1) * Number(t.replace(/[()-]/g, '')); };
/** Words into printed lines. Pieces of one word or number that the file stores apart are put back together first. */
export function rowsOf(page: Page): Row[] {
  const words = page.words.filter((w) => w.s.trim()).sort((a, b) => b.y - a.y || a.x - b.x), lines: Word[][] = [];
  for (const w of words) { const l = lines.find((x) => Math.abs(x[0].y - w.y) <= Math.max(1.5, Math.min(x[0].h, w.h) * 0.35)); if (l) l.push(w); else lines.push([w]); }
  return lines.map((l) => {
    l.sort((a, b) => a.x - b.x); const parts: Word[] = [];
    for (const w of l) { const p = parts[parts.length - 1], gap = p ? w.x - (p.x + p.w) : 99, glue = p && gap < Math.max(1, w.h * 0.18) && /^[\d(),.$-]+$/.test(p.s.trim() + w.s.trim()); if (glue) { p.s = p.s.trim() + w.s.trim(); p.w = w.x + w.w - p.x; } else parts.push({ ...w, s: w.s.trim() }); }
    const nums: Row['nums'] = [], label: string[] = [];
    for (const w of parts) { const many = w.s.split(/\s+/); if (many.every((t) => NUM.test(t) || DASH.test(t)) && !(DASH.test(w.s) && !nums.length && w.x < 200)) many.forEach((t, i) => nums.push({ v: value(t), right: w.x + (w.w * (i + 1)) / many.length })); else if (!nums.length || !label.length) label.push(w.s); }
    return { y: l[0].y, label: label.join(' ').replace(/\s+/g, ' '), nums };
  });
}
/** The two columns of figures (this year, last year): the two right-hand edges most numbers line up on. */
function columns(rows: Row[]): [number, number] | null {
  const edges: { at: number; n: number }[] = []; for (const r of rows) for (const x of r.nums) { const e = edges.find((q) => Math.abs(q.at - x.right) < 7); if (e) { e.at = (e.at * e.n + x.right) / (e.n + 1); e.n++; } else edges.push({ at: x.right, n: 1 }); }
  const top = edges.filter((e) => e.n >= 4).sort((a, b) => b.n - a.n).slice(0, 2).sort((a, b) => a.at - b.at); return top.length === 2 ? [top[0].at, top[1].at] : null;
}
const at = (r: Row, col: number) => r.nums.find((x) => Math.abs(x.right - col) < 9)?.v ?? null;
const text = (rows: Row[]) => rows.map((r) => r.label).join('\n');
const has = (t: string, ...re: RegExp[]) => re.every((x) => x.test(t));
const OP = /net cash.{0,40}operating activit/i, INV = /net cash.{0,40}investing activit/i, FIN = /net cash.{0,40}financing activit/i, MOVE = /net (increase|decrease|\(decrease|\(increase|change|movement).{0,60}cash/i, FX = /(exchange|currency).{0,60}cash|effects? of (foreign )?(exchange|currency)/i, START = /cash.{0,60}(beginning|start|opening|1 (july|january))/i, END = /cash.{0,60}(end of|closing|30 june|31 december)/i;

export function readReport(pages: Page[]): Reading {
  const out: Reading = { unit: 1, years: null, picks: [], pages: {}, notes: [] }, all = pages.map((p) => ({ n: p.n, rows: rowsOf(p) }));
  const units = (rows: Row[], n: number) => { const t = text(rows) + ' ' + pages.find((p) => p.n === n)!.words.map((w) => w.s).join(' '); return { unit: /\$?['’‘]000|thousand/i.test(t) ? 1e3 : /\$ ?m\b|\bmillions?\b|\$M/i.test(t) ? 1e6 : 1, currency: /US ?\$|\bUSD\b|US dollars/i.test(t) ? 'USD' : undefined }; };
  const yearsOf = (n: number): [number, number | null] | null => { const y = [...new Set(pages.find((p) => p.n === n)!.words.flatMap((w) => [...w.s.matchAll(/\b(?:FY)?(20[12]\d)\b/g)].map((m) => +m[1])))].sort((a, b) => b - a); return y.length ? [y[0], y.includes(y[0] - 1) ? y[0] - 1 : null] : null; };
  const near = (a: number, b: number) => Math.abs(a - b) <= 3; // rounding in the last digit
  let cashSeen = false;
  for (const p of all) {
    const t = text(p.rows); if (!has(t, OP, INV, FIN)) continue; const cols = columns(p.rows); if (!cols) continue; cashSeen = true;
    const find = (re: RegExp, last = false) => { const l = p.rows.filter((r) => re.test(r.label) && r.nums.length); return last ? l[l.length - 1] : l[0]; }, op = find(OP), inv = find(INV), fin = find(FIN), move = find(MOVE), fx = find(FX), start = find(START), end = find(END, true); if (!op || !inv || !fin) { out.pages.cash ??= p.n; continue; }
    const good = (col: number) => { const [a, b, c] = [at(op, col), at(inv, col), at(fin, col)]; if (a === null || b === null || c === null) return false; const sum = a + b + c, m = move && at(move, col), f = (fx && at(fx, col)) || 0, s = start && at(start, col), e = end && at(end, col); return (m !== undefined && m !== null && (near(sum, m) || near(sum + f, m))) || (typeof s === 'number' && typeof e === 'number' && (near(s + sum, e) || near(s + sum + f, e))); };
    const ok = good(cols[0]); if (!ok) { out.pages.cash ??= p.n; continue; }
    const u = units(p.rows, p.n); out.pages.cash = p.n; out.unit = u.unit; out.currency = u.currency; out.years = yearsOf(p.n); const two = good(cols[1]), val = (r: Row): [number, number | null] | null => { const a = at(r, cols[0]), b = at(r, cols[1]); return a === null ? null : [a * u.unit, two && b !== null ? b * u.unit : null]; };
    const a = val(op); if (a) out.picks.push({ what: 'Cash from the business', key: 'opCash', page: p.n, values: a });
    break;
  }
  if (!cashSeen) out.notes.push('No cash flow page was found.'); else if (!out.picks.length) out.notes.push('The cash flow page was found, but its sums did not work out when read, so no figure is taken from it.');
  for (const p of all) {
    const t = text(p.rows); if (!has(t, /total assets/i, /total liabilities/i, /(net assets|total equity)/i)) continue; const cols = columns(p.rows); if (!cols) continue;
    const find = (re: RegExp) => p.rows.find((r) => re.test(r.label) && r.nums.length), A = find(/^total assets/i), L = find(/^total liabilities/i), E = find(/^net assets/i) || find(/^total equity/i); if (!A || !L || !E) { out.pages.balance ??= p.n; continue; }
    const good = (c: number) => { const [a, l, e] = [at(A, c), at(L, c), at(E, c)]; return a !== null && l !== null && e !== null && a > 0 && near(a - Math.abs(l), e); }; if (!good(cols[0])) { out.pages.balance ??= p.n; continue; }
    const u = units(p.rows, p.n), two = good(cols[1]), pick = (what: string, key: Pick['key'], r?: Row) => { const a = r && at(r, cols[0]); if (r && a !== null && a !== undefined) out.picks.push({ what, key, page: p.n, values: [Math.abs(a) * u.unit, two && at(r, cols[1]) !== null ? Math.abs(at(r, cols[1])!) * u.unit : null] }); };
    out.pages.balance = p.n; out.unit = u.unit; out.currency ??= u.currency; out.years ??= yearsOf(p.n); pick('Owns in total', 'assets', A); pick('Owes in total', 'liabilities', L); pick('Cash held', 'cash', find(/^cash and cash equivalents/i));
    const debts = p.rows.filter((r) => /borrowings|interest[- ]bearing|lease liabilit/i.test(r.label) && r.nums.length), sum = (c: number) => debts.reduce((s, r) => s + Math.abs(at(r, c) ?? 0), 0); if (debts.length) out.picks.push({ what: 'Borrowings and leases', key: 'debt', page: p.n, values: [sum(cols[0]) * u.unit, two ? sum(cols[1]) * u.unit : null] });
    break;
  }
  if (out.pages.balance === undefined) out.notes.push('No page listing what it owns and owes was found.'); else if (!out.picks.some((x) => x.key === 'assets')) out.notes.push('The page of what it owns and owes was found, but it did not balance when read, so no figure is taken from it.');
  out.pages.profit = all.find((p) => { const t = text(p.rows); return /(earnings|profit|loss).{0,30}per share|basic earnings/i.test(t) && /(income tax|tax expense)/i.test(t) && /revenue|income/i.test(t) && p.rows.filter((r) => r.nums.length >= 2).length > 10; })?.n;
  return out;
}
