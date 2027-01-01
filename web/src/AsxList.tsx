// Every share on the ASX, as a widget: search it, narrow it, press one to open its chart.
import { useMemo, useState } from 'react';
import { ETFS, type AsxList } from '../../shared/cheap';
import { YAHOO_OFF } from '../../shared/yahoo';
import { useLive, Waiting } from './analyticsKit';
import { IS_DEMO } from './backend';
import { YahooSwitch } from './ShareBits';
import { setSymbol } from './store';

type By = 'code' | 'price' | 'pct' | 'traded' | 'cap';
const money = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(1)}b` : v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}m` : v >= 1000 ? `$${Math.round(v / 1000)}k` : v > 0 ? `$${Math.round(v)}` : 'None'), price = (v: number) => (v < 1 ? `${+(v * 100).toFixed(1)}c` : `$${v.toFixed(2)}`);
const PRICE: [string, number, number][] = [['Any price', 0, Infinity], ['Under 5c', 0, 0.05], ['Under 20c', 0, 0.2], ['Under $1', 0, 1], ['$1 and over', 1, Infinity]], FIRST = 60;
export function AsxListWidget() {
  const d = useLive<AsxList>('/api/macro/asx', 60), [q, setQ] = useState(''), [ind, setInd] = useState(''), [kind, setKind] = useState(0), [band, setBand] = useState(0), [by, setBy] = useState<[By, 1 | -1]>(['traded', -1]), [n, setN] = useState(FIRST);
  const inds = useMemo(() => [...new Set((d?.rows ?? []).flatMap((r) => (r[2] && r[2] !== ETFS ? [r[2]] : [])))].sort(), [d?.rows]);
  const list = useMemo(() => {
    const w = q.trim().toLowerCase(), [, lo, hi] = PRICE[band], at = { code: 0, price: 4, pct: 5, traded: 6, cap: 3 }[by[0]], code = (t: string) => t.slice(0, -3).toLowerCase();
    return (d?.rows ?? []).filter((r) => (!kind || (r[2] === ETFS) === (kind === 2)) && r[4] >= lo && r[4] < hi && (!ind || r[2] === ind) && (!w || code(r[0]).startsWith(w) || r[1].toLowerCase().includes(w)))
      .sort((a, b) => (w ? Number(code(b[0]) === w) - Number(code(a[0]) === w) : 0) || (by[0] === 'code' ? a[0].localeCompare(b[0]) * by[1] : ((Number(a[at]) || 0) - (Number(b[at]) || 0)) * by[1]));
  }, [d?.rows, q, ind, band, by, kind]);
  if (d?.note === YAHOO_OFF || IS_DEMO) return <div className="wg"><p className="mc-say">{IS_DEMO ? 'On your own copy this lists every share and ETF on the ASX, about 2,100, to search and open on a chart. Share prices are not shown on this try-it site.' : 'This lists every share and ETF on the ASX. It needs share prices.'}</p>{!IS_DEMO && <YahooSwitch />}</div>;
  if (!d || !d.rows) return <Waiting rows={8} />;
  if (!d.rows.length) return <div className="wg"><p className="mc-say">Reading the ASX for the first time. The list is ready in about half a minute.</p></div>;
  const th = (k: By, name: string, cls = '') => <th className={cls} aria-sort={by[0] === k ? (by[1] === 1 ? 'ascending' : 'descending') : undefined}><button className="ax-th" onClick={() => { setBy([k, by[0] === k ? (by[1] === 1 ? -1 : 1) : k === 'code' ? 1 : -1]); setN(FIRST); }}>{name}{by[0] === k ? (by[1] === 1 ? ' ▲' : ' ▼') : ''}</button></th>;
  return <div className="wg ax">
    <div className="ax-top"><div className="seg" role="group" aria-label="Shares or ETFs">{['All', 'Shares', 'ETFs'].map((t, i) => <button key={t} className={kind === i ? 'on' : ''} aria-pressed={kind === i} onClick={() => { setKind(i); setN(FIRST); if (i === 2) { setInd(''); if (by[0] === 'cap') setBy(['traded', -1]); } }}>{t}</button>)}</div><input type="search" value={q} placeholder="Code or company" aria-label="Find a share by code or company" onChange={(e) => { setQ(e.target.value); setN(FIRST); }} />
      <select value={band} aria-label="Price" onChange={(e) => { setBand(Number(e.target.value)); setN(FIRST); }}>{PRICE.map(([t], i) => <option key={t} value={i}>{t}</option>)}</select>
      {kind !== 2 && <select value={ind} aria-label="Industry" onChange={(e) => { setInd(e.target.value); setN(FIRST); }}><option value="">Every industry</option>{inds.map((x) => <option key={x}>{x}</option>)}</select>}<span>{list.length.toLocaleString('en-AU')} {kind === 2 ? (list.length === 1 ? 'ETF' : 'ETFs') : kind === 1 ? (list.length === 1 ? 'share' : 'shares') : 'found'}</span></div>
    <table className="co-table mc-t ax-t"><thead><tr>{th('code', 'Share')}{th('price', 'Price')}{th('pct', 'Last day')}{th('traded', 'Traded a day')}{kind !== 2 && <>{th('cap', 'Company value', 'ax-x')}<th className="ax-i">Industry</th></>}</tr></thead>
      <tbody>{list.slice(0, n).map((r) => <tr key={r[0]}><td><button className="bo-sh" title={`Open ${r[0].slice(0, -3)} on the chart`} onClick={() => setSymbol(`$${r[0]}`)}><b>{r[0].slice(0, -3)}</b></button><span className="ax-nm">{r[1]}</span></td><td>{price(r[4])}</td><td className={r[5] > 0 ? 'up' : r[5] < 0 ? 'down' : ''}>{r[5] > 0 ? '+' : r[5] < 0 ? '−' : ''}{Math.abs(r[5]).toFixed(1)}%</td><td>{money(r[6])}</td>{kind !== 2 && <><td className="ax-x">{r[3] ? money(r[3]) : ''}</td><td className="ax-i">{r[2] ?? ''}</td></>}</tr>)}</tbody></table>
    {!list.length && <p className="mc-say">Nothing matches that.</p>}
    {list.length > n && <button className="ax-more" onClick={() => setN(n + 200)}>Show {Math.min(200, list.length - n)} more</button>}
  </div>;
}
