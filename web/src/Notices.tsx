// In-app notifications: a pop-up card when something happens, and a bell with everything from before.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Notice } from '../../shared/types';
import { formatTime } from '../../shared/sessions';
import { openNotice } from './plans';
import { clearNotices, closePopup, noticeSymbol, seeNotices, useStore } from './store';

function Body({ n, onGone }: { n: Notice; onGone: () => void }) {
  const [all, setAll] = useState(false);
  const symbols = useStore((s) => s.symbols), sym = n.go?.symbol ?? n.see?.[0].symbol ?? (n.page ? 'the plan' : noticeSymbol(n, symbols)), many = n.see && n.see.length > 1 ? n.see : null, long = n.body.length > 260, open = () => { void openNotice(n); onGone(); };
  return (<>
    <div className={`nt-body${long && !all ? ' nt-short' : ''}${sym ? ' tap' : ''}`} title={sym ? `Open ${sym}` : undefined} onClick={sym ? open : undefined}>{n.body}</div>
    {(sym || long) && <div className="row nt-acts">{many ? many.map((x, i) => <button key={i} className="primary" onClick={() => { void openNotice(n, i); onGone(); }}>{x.symbol} {x.tf}</button>) : sym && <button className="primary" onClick={open}>{n.page ? 'Open the plan' : n.go ? 'Open the set-up' : n.see ? 'Show me on the chart' : `Open ${sym}`}</button>}{long && <button onClick={() => setAll(!all)}>{all ? 'Show less' : 'Read all'}</button>}</div>}
  </>);
}

/** Cards on top of the page. Important ones stay until closed; the rest leave by themselves. */
export function NoticePopups() {
  const list = useStore((s) => s.popups), tz = useStore((s) => s.settings.timezone);
  if (!list.length) return null;
  return (
    <div className="nt-pops" role="alert">
      {list.slice(0, 3).map((n) => (
        <div key={n.id} className={`nt-card${n.urgent ? ' urgent' : ''}`}>
          <div className="row"><b>{n.title}</b><span className="spacer" /><button aria-label="Close this message" title="Close" onClick={() => closePopup(n.id)}>✕</button></div>
          <Body n={n} onGone={() => closePopup(n.id)} />
          <div className="mono">{formatTime(Math.floor(n.time / 1000), tz)}</div>
        </div>))}
      {list.length > 1 && <button className="nt-all" onClick={() => closePopup()}>Close all {list.length}</button>}
    </div>);
}

/** One bell sits in the desktop bar and one in the phone's top row; only one of them shows at a time. */
export function NoticeBell({ where }: { where: 'not-phone' | 'only-phone' }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
  const list = useStore((s) => s.notices), seenAt = useStore((s) => s.noticeSeen), tz = useStore((s) => s.settings.timezone);
  const fresh = list.filter((n) => n.time > seenAt).length;
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node)) setOpen(false); }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  const name = fresh ? `Notifications: ${fresh} new` : 'Notifications';
  return (
    <div className={`nt-bell ${where}`} ref={box}>
      <button className={open ? 'on' : ''} aria-label={name} title={name} aria-expanded={open} onClick={() => { if (!open) { seeNotices(); closePopup(); } setOpen(!open); }}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 6-2.5 7.500-2.500 7.500h17S18 15 18 9Z" /><path d="M10 20.500a2.300 2.300 0 0 0 4 0" /></svg>
        {fresh > 0 && <span className="nt-count">{fresh > 99 ? '99+' : fresh}</span>}
      </button>
      {open && createPortal(
        <div className="nt-list" ref={panel} role="dialog" aria-label="Notifications">
          <div className="row"><b>Notifications</b><span className="spacer" />{list.length > 0 && <button onClick={clearNotices}>Clear all</button>}<button aria-label="Close" onClick={() => setOpen(false)}>✕</button></div>
          {!list.length && <div>Nothing yet. AI set-ups, your price alerts, news warnings and scheduled scans show up here.</div>}
          {list.map((n) => (<div key={n.id} className="nt-item"><div className="row"><b>{n.title}</b><span className="spacer" /><span className="mono">{formatTime(Math.floor(n.time / 1000), tz)}</span></div><Body n={n} onGone={() => setOpen(false)} /></div>))}
        </div>, document.body)}
    </div>);
}
