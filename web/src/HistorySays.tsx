// "What history says" beside the chart: what price did after past moments like this one, each fact with its count and what is usual.
// The sums are in shared/historysays.ts and run on the server.
import { useEffect, useState } from 'react';
import { FEW } from '../../shared/analytics';
import type { Fact, HistorySays } from '../../shared/historysays';
import { formatTime } from '../../shared/sessions';
import { Waiting, useLive } from './analyticsKit';
import { useStore } from './store';

export const historyUrl = (symbol: string, tf: string) => `/api/history-says?symbol=${encodeURIComponent(symbol)}&tf=${tf}`;
/** The one line that matters: what is price doing at support and resistance right now? */
export function historyHead(h: HistorySays): string {
  const at = h.facts.find((f) => f.tag); if (at?.state) return `${at.title.split(',')[0]}: ${at.state}`;
  if (h.facts.some((f) => f.level)) return 'Price is between levels. Wait for it to reach one and react.';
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

/** What price is doing at the level, then how each kind of reaction has gone here. */
function Level({ f, said }: { f: Fact; said: boolean }) {
  return <><p>{said ? '' : `${f.state} `}{f.often}</p>
    <table className="hs-t"><thead><tr><th>At lines like this</th><th>Then</th><th>Times</th><th>Usual</th></tr></thead><tbody>{f.rows!.map((r) => <tr key={r.kind}><td>{r.name}</td><td>{r.then}</td>
      {r.n < FEW ? <td colSpan={2}>only {r.n}, too few</td> : <><td className="mono"><b className={r.verdict === 'more' ? 'hs-up' : r.verdict === 'less' ? 'hs-down' : ''}>{Math.round((100 * r.good) / r.n)}%</b> of {r.n}</td><td className="mono">{r.usualPct === undefined ? '–' : `${r.usualPct}%`}</td></>}</tr>)}</tbody></table></>;
}
export function HistoryPanel() {
  const p = useStore((s) => s.workspace.panels[s.active]), replay = useStore((s) => s.workspace.replay?.active), tz = useStore((s) => s.settings.timezone), [secs, setSecs] = useState(60), d = useLive<HistorySays>(replay ? null : historyUrl(p.symbol, p.tf), secs);
  useEffect(() => { setSecs(d?.more ? 4 : 60); }, [d]);
  if (replay) return <div className="list hs"><div className="note">What history says is hidden during replay, because it counts days you have not reached yet.</div></div>;
  return <div className="list hs">
    <div className="hs-top"><b>{p.symbol} {p.tf}</b>{d?.facts?.length ? <p>{historyHead(d)}</p> : null}</div>
    {!d ? <><div className="note">Counting past moments like this one. The first look at a market takes a few seconds, longer for one you have never opened.</div><Waiting rows={4} /></> : d.error ? <div className="err">{d.error}</div> : d.note ? <div className="note">{d.note}</div> : <>
      {d.facts.map((f) => <section key={f.id} className="hs-fact">
        <h3><span>{f.title}</span>{(f.tag || (!f.rows && TAG[f.verdict])) && <em className={f.favours ? `hs-${f.favours}` : ''}>{f.tag ? f.tag : f.favours ? `Leans ${f.favours}` : unsure(f) ? 'Could be luck' : TAG[f.verdict]}</em>}</h3>
        {f.rows ? <Level f={f} said={historyHead(d).endsWith(f.state ?? '-')} /> : <p>{f.brief && f.bar ? f.brief : f.text}</p>}{f.bar && <Bar b={f.bar} n={f.n} />}{f.compare && <p>{f.compare}</p>}
      </section>)}
      {d.more && <div className="note">The rest is still being counted…</div>}
      <details className="hs-how"><summary>How this is worked out</summary><div>
        A level is a zone, and a touch is not a signal. What counts is where the candle closes. <b>Rejected</b>: it goes into the zone and closes back out with a long wick. <b>False break</b>: it closes past the level, then closes back within three candles. <b>Closed through</b>: it closes past the zone. <b>Break and retest</b>: it breaks, leaves the zone, comes back and closes on the new side. Counted on {d.frame === 'daily' ? 'daily' : '1-hour'} candles{d.since ? ` since ${formatTime(d.since, tz).slice(0, 10)}` : ''}, with the lines as they stood then. It worked if price went {d.frame === 'daily' ? 'a whole' : 'half an'} average day that way before going as far back. “Usual” is the same move at made-up lines. Across 60 markets each of these worked about half the time, so a level gives you a place to act and a stop just behind it. Trend, timeframe and room to the next level decide the trade. Under {FEW} cases nothing is claimed. It is the past, not a forecast.
      </div></details></>}
  </div>;
}
