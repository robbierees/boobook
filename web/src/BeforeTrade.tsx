// Before a trade: is the stop or the target usually reached first, what does it cost, and what does it do to the account.
// Used on the order ticket (short) and on the Analytics page (full). The sums are in shared/before.ts.
import { useEffect, useState } from 'react';
import { FEW } from '../../shared/analytics';
import type { BadDay, BeforeTrade, TripOdds, WhatIf } from '../../shared/before';
import { OWN_Z, type MarketRow } from '../../shared/profile';
import { formatTime } from '../../shared/sessions';
import { Plot, Section, Waiting, useLive } from './analyticsKit';
import { AXIS, Scale } from './plotkit';
import { useStore } from './store';

/** An average in multiples of the risk, said in money: made or lost for every $100 risked. */
export const per100 = (r: number) => { const n = Math.round(Math.abs(r) * 100); return n ? `${r > 0 ? 'made' : 'lost'} about $${n} for every $100 risked` : 'came out about even'; };
const cash = (n: number, c?: string) => `${n < 0 ? '-' : ''}${Math.abs(n).toLocaleString('en-AU', { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 })}${c ? ` ${c}` : ''}`;
const url = (p: { symbol: string; side: string; entry: number; stop: number; target: number; size?: number; hold?: string }) => `/api/analytics/before?symbol=${encodeURIComponent(p.symbol)}&side=${p.side}&entry=${p.entry}&stop=${p.stop}&target=${p.target}${p.size ? `&size=${p.size}` : ''}${p.hold ? `&hold=${p.hold}` : ''}`;

/** Target first, neither, stop first, as one bar. The tick is where chance alone would split the days that reached one or the other. */
function TripBar({ t }: { t: TripOdds }) {
  const n = t.n, w = (k: number) => `${(100 * k) / n}%`;
  return <><div className="tb" role="img" aria-label={`Target first on ${t.target!.k} days, stop first on ${t.stop!.k}, neither on ${t.neither!.k}`}><i className="t" style={{ width: w(t.target!.k) }} /><i className="n" style={{ width: w(t.neither!.k) }} /><i className="s" style={{ width: w(t.stop!.k) }} /></div>
    <div className="tb-key"><span><i className="t" />Target first <b className="mono">{t.target!.pct}%</b></span><span><i className="n" />Neither <b className="mono">{t.neither!.pct}%</b></span><span><i className="s" />Stop first <b className="mono">{t.stop!.pct}%</b></span></div></>;
}
/** Chance only splits stop and target by distance when nearly every trade is given time to reach one. Cut off early, the nearer one is reached more often, and comparing would mislead. */
const verdict = (t: TripOdds) => (!Math.round(Math.abs(t.avg!) * 100) ? '' : t.lo! > 0 ? 'That is more than luck usually explains.' : t.hi! < 0 ? 'That is a bigger loss than luck usually explains.' : 'That is close enough to even that it could be luck.');
function Trip({ t, digits }: { t: TripOdds; digits: number }) {
  if (t.tight !== undefined) return <div className="an-few">This stop is smaller than an ordinary hour’s movement ({t.tight.toFixed(digits)}), so normal noise can hit it, and hourly history cannot say which would come first.</div>;
  if (!t.target) return <div className="an-few">Only {t.n} past days to look at, and it needs {FEW}.</div>;
  return <><TripBar t={t} />
    <div>On {t.n} past days, a trade this shape hit the target first on <b>{t.target.k}</b>, the stop first on <b>{t.stop!.k}</b>, and neither by the end of the day on <b>{t.neither!.k}</b>. On average it <b>{per100(t.avg!)}</b>{t.cost !== undefined ? ', after the spread but before commission' : ', before the spread and commission'}. {verdict(t)}</div></>;
}

