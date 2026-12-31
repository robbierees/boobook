// "What history says" beside the chart: what price did after past moments like this one, each fact with its count and what is usual.
// The sums are in shared/historysays.ts and run on the server.
import { useEffect, useState } from 'react';
import { FEW } from '../../shared/analytics';
import type { Fact, HistorySays } from '../../shared/historysays';
import { formatTime } from '../../shared/sessions';
import { Waiting, useLive } from './analyticsKit';
import { useStore } from './store';

export const historyUrl = (symbol: string, tf: string) => `/api/history-says?symbol=${encodeURIComponent(symbol)}&tf=${tf}`;
/** The one line that matters: does anything here clearly lean one way? */
export function historyHead(h: HistorySays): string {
  const lean = h.facts.filter((f) => f.favours); if (!lean.length) return 'Nothing here clearly leans up or down.';
  const up = lean.filter((f) => f.favours === 'up').length, down = lean.length - up;
  return up && down ? 'History is mixed: some facts lean up, some lean down.' : `${lean.length === 1 ? 'One fact leans' : `${lean.length} facts lean`} ${up ? 'up' : 'down'}. The rest look ordinary.`;
}
/** A gap that is there but could be luck is not the same as no gap. */
const unsure = (f: Fact) => f.verdict === 'usual' && !!f.bar && f.bar.usualPct !== undefined && Math.abs((100 * f.bar.good) / f.n - f.bar.usualPct) >= 6;
const TAG = { more: 'Stands out', less: 'Stands out', usual: 'Ordinary', few: 'Too few', plain: '' } as const;

function Bar({ b, n }: { b: NonNullable<Fact['bar']>; n: number }) {
  const w = (k: number) => `${(100 * k) / n}%`;
  return <><div className="hs-bar" role="img" aria-label={`${b.goodName} ${b.good} of ${n}, ${b.badName.toLowerCase()} ${b.bad}${b.usualPct !== undefined ? `. Usual: ${b.usualPct} per cent` : ''}`}>
    <i className="g" style={{ width: w(b.good) }} />{b.none > 0 && <i className="n" style={{ width: w(b.none) }} />}<i className="b" style={{ width: w(b.bad) }} />{b.usualPct !== undefined && <u style={{ left: `${b.usualPct}%` }} />}</div>
    <div className="hs-key"><span><i className="g" />{b.goodName} <b className="mono">{b.good}</b></span>{b.none > 0 && <span><i className="n" />Neither <b className="mono">{b.none}</b></span>}<span><i className="b" />{b.badName} <b className="mono">{b.bad}</b></span>{b.usualPct !== undefined && <span><u />Usual <b className="mono">{b.usualPct}%</b></span>}</div></>;
}

export function HistoryPanel() {
  const p = useStore((s) => s.workspace.panels[s.active]), replay = useStore((s) => s.workspace.replay?.active), tz = useStore((s) => s.settings.timezone), [secs, setSecs] = useState(60), d = useLive<HistorySays>(replay ? null : historyUrl(p.symbol, p.tf), secs);
  useEffect(() => { setSecs(d?.more ? 4 : 60); }, [d]);
  if (replay) return <div className="list hs"><div className="note">What history says is hidden during replay, because it counts days you have not reached yet.</div></div>;
  return <div className="list hs">
    <div className="hs-top"><b>{p.symbol} {p.tf}</b>{d?.facts?.length ? <p>{historyHead(d)}</p> : null}</div>
    {!d ? <><div className="note">Counting past moments like this one. The first look at a market takes a few seconds, longer for one you have never opened.</div><Waiting rows={4} /></> : d.error ? <div className="err">{d.error}</div> : d.note ? <div className="note">{d.note}</div> : <>
      {d.facts.map((f) => <section key={f.id} className="hs-fact">
        <h3><span>{f.title}</span>{TAG[f.verdict] && <em className={f.favours ? `hs-${f.favours}` : ''}>{f.favours ? `Leans ${f.favours}` : unsure(f) ? 'Could be luck' : TAG[f.verdict]}</em>}</h3>
        <p>{f.brief && f.bar ? f.brief : f.text}</p>{f.bar && <Bar b={f.bar} n={f.n} />}{f.compare && <p>{f.compare}</p>}
      </section>)}
      {d.more && <div className="note">The rest is still being counted…</div>}
      <details className="hs-how"><summary>How this is worked out</summary><div>
        Past visits are counted on {d.frame === 'daily' ? 'daily' : '1-hour'} candles{d.since ? ` since ${formatTime(d.since, tz).slice(0, 10)}` : ''}, using the lines as they stood at the time. Price has “turned back” once it goes {d.frame === 'daily' ? 'a whole' : 'half an'} average day the other way, and “gone through” once it goes that far past the line. The same count is run on made-up lines at ordinary prices: that is what “usual” means. A fact only leans one way when the gap is bigger than luck would normally give, and with fewer than {FEW} cases nothing is claimed. Several facts are shown at once, so now and then one will stand out by luck. It describes the past. It is not a forecast.
      </div></details></>}
  </div>;
}
