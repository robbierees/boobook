import { useState } from 'react';

const KEY = 'boobook-folds';
const read = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };

/** One line you press to open. It says the main fact while shut, remembers whether you left it open, and what is inside is only worked out once it is open. */
export function Fold({ id, title, sum, onOpen, children }: { id: string; title: React.ReactNode; sum?: React.ReactNode; onOpen?: () => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(() => (onOpen ? false : !!read()[id]));
  const flip = () => { const now = !open; setOpen(now); if (now) onOpen?.(); try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: now })); } catch { /* private browsing */ } };
  return (
    <div className={`fold${open ? ' open' : ''}`}>
      <button className="fold-top" aria-expanded={open} onClick={flip}><span className="fold-mark" aria-hidden="true">{open ? '▾' : '▸'}</span><b>{title}</b>{sum && <span className="fold-sum">{sum}</span>}</button>
      {open && <div className="fold-in">{children}</div>}
    </div>);
}