/** The short version on the order ticket. */
export function TicketCheck({ order, currency }: { order: { symbol: string; side: 'buy' | 'sell'; entry: number; stopLoss: number; takeProfit: number; volume: number }; currency?: string }) {
  const digits = useStore((s) => s.symbols.find((x) => x.name === order.symbol)?.digits) ?? 2, gap = Math.abs(order.entry - order.stopLoss), key = (v: number) => (gap > 0 ? Math.round(v / (gap * 0.1)) * gap * 0.1 : v); // a price that ticks does not ask again until it matters
  const [p, setP] = useState<string | null>(null), want = order.entry > 0 && order.stopLoss > 0 && order.takeProfit > 0 && (order.side === 'buy' ? order.stopLoss < order.entry && order.takeProfit > order.entry : order.stopLoss > order.entry && order.takeProfit < order.entry) ? url({ symbol: order.symbol, side: order.side, entry: order.entry, stop: order.stopLoss, target: order.takeProfit, size: order.volume > 0 ? order.volume : undefined }) : null;
  useEffect(() => { const t = window.setTimeout(() => setP(want), 500); return () => clearTimeout(t); }, [want === null, order.symbol, order.side, order.stopLoss, order.takeProfit, order.volume, key(order.entry)]);
  const d = useLive<BeforeTrade>(p, 120); if (!want) return null;
  if (!d) return <div className="tc"><b>Before you send</b><div>Looking at past days…</div></div>; if (d.error) return null;
  const t = d.trip, w = d.what;
  return <div className="tc"><b>Before you send</b>
    {w && <AccountLines w={w} c={currency} />}
    {t?.tight !== undefined && <div className="warnline">This stop is inside an ordinary hour’s movement ({t.tight.toFixed(digits)}), so normal noise can hit it.</div>}
    {d.spot && <div className={d.spot.verdict === 'less' ? 'warnline' : ''}><b>What history says.</b> {d.spot.text}</div>}
    {(t || d.note) && <details><summary>How trades like this have gone before</summary>
      {t ? <Trip t={t} digits={digits} /> : <div>{d.note}</div>}
      {t?.cost !== undefined && <div>The spread takes about <b>${Math.max(1, Math.round(t.cost * 100))}</b> of every $100 risked. To break even you need to win about <b>{t.need}%</b> of trades like this.</div>}
      {t?.target && <div>It describes any trade of this shape, not your reason for taking it. It is not a forecast.</div>}
    </details>}
  </div>;
}
function AccountLines({ w, c }: { w: WhatIf; c?: string }) {
  const p = (v: number | undefined, x: number) => (v === undefined ? <b className="mono">{cash(x, c)}</b> : <><b className="mono">{v.toFixed(2)}%</b> of your balance ({cash(x, c)})</>);
  return <>
    {w.risk !== undefined ? <div>If every stop is hit you lose {p(w.beforePct, w.before ?? 0)} now, and {p(w.afterPct, w.after ?? 0)} with this trade added.</div> : <div>What it risks in your money cannot be worked out: the exchange rate is not known.</div>}
    {w.trades > 0 && (w.same.length > 0 ? <div className="warnline">This is mostly more of what you already have: it moves with your {w.same.map((x) => x.symbol).join(', ')} trade{w.same.length > 1 ? 's' : ''}. Treat them as one bigger trade.</div>
      : w.offset.length > 0 ? <div>It partly works against your {w.offset.map((x) => x.symbol).join(', ')} trade{w.offset.length > 1 ? 's' : ''}.</div>  : w.unsure.length < w.trades && <div>It does not move closely with {w.unsure.length ? 'your other open trades' : 'anything you have open'}.</div>)}
    {w.unsure.length > 0 && <div className="warnline">Whether it moves with {w.unsure.join(', ')} is not known: they share too little history.</div>}
    {w.noStop.length > 0 && <div className="warnline">{w.noStop.join(', ')} {w.noStop.length > 1 ? 'have' : 'has'} no stop, so the total leaves {w.noStop.length > 1 ? 'them' : 'it'} out.</div>}
    {w.unknown.length > 0 && w.risk !== undefined && <div className="warnline">What {w.unknown.join(', ')} risks in your money is not known, so the total leaves {w.unknown.length > 1 ? 'them' : 'it'} out.</div>}
  </>;
}

