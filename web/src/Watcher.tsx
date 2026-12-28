import { useEffect, useState } from 'react';
import type { WatchSetup } from '../../shared/types';
import { formatTime } from '../../shared/sessions';
import { get, send } from './api';
import { askConfirm, setSettings, setSymbol, toast, useStore } from './store';

interface Data { setups: WatchSetup[]; watch: { on: boolean; runsToday: number; maxPerDay: number; everyMinutes: number; aiAlerts: number } }

/** The AI watcher: it looks over your favourites by itself, sets its own alerts and lists the set-ups it finds. It never trades. */
export function WatcherPanel() {
  const on = useStore((s) => !!s.settings.ai.watch);
  const busy = useStore((s) => s.agent.busy);
  const tz = useStore((s) => s.settings.timezone);
  const symbols = useStore((s) => s.symbols);
  const alerts = useStore((s) => s.alerts);
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => get<Data>('/api/setups').then((x) => { if (live) setD(x); }).catch(() => { /* keep what we have */ });
    load(); const t = window.setInterval(load, 30000);
    return () => { live = false; window.clearInterval(t); };
  }, [busy, on]);
  const dg = (sym: string) => symbols.find((x) => x.name === sym)?.digits ?? 2;
  const mine = alerts.filter((a) => a.owner === 'ai' && a.active);
  const setups = [...(d?.setups || [])].reverse();
  const toggle = async () => {
    if (!on && !(await askConfirm('Switch the AI watcher on?', `It will look over your favourites about every ${d?.watch.everyMinutes ?? 60} minutes while markets are open, up to ${d?.watch.maxPerDay ?? 6} times a day, and again when one of its own alerts triggers. Each look uses your AI credit. It can set alerts and report set-ups. It can never place or change a trade.`, 'Switch it on'))) return;
    setSettings((s) => { s.ai.watch = !on; });
  };
  const runNow = async () => { const r = await send<{ ok: boolean; error?: string }>('POST', '/api/agent/watch', {}).catch((e) => ({ ok: false, error: String(e.message || e) })); toast(r.ok ? 'Watch run started. Follow it in the AI chat.' : `Not started: ${r.error}`); };
  return (
    <div className="list watcher">
      <div className={`card watch-status${on ? ' on' : ''}`}>
        <div className="row"><span className={`dot ${on ? 'ok' : ''}`} /><b>{on ? 'Watcher is ON' : 'Watcher is off'}</b><span className="spacer" /><button className={on ? '' : 'primary'} onClick={toggle}>{on ? 'Switch off' : 'Switch on'}</button></div>
        <div className="row wrap mono"><span>{d ? `${d.watch.runsToday}/${d.watch.maxPerDay} looks today` : '…'}</span><span>every {d?.watch.everyMinutes ?? '…'} min</span><span>{mine.length} AI alert{mine.length === 1 ? '' : 's'} waiting</span></div>
        <div className="row"><button disabled={busy} onClick={runNow}>{busy ? 'The AI is busy…' : 'Look now'}</button></div>
        <div className="note">The AI checks your favourites top down, sets its own alerts at measured levels, and comes back when price gets there. How often and how many times a day are under Settings, AI agent. It can never place a trade.</div>
      </div>
      {mine.length > 0 && (
        <div className="card"><b>Levels the AI is waiting on</b>
          {mine.map((a) => (<div key={a.id} className="ev" style={{ cursor: 'pointer' }} onClick={() => setSymbol(a.symbol)}><span className="cur">{a.symbol}</span><span className="ev-t"><b className="mono">{a.price}</b> {a.note}</span></div>))}
        </div>
      )}
      <div className="row"><b>Set-ups found</b><span className="spacer" />{setups.length > 0 && <button onClick={async () => { if (await askConfirm('Clear the set-ups list?', 'Only the list is cleared.', 'Clear', true)) { await send('POST', '/api/setups/clear', {}); setD(d ? { ...d, setups: [] } : d); } }}>Clear</button>}</div>
      {!setups.length && <div className="note">Nothing reported yet. The AI is told to be strict, so most looks report nothing.</div>}
      {setups.map((s) => { const n = dg(s.symbol); return (
        <div key={s.id} className="card setup" onClick={() => setSymbol(s.symbol)} title={`Open ${s.symbol} on the charts`}>
          <div className="row"><b>{s.symbol}</b><span className={`dirpill ${s.direction === 'long' ? 'buy' : 'sell'}`}>{s.direction.toUpperCase()}</span><span className="mono">{s.tf}</span><span className="spacer" /><span className="quality" title="The AI's own quality score out of 100">{s.quality}</span></div>
          <b>{s.title}</b>
          <div>{s.summary}</div>
          <div className="row wrap mono">{s.entry !== undefined && <span>Entry area {s.entry.toFixed(n)}</span>}<span>Wrong at {s.invalidation?.toFixed(n)}</span>{s.target !== undefined && <span>Objective {s.target.toFixed(n)}</span>}</div>
          <div className="mono">{formatTime(s.time, tz)}</div>
        </div>); })}
      <div className="note">Set-ups are the AI's reading of the chart, for information only. They are not financial advice and nothing is traded from them.</div>
    </div>
  );
}
