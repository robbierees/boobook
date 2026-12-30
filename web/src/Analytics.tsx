// The Analytics page: five questions about the market in front of you and the trades you have on, each answered in a sentence,
// drawn, and shown with how many past days it rests on. All the sums are in shared/analytics.ts.
import { useEffect, useRef, useState } from 'react';
import { FEW, WEEKS, bucketName, type AccountAnalytics, type LevelOdds, type MarketAnalytics, type Odds, type OpenRisk, type RangeLeft, type TradeDot, type TradeSet, type Unusual } from '../../shared/analytics';
import { formatTime } from '../../shared/sessions';
import type { Candle } from '../../shared/types';
import { Plot, Section, Waiting, useLive, type Loaded } from './analyticsKit';
import { MarketsPart, ProfileParts } from './AnalyticsMore';
import { BadDayPart, StandingPart, TripPart } from './BeforeTrade';
import { setSymbol, useStore } from './store';

const times = (n: number) => `${n.toFixed(1)}×`;
const cash = (n: number, c?: string) => `${n < 0 ? '-' : ''}${Math.abs(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${c ? ` ${c}` : ''}`;
const signedR = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}R`;
const roughly = (o: Odds) => (o.pct === undefined ? `too few to say (${o.n} of ${FEW} days)` : `${o.pct}%`);
const basis = (o: Odds) => (o.pct === undefined ? `Only ${o.n} days like this, and it needs ${FEW}.` : `${o.k} of ${o.n} days. The true figure is likely between ${o.lo}% and ${o.hi}%.${o.trust === 'early' ? ' Early: a rough guide only.' : ''}`);

// ---------------- 1. is today unusual? ----------------
function UnusualPart({ u, tz, digits }: { u: Unusual; tz: string; digits: number }) {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(...u.slots.flatMap((s) => [s.usual, s.now ?? 0]), 1e-9), H = 210, B = 22, pick = at === null ? null : u.slots[at];
  const word = !u.last ? null : u.last.range >= 1.5 || (u.last.rank >= 90 && u.last.range >= 1.1) ? 'busier than usual' : u.last.range <= 0.67 || (u.last.rank <= 10 && u.last.range <= 0.9) ? 'quieter than usual' : 'about normal';
  return (
    <Section className="an-a" title="Is today unusual?"
      answer={u.last ? <>The last hour moved <b>{times(u.last.range)}</b> what it usually does at this time: {word}. Busier than {u.last.rank}% of past days.{u.day && <> The day so far is <b>{times(u.day.range)}</b> its usual size.</>}</> : 'The first full hour of the day is not finished yet.'}
      foot={<>{u.sessions} past days, same clock time in {u.tz.split('/')[1].replace('_', ' ')}. Times shown are yours. Activity is price updates from your broker, not shares or contracts traded.</>}>
      <div className="an-key"><span><i className="k-now" />Today</span><span><i className="k-usual" />Usual</span><span className="an-read mono">{pick ? `${formatTime(pick.time, tz, false)}  usual ${pick.usual.toFixed(digits)}${pick.now !== undefined ? `, today ${pick.now.toFixed(digits)} (${times(pick.usual > 0 ? pick.now / pick.usual : 0)})` : ''}` : u.last ? `Price updates ${times(u.last.volume)} usual` : ''}</span></div>
      <Plot height={H + B} label={`How far each 15 minutes moved today against the usual for that time.${u.last ? ` The last hour was ${times(u.last.range)} usual.` : ''}`}>{(w) => {
        const step = w / u.slots.length, y = (v: number) => H - (v / top) * (H - 12), line = u.slots.map((s, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${y(s.usual).toFixed(1)}H${((i + 1) * step).toFixed(1)}`).join(''), every = Math.ceil(u.slots.length / Math.max(3, Math.floor(w / 80)));
        return <g onPointerLeave={() => setAt(null)} onPointerMove={(e) => { const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setAt(Math.max(0, Math.min(u.slots.length - 1, Math.floor(((e.clientX - r.left) / r.width) * u.slots.length)))); }}>
          <rect width={w} height={H} fill="transparent" />
          {[0.5, 1].map((f) => <line key={f} className="an-grid" x1={0} x2={w} y1={y(top * f)} y2={y(top * f)} />)}
          {u.slots.map((s, i) => s.now !== undefined && <rect key={i} className="m-now" x={i * step + 0.75} width={Math.max(1, step - 1.5)} y={y(s.now)} height={Math.max(1, H - y(s.now))} />)}
          <path className="m-usual" d={line} />
          {at !== null && <line className="an-cross" x1={(at + 0.5) * step} x2={(at + 0.5) * step} y1={0} y2={H} />}
          <line className="an-axis" x1={0} x2={w} y1={H} y2={H} />
          {u.slots.map((s, i) => i % every === 0 && i * step < w - 42 && <text key={i} x={i * step} y={H + 16}>{formatTime(s.time, tz, false)}</text>)}
        </g>; }}</Plot>
    </Section>
  );
}

