// "Bring in my trades": reads a file downloaded from CommSec, CMC Invest or another broker, shows what it found, and adds only what is ticked.
import { useMemo, useState } from 'react';
import { FIELDS, findLayout, heldFrom, joinFiles, lacking, parseCsv, readFile, type Field, type Layout } from '../../shared/tradeimport';
import { send } from './api';

interface Loaded { name: string; rows: string[][]; layout: Layout | null }
interface Row { qty: string; cost: string; on: boolean }
const HOW: [string, string][] = [
  ['CommSec', 'On the website: Trade, Manage Orders, Confirmations. Choose your dates, Search, then Download CSV. Or Portfolio, Accounts, Transactions, which gives one year at a time: choose all your files here together.'],
  ['CMC Invest', 'On the website: Account, Confirmations, advanced search. Set the start date to since inception, Search, then choose CSV and Download.'],
  ['Westpac and St.George', 'Their share trading is moving to CMC Markets\' platform. We have not seen a file from either yet, so check the columns Boobook picks.'],
  ['nabtrade', 'Its confirmations file does not say how many shares were in each trade, so Boobook cannot use it. Type those holdings in below.'],
  ['Any other broker', 'Any table saved as CSV with a date, share code, buy or sell, number of shares and price. A list of what you hold now works too: code, number of shares and average price.'],
];

