// Cheap ASX shares, inside Before the open.
import { useState } from 'react';
import { CHEAP_BANDS, cheapWords, pickCheap, type CheapKind, type CheapList } from '../../shared/cheap';
import { useLive } from './analyticsKit';
import { setSymbol } from './store';

const money = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}m` : `$${Math.round(v / 1000)}k`), cents = (v: number) => `${+(v * 100).toFixed(1)}c`, sign = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(0)}%`, tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
export function CheapShares() {
  const d = useLive<CheapList>('/api/macro/cheap', 20), [max, setMax] = useState(0.2), [kind, setKind] = useState<CheapKind>('jump'), [all, setAll] = useState(false);
  if (!d || d.error || !d.rows || d.note) return null; const list = pickCheap(d.rows, kind, max), show = all ? list : list.slice(0, 6);
  const open = (s: string) => { setSymbol(s); window.dispatchEvent(new Event('boobook-charts')); };
  return <section className="bo-plan bo-cheap"><h3>Cheap shares<span>{d.day ? `From ${day(d.day)}` : ''}{d.reading ? `${d.day ? '. ' : ''}Reading the whole ASX: ${d.reading.done} of ${d.reading.total || '…'}` : ''}</span></h3>
    <div className="bo-pick"><div className="seg" role="group" aria-label="Price">{CHEAP_BANDS.map((b) => <button key={b.max} className={max === b.max ? 'on' : ''} aria-pressed={max === b.max} onClick={() => { setMax(b.max); setAll(false); }}>{b.name}</button>)}</div>
      <div className="seg" role="group" aria-label="What to show">{([['jump', 'Up on heavy trading'], ['trend', 'Trending up']] as [CheapKind, string][]).map(([k, n]) => <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => { setKind(k); setAll(false); }}>{n}</button>)}</div></div>
    {d.day && <p>{cheapWords(kind, max)}</p>}
    {show.length > 0 ? <table className="co-table mc-t bo-t bo-ct"><thead><tr><th>Share</th><th>Last price</th><th>{kind === 'jump' ? 'Last day' : 'This month'}</th><th>Volume</th><th className="bo-x">Usually traded a day</th><th>One price step</th><th className="bo-x">Industry</th></tr></thead>
      <tbody>{show.map((r) => { const v = kind === 'jump' ? r.pct : r.month ?? 0; return <tr key={r.symbol}><td><button className="bo-sh" title={`Open ${r.symbol.slice(1, -3)} on the chart`} onClick={() => open(r.symbol)}><b>{r.symbol.slice(1, -3)}</b></button><span className="bo-nm">{r.name}</span></td><td>{cents(r.close)}</td><td className={tone(v)}>{sign(v)}</td><td>{r.vol.toFixed(1)}x usual</td><td className="bo-x">{money(r.traded)}</td><td>{r.step.toFixed(1)}%</td><td className="bo-x">{r.sector ?? ''}</td></tr>; })}</tbody></table> : d.day && <p>None on that day.</p>}
    {list.length > 6 && <p><button onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button></p>}
    {show.length > 0 && <p>“One price step” is the smallest move the price can make. Buying at the offer and selling at the bid costs at least that much. If little is traded in a day, you may not be able to sell.</p>}</section>;
}
