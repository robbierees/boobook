// How a trade of this type should go: its name, the steps in order, two example pictures, its paper record and the models' line.
import { useEffect, useState } from 'react';
import type { MarketModels } from '../../shared/models';
import { example, KIND_IDS, kindName, kindWhat, modelLines, playSteps, playTitle, type Play } from '../../shared/playout';
import { get } from './api';
import { Diagram } from './Diagram';

type Dir = 'long' | 'short';
const Pictures = ({ kind, dir }: { kind: Play['kind']; dir: Dir }) => <div className="po-pics"><Diagram v={example(kind, dir, 'win')} gutter /><Diagram v={example(kind, dir, 'fail')} gutter /></div>;

export function PlayOut({ play, dir, stop, target, record, models, digits }: { play: Play; dir: Dir; stop?: number; target?: number; record?: string; models?: string[]; digits: number }) {
  const { steps, fail } = playSteps(play, dir, { stop, target }, (n) => n.toFixed(digits));
  return (
    <div className="po">
      <div className="po-name">{playTitle(play, dir)}</div>
      <div>{kindWhat(play.kind, dir)}</div>
      <ol>{steps.map((s) => <li key={s.when}><b>{s.when}.</b> {s.text}</li>)}</ol>
      <div className="po-fail"><b>It has failed if</b> {fail}</div>
      <Pictures kind={play.kind} dir={dir} />
      <div>Examples with made-up prices, to show the shape.</div>
      {!!models?.length && <div><b>Models:</b> {models.join(' ')}</div>}
      {record && <div><b>Record:</b> {record}</div>}
    </div>);
}

/** The same for a market on screen, before there is a stop or a target. The models are asked for when it is opened. */
export function PlayNow({ symbol, play, dir, entry, record, digits }: { symbol: string; play: Play | null; dir: Dir; entry: number; record?: string; digits: number }) {
  const [m, setM] = useState<MarketModels | null>(null);
  useEffect(() => { let on = true; setM(null); get<MarketModels>(`/api/analytics/models?symbol=${encodeURIComponent(symbol)}`).then((x) => { if (on) setM(x); }).catch(() => { /* the rest still shows */ }); return () => { on = false; }; }, [symbol]);
  if (!play) return <div className="po"><div className="po-name">No trade type yet</div><div>There is no trigger and no level where price is now, so there is nothing to trade this way yet.</div></div>;
  return <PlayOut play={play} dir={dir} record={record} digits={digits} models={m && m.symbol === symbol ? modelLines(m, dir, entry) : undefined} />;
}

/** Every trade type with its pictures, to learn from. */
export function TradeTypes() {
  const [open, setOpen] = useState(''), [dir, setDir] = useState<Dir>('long');
  return (
    <div className="card">
      <div className="row"><b>The trade types</b><span className="spacer" />{(['long', 'short'] as const).map((d) => <button key={d} className={dir === d ? 'on' : ''} onClick={() => setDir(d)}>{d === 'long' ? 'Buys' : 'Sells'}</button>)}</div>
      {KIND_IDS.map((k) => (
        <div key={k}>
          <button className="po-type" aria-expanded={open === k} onClick={() => setOpen(open === k ? '' : k)}><span>{open === k ? '▾' : '▸'}</span>{kindName(k, dir)}</button>
          {open === k && <div className="po"><div>{kindWhat(k, dir)}</div><Pictures kind={k} dir={dir} /></div>}
        </div>))}
    </div>);
}
