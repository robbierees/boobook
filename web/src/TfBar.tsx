// The timeframe buttons along the top, and the menu for choosing which ones are there and adding your own.
import { useState } from 'react';
import { isMade, readTf, sortTfs } from '../../shared/timeframes';
import { isShareSymbol } from '../../shared/sharelists';
import { TFS, type Tf } from '../../shared/types';
import { setTf, setWorkspace, toast, useStore } from './store';

export const barOf = (w: { tfBar?: Tf[] }): Tf[] => sortTfs(w.tfBar?.length ? w.tfBar : TFS);
export function TfButtons({ tf }: { tf: Tf }) {
  const bar = useStore((s) => s.workspace.tfBar);
  return <span className="group seg" title="Timeframe. Keys 1 to 7: 1m, 5m, 15m, 1h, 4h, D, W">{sortTfs([...barOf({ tfBar: bar }), tf]).map((t) => (<button key={t} className={tf === t ? 'on' : ''} aria-pressed={tf === t} onClick={() => setTf(t)}>{t}</button>))}</span>;
}
export function TfMenu({ close }: { close: () => void }) {
  const saved = useStore((s) => s.workspace.tfBar), share = useStore((s) => isShareSymbol(s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)].symbol)), [text, setText] = useState('');
  const bar = barOf({ tfBar: saved }), put = (l: Tf[]) => setWorkspace((w) => { const next = sortTfs(l); if (next.join() === TFS.join()) delete w.tfBar; else w.tfBar = next; });
  const add = () => {
    const t = readTf(text); if (!t) { toast('Type a number of minutes or hours up to 23 hours, such as 3m, 45m or 3h'); return; }
    if (!bar.includes(t)) { if (bar.length >= 16) { toast('That is as many buttons as fit. Untick one first'); return; } put([...bar, t]); }
    if (share && t !== 'D' && t !== 'W' && t !== 'M') { toast(`${t} added. This share only has daily prices, so it stays as it is`); return; }
    setTf(t); setText(''); close();
  };
  return (
    <div className="tf-menu">
      <b>Your own timeframe</b>
      <form className="row" onSubmit={(e) => { e.preventDefault(); add(); }}><input autoFocus={!matchMedia('(pointer: coarse)').matches} placeholder="45m or 3h" aria-label="Your own timeframe, such as 45m or 3h" value={text} onChange={(e) => setText(e.target.value)} /><button type="submit">Add</button></form>
      <b>Buttons to show</b>
      <div className="tf-ticks">{sortTfs([...TFS, ...bar]).map((t) => { const on = bar.includes(t); return <button key={t} role="menuitemcheckbox" aria-checked={on} className={on ? 'on' : ''} title={isMade(t) && on ? 'One of your own. Untick to take it away' : ''} onClick={() => { if (on && bar.length === 1) { toast('Keep at least one'); return; } put(on ? bar.filter((x) => x !== t) : [...bar, t]); }}>{on ? '✓ ' : ''}{t}</button>; })}</div>
      {saved && <button onClick={() => setWorkspace((w) => { delete w.tfBar; })}>Back to the usual ones</button>}
    </div>
  );
}
