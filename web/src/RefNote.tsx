import { useState } from 'react';
import type { JudgementCard } from '../../shared/judgement';
import { MATCH_WORDS, type Reference } from '../../shared/references';

/** Where a rule or model comes from, how ours did on the published example, and the example on a chart. */
export function RefNote({ r, picture }: { r: Reference; picture?: string }) {
  const [shown, setShown] = useState(true);
  return <div className="ref-note">
    <p><b>{MATCH_WORDS[r.match]}.</b> {r.checked}</p>
    {r.charts && <p><b>Use it on:</b> {r.charts.map((t) => (t === 'D' ? 'daily' : t)).join(', ')}. {r.charts.length > 1 ? 'Those are the charts' : 'That is the chart'} it was checked on or its page uses.</p>}
    {r.differs && <p>{r.differs}</p>}
    <p>Source: <a href={r.url} target="_blank" rel="noopener noreferrer">{r.source}</a></p>
    {picture && shown && <a href={`/api/refpic?id=${picture}`} target="_blank" rel="noopener noreferrer"><img src={`/api/refpic?id=${picture}`} alt="The example on a chart, with our entry and stop marked" onError={() => setShown(false)} /></a>}
  </div>;
}

/** When the people who teach a strategy take its signal, and when they leave it. */
export function CardNote({ card, small }: { card: JudgementCard; small?: boolean }) {
  const from = (n: number) => (card.sources.length > 1 ? <a href={card.sources[n].url} target="_blank" rel="noopener noreferrer" title={card.sources[n].name}> [{n + 1}]</a> : null);
  return <div className="ref-note card-note">
    <b className="card-take">Take it when</b><ul>{card.take.map(([t, n]) => <li key={t}>{t}{from(n)}</li>)}</ul>
    <b className="card-leave">Leave it when</b><ul>{card.leave.map(([t, n]) => <li key={t}>{t}{from(n)}</li>)}</ul>
    {card.tested && <p><b>A published test found:</b> {card.tested[0]}{from(card.tested[1])}</p>}
    {!small && card.ours && <p><b>Our note:</b> {card.ours}</p>}
    <p>From: {card.sources.map((s, i) => <span key={s.url}>{i > 0 && ', '}{card.sources.length > 1 && `[${i + 1}] `}<a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a></span>)}</p>
  </div>;
}
