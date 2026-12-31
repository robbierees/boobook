import { useState } from 'react';

/** What the AI said at the end of a look: the first few lines, and all of it at a press. Never cut off for good. */
export function LookText({ text }: { text: string }) {
  const [all, setAll] = useState(false), long = text.length > 420 || text.split('\n').length > 7;
  return <>
    <div className={`look-text${long && !all ? ' short' : ''}`}>{text}</div>
    {long && <button onClick={() => setAll(!all)}>{all ? 'Show less' : 'Read all of it'}</button>}
  </>;
}
