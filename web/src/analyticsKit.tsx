// The small shared pieces of the Analytics page: loading, drawing width, a section with its question and answer.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { get } from './api';

export type Loaded<T> = T & { error?: string };
/** Reads now, then every `secs` while the page can be seen. */
export function useLive<T>(url: string | null, secs: number): Loaded<T> | null {
  const [d, setD] = useState<{ url: string; v: Loaded<T> } | null>(null);
  useEffect(() => {
    if (!url) return; let on = true, asked = 0;
    const read = (first = false) => { if (!first && document.visibilityState === 'hidden') return; asked = Date.now(); get<Loaded<T>>(url).then((v) => { if (on) setD({ url, v }); }).catch((e) => { if (on) setD((was) => (was?.url === url && !was.v.error ? was : { url, v: { error: String((e as Error).message) } as Loaded<T> })); }); };
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - asked >= secs * 1000) read(); }; // figures that went old while the tab was away are read as soon as it is looked at
    read(true); const t = window.setInterval(() => read(), secs * 1000); document.addEventListener('visibilitychange', back);
    return () => { on = false; window.clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [url, secs]);
  return d && d.url === url ? d.v : null; // never another market's figures under this market's name
}
/** The width a drawing has, so its words are never stretched. */
export function useWidth(): [(el: HTMLDivElement | null) => void, number] {
  const [w, setW] = useState(0), ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => { ro.current?.disconnect(); if (!el) return; setW(el.clientWidth); ro.current = new ResizeObserver(() => setW(el.clientWidth)); ro.current.observe(el); }, []);
  return [ref, w];
}
export function Plot({ height, label, children }: { height: number; label: string; children: (w: number) => ReactNode }) {
  const [ref, w] = useWidth();
  return <div ref={ref} className="an-plot" style={{ minHeight: height }}>{w > 0 && <svg width={w} height={height} role="img" aria-label={label}>{children(w)}</svg>}</div>;
}
export function Section({ title, answer, className, foot, children }: { title: string; answer?: ReactNode; className: string; foot?: ReactNode; children?: ReactNode }) {
  return <section className={`an-sec ${className}`}><h2>{title}</h2>{answer && <p className="an-answer">{answer}</p>}{children}{foot && <details className="an-foot"><summary>How this is worked out</summary><div>{foot}</div></details>}</section>;
}
/** The extra detail, out of the way until it is asked for. Nothing in it is read before then. */
export function More({ what, children }: { what: string; children: ReactNode }) {
  const [on, setOn] = useState(false);
  return <><div className="an-more"><button aria-expanded={on} onClick={() => setOn(!on)}>{on ? 'Hide the detail' : 'Show more detail'}</button><span>{what}</span></div>{on && children}</>;
}
export const Waiting = ({ rows = 4 }: { rows?: number }) => <div className="an-wait" aria-hidden="true">{Array.from({ length: rows }, (_, i) => <i key={i} style={{ width: `${92 - i * 14}%` }} />)}</div>;