// ---------------- 2. how far might it go? ----------------
const where = (p: number) => (p >= 80 ? 'near the top of today’s range' : p >= 60 ? 'in the upper part of today’s range' : p > 40 ? 'in the middle of today’s range' : p > 20 ? 'in the lower part of today’s range' : 'near the bottom of today’s range');
function RangePart({ r, candles, digits }: { r: RangeLeft; candles: Candle[] | null; digits: number }) {
  const p = (v: number) => v.toFixed(digits), H = 260;
  if (!r.up || !r.down) return <Section className="an-b" title="How far might it go today?" answer={`It has used ${r.usedPct}% of an average day, with price ${where(r.place)}. Only ${r.n} of the last ${r.days} days stood like this at this hour, and it needs ${FEW}, so no odds are shown. An unusual day is a reason for care in itself.`} />;
  const up = r.up, down = r.down;
  return (
    <Section className="an-b" title="How far might it go today?"
      answer={<>It has used <b>{r.usedPct}%</b> of an average day and price is {where(r.place)}. From here it went on to a new high on <b>{roughly(up.any)}</b> of days like this, and a new low on <b>{roughly(down.any)}</b>.</>}
      foot={<>The {r.n} most similar of the last {r.days} days: about this much used by this hour, with price at about the same place in the day. {r.inside}% of them stayed between {p(down.farAt)} and {p(up.farAt)} on both sides. The rest went beyond, news days most of all. A past range, not a forecast.</>}>
      <Plot height={H} label={`Usual further range today: high up to ${p(up.midAt)}, 8 days in 10 up to ${p(up.farAt)}; low down to ${p(down.midAt)}, 8 in 10 down to ${p(down.farAt)}.`}>{(w) => {
        const cs = (candles || []).slice(-Math.min(60, Math.floor(w / 9))), hi = Math.max(up.farAt, ...cs.map((c) => c.high)), lo = Math.min(down.farAt, ...cs.map((c) => c.low)), pad = (hi - lo) * 0.06 || 1, y = (v: number) => 8 + ((hi + pad - v) / (hi - lo + 2 * pad)) * (H - 16);
        const fan = w * 0.58, right = w - (w < 460 ? 82 : 196), step = fan / Math.max(1, cs.length), marks = [{ v: up.farAt, t: '8 days in 10' }, { v: up.midAt, t: 'middle day' }, { v: r.high, t: 'high so far' }, { v: r.low, t: 'low so far' }, { v: down.midAt, t: 'middle day' }, { v: down.farAt, t: '8 days in 10' }].filter((m, i, all) => i === 2 || i === 3 || (p(m.v) !== p(all[i < 2 ? 2 : 3].v) && !(i === 4 && p(m.v) === p(all[5].v)) && !(i === 1 && p(m.v) === p(all[0].v)))); // one label for each price
        let last = -99; const spots = marks.map((m) => { const at = Math.max(y(m.v) + 4, last + 18); last = at; return { ...m, at }; }), end = spots.length - 1, over = spots[end].at - (H - 4); if (over > 0) for (let i = end; i >= 0; i--) { const cap = i === end ? H - 4 : spots[i + 1].at - 18; spots[i].at = Math.min(spots[i].at, cap); }
        const cone = (edge: number, to: number) => `M${fan},${y(edge)}L${right},${y(to)}V${y(edge)}Z`;
        return <g>
          {cs.map((c, i) => { const x = i * step + step / 2, g = c.close >= c.open; return <g key={c.time} className={g ? 'c-up' : 'c-down'}><line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} /><rect x={x - Math.max(1, step * 0.32)} width={Math.max(2, step * 0.64)} y={y(Math.max(c.open, c.close))} height={Math.max(1, Math.abs(y(c.open) - y(c.close)))} /></g>; })}
          <rect className="m-done" x={fan} width={right - fan} y={y(r.high)} height={Math.max(1, y(r.low) - y(r.high))} />
          <path className="m-far" d={cone(r.high, up.farAt)} /><path className="m-far" d={cone(r.low, down.farAt)} /><path className="m-mid" d={cone(r.high, up.midAt)} /><path className="m-mid" d={cone(r.low, down.midAt)} />
          <line className="an-price" x1={fan} x2={right} y1={y(r.price)} y2={y(r.price)} />
          {spots.map((m, i) => <g key={i}><path className="an-lead" d={`M${right},${y(m.v)}L${right + 8},${m.at - 4}`} /><text x={right + 11} y={m.at}><tspan className="mono">{p(m.v)}</tspan>{w >= 460 && <tspan dx={8}>{m.t}</tspan>}</text></g>)}
        </g>; }}</Plot>
      <div className="an-key"><span><i className="k-done" />Done so far</span><span><i className="k-mid" />Middle day from here</span><span><i className="k-far" />8 days in 10 stayed inside</span></div>
    </Section>
  );
}

