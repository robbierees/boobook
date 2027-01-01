// Every ETF on the ASX by what it holds: returns, what it paid out, and up to four on one chart.
import { useEffect, useMemo, useState } from 'react';
import { ETF_GROUPS, etfGroup, etfStart, type EtfList, type EtfRow } from '../../shared/etfs';
import { YAHOO_OFF } from '../../shared/yahoo';
import { Plot, useLive, Waiting } from './analyticsKit';
import { money, price } from './AsxList';
import { IS_DEMO } from './backend';
import { Scale } from './plotkit';
import { YahooSwitch } from './ShareBits';
import { setSymbol } from './store';

const FIRST = 60, MOST = 4, COLOURS = ['#ffffff', '#4ea1ff', '#ffb020', '#ff5c8a'], SPANS: [string, number][] = [['1 year', 1], ['3 years', 3], ['5 years', 5], ['10 years', 10]];
const pc = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? '–' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`), tone = (v?: number | null) => (!v ? '' : v > 0 ? 'up' : 'down'), code = (t: string) => t.slice(0, -3);
const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
type Lines = { lines: { ticker: string; points: [number, number][] }[] };

function Compare({ picks, drop, end: to }: { picks: string[]; drop: (t: string) => void; end?: string }) {
  const d = useLive<Lines>(`/api/macro/etfcompare?t=${picks.join(',')}`, 1800), [years, setYears] = useState(5), [at, setAt] = useState<number | null>(null);
  const made = useMemo(() => {
    const all = d?.lines?.filter((l) => l.points.length > 1); if (!all?.length) return null;
    const end = Math.max(...all.map((l) => l.points[l.points.length - 1][0])), want = end - years * 365.25 * 86400, from = Math.max(...all.map((l) => etfStart(l.points, want))), when = [...new Set(all.flatMap((l) => l.points.map((p) => p[0])))].filter((t) => t >= from).sort((a, b) => a - b); if (when.length < 2) return null;
    return { when, short: from > want + 8 * 86400, lines: all.map((l) => { let i = 0, v = NaN; const raw = when.map((t) => { while (i < l.points.length && l.points[i][0] <= t) v = l.points[i++][1]; return v; }), base = raw.find(Number.isFinite)!; return { ticker: l.ticker, v: raw.map((x) => (x / base) * 100) }; }) };
  }, [d, years]);
  const friday = (t: number) => Math.min(t + 4 * 86400, to ? Date.parse(`${to}T00:00:00Z`) / 1000 : Date.now() / 1000); // a weekly close is stamped with its Monday but belongs to its last day
  const i = made ? Math.min(at ?? made.when.length - 1, made.when.length - 1) : 0, worth = (t: string) => made?.lines.find((l) => l.ticker === t)?.v[i];
  return <div className="ef-cmp">
    <div className="ef-cmp-top"><b>What $100 would have become</b><span>payments put back in</span><span className="seg">{SPANS.map(([t, y]) => <button key={y} className={years === y ? 'on' : ''} aria-pressed={years === y} onClick={() => setYears(y)}>{t}</button>)}</span></div>
    <div className="ef-keys">{picks.map((t, k) => <span key={t}><i style={{ background: COLOURS[k] }} /><b>{code(t)}</b>{worth(t) !== undefined && ` $${worth(t)!.toFixed(0)}`}<button aria-label={`Take ${code(t)} off the chart`} onClick={() => drop(t)}>✕</button></span>)}{made && <span className="ef-when">{day(friday(made.when[i]))}</span>}</div>
    {!made ? (d && !d.lines ? <p>The prices could not be read just now.</p> : d?.lines ? <p>There is not enough history to compare these.</p> : <Waiting rows={4} />) : <Plot height={200} label={`Growth of $100: ${picks.map(code).join(', ')}`}>{(w) => {
      const flat = made.lines.flatMap((l) => l.v), a = Math.min(...flat), b = Math.max(...flat), pad = (b - a) * 0.06 || 1, lo = a - pad, hi = b + pad, right = w - 52, x = (k: number) => (k / (made.when.length - 1)) * right, y = (v: number) => 4 + ((hi - v) / (hi - lo)) * 172;
      return <g className="pk" onPointerLeave={() => setAt(null)} onPointerMove={(e) => { const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); setAt(Math.max(0, Math.min(made.when.length - 1, Math.round(((e.clientX - r.left) / right) * (made.when.length - 1))))); }}>
        <rect width={w} height={180} fill="transparent" /><Scale lo={lo} hi={hi} y={y} right={right} say={(v) => `$${v.toFixed(0)}`} />
        {made.lines.map((l) => <path key={l.ticker} fill="none" stroke={COLOURS[picks.indexOf(l.ticker)]} strokeWidth={1.75} strokeLinejoin="round" d={l.v.map((v, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join('')} />)}
        {at !== null && <line className="pk-cross" x1={x(i)} x2={x(i)} y1={0} y2={180} />}{made.lines.map((l) => <circle key={l.ticker} cx={x(i)} cy={y(l.v[i])} r={3.5} fill={COLOURS[picks.indexOf(l.ticker)]} />)}
        <text x={0} y={196}>{day(friday(made.when[0]))}</text><text x={right} y={196} textAnchor="end">{day(friday(made.when[made.when.length - 1]))}</text></g>; }}</Plot>}
    {made?.short && <p>The lines start where the shortest history does.</p>}
  </div>;
}

type By = 'code' | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export function EtfListWidget() {
  const d = useLive<EtfList>('/api/macro/etfs', 60), [q, setQ] = useState(''), [group, setGroup] = useState(''), [by, setBy] = useState<[By, 1 | -1]>([4, -1]), [n, setN] = useState(FIRST), [picks, setPicks] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem('boobook-etfs') || 'null'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, MOST) : ['VAS.AX', 'VGS.AX']; } catch { return ['VAS.AX', 'VGS.AX']; } });
  useEffect(() => { try { localStorage.setItem('boobook-etfs', JSON.stringify(picks)); } catch { /* private browsing */ } }, [picks]);
  const rows = useMemo(() => (d?.rows ?? []).map((r) => ({ r, g: etfGroup(r[0], r[1]) as string })), [d?.rows]), count = (g: string) => rows.filter((x) => x.g === g).length;
  const list = useMemo(() => {
    const w = q.trim().toLowerCase(), val = (r: EtfRow) => r[by[0] as 2] ?? null;
    return rows.filter(({ r, g }) => (!group || g === group) && (!w || code(r[0]).toLowerCase().startsWith(w) || r[1].toLowerCase().includes(w))).map((x) => x.r).sort((a, b) => {
      if (w) { const e = Number(code(b[0]).toLowerCase() === w) - Number(code(a[0]).toLowerCase() === w); if (e) return e; }
      if (by[0] === 'code') return a[0].localeCompare(b[0]) * by[1];
      const x = val(a), y = val(b); return x === null || y === null ? Number(x === null) - Number(y === null) : (x - y) * by[1]; // the ones with no figure stay at the end either way
    });
  }, [rows, q, group, by]);
  if (d?.note === YAHOO_OFF || IS_DEMO) return <div className="wg"><p className="mc-say">{IS_DEMO ? 'On your own copy this lists every ETF on the ASX, about 450, by what it holds, with returns and a comparison chart. Share prices are not shown on this try-it site.' : 'This lists every ETF on the ASX by what it holds. It needs share prices.'}</p>{!IS_DEMO && <YahooSwitch />}</div>;
  if (!d || !d.rows) return <Waiting rows={8} />;
  if (!d.rows.length) return <div className="wg"><p className="mc-say">Reading the ASX for the first time. The list is ready in about half a minute.</p></div>;
  const th = (k: By, name: string, title?: string, cls = '') => <th className={cls} aria-sort={by[0] === k ? (by[1] === 1 ? 'ascending' : 'descending') : undefined}><button className="ax-th" title={title} onClick={() => { setBy([k, by[0] === k ? (by[1] === 1 ? -1 : 1) : k === 'code' ? 1 : -1]); setN(FIRST); }}>{name}{by[0] === k ? (by[1] === 1 ? ' ▲' : ' ▼') : ''}</button></th>;
  const tick = (t: string) => setPicks((p) => (p.includes(t) ? p.filter((x) => x !== t) : p.length < MOST ? [...p, t] : p)), pick = (g: string) => { setGroup(g); setN(FIRST); }, other = count('Other');
  return <div className="wg ax ef">
    {picks.length > 0 && <Compare picks={picks} drop={tick} end={d.day} />}
    <div className="ax-top"><input type="search" value={q} placeholder="Code or name" aria-label="Find an ETF by code or name" onChange={(e) => { setQ(e.target.value); setN(FIRST); }} />
      <select value={group} aria-label="What it holds" onChange={(e) => pick(e.target.value)}><option value="">Everything ({rows.length})</option>{ETF_GROUPS.map((g) => <option key={g} value={g}>{g} ({count(g)})</option>)}{other > 0 && <option value="Other">Other ({other})</option>}</select>
      <span>{list.length.toLocaleString('en-AU')} ETF{list.length === 1 ? '' : 's'}. Tick up to {MOST} to compare.</span></div>
    {d.reading && !d.rows.some((r) => typeof r[8] === 'number') && <p className="ef-wait">Working out the returns: {d.reading.done} of {d.reading.total} shares and funds read. They fill in when it finishes.</p>}
    {group === 'Geared and bear' && <p className="ef-wait">These use borrowing, or gain when the market falls. Losses are magnified, and over long periods they can lose money even when the market goes the way you expected.</p>}
    <table className="co-table mc-t ax-t"><thead><tr>{th('code', 'ETF')}{th(2, 'Price', undefined, 'ef-3')}{th(3, 'Last day', undefined, 'ef-2')}{th(5, '1 month')}{th(6, '1 year')}{th(7, '5 yrs p.a.', 'Per cent a year, over five years')}{th(8, 'Paid, 12 mths', 'Paid to holders over the last year, as % of the price')}{th(4, 'Traded a day', undefined, 'ef-1')}</tr></thead>
      <tbody>{list.slice(0, n).map((r) => { const on = picks.includes(r[0]); return <tr key={r[0]} className={on ? 'on' : ''}><td><label className="ef-tick"><input type="checkbox" checked={on} disabled={!on && picks.length >= MOST} aria-label={`Compare ${code(r[0])}`} onChange={() => tick(r[0])} /></label><button className="bo-sh" title={`Open ${code(r[0])} on the chart`} onClick={() => setSymbol(`$${r[0]}`)}><b>{code(r[0])}</b></button><span className="ax-nm" title={r[1]}>{r[1]}</span></td><td className="ef-3">{price(r[2])}</td><td className={`ef-2 ${tone(r[3])}`}>{pc(r[3])}</td><td className={tone(r[5])}>{pc(r[5])}</td><td className={tone(r[6])}>{pc(r[6])}</td><td className={tone(r[7])}>{pc(r[7])}</td><td>{r[8] === null || r[8] === undefined ? '–' : `${r[8].toFixed(1)}%`}</td><td className="ef-1">{money(r[4])}</td></tr>; })}</tbody></table>
    {!list.length && <p className="mc-say">Nothing matches that.</p>}
    {list.length > n && <button className="ax-more" onClick={() => setN(n + 200)}>Show {Math.min(200, list.length - n)} more</button>}
    <p className="ad-foot">Returns count what each fund paid out as if it was put back in, and are after its fees. 5 years is per cent a year.{d.day ? ` To the close on ${day(Date.parse(`${d.day}T00:00:00Z`) / 1000)}.` : ''} A dash means the fund is too new, trades too little, or its figures do not add up in the source. They use the price on the ASX, so a fund holding overseas shares can differ from its issuer’s figure over short periods. Groups come from each fund’s name. Fees are not shown: no free source gives them for every fund, so look on the issuer’s page. Past returns do not tell you what comes next.</p>
  </div>;
}
