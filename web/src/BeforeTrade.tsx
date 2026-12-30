// Before a trade: is the stop or the target usually reached first, what does it cost, and what does it do to the account.
// Used on the order ticket (short) and on the Analytics page (full). The sums are in shared/before.ts.
import { useEffect, useState } from 'react';
import { FEW } from '../../shared/analytics';
import type { BadDay, BeforeTrade, TripOdds, WhatIf } from '../../shared/before';
import { OWN_Z, type MarketRow } from '../../shared/profile';
import { formatTime } from '../../shared/sessions';
import { Plot, Section, Waiting, useLive } from './analyticsKit';
import { useStore } from './store';

const r2 = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}R`, cash = (n: number, c?: string) => `${n < 0 ? '-' : ''}${Math.abs(n).toLocaleString('en-AU', { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 })}${c ? ` ${c}` : ''}`;
const url = (p: { symbol: string; side: string; entry: number; stop: number; target: number; size?: number; hold?: string }) => `/api/analytics/before?symbol=${encodeURIComponent(p.symbol)}&side=${p.side}&entry=${p.entry}&stop=${p.stop}&target=${p.target}${p.size ? `&size=${p.size}` : ''}${p.hold ? `&hold=${p.hold}` : ''}`;

/** Target first, neither, stop first, as one bar. The tick is where chance alone would split the days that reached one or the other. */
function TripBar({ t }: { t: TripOdds }) {
  const n = t.n, w = (k: number) => `${(100 * k) / n}%`;
  return <><div className="tb" role="img" aria-label={`Target first on ${t.target!.k} days, stop first on ${t.stop!.k}, neither on ${t.neither!.k}`}><i className="t" style={{ width: w(t.target!.k) }} /><i className="n" style={{ width: w(t.neither!.k) }} /><i className="s" style={{ width: w(t.stop!.k) }} /></div>
    <div className="tb-key"><span><i className="t" />Target first <b className="mono">{t.target!.pct}%</b></span><span><i className="n" />Neither <b className="mono">{t.neither!.pct}%</b></span><span><i className="s" />Stop first <b className="mono">{t.stop!.pct}%</b></span></div></>;
}
/** Chance only splits stop and target by distance when nearly every trade is given time to reach one. Cut off early, the nearer one is reached more often, and comparing would mislead. */
const fair = (t: TripOdds) => t.neither!.k / t.n <= 0.1;
const verdict = (t: TripOdds) => (t.lo! > 0 ? 'better than nothing by more than luck usually explains' : t.hi! < 0 ? 'a loss by more than luck usually explains' : 'close enough to zero that luck explains it');
function Trip({ t, digits, side, shut }: { t: TripOdds; digits: number; side: string; shut?: boolean }) {
  if (t.tight !== undefined) return <div className="an-few">This stop is smaller than an ordinary hour’s movement ({t.tight.toFixed(digits)}), so normal noise can hit it, and hourly history cannot say which would come first.</div>;
  if (!t.target) return <div className="an-few">Only {t.n} past days to look at, and it needs {FEW}.</div>;
  return <><TripBar t={t} />
    <div>Of the days that reached one or the other, <b>{t.won!.pct ?? '–'}%</b> reached the target{t.won!.pct !== undefined && fair(t) && <>, where chance alone gives {t.chance}%</>}. {t.cost !== undefined ? <>After the spread, any {side} with this stop and target {shut ? 'after the first hour of trading' : 'at this hour'} averaged</> : 'Not counting the spread, it averaged'} <b className="mono">{r2(t.avg!)}</b>: {verdict(t)}.</div></>;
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
    {t ? <Trip t={t} digits={digits} side={order.side} shut={d.shut} /> : d.note && <div>{d.note}</div>}
    {t?.cost !== undefined && <div>The spread costs <b className="mono">{t.cost.toFixed(2)}R</b>. Run to the stop or target every time, you need to win <b>{t.need}%</b> to break even. Your broker’s commission is not counted.</div>}
    {w && <AccountLines w={w} c={currency} />}
    {t?.target && <div>From {t.n} past days, until the end of the day. It describes any trade of this shape, not your reason for taking it.</div>}
  </div>;
}
function AccountLines({ w, c }: { w: WhatIf; c?: string }) {
  const p = (v?: number) => (v === undefined ? '' : ` (${v.toFixed(1)}%)`);
  return <>
    {w.risk !== undefined ? <div>Everything at its stop: <b className="mono">{cash(w.before ?? 0, c)}</b>{p(w.beforePct)} now, <b className="mono">{cash(w.after ?? 0, c)}</b>{p(w.afterPct)} with this one.</div> : <div>What it risks in your money cannot be worked out: the exchange rate is not known.</div>}
    {w.trades > 0 && (w.same.length > 0 ? <div className="warnline">This is mostly more of what you already have: it moves with your {w.same.map((x) => x.symbol).join(', ')} trade{w.same.length > 1 ? 's' : ''}.{w.betsBefore !== undefined && w.betsAfter !== undefined && (w.betsBefore === w.betsAfter ? ` You still have ${w.betsAfter === 1 ? 'one separate bet' : `${w.betsAfter} separate bets`}, only bigger.` : ` Separate bets go from ${w.betsBefore} to ${w.betsAfter}.`)}</div>
      : w.offset.length > 0 ? <div>It partly works against your {w.offset.map((x) => x.symbol).join(', ')} trade{w.offset.length > 1 ? 's' : ''}.</div>  : w.unsure.length < w.trades && <div>It does not move closely with {w.unsure.length ? 'your other open trades' : 'anything you have open'}.{!w.unsure.length && w.betsAfter !== undefined && ` Separate bets: ${w.betsAfter}.`}</div>)}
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
  return <Section className="an-full" title="Would the stop or the target come first?"
    answer={!d ? 'Looking at past days.' : d.error ? d.error : !t ? d.note : t.tight !== undefined ? `This stop is smaller than an ordinary hour’s movement (${t.tight.toFixed(digits)}), so normal noise can hit it.` : !t.target ? `Only ${t.n} past days to look at, and it needs ${FEW}.` : <>From {d.shut ? 'the first hour of trading' : 'this hour'} the target came first on <b>{t.target.pct}%</b> of days and the stop on <b>{t.stop!.pct}%</b>. {t.cost !== undefined ? 'After the spread' : 'Not counting the spread,'} that averaged <b>{r2(t.avg!)}</b> a trade: {verdict(t)}.</>}
    foot={<>{t?.target ? `${t.n} past days, each begun ${d?.shut ? 'after its first hour of trading, because the market is shut now,' : 'at this hour'} with the stop and target the same share of an average day away. When one hour touched both, the stop is counted. The likely range of the average is ${r2(t.lo!)} to ${r2(t.hi!)}. ` : ''}It describes any trade of this shape, with no reason behind it. Your own reason has to do better than this. Your broker’s commission is not counted. With this many combinations to try, some will look good by luck alone.</>}>
    <div className="an-choices"><div className="an-choice"><span>Trade</span><div className="seg"><button className={side === 'buy' ? 'on' : ''} aria-pressed={side === 'buy'} onClick={() => setSide('buy')}>Buy</button><button className={side === 'sell' ? 'on' : ''} aria-pressed={side === 'sell'} onClick={() => setSide('sell')}>Sell</button></div></div>
      {pick('Stop, in average days', s, setS, [0.25, 0.5, 0.75, 1])}{pick('Target, in average days', g, setG, [0.5, 1, 1.5, 2, 3])}
      <div className="an-choice"><span>Hold for</span><div className="seg"><button className={hold === 'day' ? 'on' : ''} aria-pressed={hold === 'day'} onClick={() => setHold('day')}>Today</button><button className={hold === 'week' ? 'on' : ''} aria-pressed={hold === 'week'} onClick={() => setHold('week')}>Up to 5 days</button></div></div>
      <div className="mono an-prices">Stop {stop.toFixed(digits)} · Target {target.toFixed(digits)}</div></div>
    {!d ? <Waiting rows={2} /> : t?.target && <><TripBar t={t} /><div className="an-facts-row"><div><b className="mono">{t.won!.pct ?? '–'}%</b><span>{fair(t) ? `of decided days reached the target. Chance alone gives ${t.chance}%` : 'of decided days reached the target. On the rest, time ran out first'}</span></div><div><b className="mono">{t.need}%</b><span>must win to break even{t.cost !== undefined ? ' after the spread' : ''}, if every trade runs to its stop or target</span></div><div><b className="mono">{t.cost !== undefined ? `${t.cost.toFixed(2)}R` : '–'}</b><span>{t.cost !== undefined ? 'of the risk goes to the spread' : 'the spread cannot be read while the market is shut'}</span></div></div></>}
  </Section>;
}

/** How strong at three speeds, is it moving on its own, and what it costs. One row of the market book, spelled out. */
const SPEED = ['1 month', '3 months', '12 months'];
export function StandingPart({ symbol }: { symbol: string }) {
  const d = useLive<{ row: MarketRow | null }>(`/api/analytics/row?symbol=${encodeURIComponent(symbol)}`, 120), r = d?.row; if (d && !r) return null;
  const word = (v: number) => (Math.abs(v) < 0.5 ? 'going nowhere' : `${Math.abs(v) >= 1.5 ? 'strongly ' : ''}${v > 0 ? 'up' : 'down'}`), o = r?.own;
  return <Section className="an-full" title="Is it trending, and is the move its own?"
    answer={!r ? undefined : <>{r.speeds ? <>Over 1 month it is <b>{word(r.speeds[0])}</b>, over 3 months <b>{word(r.speeds[1])}</b> and over 12 months <b>{word(r.speeds[2])}</b>. </> : 'It needs more than a year of history for the trend at three speeds. '}{o ? <>Today’s {r.dayPct > 0 ? '+' : ''}{r.dayPct.toFixed(2)}% is {Math.abs(o.z) >= OWN_Z ? <b>unusual even after allowing for {o.against}</b> : `about what ${o.against} explains`}.</> : ''}</>}
    foot="Each change is counted in this market’s own typical size for that long, measured before it began, so 1 is an ordinary move and 2 is a big one. Its own move is today’s change less what its index or group usually explains. It says something is happening here, not which way it goes next. A share’s day ends when its exchange shuts, while its index trades on through the night, so part of an overnight gap can look like the share’s own move.">
    {!r ? <Waiting rows={3} /> : <div className="an-stand">
      <div>{r.speeds?.map((v, i) => <div key={i} className="an-pair"><span>{SPEED[i]}</span><span className="an-meter mid wide" aria-hidden="true"><b className={v < 0 ? 'neg' : ''} style={v < 0 ? { right: '50%', width: `${(Math.abs(v) / 3) * 50}%` } : { left: '50%', width: `${(v / 3) * 50}%` }} /></span><b className="mono">{v > 0 ? '+' : ''}{v.toFixed(1)}</b></div>)}{r.held !== undefined && <div>{r.held} {r.held === 1 ? 'day' : 'days'} in a row on this side of its 50-day average.</div>}</div>
      <dl className="an-facts">{o && <><div><dt>Its own move today</dt><dd>{o.pct > 0 ? '+' : ''}{o.pct.toFixed(2)}%<small>{Math.abs(o.z).toFixed(1)} times its usual own move</small></dd></div><div><dt>For each 1% of {o.against}</dt><dd>{o.beta.toFixed(2)}%<small>which explains {o.fit}% of its days</small></dd></div></>}
        <div><dt>Usual spread</dt><dd>{r.cost !== undefined ? `${r.cost}%` : '–'}<small>{r.cost !== undefined ? `of an average day, from ${r.costN} ${r.costN === 1 ? 'reading' : 'readings'}` : 'not read yet: it is noted once an hour while the market trades'}</small></dd></div></dl></div>}
  </Section>;
}

/** The last year of days, replayed on the trades that are on now. */
export function BadDayPart({ d, c }: { d: BadDay | null; c?: string }) {
  const [at, setAt] = useState<number | null>(null), tz = useStore((s) => s.settings.timezone), H = 180; if (!d) return null;
  const top = Math.max(...d.line.map((x) => Math.abs(x.v)), 1e-9), pick = at === null ? null : d.line[at];
  return <Section className="an-full" title="What would a bad day do to these trades?" answer={<>If the worst day of the last {d.days} came again, with no stops, today’s trades would lose <b>{cash(Math.max(0, -d.worst[0].v), c)}</b>{d.pct !== undefined && ` (${Math.max(0, -d.pct).toFixed(1)}% of the balance)`}. One day in 20 was <b>{cash(Math.max(0, -d.bad), c)}</b> or worse.</>}
    foot={<>Every past day’s market moves, put on the trades you have open now at their size now. {d.slip > 0 && <>If every stop were filled half an average day worse than asked, that alone would add {cash(d.slip, c)}. </>}A worse day than any here is always possible, and markets that usually move apart can fall together. {d.missing.length > 0 && <>Not counted: {d.missing.join(', ')}.</>}</>}>
    <div className="an-key"><span className="an-read mono" style={{ marginLeft: 0 }}>{pick ? `${formatTime(pick.time, tz).slice(0, 10)}: ${cash(pick.v, c)}` : `Worst five: ${d.worst.map((x) => `${formatTime(x.time, tz).slice(0, 10)} ${cash(x.v)}`).join('  ·  ')}`}</span></div>
    <Plot height={H} label={`${d.days} past days on today's trades, worst ${cash(d.worst[0].v, c)}`}>{(w) => { const s = w / d.line.length, y = (v: number) => H / 2 - (v / top) * (H / 2 - 6); return <g onPointerLeave={() => setAt(null)} onPointerMove={(e) => { const b = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); setAt(Math.max(0, Math.min(d.line.length - 1, Math.floor(((e.clientX - b.left) / b.width) * d.line.length)))); }}>
      <rect width={w} height={H} fill="transparent" /><line className="an-axis" x1={0} x2={w} y1={H / 2} y2={H / 2} /><line className="an-ref" x1={0} x2={w} y1={y(d.bad)} y2={y(d.bad)} />
      {d.line.map((x, i) => <rect key={i} className={x.v >= 0 ? 'd-up' : 'd-down'} x={i * s + 0.3} width={Math.max(0.8, s - 0.8)} y={Math.min(H / 2, y(x.v))} height={Math.max(0.5, Math.abs(y(x.v) - H / 2))} opacity={at === null || at === i ? 1 : 0.55} />)}</g>; }}</Plot>
  </Section>;
}