// ---------------- 3. what happens at the next level? ----------------
const Bar = ({ value, plain, title }: { value: Odds; plain?: number; title: string }) => (
  <div className="an-bar-row" title={basis(value) + (plain !== undefined ? ` A made-up level the same distance away: ${plain}%.` : '')}>
    <span>{title}</span>
    <span className="an-bar" role="img" aria-label={`${title}: ${roughly(value)}${plain !== undefined ? `, a made-up level ${plain}%` : ''}`}>{value.pct !== undefined && <i style={{ width: `${value.pct}%` }} />}{plain !== undefined && <u style={{ left: `${plain}%` }} />}</span>
    <b className="mono">{value.pct === undefined ? '–' : `${value.pct}%`}</b>
  </div>
);
function LevelsPart({ levels, digits }: { levels: LevelOdds[]; digits: number }) {
  const known = levels.filter((l) => l.beyond.pct !== undefined && l.beyondPlain !== undefined), odd = known.filter((l) => l.beyondPlain! < l.beyond.lo! || l.beyondPlain! > l.beyond.hi!);
  const next = levels.filter((l) => !l.touched).sort((a, b) => a.away - b.away)[0];
  return (
    <Section className="an-c" title="What happens at the next level?"
      answer={<>{next ? <><b>{next.name}</b> ({next.price.toFixed(digits)}) is the nearest one not yet reached{next.reach?.pct !== undefined ? <>: price got there on <b>{next.reach.pct}%</b> of days that stood this far away at this hour.</> : <>, but {next.reach?.n ?? 0} days like this are too few to say how often it is.</>}</> : 'Every one of these levels has been touched today.'} {known.length > 0 && (odd.length ? `Here ${odd.map((l) => l.name.toLowerCase()).join(' and ')} ${odd.length > 1 ? 'have' : 'has'} behaved differently from an ordinary price.` : 'So far these levels have behaved like any other price the same distance away.')}</>}
      foot={<>The white tick is a made-up level the same distance away. If the bar ends near it, the level itself is adding nothing. The second bar counts whole days from the open: it does not know the hour, or where price is now. A touch is not a trade that makes money. Hover or press a bar for the number of days.</>}>
      <div className="an-levels">{levels.map((l) => (
        <div key={l.name} className="an-level">
          <div className="an-level-top"><b>{l.name}</b><span className="mono">{l.price.toFixed(digits)}</span><span>{l.touched ? 'Touched today' : `${l.away < 0.995 ? `${Math.round(l.away * 100)}% of an average day` : `${l.away.toFixed(1)} average days`} ${l.side}`}</span></div>
          {l.reach && <Bar value={l.reach} plain={l.reachPlain} title="Reached later that day" />}
          <Bar value={l.beyond} plain={l.beyondPlain} title={`Whole days it was touched, closed ${l.side === 'above' ? 'above' : 'below'} it`} />
          {(l.reach && l.reach.pct === undefined || l.beyond.pct === undefined) && <div className="an-few">{l.reach && l.reach.pct === undefined ? `Only ${l.reach.n} past days stood ${bucketName(l.bucket)} an average day away at this hour. ` : ''}{l.beyond.pct === undefined ? `Only ${l.beyond.n} touches from this side. ` : ''}{FEW} are needed.</div>}
        </div>))}</div>
    </Section>
  );
}

