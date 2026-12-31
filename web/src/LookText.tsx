import { useState } from 'react';

/** What the AI said at the end of a look: the first few lines, and all of it at a press. Never cut off for good. */
export function LookText({ text }: { text: string }) {
  const [all, setAll] = useState(false), long = text.length > 420 || text.split('\n').length > 7;
  const [first, ...rest] = text.split(/\n\s*\n/), said = !all && long && rest.length && first.length < 140 && /^(I'?ve|I have|I'm|Let me|Now I)\b/i.test(first) ? rest.join('\n\n') : text; // "I've finished the checks…" is not the answer
  return <>
    <div className={`look-text${long && !all ? ' short' : ''}`}>{said}</div>
    {long && <button onClick={() => setAll(!all)}>{all ? 'Show less' : 'Read all of it'}</button>}
  </>;
}
