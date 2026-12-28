// Shows the AI's replies as normal chat text: bold, bullet points, headings and tables, with no raw symbols.
// Builds plain React elements only (never raw HTML), so nothing the AI writes can run as code.
import type { ReactNode } from 'react';

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`|\*(?!\s)([^*]+?)\*/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1] ?? m[2]) out.push(<b key={k}>{m[1] ?? m[2]}</b>);
    else if (m[3]) out.push(<span key={k} className="mono">{m[3]}</span>);
    else out.push(<i key={k}>{m[4]}</i>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const plain = (s: string) => s.replace(/\*\*|__|`/g, '');

export function Md({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) { // a table: shown as stacked cards, which reads better in a narrow panel
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(cells(lines[i])); i++; }
      const [head, ...body] = rows;
      for (const r of body.length ? body : [head]) {
        out.push(<div key={k++} className="md-card">
          <div className="md-card-title">{inline(r[0] || '', `t${k}`)}</div>
          {r.slice(1).map((c, j) => c ? <div key={j}>{body.length && head[j + 1] ? <b>{plain(head[j + 1])}: </b> : null}{inline(c, `c${k}-${j}`)}</div> : null)}
        </div>);
      }
      continue;
    }
    const h = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (h) { out.push(<div key={k++} className="md-h">{inline(h[1], `h${k}`)}</div>); i++; continue; }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const items: { n: string; t: string }[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) { const m = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(lines[i])!; items.push({ n: /\d/.test(m[1]) ? m[1].replace(')', '.') : '•', t: m[2] }); i++; }
      out.push(<div key={k++} className="md-list">{items.map((it, j) => <div key={j} className="md-li"><span className="md-bullet">{it.n}</span><span>{inline(it.t, `l${k}-${j}`)}</span></div>)}</div>);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*\|.*\|\s*$/.test(lines[i]) && !/^\s*#{1,6}\s/.test(lines[i]) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) { para.push(lines[i].trim()); i++; }
    out.push(<p key={k++} className="md-p">{inline(para.join(' '), `p${k}`)}</p>);
  }
  return <>{out}</>;
}