// ---------------- 4. what am I already risking? ----------------
function RiskPart({ d, limit }: { d: Loaded<AccountAnalytics>; limit: number }) {
  const r = d.risk as OpenRisk | undefined, c = d.currency;
  if (!r) return <Section className="an-d" title="What am I already risking?" answer={d.riskError || d.error || 'Your trades cannot be read right now.'} />;
  if (!r.rows.length) return <Section className="an-d" title="What am I already risking?" answer="Nothing. You have no open trades." foot="Open one and this adds up what every stop would cost, and tells you when two trades are really the same bet." />;
  const known = r.rows.filter((x) => x.atStop !== undefined).length, some = r.unknown.length > 0; // what could be turned into your money
  const most = Math.max(...r.rows.map((x) => Math.abs(x.atStop ?? 0)), 1e-9), linked = r.pairs.filter((p) => p.corr !== null && Math.abs(p.corr) >= 0.5);
  const lost = r.rows.map((x) => Math.max(0, x.atStop ?? 0)), sum = lost.reduce((a, b) => a + b, 0), biggest = !r.pairs.some((x) => x.together && (x.corr === null || Math.abs(x.corr) >= 0.5)) && sum > 0 ? r.rows.find((_, i) => lost[i] / sum >= 0.85) : undefined; // one big trade is not the same as trades that move together
  return (
    <Section className="an-d" title="What am I already risking?"
      answer={<>{r.noStop.length > 0 && <b className="neg">{r.noStop.join(', ')} {r.noStop.length > 1 ? 'have' : 'has'} no stop, so the most you could lose is not known. </b>}{some && <b className="neg">{r.unknown.join(', ')} {r.unknown.length > 1 ? 'are' : 'is'} not counted: the exchange rate is not known. </b>}{known > 0 && <>{r.noStop.length || some ? 'The rest, if every stop is hit: ' : 'If every stop is hit: '}<b>{r.allStops >= 0 ? cash(-r.allStops, c) : `+${cash(-r.allStops, c)}`}</b>{r.pct !== undefined && <> ({Math.abs(r.pct).toFixed(1)}% of the balance)</>}.</>}{r.bets !== undefined && biggest ? <> Nearly all of it is <b>{biggest.symbol}</b>.</> : r.bets !== undefined && <> {r.betsOf === r.rows.length ? 'These' : `The ${r.betsOf} with something still at risk of your`} {r.rows.length} trades act like <b>{r.bets}</b> separate {r.bets === 1 ? 'bet' : 'bets'}.</>}</>}
      foot={<>{known > 0 && <>From where prices are now, the stops are {cash(r.fromNow, c)} away. Everything counted is worth {cash(r.value, c)}{r.leverage !== undefined ? `, ${r.leverage.toFixed(1)} times the balance` : ''}. </>}A stop can fill at a worse price in a fast market or over a gap, and markets that usually move apart can fall together.</>}>
      <div className="an-risk">{r.rows.map((x) => { const pct = d.balance && x.atStop !== undefined ? (100 * x.atStop) / d.balance : null; return (
        <div key={x.id} className="an-risk-row">
          <button className="linkish" onClick={() => setSymbol(x.symbol)} title={`Put ${x.symbol} on the chart`}><b>{x.symbol}</b></button><span>{x.side === 'buy' ? 'Long' : 'Short'} {x.size}</span>
          <span className="an-bar">{x.atStop !== undefined && <i className={x.atStop > 0 ? 'bad' : 'good'} style={{ width: `${Math.max(1.5, (100 * Math.abs(x.atStop)) / most)}%` }} />}</span>
          <b className="mono">{x.atStop === undefined ? (r.noStop.includes(x.symbol) ? 'No stop' : 'Rate not known') : x.atStop > 0 ? cash(-x.atStop, c) : `+${cash(-x.atStop, c)} locked in`}</b>
          {pct !== null && pct > limit && <span className="an-few">{pct.toFixed(1)}% of the balance: over your {limit}% a trade</span>}
        </div>); })}</div>
      {linked.length > 0 && <div className="an-links">{linked.map((p) => <span key={p.a + p.b} title="How closely their daily moves matched over the last 60 days. 1 is identical, 0 is unrelated."><b>{p.a}</b> and <b>{p.b}</b> {p.together ? 'win and lose together' : 'offset each other'} <span className="mono">({p.corr! > 0 ? '+' : ''}{p.corr})</span></span>)}</div>}
    </Section>
  );
}

