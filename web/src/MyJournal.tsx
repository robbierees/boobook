// My trade journal: write up a trade or an idea in a few seconds, with a picture of the chart as it looks right now.
import { useEffect, useMemo, useState } from 'react';
import { downloadCsv } from './csv';
import type { JournalBucket, JournalEntry, JournalResult, JournalSide, JournalStats } from '../../shared/myjournal';
import { formatTime } from '../../shared/sessions';
import { get, send } from './api';
import { snapChart } from './shots';
import { askConfirm, setSettings, setSymbol, useStore } from './store';
import { MicButton } from './voice';

interface Data { entries: JournalEntry[]; stats: JournalStats; ok?: boolean; error?: string }
const RESULTS: [JournalResult, string][] = [['idea', 'Idea (not taken)'], ['open', 'Open trade'], ['win', 'Win'], ['loss', 'Loss'], ['even', 'Break-even']];
const newId = () => `j-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const pic = (e: JournalEntry) => e.image || (e.shot ? `/api/myjournal/shot?id=${encodeURIComponent(e.id)}&t=${e.time}` : '');

export function MyJournalModal({ onClose }: { onClose: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const active = useStore((s) => s.active);
  const panel = useStore((s) => s.workspace.panels[s.active]);
  const [d, setD] = useState<Data | null>(null);
  const [f, setF] = useState<{ side: JournalSide; result: JournalResult; r: string; setup: string; note: string; shot: boolean }>({ side: 'none', result: 'idea', r: '', setup: '', note: '', shot: true });
  const [msg, setMsg] = useState('');
  const [big, setBig] = useState<JournalEntry | null>(null);
  const [filter, setFilter] = useState('');
  const auto = useStore((s) => s.settings.journalAuto);
  const [edit, setEdit] = useState<{ id: string; setup: string; note: string } | null>(null);
  // the picture is taken when the window opens, before the form covers the chart in the user's mind: it is the chart they were looking at
  const image = useMemo(() => snapChart(active, `${panel.symbol} · ${panel.tf} · ${formatTime(Date.now() / 1000, tz)}`), []);
  const trades = useStore((s) => s.botTrades); // read again whenever the trades on the account do, so a trade that closes shows its result here by itself
  useEffect(() => { get<Data>('/api/myjournal').then(setD).catch((e) => setMsg(String(e.message))); }, [trades]);
  const tags = useMemo(() => [...new Set((d?.entries || []).map((e) => e.setup).filter(Boolean))].slice(0, 30), [d]);

  const save = async () => {
    setMsg('');
    const entry = { id: newId(), time: Math.floor(Date.now() / 1000), symbol: panel.symbol, tf: panel.tf, side: f.side, result: f.result, r: f.r === '' ? null : Number(f.r), setup: f.setup, note: f.note };
    const r = await send<Data>('POST', '/api/myjournal', { entry, image: f.shot && image ? image : undefined }).catch((e: Error) => ({ ok: false, error: e.message }) as Data);
    if (!r.ok) { setMsg(r.error || 'Could not save'); return; }
    setD(r); setF({ ...f, r: '', note: '' }); setMsg('Saved.');
  };
  // only what was touched is sent: a trade that closed while this window was open keeps the result the server has filled in
  const change = async (e: JournalEntry, c: Partial<Pick<JournalEntry, 'result' | 'r' | 'setup' | 'note'>>) => { const r = await send<Data>('POST', '/api/myjournal', { id: e.id, change: c }).catch(() => ({ ok: false, error: 'The server is not answering, so that was not saved.' }) as Data); if (r.ok) setD(r); else setMsg(r.error || 'Could not save'); return !!r.ok; };
  const setResult = (e: JournalEntry, result: JournalResult) => change(e, { result });
  const setR = (e: JournalEntry, v: string) => change(e, { r: v === '' ? null : Number(v) });
  const saveEdit = async (e: JournalEntry) => { if (edit && (await change(e, { setup: edit.setup, note: edit.note }))) setEdit(null); };
  const remove = async (e: JournalEntry) => { if (!(await askConfirm(`Delete the ${e.symbol} entry from ${formatTime(e.time, tz)}? This cannot be undone.`))) return; setD(await send<Data>('POST', '/api/myjournal/delete', { id: e.id })); };
  const row = (b: JournalBucket) => <tr key={b.name}><td>{b.name}</td><td>{b.trades}{b.trades < 30 ? ' *' : ''}</td><td>{b.winPct === null ? 'n/a' : b.trades < 30 ? `${b.wins} of ${b.wins + b.losses}` : `${b.winPct}%`}</td><td>{b.avgR === null ? 'n/a' : `${b.avgR > 0 ? '+' : ''}${b.avgR}R`}</td><td>{b.totalR === null ? 'n/a' : `${b.totalR > 0 ? '+' : ''}${b.totalR}R`}</td></tr>;
  const shown = (d?.entries || []).filter((e) => !filter || e.setup.toLowerCase() === filter || e.symbol === filter);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2>My trade journal</h2><button onClick={onClose}>Close</button></div>
        <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setSettings((s) => { s.journalAuto = e.target.checked; })} /> Fill in my trades by itself: every trade on the account is written down when it opens and finished off when it closes. You add the why.</label>
        <div className="card jr-new">
          <b>New entry: {panel.symbol} · {panel.tf}</b>
          <div className="jr-form">
            <div>
              <div className="scr-row"><span>Side</span>{(['long', 'short', 'none'] as JournalSide[]).map((s) => <button key={s} className={f.side === s ? 'on' : ''} onClick={() => setF({ ...f, side: s })}>{s === 'none' ? 'No side' : s === 'long' ? 'Long (buy)' : 'Short (sell)'}</button>)}</div>
              <div className="scr-row"><span>Result</span>{RESULTS.map(([id, name]) => <button key={id} className={f.result === id ? 'on' : ''} onClick={() => setF({ ...f, result: id })}>{name}</button>)}</div>
              <div className="scr-row">
                <label title="Your own name for this kind of trade, so the journal can tell you which ones work">Set-up <input list="jr-tags" value={f.setup} maxLength={60} placeholder="e.g. trend line retest" onChange={(e) => setF({ ...f, setup: e.target.value })} /></label>
                <datalist id="jr-tags">{tags.map((t) => <option key={t} value={t} />)}</datalist>
                <label title="The result as a multiple of what you risked: 2 means you made twice your risk, -1 means you lost your risk. Leave empty if you do not know.">Result in R <input type="number" step="0.1" value={f.r} style={{ width: 80 }} onChange={(e) => setF({ ...f, r: e.target.value })} /></label>
              </div>
              <div className="jr-note"><textarea value={f.note} maxLength={2000} placeholder="What did you see? Why did you take it, or not? What would you do differently?" onChange={(e) => setF({ ...f, note: e.target.value })} /><MicButton onText={(t) => setF((x) => ({ ...x, note: x.note ? `${x.note} ${t}` : t }))} title="Speak your note" /></div>
              <div className="scr-row"><label><input type="checkbox" checked={f.shot && !!image} disabled={!image} onChange={(e) => setF({ ...f, shot: e.target.checked })} /> Attach the picture of the chart</label><button className="on" onClick={save}>Save entry</button>{msg && <span>{msg}</span>}</div>
            </div>
            {image ? <img src={image} alt={`${panel.symbol} ${panel.tf} chart as it is now`} className="jr-preview" /> : <div className="note">No chart picture: the chart is not on screen.</div>}
          </div>
        </div>

        {d && d.stats.overall.trades > 0 && (<>
          <table className="bt-t"><thead><tr><th>Finished trades</th><th>Trades</th><th>Won</th><th>Average</th><th>Total</th></tr></thead>
            <tbody>{row(d.stats.overall)}{d.stats.bySetup.map((b) => row({ ...b, name: `Set-up: ${b.name}` }))}{d.stats.bySymbol.map((b) => row({ ...b, name: `Market: ${b.name}` }))}</tbody></table>
          <div className="note">* fewer than 30 trades: too few to trust. R is the result as a multiple of what you risked. Ideas and open trades are not counted.</div>
        </>)}

        {d && d.entries.length > 0 && <div className="scr-row"><button onClick={() => downloadCsv('trade-journal', ['Date', 'Market', 'Timeframe', 'Side', 'Result', 'R', 'Set-up', 'Note', 'Size', 'Entry', 'Exit', 'Profit', 'Currency'], d.entries.map((e) => [new Date(e.time * 1000).toISOString().slice(0, 10), e.symbol, e.tf, e.side, e.result, e.r, e.setup, e.note, e.auto?.size ?? '', e.auto?.entry ?? '', e.auto?.exit ?? '', e.auto?.profit ?? '', e.auto?.currency ?? '']))}>Save the journal as a spreadsheet</button></div>}
        {d && d.entries.length > 0 && <div className="scr-row"><span>Show</span><button className={!filter ? 'on' : ''} onClick={() => setFilter('')}>Everything ({d.entries.length})</button>{tags.slice(0, 10).map((t) => <button key={t} className={filter === t.toLowerCase() ? 'on' : ''} onClick={() => setFilter(t.toLowerCase())}>{t}</button>)}</div>}
        {d && !d.entries.length && <div className="note">Nothing written yet. Fill in the form above after a trade, or when you see an idea you did not take: those teach just as much.</div>}
        <div className="jr-list">{shown.map((e) => (
          <div key={e.id} className="card jr-entry">
            {pic(e) ? <img src={pic(e)} alt={`${e.symbol} chart`} loading="lazy" title="Click to see it full size" onClick={() => setBig(e)} /> : <div className="jr-nopic">No picture</div>}
            <div>
              <div className="scr-row"><b style={{ cursor: 'pointer' }} title="Open this market on the chart" onClick={() => { setSymbol(e.symbol); onClose(); }}>{e.symbol}{e.tf ? ` · ${e.tf}` : ''}</b><span className="mono">{formatTime(e.time, tz)}</span>{e.side !== 'none' && <span className={`rot ${e.side === 'long' ? 'rot-leading' : 'rot-lagging'}`}>{e.side}</span>}{e.setup && <span className="rot">{e.setup}</span>}</div>
              <div className="scr-row">
                <select value={e.result} aria-label="Result" onChange={(ev) => setResult(e, ev.target.value as JournalResult)}>{RESULTS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
                <label>R <input key={`${e.id}${e.r}`} type="number" step="0.1" defaultValue={e.r ?? ''} style={{ width: 70 }} onBlur={(ev) => { if (ev.target.value !== String(e.r ?? '')) setR(e, ev.target.value); }} /></label>
                <button onClick={() => setEdit(edit?.id === e.id ? null : { id: e.id, setup: e.setup, note: e.note })}>{edit?.id === e.id ? 'Leave as is' : e.note || e.setup ? 'Edit' : 'Write it up'}</button>
                <button onClick={() => remove(e)}>Delete</button>
              </div>
              {e.auto && <div className="mono">{e.auto.size} units, in at {e.auto.entry}{e.auto.exit !== undefined ? (e.auto.done ? `, out at ${e.auto.exit}` : `, ${Number(Object.values(e.auto.exits).reduce((n, v) => n + v.size, 0).toFixed(6))} of them out at ${e.auto.exit}, the rest ${e.auto.gone ? 'not accounted for' : 'still open'}`) : ''}{e.auto.stop !== undefined ? `, ${e.auto.stopLate ? 'stop when first seen' : 'stop'} ${e.auto.stop}` : ', stop not seen'}{e.auto.profit !== undefined ? <> · <b className={e.auto.profit >= 0 ? 'pos' : 'neg'}>{e.auto.profit >= 0 ? '+' : ''}{e.auto.profit.toFixed(2)} {e.auto.currency || ''}</b> before fees{e.auto.done ? '' : ' so far'}</> : ''}</div>}
              {e.auto?.stopLate && e.auto.done && e.r === null && <div>No R is worked out: the trade was already running when Boobook first saw its stop, so it may have been moved. Type your own if you know it.</div>}
              {e.auto?.gone && e.result === 'open' && <div>This trade has closed, but your broker did not say at what price. Pick the result above.</div>}
              {edit?.id === e.id && <div className="jr-note"><input list="jr-tags" value={edit.setup} maxLength={60} placeholder="Set-up, e.g. trend line retest" onChange={(ev) => setEdit({ ...edit, setup: ev.target.value })} /><textarea value={edit.note} maxLength={2000} placeholder="Why did you take it? What would you do differently?" onChange={(ev) => setEdit({ ...edit, note: ev.target.value })} /><button className="on" onClick={() => saveEdit(e)}>Save</button></div>}
              {e.note && edit?.id !== e.id && <div className="jr-text">{e.note}</div>}
            </div>
          </div>))}</div>
        {big && <div className="jr-big" onClick={() => setBig(null)}><img src={pic(big)} alt={`${big.symbol} chart, full size`} /></div>}
      </div>
    </div>
  );
}