/** The full version on the One market page: try any stop and target. */
export function TripPart({ symbol, atr, price, digits }: { symbol: string; atr: number; price: number; digits: number }) {
  const [side, setSide] = useState<'buy' | 'sell'>('buy'), [s, setS] = useState(0.5), [g, setG] = useState(1), [hold, setHold] = useState<'day' | 'week'>('day'), sign = side === 'buy' ? 1 : -1, stop = price - sign * s * atr, target = price + sign * g * atr;
  const d = useLive<BeforeTrade>(`${url({ symbol, side, entry: +price.toPrecision(8), stop: +stop.toPrecision(8), target: +target.toPrecision(8), hold })}`, 300), t = d?.trip;
  const pick = (label: string, v: number, set: (n: number) => void, list: number[]) => <div className="an-choice"><span>{label}</span><div className="seg">{list.map((x) => <button key={x} className={x === v ? 'on' : ''} aria-pressed={x === v} onClick={() => set(x)}>{x}</button>)}</div></div>;
  return <Section className="an-full" title="What usually comes first: the stop or the target?"
    answer={!d ? 'Looking at past days.' : d.error ? d.error : !t ? d.note : t.tight !== undefined ? `This stop is smaller than an ordinary hour’s movement (${t.tight.toFixed(digits)}), so normal noise can hit it.` : !t.target ? `Only ${t.n} past days to look at, and it needs ${FEW}.` : <>On {t.n} past days the target came first on <b>{t.target.k}</b>, the stop first on <b>{t.stop!.k}</b> and neither in time on <b>{t.neither!.k}</b>. On average this shape of trade <b>{per100(t.avg!)}</b>{t.cost !== undefined ? ', after the spread' : ', before the spread'}. {verdict(t)}</>}
    foot={<>{t?.target ? `${t.n} past days, each begun ${d?.shut ? 'after its first hour of trading, because the market is shut now,' : 'at this hour'} with the stop and target the same share of a normal day away. When one hour touched both, the stop is counted. For every $100 risked, the true average is likely between ${Math.round(t.lo! * 100)} and ${Math.round(t.hi! * 100)} dollars. ` : ''}It describes any trade of this shape, with no reason behind it. Your own reason has to do better than this. Your broker’s commission is not counted. With this many combinations to try, some will look good by luck alone.</>}>
    <div className="an-choices"><div className="an-choice"><span>Trade</span><div className="seg"><button className={side === 'buy' ? 'on' : ''} aria-pressed={side === 'buy'} onClick={() => setSide('buy')}>Buy</button><button className={side === 'sell' ? 'on' : ''} aria-pressed={side === 'sell'} onClick={() => setSide('sell')}>Sell</button></div></div>
      {pick('Stop, in normal days', s, setS, [0.25, 0.5, 0.75, 1])}{pick('Target, in normal days', g, setG, [0.5, 1, 1.5, 2, 3])}
      <div className="an-choice"><span>Hold for</span><div className="seg"><button className={hold === 'day' ? 'on' : ''} aria-pressed={hold === 'day'} onClick={() => setHold('day')}>Today</button><button className={hold === 'week' ? 'on' : ''} aria-pressed={hold === 'week'} onClick={() => setHold('week')}>Up to 5 days</button></div></div>
      <div className="mono an-prices">Stop {stop.toFixed(digits)} · Target {target.toFixed(digits)}</div></div>
    {!d ? <Waiting rows={2} /> : t?.target && <><TripBar t={t} /><div className="an-facts-row"><div><b className="mono">{t.need}%</b><span>must win to break even{t.cost !== undefined ? ' after the spread' : ''}, if every trade runs to its stop or target</span></div><div><b className="mono">{t.cost !== undefined ? `$${Math.max(1, Math.round(t.cost * 100))}` : '–'}</b><span>{t.cost !== undefined ? 'of every $100 risked goes to the spread' : 'the spread cannot be read while the market is shut'}</span></div></div></>}
  </Section>;
}

/** Which way it has been going at three lengths, and whether today is its own move. One row of the market book, in words. */
export const trendWord = (v: number) => (Math.abs(v) < 0.5 ? 'flat' : v > 0 ? 'up' : 'down');
const SPEED = ['1 month', '3 months', '12 months'];
export function StandingPart({ r }: { r?: MarketRow | null }) {
  if (r === null) return null; const o = r?.own;
  return <Section className="an-a w-4" title="Which way has it been going?"
    answer={!r ? undefined : <>{r.speeds ? <>1 month: <b>{trendWord(r.speeds[0])}</b>. 3 months: <b>{trendWord(r.speeds[1])}</b>. 12 months: <b>{trendWord(r.speeds[2])}</b>.</> : 'It needs more than a year of history to show this.'}{o && Math.abs(o.z) >= OWN_Z && <> Today’s {r.dayPct > 0 ? '+' : ''}{r.dayPct.toFixed(2)}% is <b>unusual even after allowing for {o.against}</b>, so something may be happening here.</>}</>}
    foot="Flat means the change is small for this market over that long. A longer bar is a bigger move for this market. It says where price has been, not where it goes next.">
    {!r ? <Waiting rows={3} /> : <div>{r.speeds?.map((v, i) => <div key={i} className="an-pair an-trend"><span>{SPEED[i]}</span><span className="an-meter mid wide" aria-hidden="true"><b className={v < 0 ? 'neg' : ''} style={v < 0 ? { right: '50%', width: `${(Math.abs(v) / 3) * 50}%` } : { left: '50%', width: `${(v / 3) * 50}%` }} /></span><b>{trendWord(v)}</b></div>)}</div>}
  </Section>;
}

