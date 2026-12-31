import { useEffect, useRef, useState } from 'react';
import type { FeedMode } from '../../shared/types';
import type { BrokerCheck, BrokerView } from '../../shared/brokers';
import { get, send } from './api';
import { askConfirm, toast, useStore } from './store';

type Answer = { brokers: BrokerView[]; checks: Record<string, BrokerCheck> };
const MARK = { ok: '✓', warn: '!', bad: '✗' } as const, SAID = { ok: 'Pass', warn: 'Not fully checked', bad: 'Fail' } as const;

function Result({ c }: { c: BrokerCheck }) {
  return (
    <div className="brk-check" aria-live="polite">
      <b className={c.running ? '' : c.verdict === 'pass' ? 'brk-pass' : 'brk-fail'}>{c.running ? (c.kind === 'orders' ? 'Testing orders on your demo account…' : 'Checking…') : `${c.verdict === 'pass' ? 'PASS' : 'FAIL'}: ${c.summary || ''}`}</b>
      <ul>{c.items.map((i) => <li key={i.id}><span className={`brk-mark ${i.state}`} role="img" aria-label={SAID[i.state]} title={SAID[i.state]}>{MARK[i.state]}</span><span><b>{i.name}.</b> {i.detail}{i.fix && <><br />{i.fix}</>}</span></li>)}</ul>
    </div>);
}

/** The brokers that come as a file: one card each, with its own key boxes, connect button and check. */
export function OwnBrokers({ onFeed }: { onFeed: (mode: FeedMode, confirm?: string) => void }) {
  const mode = useStore((x) => x.status.mode), trading = useStore((x) => x.settings.trading.enabled);
  const [a, setA] = useState<Answer | null>(null); const [typed, setTyped] = useState<Record<string, Record<string, string>>>({}); const alive = useRef(true);
  const load = () => get<Answer>('/api/brokers').then((x) => { if (alive.current && x.brokers) setA(x); }).catch(() => { /* older server, or the try-it site */ });
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, []);
  const busy = !!a && Object.values(a.checks).some((c) => c.running);
  useEffect(() => { if (!busy) return; const t = setInterval(() => void load(), 1000); return () => clearInterval(t); }, [busy]);
  if (!a) return null;
  const save = async (b: BrokerView) => {
    const r = await send<{ ok: boolean; error?: string; brokers?: BrokerView[] }>('POST', '/api/brokers/keys', { id: b.id, keys: typed[b.id] || {} }).catch((e) => ({ ok: false, error: String(e.message || e), brokers: undefined }));
    if (!r.ok) { toast(`Not saved: ${r.error}`); return; } setTyped({ ...typed, [b.id]: {} }); if (r.brokers) setA({ ...a, brokers: r.brokers }); toast('Saved on this computer. Now press "Check this connection".');
  };
  const check = async (b: BrokerView, orders: boolean) => {
    if (orders && !(await askConfirm(`Test orders on your ${b.name} demo account?`, 'This places one waiting order and one real demo trade, both the smallest size allowed, moves a stop, then cancels and closes them. It refuses to run on a live account. If it passes, this connection may send orders while Trading is on, on your live account too.', 'Run the test'))) return;
    const r = await send<{ ok: boolean; error?: string }>('POST', '/api/brokers/check', { id: b.id, orders, ...(orders ? { confirm: 'place test trades on my demo account' } : {}) }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    if (!r.ok) toast(r.error || 'The check did not start'); void load();
  };
  const connect = async (b: BrokerView) => { if (await askConfirm(`Connect to ${b.name}?`, b.keys.length ? 'Boobook reads prices, candles, your balance and your trades. Start with a demo account, and run the check first.' : b.about, 'Connect')) onFeed(`own-${b.id}`, 'I understand this connects to my broker'); };
  return (<>
    <div className="card">
      <b>Your own broker</b>
      <div className="note">Any broker with an API can be added with one file. Ask your AI to write it (the message to give it is in BUILD-ON-IT.md, Recipe 6) and put it in the <b>data/brokers</b> folder. It then shows up here by itself, and updates never touch it. Only use a file that you or your AI wrote or have read: it is given your broker's keys.</div>
      <div className="row"><button onClick={() => void load()}>Look for new files</button></div>
    </div>
    {a.brokers.map((b) => { const c = a.checks[b.id], on = mode === `own-${b.id}`, t = typed[b.id] || {}; return (
      <div className="card" key={b.id}>
        <b>{b.name}: {b.fault ? 'the file needs fixing' : on ? 'connected' : !b.ready ? 'add your details' : b.orders ? (b.passed ? 'ready, orders tested' : 'ready, view-only until orders are tested') : 'ready, view-only'}</b>
        {b.fault ? <div className="note">{b.id}.ts was found but cannot be used. {b.fault} Copy this to the AI that wrote it.</div> : <div className="note">{b.about}{b.by && b.by !== 'Boobook' ? ` Written by ${b.by}.` : ''}{b.docs && <> <a href={b.docs} target="_blank" rel="noreferrer">The broker's own API pages</a></>}{b.orders && !b.passed && <> It can place orders, but they stay locked until the order test passes on a demo account.</>}</div>}
        {b.keys.length > 0 && <div className="conn-grid">{b.keys.map((k) => <label key={k.id}>{k.label}{k.optional ? ' (optional)' : ''} {k.saved && <span className="conn-ok">saved</span>}
          {k.options ? <select value={t[k.id] ?? k.choice ?? k.options[0]} onChange={(e) => setTyped({ ...typed, [b.id]: { ...t, [k.id]: e.target.value } })}>{k.options.map((o) => <option key={o}>{o}</option>)}</select>
            : <input type={k.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} placeholder={k.saved ? 'Leave blank to keep the saved one' : k.hint || ''} value={t[k.id] || ''} onChange={(e) => setTyped({ ...typed, [b.id]: { ...t, [k.id]: e.target.value } })} />}</label>)}</div>}
        {!b.fault && <div className="row brk-row">
          {b.keys.length > 0 && <button className={b.ready ? '' : 'primary'} onClick={() => void save(b)}>Save details</button>}
          <button disabled={busy || !b.ready} onClick={() => void check(b, false)}>Check this connection</button>
          <button disabled={on || !b.ready} onClick={() => void connect(b)}>{on ? 'Connected' : 'Connect'}</button>
          {b.orders && <button disabled={busy || !b.ready || !trading} title={trading ? '' : 'Switch Trading on in Settings first'} onClick={() => void check(b, true)}>Test orders on my demo account</button>}
        </div>}
        {c && <Result c={c} />}
      </div>); })}
  </>);
}