// ---------------- 5. how did I handle my trades? ----------------
function Scatter({ dots }: { dots: TradeDot[] }) {
  const [at, setAt] = useState<string | null>(null), H = 280, L = 40, B = 34, tz = useStore((s) => s.settings.timezone);
  const pick = dots.find((d) => d.id === at), maxX = Math.max(1.2, ...dots.map((d) => d.worst)), maxY = Math.max(2.2, ...dots.map((d) => d.best));
  return (<>
    <div className="an-key"><span><i className="k-win" />Won</span><span><i className="k-loss" />Lost</span><span className="an-read mono">{pick ? `${pick.symbol} ${pick.side} ${formatTime(pick.time, tz)}: best ${signedR(pick.best)}, worst ${signedR(-pick.worst)}, ended ${signedR(pick.r)}` : ''}</span></div>
    <Plot height={H + B} label={`${dots.length} finished trades: how far each went against you and how far it went your way`}>{(w) => {
      const x = (v: number) => L + (v / maxX) * (w - L - 12), y = (v: number) => H - (v / maxY) * (H - 12), ticks = (m: number, n: number) => { const s = [0.25, 0.5, 1, 2, 5, 10, 20].find((k) => m / k <= n) ?? 50; return Array.from({ length: Math.floor(m / s) + 1 }, (_, i) => i * s); };
      return <g>
        {ticks(maxY, 6).map((v) => <g key={`y${v}`}><line className="an-grid" x1={L} x2={w} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} textAnchor="end">{v}R</text></g>)}
        {ticks(maxX, Math.max(3, w / 110)).map((v) => <text key={`x${v}`} x={x(v)} y={H + 15} textAnchor="middle">{v ? `-${v}R` : '0'}</text>)}
        <line className="an-ref" x1={x(1)} x2={x(1)} y1={0} y2={H} /><text x={x(1) - 5} y={12} textAnchor="end">stop</text>
        <text x={(L + w) / 2} y={H + 31} textAnchor="middle">Furthest against you</text>
        <text x={L + 6} y={12}>Best it got to ↑</text>
        {dots.map((d) => { const cx = x(d.worst), cy = y(d.best), s = 4; return <g key={d.id} tabIndex={0} role="img" aria-label={`${d.symbol}: best ${signedR(d.best)}, worst ${signedR(-d.worst)}, ended ${signedR(d.r)}`} onPointerEnter={() => setAt(d.id)} onFocus={() => setAt(d.id)} className={at === d.id ? 'on' : ''}>
          <circle cx={cx} cy={cy} r={12} fill="transparent" />{d.r > 0 ? <circle className="m-win" cx={cx} cy={cy} r={4.5} /> : <path className="m-loss" d={`M${cx - s},${cy - s}l${2 * s},${2 * s}M${cx - s},${cy + s}l${2 * s},${-2 * s}`} />}</g>; })}
      </g>; }}</Plot>
  </>);
}
function TradesPart({ d }: { d: Loaded<AccountAnalytics> }) {
  const [own, setOwn] = useState<boolean | null>(null), mine = own ?? !(d.mine.closed < d.paper.closed && d.mine.closed < FEW), s: TradeSet = mine ? d.mine : d.paper, e = s.edge, h = s.handling;
  const say = e.verdict === 'better' ? 'So far the average is above zero by more than luck would usually explain.' : e.verdict === 'worse' ? 'So far the average is below zero by more than luck would usually explain.' : 'That range includes zero, so luck alone could explain it.';
  return (
    <Section className="an-e" title={mine ? 'How did I handle my trades?' : 'How are the paper trades going?'}
      answer={e.avg !== undefined ? e.lo === undefined ? <>The average trade made <b>{signedR(e.avg)}</b>, but all {e.n} finished within <b>{e.weeks}</b> {e.weeks === 1 ? 'week' : 'separate weeks'}. Trades in the same week win and lose together, so it takes {WEEKS} weeks before this says whether it is more than luck.</> : <>The average trade made <b>{signedR(e.avg)}</b>, and the true average is likely between {signedR(e.lo!)} and {signedR(e.hi!)}. {say}</> : <><b>{e.n} of {FEW}</b> finished trades with a result in R. An average from fewer than {FEW} would mostly be luck, so none is shown yet.</>}
      foot={<>1R is what was risked: entry to first stop. {mine ? 'Your trades come from the journal, which fills itself in.' : `Every set-up the checklist graded A or B, scored by fixed rules with no real money. The spread is taken off from 30/12/2026 on; earlier ones do not count it, so they look a little better than they were.`} The likely range treats each week as one lot, because trades open together win and lose together. {s.dots.length < s.closed && `${s.closed - s.dots.length} of the ${s.closed} finished trades are not on the chart: their best price was not recorded.`}</>}>
      <div className="seg an-seg" role="group" aria-label="Which trades"><button className={mine ? 'on' : ''} onClick={() => setOwn(true)}>My trades ({d.mine.closed})</button><button className={!mine ? 'on' : ''} onClick={() => setOwn(false)}>Paper trades ({d.paper.closed})</button></div>
      <div className="an-two">
        <div>{s.dots.length ? <Scatter dots={s.dots} /> : <div className="an-empty">Each finished trade becomes a dot here: how far it went your way, and how far against you, before it ended.</div>}</div>
        <dl className="an-facts">
          <div><dt>Once up by 1R or more</dt><dd>{h.ran}<small>{h.gaveBack} of them still ended at a loss</small></dd></div>
          <div><dt>Kept of the best price</dt><dd>{h.keptPct !== undefined ? `${h.keptPct}%` : '–'}<small>{h.keptPct !== undefined ? 'middle trade of those up 1R or more' : `needs ${FEW} trades that were up 1R, has ${h.ran}`}</small></dd></div>
          <div><dt>Heat winners took</dt><dd>{h.heat !== undefined ? signedR(-h.heat) : '–'}<small>{h.heat !== undefined ? '8 winners in 10 went no further against you' : `needs ${FEW} winners, has ${h.winners}`}</small></dd></div>
          <div><dt>Losing run to expect</dt><dd>{e.run ? e.run.mid : '–'}<small>{e.run ? `in the next 100 trades; 1 time in 10, ${e.run.bad} or more` : `needs ${WEEKS} weeks of trades, has ${e.weeks}`}</small></dd></div>
          <div><dt>Fall from a peak to expect</dt><dd>{e.fall ? `${e.fall.mid}R` : '–'}<small>{e.fall ? `in the next 100 trades; 1 time in 10, ${e.fall.bad}R or more` : `needs ${WEEKS} weeks of trades, has ${e.weeks}`}</small></dd></div>
        </dl>
      </div>
    </Section>
  );
}