/** The last year of days, replayed on the trades that are on now. */
export function BadDayPart({ d, c }: { d: BadDay | null; c?: string }) {
  const [at, setAt] = useState<number | null>(null), tz = useStore((s) => s.settings.timezone), H = 180; if (!d) return null;
  const top = Math.max(...d.line.map((x) => Math.abs(x.v)), 1e-9), pick = at === null ? null : d.line[at];
  return <Section className="an-full w-8" title="What would a bad day do to these trades?" answer={<>If the worst day of the last {d.days} came again, with no stops, today’s trades would lose {d.pct !== undefined && <><b>{Math.max(0, -d.pct).toFixed(1)}%</b> of your balance, </>}<b>{cash(Math.max(0, -d.worst[0].v), c)}</b>. One day in 20 was <b>{cash(Math.max(0, -d.bad), c)}</b> or worse.</>}
    foot={<>Every past day’s market moves, put on the trades you have open now at their size now. {d.slip > 0 && <>If every stop were filled half a normal day’s move worse than asked, that alone would add {cash(d.slip, c)}. </>}A worse day than any here is always possible, and markets that usually move apart can fall together. {d.missing.length > 0 && <>Not counted: {d.missing.join(', ')}.</>}</>}>
    <div className="an-key"><span className="an-read mono" style={{ marginLeft: 0 }}>{pick ? `${formatTime(pick.time, tz).slice(0, 10)}: ${cash(pick.v, c)}` : `Worst five: ${d.worst.map((x) => `${formatTime(x.time, tz).slice(0, 10)} ${cash(x.v)}`).join('  ·  ')}`}</span></div>
    <Plot height={H + 20} label={`${d.days} past days on today's trades, worst ${cash(d.worst[0].v, c)}`}>{(w) => { const right = w - AXIS, s = right / d.line.length, y = (v: number) => H / 2 - (v / top) * (H / 2 - 6), each = d.pct !== undefined && d.worst[0].v ? d.pct / d.worst[0].v : undefined, every = right > 900 ? 1 : right > 420 ? 2 : 4, month = (at: number) => formatTime(at, tz).slice(3, 10); return <g onPointerLeave={() => setAt(null)} onPointerMove={(e) => { const b = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); setAt(Math.max(0, Math.min(d.line.length - 1, Math.floor(((e.clientX - b.left) / right) * d.line.length)))); }}>
      <rect width={w} height={H} fill="transparent" /><Scale lo={-top * (each ?? 1)} hi={top * (each ?? 1)} y={(v) => y(v / (each ?? 1))} right={right} say={each === undefined ? undefined : (v) => `${v > 0 ? '+' : ''}${v}%`} />
      {d.line.map((x, i) => <rect key={i} className={x.v >= 0 ? 'd-up' : 'd-down'} x={i * s + 0.3} width={Math.max(0.8, s - 0.8)} y={Math.min(H / 2, y(x.v))} height={Math.max(0.5, Math.abs(y(x.v) - H / 2))} opacity={at === null || at === i ? 1 : 0.55} />)}
      <line className="pk-ref" x1={0} x2={right} y1={y(d.bad)} y2={y(d.bad)} /><text className="pk-over" x={4} y={y(d.bad) + 16}>1 day in 20 was worse than this</text>{d.line.map((x, i) => i > 0 && month(x.time) !== month(d.line[i - 1].time) && Number(month(x.time).slice(0, 2)) % every === 0 && i * s < right - 60 && <text key={`t${i}`} x={i * s} y={H + 16}>{formatTime(x.time, tz).slice(3, 10)}</text>)}</g>; }}</Plot>
  </Section>;
}
