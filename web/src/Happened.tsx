// "What happened after": pick something that happened on a market, see every past time it did, and where price went next.
// The counting is in shared/happened.ts and runs on the server.
import { useMemo, useState } from 'react';
import { FEW, KINDS, STEPS, headOf, stepName, type Ask, type Happened, type HappenedPage, type Kind } from '../../shared/happened';
import { RELEASES } from '../../shared/releases';
import { formatTime } from '../../shared/sessions';
import { Waiting, useLive, useWidth } from './analyticsKit';
import { useStore } from './store';

export const happenedUrl = (symbol: string, a?: Ask) => `/api/happened?symbol=${encodeURIComponent(symbol)}${a ? `&kind=${a.kind}&dir=${a.dir}&size=${a.size}${a.what ? `&what=${encodeURIComponent(a.what)}` : ''}` : ''}`;
const pc = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`, day = (t: number, tz: string) => formatTime(t, tz).slice(0, 10);
const SIZE: Record<string, string> = { 0.1: 'A tenth', 0.25: 'A quarter', 0.5: 'Half', 0.75: 'Three quarters', 1: 'One', 1.5: 'One and a half', 2: 'Two', 3: 'Three' };
const sizeName = (k: Kind, n: number) => (k === 'run' ? `${n} days in a row` : `${SIZE[n] ?? n} average day${n > 1 ? 's' : ''} or more`);
/** A short name for a question, for the buttons. */
export function askShort(a: Ask): string {
  const d = a.dir === 'any' ? '' : ` ${a.dir}`;
  if (a.kind === 'news') return RELEASES.find((r) => r.id === a.what)?.name ?? 'News';
  return a.kind === 'gap' ? `Gap${d}` : a.kind === 'hour' ? `First hour${d}` : a.kind === 'day' ? `Big day${d}` : a.kind === 'run' ? `${a.size}${d} days in a row` : `${a.what}${d}`;
}

/** The middle case, the middle half of all cases, and each past case faintly behind. Touch or point to pick a moment. */
function Fan({ r, k, pick }: { r: Happened; k: number; pick: (k: number) => void }) {
  const [ref, w] = useWidth(), H = 210, L = 52, R = 12, T = 10, B = 26, x = (i: number) => L + ((w - L - R) * i) / STEPS.length;
  const span = useMemo(() => { const v = r.steps.flatMap((s) => (s ? [s.q1, s.q3] : [])), m = Math.max(0.05, ...v.map(Math.abs)) * 1.55; return m; }, [r]);
  const y = (v: number) => T + ((H - T - B) * (span - v)) / (2 * span), last = r.steps.reduce((n, s, i) => (s ? i : n), -1), S = r.steps.slice(0, last + 1);
  const line = (f: (s: NonNullable<(typeof S)[number]>) => number) => `M${x(0)} ${y(0)}` + S.map((s, i) => (s ? `L${x(i + 1)} ${y(f(s))}` : '')).join('');
  const ticks = [-0.66, 0, 0.66].map((q) => q * span), at = (e: { clientX: number; currentTarget: Element }) => { const b = e.currentTarget.getBoundingClientRect(), i = Math.round(((e.clientX - b.left - L) / (w - L - R)) * STEPS.length) - 1; const n = Math.max(0, Math.min(last, i)); if (r.steps[n]) pick(n); };
  const every = w < 420 ? [0, 2, 4, 6, 8, 11] : STEPS.map((_, i) => i);
  return <div ref={ref} className="ha-fan" style={{ minHeight: H }}>{w > 0 && last >= 0 && <svg width={w} height={H} role="img" aria-label={`Where price went after, from ${stepName(0)} to ${stepName(last)}`} onPointerDown={at} onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) at(e); }}>
    <clipPath id="ha-clip"><rect x={L} y={T} width={w - L - R} height={H - T - B} /></clipPath>
    {ticks.map((t) => <g key={t}><line x1={L} x2={w - R} y1={y(t)} y2={y(t)} className={t ? 'grid' : 'zero'} /><text x={L - 6} y={y(t) + 4} textAnchor="end">{t ? `${t > 0 ? '+' : '−'}${Math.abs(t).toFixed(span < 1 ? 2 : 1)}%` : '0'}</text></g>)}
    <g clipPath="url(#ha-clip)">
      {r.paths.slice(0, 60).map((p) => <path key={p.t} className="one" d={`M${x(0)} ${y(0)}` + p.r.map((v, i) => (v === null ? '' : `L${x(i + 1)} ${y(v)}`)).join('')} />)}
      <path className="band" d={line((s) => s.q3) + [...S].map((s, i) => [s, i] as const).reverse().map(([s, i]) => (s ? `L${x(i + 1)} ${y(s.q1)}` : '')).join('') + 'Z'} />
      <path className="usual" d={line((s) => s.usual.mid)} /><path className="mid" d={line((s) => s.mid)} />
    </g>
    <line x1={x(k + 1)} x2={x(k + 1)} y1={T} y2={H - B} className="pick" />{r.steps[k] && <circle cx={x(k + 1)} cy={y(r.steps[k]!.mid)} r={5} className="dot" />}
    {every.filter((i) => i <= last).map((i) => <text key={i} x={x(i + 1)} y={H - 8} textAnchor={i === 11 ? 'end' : 'middle'} className={i === k ? 'on' : ''}>{i < 2 ? STEPS[i] : i === 2 ? '1 day' : STEPS[i]}</text>)}
  </svg>}
    <div className="hs-key"><span><i className="l" />Middle case</span><span><i className="h" />Middle half</span><span><i className="d" />Any ordinary day</span></div></div>;
}

function Result({ r, tz }: { r: Happened; tz: string }) {
  const [want, setWant] = useState(2), [all, setAll] = useState(false), k = r.steps[want] ? want : r.steps.findIndex(Boolean), s = r.steps[k];
  if (!s) return <div className="note">It has not happened here in the history we have. Try a smaller size.</div>;
  const up = Math.round((100 * s.up) / s.n), list = r.paths.filter((p) => p.r[k] !== null);
  return <>
    <p className="ha-head">{headOf(r, k)}</p>
    <Fan r={r} k={k} pick={setWant} />
    <div className="ha-step"><button aria-label="Earlier" disabled={!r.steps.slice(0, k).some(Boolean)} onClick={() => setWant(k - 1)}>‹</button><b>{k < 2 ? `After ${stepName(k)}` : k === 2 ? 'By the next close' : `After ${STEPS[k]} closes`}</b><button aria-label="Later" disabled={!r.steps.slice(k + 1).some(Boolean)} onClick={() => setWant(k + 1)}>›</button></div>
    <div className="hs-bar" role="img" aria-label={`Higher ${s.up} of ${s.n}. Usual ${s.usual.pct} per cent`}><i className="g" style={{ width: `${up}%` }} /><i className="b" style={{ width: `${100 - up}%` }} /><u style={{ left: `${s.usual.pct}%` }} /></div>
    <div className="hs-key"><span><i className="g" />Higher <b className="mono">{s.up}</b></span><span><i className="b" />Not higher <b className="mono">{s.n - s.up}</b></span><span><u />Usual <b className="mono">{s.usual.pct}% higher</b></span></div>
    <dl className="ha-dl">
      <div><dt>Middle case</dt><dd className="mono">{pc(s.mid)}</dd><dd>half finished between {pc(s.q1)} and {pc(s.q3)}</dd></div>
      <div><dt>If you bought</dt><dd className="mono hs-down">{pc(s.lo)}</dd><dd>against you first, usually. Worst {pc(s.bottom)}</dd></div>
      <div><dt>If you sold</dt><dd className="mono hs-down">{pc(s.hi)}</dd><dd>against you first, usually. Worst {pc(s.top)}</dd></div>
      <div><dt>Last 3 years</dt><dd className="mono">{s.recent.n ? `${s.recent.up} of ${s.recent.n}` : 'none'}</dd><dd>{!s.recent.n ? 'no cases' : s.recent.n < FEW ? 'higher, too few to compare' : `higher (${Math.round((100 * s.recent.up) / s.recent.n)}%), against ${up}% over all years`}</dd></div>
    </dl>
    <table className="ha-t"><thead><tr><th>Date</th>{r.ask.kind !== 'news' && <th>It moved</th>}<th>Then</th><th>Low</th><th>High</th></tr></thead><tbody>{(all ? list : list.slice(0, 8)).map((p) => <tr key={p.t}><td className="mono">{day(p.t, tz)}</td>{r.ask.kind !== 'news' && <td className="mono">{p.move === undefined ? '–' : pc(p.move)}</td>}<td className={`mono ${p.r[k]! > 0 ? 'hs-up' : p.r[k]! < 0 ? 'hs-down' : ''}`}>{pc(p.r[k]!)}</td><td className="mono">{p.lo[k] === null ? '–' : pc(p.lo[k]!)}</td><td className="mono">{p.hi[k] === null ? '–' : pc(p.hi[k]!)}</td></tr>)}</tbody></table>
    {list.length > 8 && <button className="ha-all" onClick={() => setAll(!all)}>{all ? 'Show the newest 8' : `Show all ${list.length} dates`}</button>}
  </>;
}

export function HappenedPanel({ symbol }: { symbol?: string }) {
  const active = useStore((s) => s.workspace.panels[s.active].symbol), sym = symbol ?? active, replay = useStore((s) => s.workspace.replay?.active), tz = useStore((s) => s.settings.timezone);
  const [mine, setMine] = useState<{ sym: string; ask: Ask } | null>(null), ask = mine?.sym === sym ? mine.ask : undefined, [wait, setWait] = useState(false), d = useLive<HappenedPage>(replay ? null : happenedUrl(sym, ask), wait ? 15 : 300);
  if (d && !!d.wait !== wait) setWait(!!d.wait);
  if (replay) return <div className="list hs"><div className="note">Hidden during replay, because it counts days you have not reached yet.</div></div>;
  const q = ask ?? d?.result?.ask, set = (a: Partial<Ask>) => { if (!q) return; const kind = a.kind ?? q.kind, sizes = KINDS.find((x) => x.id === kind)!.sizes; setMine({ sym, ask: { kind, dir: a.dir ?? q.dir, size: a.size ?? (sizes.includes(q.size) ? q.size : sizes[Math.floor(sizes.length / 2)] ?? 0), ...(kind === 'other' ? { what: a.what ?? (d?.leads?.includes(q.what ?? '') ? q.what : d?.leads?.[0]) } : kind === 'news' ? { what: a.what ?? (RELEASES.some((x) => x.id === q.what) ? q.what : RELEASES[0].id) } : {}) } }); };
  const sizes = q ? KINDS.find((x) => x.id === q.kind)!.sizes : [], now = d?.now ?? [];
  return <div className="list hs ha">
    {q && d?.kinds && <div className="ha-ask">
      {now.length > 0 && <div className="ha-now"><span>Just happened</span>{now.slice(0, 5).map((a) => <button key={JSON.stringify(a)} className={JSON.stringify(a) === JSON.stringify(q) ? 'on' : ''} onClick={() => setMine({ sym, ask: a })}>{askShort(a)}</button>)}</div>}
      <label>What happened<select value={q.kind} onChange={(e) => set({ kind: e.target.value as Kind })}>{KINDS.filter((x) => d.kinds!.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      {q.kind === 'other' && <label>Which market<select value={q.what} onChange={(e) => set({ what: e.target.value })}>{d.leads!.map((s) => <option key={s}>{s}</option>)}</select></label>}
      {q.kind === 'news' && <label>Which news<select value={q.what} onChange={(e) => set({ what: e.target.value })}>{RELEASES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
      <label>{q.kind === 'news' ? `${sym} an hour later` : 'Direction'}<select value={q.dir} onChange={(e) => set({ dir: e.target.value as Ask['dir'] })}><option value="up">Up</option><option value="down">Down</option><option value="any">Either way</option></select></label>
      {sizes.length > 1 && <label className="wide">{q.kind === 'run' ? 'How many' : 'How big'}<select value={q.size} onChange={(e) => set({ size: +e.target.value })}>{sizes.map((n) => <option key={n} value={n}>{sizeName(q.kind, n)}</option>)}</select></label>}
    </div>}
    {!d ? <><div className="note">Counting every past time this happened…</div><Waiting rows={4} /></> : d.error ? <div className="err">{d.error}</div> : d.note ? <div className="note">{d.note}{d.status?.now ? ` Collecting ${d.status.now} now, ${d.status.done} of ${d.status.markets} markets done.` : ''}</div> : d.result && <>
      <div className="hs-top"><b>{d.words}</b></div>
      <Result key={JSON.stringify(d.result.ask) + sym} r={d.result} tz={tz} />
      <details className="hs-how"><summary>{d.status ? `Your broker's prices since ${day(d.result.from, tz)}` : 'Practice prices, made up'}{d.audit?.bad.length ? `, ${d.audit.bad.length} faulty days left out` : ''}</summary><div>
        An average day here is {d.result.dayPct.toFixed(2)}%, measured from the {20} days before each case, so a big day in a quiet year and one in a wild year are judged fairly. Results are measured from the moment it had happened, never before. “Usual” is the same measure from every ordinary day, so a market that mostly rises is not mistaken for a signal. {d.audit ? `All ${d.audit.days.toLocaleString('en-AU')} days were checked: the 15-minute candles must add up to the broker's own daily candle, with none missing. ` : ''}Spread and overnight charges are not taken off. The past does not decide the next one.
      </div></details></>}
  </div>;
}