// ---------------- the page ----------------
/** Any market the broker lists, not only the favourites. */
function MarketPick({ look }: { look: (s: string) => void }) {
  const all = useStore((s) => s.symbols), [word, setWord] = useState(''), w = word.trim().toUpperCase();
  const hits = w ? all.filter((s) => !s.name.startsWith('$') && (s.name.toUpperCase().includes(w) || (s.description || '').toUpperCase().includes(w))).sort((a, b) => Number(b.name.toUpperCase().startsWith(w)) - Number(a.name.toUpperCase().startsWith(w)) || a.name.length - b.name.length).slice(0, 10) : [], take = (s: string) => { setWord(''); look(s); };
  return <span className="an-pick"><input value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) take(hits[0].name); if (e.key === 'Escape' && word) { e.stopPropagation(); setWord(''); } }} placeholder="Any market" aria-label="Look at any market your broker lists" />{w && <span className="an-hits">{hits.length ? hits.map((s) => <button key={s.name} onClick={() => take(s.name)}><b>{s.name}</b> {s.description}</button>) : <span>No market matches.</span>}</span>}</span>;
}
type View = 'all' | 'one' | 'mine';
export function AnalyticsPage({ onClose }: { onClose: () => void }) {
  const chart = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol || 'AUS200'), list = useStore((s) => s.settings.watchlist), tz = useStore((s) => s.settings.timezone), replay = useStore((s) => s.workspace.replay?.active), limit = useStore((s) => s.settings.trading.maxRiskPct);
  const [view, setView] = useState<View>('all'), [picked, setPicked] = useState<string | null>(null), symbol = picked ?? chart, digits = useStore((s) => s.symbols.find((x) => x.name === symbol)?.digits) ?? 2, live = useStore((s) => s.prices[symbol]), first = useRef(true), page = useRef<HTMLDivElement>(null);
  const show = (v: View) => { setView(v); page.current?.scrollTo(0, 0); }, look = (s: string) => { setPicked(s); show('one'); };
  useEffect(() => { if (first.current) { first.current = false; return; } setPicked(null); show('one'); }, [chart]); // picking a market in the search box at the top shows it here
  const one = view === 'one' && !replay, m = useLive<MarketAnalytics>(one ? `/api/analytics?symbol=${encodeURIComponent(symbol)}` : null, 60), a = useLive<AccountAnalytics>(view === 'mine' && !replay ? '/api/analytics/account' : null, 60);
  const candles = useLive<Candle[]>(one && m?.range ? `/api/candles?symbol=${encodeURIComponent(symbol)}&tf=15m&count=70` : null, 60);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const markets = [...new Set([symbol, chart, ...list])].slice(0, 14);
  return (
    <div className="dash an" role="region" aria-label="Analytics" ref={page}>
      <div className="an-top">
        <div className="seg an-views" role="group" aria-label="What to look at">{([['all', 'All markets'], ['one', 'One market'], ['mine', 'My trades']] as [View, string][]).map(([v, t]) => <button key={v} className={view === v ? 'on' : ''} aria-pressed={view === v} onClick={() => show(v)}>{t}</button>)}</div>
        {view === 'one' && <><h1>{symbol}</h1><span className="mono an-live">{live !== undefined ? live.toFixed(digits) : ''}</span>
          <div className="an-markets" role="group" aria-label="Market">{markets.map((s) => <button key={s} className={s === symbol ? 'on' : ''} aria-pressed={s === symbol} onClick={() => setPicked(s)}>{s}</button>)}</div>
          <MarketPick look={look} />
          <button onClick={() => { if (symbol !== chart) setSymbol(symbol); onClose(); }}>Open on the chart</button></>}
      </div>
      {replay ? <div className="an-note">This page looks at live markets, so it is hidden during replay.</div> : <>
        {view === 'all' && <MarketsPart look={look} />}
        {view === 'one' && <div className="an-gridwrap">
          {m?.error && <div className="an-note err">{m.error}</div>}
          {m?.note && <div className="an-note">{m.note}</div>}
          {!m && <><Section className="an-a" title="Is today unusual?" answer={`Reading about a year of ${symbol} candles. The first time takes about 10 seconds.`}><Waiting rows={6} /></Section><Section className="an-b" title="How far might it go today?"><Waiting rows={7} /></Section></>}
          {m?.unusual && (m.unusual.slots.length ? <UnusualPart u={m.unusual} tz={tz} digits={digits} /> : <Section className="an-a" title="Is today unusual?" answer={`Only ${m.unusual.sessions} past days of 15-minute candles, and it needs ${FEW}.`} />)}
          {m?.range && <RangePart r={m.range} candles={Array.isArray(candles) ? candles : null} digits={digits} />}
          {m && <StandingPart symbol={symbol} />}
          {m && !!m.atr && !!m.price && <TripPart key={symbol} symbol={symbol} atr={m.atr} price={m.price} digits={digits} />}
          {m?.levels && m.levels.length > 0 && <LevelsPart levels={m.levels} digits={digits} />}
          {m && <ProfileParts symbol={symbol} look={look} />}
        </div>}
        {view === 'mine' && <div className="an-gridwrap an-mine">{a ? (a.error ? <Section className="an-e" title="What am I already risking?" answer={a.error} /> : <><RiskPart d={a} limit={limit} /><BadDayPart d={a.bad ?? null} c={a.currency} /><TradesPart d={a} /></>) : <Section className="an-e" title="What am I already risking?"><Waiting /></Section>}</div>}
      </>}
      {one && m && m.asOf > 0 && <div className="an-end">Finished candles only, up to {formatTime(m.asOf, tz)}. {m.days ? `${m.days} full days since ${formatTime(m.from!, tz).slice(0, 10)} for the first three questions.` : ''} It describes what has happened before. It does not say what happens next, and none of it is advice.</div>}
    </div>
  );
}