export function ImportTrades<T>({ have, onDone }: { have: { ticker: string; qty: number; cost: number }[]; onDone: (r: T) => void }) {
  const [files, setFiles] = useState<Loaded[]>([]), [market, setMarket] = useState<'asx' | 'us'>('asx'), [edit, setEdit] = useState<Record<string, Row>>({}), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const pick = async (list: FileList | null) => {
    setMsg(''); setEdit({}); const out: Loaded[] = [];
    for (const f of [...(list || [])].slice(0, 20)) {
      if (/\.(xlsx?|pdf|numbers)$/i.test(f.name)) { setMsg(`${f.name} is not a CSV file. Open it in your spreadsheet program, save it as CSV, and choose that one.`); continue; }
      if (f.size > 5_000_000) { setMsg(`${f.name} is too big to be a list of trades.`); continue; }
      const rows = parseCsv(await f.text()), layout = findLayout(rows); if (rows.length < 2) { setMsg(`${f.name} has no rows in it.`); continue; } out.push({ name: f.name, rows, layout: layout || { from: 'a layout Boobook has not seen before', header: 0, kind: 'trades', cols: {} } });
    }
    setFiles(out);
  };
  const column = (i: number, f: Field, v: string) => { setEdit({}); setFiles(files.map((x, k) => (k !== i || !x.layout ? x : { ...x, layout: { ...x.layout, cols: { ...x.layout.cols, [f]: v === '' ? undefined : Number(v) } } }))); };
  const kind = (i: number, k: 'trades' | 'holdings') => { setEdit({}); setFiles(files.map((x, n) => (n !== i || !x.layout ? x : { ...x, layout: { ...x.layout, kind: k } }))); };
  const found = useMemo(() => {
    const ready = files.filter((f) => f.layout && !lacking(f.layout).length), read = ready.map((f) => readFile(f.rows, f.layout!)), trades = joinFiles(read);
    return { ...heldFrom(trades, read.flatMap((r) => r.held), market), trades: trades.length, unread: read.flatMap((r) => r.unread), other: read.reduce((a, r) => a + r.other, 0), from: trades.reduce((a, t) => (!a || t.day < a ? t.day : a), ''), ready: ready.length };
  }, [files, market]);
  const mine = (t: string) => have.filter((h) => h.ticker === t), rowOf = (h: (typeof found.held)[number]): Row => edit[h.ticker] || { qty: h.incomplete ? '' : String(h.qty), cost: h.incomplete ? '' : String(h.cost), on: !h.incomplete };
  const set = (h: (typeof found.held)[number], x: Partial<Row>) => setEdit({ ...edit, [h.ticker]: { ...rowOf(h), ...x } });
  const ticked = found.held.filter((h) => rowOf(h).on), au = (d: string) => d.split('-').reverse().join('/');
  const add = async () => {
    setBusy(true); setMsg('');
    try { const r = await send<T & { error?: string }>('POST', '/api/holdings/import', { holdings: ticked.map((h) => ({ ticker: h.ticker, qty: rowOf(h).qty, cost: rowOf(h).cost, bought: h.bought })) }); if (r.error) setMsg(r.error); else { setFiles([]); setEdit({}); onDone(r); } }
    catch (e) { setMsg(String((e as Error).message)); } finally { setBusy(false); }
  };
  return (
    <div className="card import-trades">
      <b>Bring in my trades from a file</b>
      <div className="note">Download your trade history from your broker and choose it here. Boobook works out what you still hold and what you paid. The file is read on this screen and is never sent anywhere or kept. Boobook never asks for your broker password.</div>
      <div className="scr-row">
        <label className="btn primary">Choose files <input type="file" multiple accept=".csv,.txt,text/csv" style={{ display: 'none' }} onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} /></label>
        <label>These are <select value={market} onChange={(e) => { setEdit({}); setMarket(e.target.value as 'asx' | 'us'); }}><option value="asx">ASX shares</option><option value="us">US shares</option></select></label>
      </div>
      <details><summary>Where do I find the file?</summary>{HOW.map(([b, t]) => <div key={b} className="note"><b>{b}:</b> {t}</div>)}<div className="note">These steps come from published guides, not from our own accounts. Brokers move their menus, so the words may differ a little.</div></details>
      {files.map((f, i) => { const l = f.layout!, lack = lacking(l), nab = l.from === 'nabtrade confirmations', asks = FIELDS.filter((x) => l.kind === 'trades' || ['code', 'units', 'price'].includes(x.id)); return (
        <div key={f.name + i} className="import-file">
          <div><b>{f.name}</b>: looks like {l.from}{lack.length ? '' : '. Ready.'}</div>
          {nab ? <div className="err">This file does not say how many shares were in each trade, so the holdings cannot be worked out. Type them in below instead.</div> : lack.length > 0 && <div className="err">Tell Boobook which column is: {lack.map((x) => FIELDS.find((y) => y.id === x)!.name.toLowerCase()).join(', ')}.</div>}
          {!nab && l.kind !== 'ledger' && (lack.length > 0 || l.from.startsWith('a layout')) && <div className="scr-row">
            <label>This is <select value={l.kind} onChange={(e) => kind(i, e.target.value as 'trades' | 'holdings')}><option value="trades">a list of trades</option><option value="holdings">what I hold now</option></select></label>
            {asks.map((x) => <label key={x.id}>{x.name} <select value={l.cols[x.id] ?? ''} onChange={(e) => column(i, x.id, e.target.value)}><option value="">Choose</option>{f.rows[l.header].map((h, k) => <option key={k} value={k}>{h || `Column ${k + 1}`}</option>)}</select></label>)}
          </div>}
        </div>); })}
      {found.ready > 0 && <>
        <div><b>{found.trades ? `${found.trades} trade${found.trades === 1 ? '' : 's'} read, back to ${au(found.from)}.` : `${found.held.length} holding${found.held.length === 1 ? '' : 's'} read.`}</b>{found.other ? ` ${found.other} other row${found.other === 1 ? '' : 's'} left out (not a buy or a sell).` : ''}{found.gone.length ? ` Sold completely: ${found.gone.join(', ')}.` : ''}</div>
        {found.unread.length > 0 && <div className="err">{found.unread.length} row{found.unread.length === 1 ? '' : 's'} could not be read, so check these yourself:{found.unread.slice(0, 5).map((x, i) => <div key={i} className="mono">{x}</div>)}</div>}
        {found.held.length > 0 ? <>
          <div style={{ overflowX: 'auto' }}><table className="scr-t cards-phone">
            <thead><tr><th>Share to add</th><th>Held</th><th>Paid each</th><th>First bought</th><th>What will happen</th></tr></thead>
            <tbody>{found.held.map((h) => { const r = rowOf(h), old = mine(h.ticker); return (
              <tr key={h.ticker}>
                <td data-label="Share to add"><label className="import-tick"><input type="checkbox" aria-label={`Add ${h.ticker}`} checked={r.on} onChange={(e) => set(h, { on: e.target.checked })} /><b>{h.ticker}</b></label></td>
                <td data-label="Held"><input aria-label={`How many ${h.ticker}`} inputMode="decimal" size={8} value={r.qty} onChange={(e) => set(h, { qty: e.target.value })} /></td>
                <td data-label="Paid each"><input aria-label={`Paid each for ${h.ticker}`} inputMode="decimal" size={9} value={r.cost} onChange={(e) => set(h, { cost: e.target.value })} /></td>
                <td data-label="First bought" className="mono">{h.bought ? au(h.bought) : '—'}</td>
                <td data-label="What will happen" style={{ whiteSpace: 'normal', minWidth: 230 }}>{h.incomplete ? <div className="down">More sold than bought, so earlier trades are missing. Add older files, or type the right numbers and tick it.</div> : old.length ? `Replaces your ${old.reduce((a, x) => a + x.qty, 0)} at ${old.length > 1 ? 'different prices' : old[0].cost}. Your note and exit rule stay.` : 'New holding'}</td>
              </tr>); })}</tbody>
          </table></div>
          <div className="note">"Paid each" is the average for what you still hold, without brokerage. A file of trades does not show share splits, bonus shares, dividend reinvestment or transfers from another broker, so compare each line with your broker before you add it. It is not a tax record.</div>
          <div className="scr-row"><button className="primary" disabled={busy || !ticked.length} onClick={() => void add()}>{busy ? 'Adding…' : `Add ${ticked.length} holding${ticked.length === 1 ? '' : 's'}`}</button><button onClick={() => { setFiles([]); setEdit({}); }}>Cancel</button></div>
        </> : <div className="note">Nothing in this file is still held.</div>}
      </>}
      {msg && <div className="err">{msg}</div>}
    </div>
  );
}
