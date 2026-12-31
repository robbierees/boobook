import { useState } from 'react';
import { MATCH_WORDS, type Reference } from '../../shared/references';

/** Where a rule or model comes from, how ours did on the published example, and the example on a chart. */
export function RefNote({ r, picture }: { r: Reference; picture?: string }) {
  const [shown, setShown] = useState(true);
  return <div className="ref-note">
    <p><b>{MATCH_WORDS[r.match]}.</b> {r.checked}</p>
    {r.differs && <p>{r.differs}</p>}
    <p>Source: <a href={r.url} target="_blank" rel="noopener noreferrer">{r.source}</a></p>
    {picture && shown && <a href={`/api/refpic?id=${picture}`} target="_blank" rel="noopener noreferrer"><img src={`/api/refpic?id=${picture}`} alt="The example on a chart, with our entry and stop marked" onError={() => setShown(false)} /></a>}
  </div>;
}
