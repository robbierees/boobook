// The Analytics page: five questions about the market in front of you and the trades you have on, each answered in a sentence,
// drawn, and shown with how many past days it rests on. Plain words first; how it is worked out is folded away under each. All the sums are in shared/analytics.ts.
import { MacroPart } from './Macro';
import { BeforeOpenPage } from './BeforeOpen';
import { useEffect, useRef, useState } from 'react';
import { FEW, WEEKS, bucketName, type AccountAnalytics, type LevelOdds, type MarketAnalytics, type Odds, type OpenRisk, type RangeLeft, type TradeDot, type TradeSet, type Unusual } from '../../shared/analytics';
import { formatTime } from '../../shared/sessions';
import type { Candle } from '../../shared/types';
import type { MarketRow, Partners } from '../../shared/profile';
import { More, Plot, Section, Waiting, useLive, type Loaded } from './analyticsKit';
import { AXIS, Scale } from './plotkit';
import { MarketsPart, PartnersPart, ProfileMain, ProfileMore } from './AnalyticsMore';
import { BadDayPart, StandingPart, TripPart, trendWord } from './BeforeTrade';
import { TipsPart } from './Tips';
import { IS_DEMO } from './backend';
import { setSymbol, useStore } from './store';

const times = (n: number) => `${n.toFixed(1)}×`;
const cash = (n: number, c?: string) => `${n < 0 ? '-' : ''}${Math.abs(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${c ? ` ${c}` : ''}`;
/** A result said in money: for every $100 risked. */
const per = (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}$${Math.round(Math.abs(n) * 100)}`;
const roughly = (o: Odds) => (o.pct === undefined ? `too few to say (${o.n} of ${FEW} days)` : `${o.pct}%`);
const basis = (o: Odds) => (o.pct === undefined ? `Only ${o.n} days like this, and it needs ${FEW}.` : `${o.k} of ${o.n} days. The true figure is likely between ${o.lo}% and ${o.hi}%.${o.trust === 'early' ? ' Early: a rough guide only.' : ''}`);

// ---------------- 1. is today unusual? ----------------
function UnusualPart({ u, tz, digits }: { u: Unusual; tz: string; digits: number }) {
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(...u.slots.flatMap((s) => [s.usual, s.now ?? 0]), 1e-9), H = 210, B = 22, pick = at === null ? null : u.slots[at];
  const size = (x: number) => (x >= 1.5 ? 'much bigger than usual' : x >= 1.12 ? 'a little bigger than usual' : x > 0.88 ? 'about its usual size' : x > 0.67 ? 'a little smaller than usual' : 'much smaller than usual');
  const word = !u.last ? null : u.last.range >= 1.5 || (u.last.rank >= 90 && u.last.range >= 1.1) ? 'busier than usual' : u.last.range <= 0.67 || (u.last.rank <= 10 && u.last.range <= 0.9) ? 'quieter than usual' : 'about normal';
  return (
    <Section className="an-a w-4" title="Is it busy or quiet?"
      answer={u.last ? <>The last hour was <b>{word}</b>.{u.day && <> The day so far is <b>{size(u.day.range)}</b>.</>}</> : 'The first full hour of the day is not finished yet.'}
      foot={<>{u.last && <>The last hour moved {times(u.last.range)} what it usually does at this time, busier than on {u.last.rank}% of past days. </>}The blue bars are today, the line is the usual. Compared with {u.sessions} past days at the same clock time in {u.tz.split('/')[1].replace('_', ' ')}. Times shown are yours. Activity is price updates from your broker, not shares or contracts traded.</>}>
      <div className="an-key"><span><i className="k-now over" />Above usual</span><span><i className="k-now" />Below usual</span><span><i className="k-usual" />Usual</span><span className="an-read mono">{pick ? `${formatTime(pick.time, tz, false)}  usual ${pick.usual.toFixed(digits)}${pick.now !== undefined ? `, today ${pick.now.toFixed(digits)} (${times(pick.usual > 0 ? pick.now / pick.usual : 0)})` : ''}` : u.last ? `Price updates ${times(u.last.volume)} usual` : ''}</span></div>
      <Plot height={H + B} label={`How far each 15 minutes moved today against the usual for that time.${u.last ? ` The last hour was ${times(u.last.range)} usual.` : ''}`}>{(w) => {
        const right = w - AXIS, step = right / u.slots.length, y = (v: number) => H - (v / top) * (H - 12), line = u.slots.map((s, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${y(s.usual).toFixed(1)}H${((i + 1) * step).toFixed(1)}`).join(''), every = Math.ceil(u.slots.length / Math.max(3, Math.floor(w / 80)));
        return <g onPointerLeave={() => setAt(null)} onPointerMove={(e) => { const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setAt(Math.max(0, Math.min(u.slots.length - 1, Math.floor(((e.clientX - r.left) / right) * u.slots.length)))); }}>
          <rect width={w} height={H} fill="transparent" />
          <Scale lo={0} hi={top} y={y} right={right} />
          {u.slots.map((s, i) => s.now !== undefined && <rect key={i} className={`m-now${s.now > s.usual ? ' over' : ''}`} x={i * step + 0.75} width={Math.max(1, step - 1.5)} y={y(s.now)} height={Math.max(1, H - y(s.now))} />)}
          <path className="m-usual" d={line} />
          {at !== null && <line className="an-cross" x1={(at + 0.5) * step} x2={(at + 0.5) * step} y1={0} y2={H} />}
          <line className="an-axis" x1={0} x2={right} y1={H} y2={H} />
          {u.slots.map((s, i) => i % every === 0 && i * step < right - 42 && <text key={i} x={i * step} y={H + 16}>{formatTime(s.time, tz, false)}</text>)}
        </g>; }}</Plot>
    </Section>
  );
}

// ---------------- 2. how far might it go? ----------------
const where = (p: number) => (p >= 80 ? 'near today’s high' : p >= 60 ? 'in the upper part of today' : p > 40 ? 'in the middle of today' : p > 20 ? 'in the lower part of today' : 'near today’s low');
function RangePart({ r, to, candles, digits }: { r: RangeLeft; to?: number; candles: Candle[] | null; digits: number }) {
  const tz = useStore((s) => s.settings.timezone), by = to ? formatTime(to, tz, false) : '';
  const p = (v: number) => v.toFixed(digits), H = 260;
  if (!r.up || !r.down) return <Section className="an-b w-4" title="How far has it moved today?" answer={`${by ? `At ${by} it` : 'It'} had moved ${r.usedPct}% of a normal day’s distance and was ${where(r.place)}. Only ${r.n} of the last ${r.days} days looked like this at this hour, too few to say what usually came next. An unusual day is a reason for care.`} />;
  const up = r.up, down = r.down;
  return (
    <Section className="an-b w-4" title="How far has it moved today?"
      answer={<>{by ? `At ${by} it` : 'It'} had moved <b>{r.usedPct}%</b> of a normal day’s distance and was <b>{where(r.place)}</b>. On {r.n} similar past days it later made a new high on <b>{roughly(up.any)}</b> and a new low on <b>{roughly(down.any)}</b>.</>}
      foot={<>Worked out at the end of each hour, so price may have moved since. The {r.n} most similar of the last {r.days} days: about this much movement by this hour, with price at about the same place in the day. {r.inside}% of them stayed between {p(down.farAt)} and {p(up.farAt)} on both sides. The rest went beyond, news days most of all. A past range, not a forecast.</>}>
      <Plot height={H} label={`Usual further range today: high up to ${p(up.midAt)}, 8 days in 10 up to ${p(up.farAt)}; low down to ${p(down.midAt)}, 8 in 10 down to ${p(down.farAt)}.`}>{(w) => {
        const cs = (candles || []).slice(-Math.min(60, Math.floor(w / 9))), hi = Math.max(up.farAt, ...cs.map((c) => c.high)), lo = Math.min(down.farAt, ...cs.map((c) => c.low)), pad = (hi - lo) * 0.06 || 1, y = (v: number) => 8 + ((hi + pad - v) / (hi - lo + 2 * pad)) * (H - 16);
        const fan = w * 0.58, right = w - (w < 460 ? 82 : 196), step = fan / Math.max(1, cs.length), marks = [{ v: up.farAt, t: 'most days' }, { v: up.midAt, t: 'half of days' }, { v: r.high, t: by ? `high at ${by}` : 'high so far' }, { v: r.low, t: by ? `low at ${by}` : 'low so far' }, { v: down.midAt, t: 'half of days' }, { v: down.farAt, t: 'most days' }].filter((m, i, all) => i === 2 || i === 3 || (p(m.v) !== p(all[i < 2 ? 2 : 3].v) && !(i === 4 && p(m.v) === p(all[5].v)) && !(i === 1 && p(m.v) === p(all[0].v)))); // one label for each price
        let last = -99; const spots = marks.map((m) => { const at = Math.max(y(m.v) + 4, last + 18); last = at; return { ...m, at }; }), end = spots.length - 1, over = spots[end].at - (H - 4); if (over > 0) for (let i = end; i >= 0; i--) { const cap = i === end ? H - 4 : spots[i + 1].at - 18; spots[i].at = Math.min(spots[i].at, cap); }
        const cone = (edge: number, to: number) => `M${fan},${y(edge)}L${right},${y(to)}V${y(edge)}Z`;
        return <g>
          {cs.map((c, i) => { const x = i * step + step / 2, g = c.close >= c.open; return <g key={c.time} className={g ? 'c-up' : 'c-down'}><line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} /><rect x={x - Math.max(1, step * 0.32)} width={Math.max(2, step * 0.64)} y={y(Math.max(c.open, c.close))} height={Math.max(1, Math.abs(y(c.open) - y(c.close)))} /></g>; })}
          <rect className="m-done" x={fan} width={right - fan} y={y(r.high)} height={Math.max(1, y(r.low) - y(r.high))} />
          <path className="m-edge" d={`M${fan},${y(r.high)}H${right}M${fan},${y(r.low)}H${right}`} /><path className="m-far" d={cone(r.high, up.farAt)} /><path className="m-far" d={cone(r.low, down.farAt)} /><path className="m-mid" d={cone(r.high, up.midAt)} /><path className="m-mid" d={cone(r.low, down.midAt)} />
          <line className="an-price" x1={fan} x2={right} y1={y(r.price)} y2={y(r.price)} />
          {spots.map((m, i) => <g key={i}><path className="an-lead" d={`M${right},${y(m.v)}L${right + 8},${m.at - 4}`} /><text x={right + 11} y={m.at}><tspan className="mono">{p(m.v)}</tspan>{w >= 460 && <tspan dx={8}>{m.t}</tspan>}</text></g>)}
        </g>; }}</Plot>
      <div className="an-key"><span><i className="k-done" />Done so far</span><span><i className="k-mid" />Half of days went no further</span><span><i className="k-far" />Most days (8 in 10) went no further</span></div>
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
function LevelsPart({ levels, digits, price }: { levels: LevelOdds[]; digits: number; price: number }) {
  const [bars, setBars] = useState(false), known = levels.filter((l) => l.beyond.pct !== undefined && l.beyondPlain !== undefined), odd = known.filter((l) => l.beyondPlain! < l.beyond.lo! || l.beyondPlain! > l.beyond.hi!);
  const next = nearest(levels);
  return (
    <Section className="an-c w-4" title="Nearest price levels"
      answer={next ? <><b>{next.name}</b>, {next.price.toFixed(digits)}, is {((Math.abs(next.price - price) / price) * 100).toFixed(2)}% {next.side}.{next.reach?.pct !== undefined ? <> Price got there on <b>{next.reach.pct}%</b> of similar days.</> : ' There are too few similar days to say how often price gets there.'}</> : 'Price has touched every one of these levels today.'}
      foot={<>Similar days are past days when price stood this far from the level at this hour. {known.length > 0 && (odd.length ? `Here ${odd.map((l) => l.name.toLowerCase()).join(' and ')} ${odd.length > 1 ? 'have' : 'has'} behaved differently from an ordinary price.` : 'So far these levels have behaved like any other price the same distance away.')} Touching a level is not the same as a trade that makes money.</>}>
      <div className="an-tablewrap"><table className="an-table"><thead><tr><th>Level</th><th>Price</th><th>Distance</th><th>Reached on similar days</th></tr></thead><tbody>{[...levels].sort((a, b) => b.price - a.price).map((l) => <tr key={l.name}><td>{l.name}</td><td className="mono">{l.price.toFixed(digits)}</td><td className="mono">{l.touched ? 'touched' : `${((Math.abs(l.price - price) / price) * 100).toFixed(2)}% ${l.side} (${Math.abs(l.price - price).toFixed(digits)})`}</td><td className="mono">{l.touched ? '–' : l.reach?.pct === undefined ? 'too few' : `${l.reach.pct}%`}</td></tr>)}</tbody></table></div>
      <button style={{ alignSelf: 'flex-start' }} aria-expanded={bars} onClick={() => setBars(!bars)}>{bars ? 'Hide the bars' : 'Compare with an ordinary price'}</button>
      {bars && <><div>The white tick is a made-up level the same distance away. If the bar ends near it, the level itself is adding nothing.</div><div className="an-levels">{levels.map((l) => (
        <div key={l.name} className="an-level">
          <div className="an-level-top"><b>{l.name}</b><span className="mono">{l.price.toFixed(digits)}</span></div>
          {l.reach && <Bar value={l.reach} plain={l.reachPlain} title="Reached later that day" />}
          <Bar value={l.beyond} plain={l.beyondPlain} title={`Of days it was touched, closed ${l.side} it`} />
          {(l.reach && l.reach.pct === undefined || l.beyond.pct === undefined) && <div className="an-few">{l.reach && l.reach.pct === undefined ? `Only ${l.reach.n} past days stood ${bucketName(l.bucket)} a normal day away at this hour. ` : ''}{l.beyond.pct === undefined ? `Only ${l.beyond.n} touches from this side. ` : ''}{FEW} are needed.</div>}
        </div>))}</div></>}
    </Section>
  );
}
const nearest = (levels: LevelOdds[]) => levels.filter((l) => !l.touched).sort((a, b) => a.away - b.away)[0];

// ---------------- at a glance ----------------
function GlancePart({ m, row, partners, digits, symbol }: { m: MarketAnalytics; row?: MarketRow | null; partners?: Partners | null; digits: number; symbol: string }) {
  const tz = useStore((s) => s.settings.timezone), open = useStore((s) => s.botTrades?.positions), r = m.range, u = m.unusual?.last, next = m.levels && nearest(m.levels), held = [...new Set((open || []).filter((x) => x.kind === 'position').map((x) => x.symbol))];
  const linked = [...(partners?.alike || []).map((x) => ({ s: x.symbol, t: 'moves the same way' })), ...(partners?.opposite || []).map((x) => ({ s: x.symbol, t: 'moves the opposite way' }))].filter((x) => held.includes(x.s));
  const line = (name: string, text: React.ReactNode) => <div><dt>{name}</dt><dd>{text}</dd></div>;
  return <Section className="an-full" title="At a glance"><dl className="an-glance">
    {m.shut ? line('Now', 'The market is shut.') : r && line('Now', <>{m.rangeTo ? `At ${formatTime(m.rangeTo, tz, false)} price was` : 'Price was'} {where(r.place)}.{u && <> The last hour was {u.range >= 1.5 ? 'busy' : u.range <= 0.67 ? 'quiet' : 'about normal'}.</>}</>)}
    {r && line('Today', <>Moved {r.usedPct}% of a normal day’s distance.</>)}
    {row?.speeds && line('Trend', <>1 month {trendWord(row.speeds[0])}, 3 months {trendWord(row.speeds[1])}, 12 months {trendWord(row.speeds[2])}.</>)}
    {next && !!m.price && line('Next level', <>{next.name}, {next.price.toFixed(digits)}, {((Math.abs(next.price - m.price) / m.price) * 100).toFixed(2)}% {next.side}.</>)}
    {row?.cost !== undefined && !!m.atr && line('Usual spread', <>About {((row.cost / 100) * m.atr).toFixed(digits)}, which is {row.cost < 0.1 ? 'under 0.1' : row.cost.toFixed(1)}% of a normal day’s move.</>)}
    {open && line('Your trades', !held.length ? 'You have no open trades.' : <>{held.includes(symbol) && <>You have {symbol} open. </>}{linked.length ? linked.map((x) => `${x.s} is open and ${x.t}.`).join(' ') : partners ? (held.includes(symbol) ? '' : 'None of your open trades moves closely with this.') : 'Not compared yet.'}</>)}
  </dl></Section>;
}

// ---------------- 4. what am I already risking? ----------------
function RiskPart({ d, limit }: { d: Loaded<AccountAnalytics>; limit: number }) {
  const r = d.risk as OpenRisk | undefined, c = d.currency;
  if (!r) return <Section className="an-d w-4" title="What could I lose right now?" answer={d.riskError || d.error || 'Your trades cannot be read right now.'} />;
  if (!r.rows.length) return <Section className="an-d w-4" title="What could I lose right now?" answer="Nothing. You have no open trades." foot="Open one and this adds up what every stop would cost, and tells you when two trades usually move together." />;
  const known = r.rows.filter((x) => x.atStop !== undefined).length, some = r.unknown.length > 0; // what could be turned into your money
  const most = Math.max(...r.rows.map((x) => Math.abs(x.atStop ?? 0)), 1e-9), linked = r.pairs.filter((p) => p.corr !== null && Math.abs(p.corr) >= 0.5);
  const lost = r.rows.map((x) => Math.max(0, x.atStop ?? 0)), sum = lost.reduce((a, b) => a + b, 0), biggest = !r.pairs.some((x) => x.together && (x.corr === null || Math.abs(x.corr) >= 0.5)) && sum > 0 ? r.rows.find((_, i) => lost[i] / sum >= 0.85) : undefined; // one big trade is not the same as trades that move together
  return (
    <Section className="an-d w-4" title="What could I lose right now?"
      answer={<>{r.noStop.length > 0 && <b className="neg">{r.noStop.join(', ')} {r.noStop.length > 1 ? 'have' : 'has'} no stop, so the most you could lose is not known. </b>}{some && <b className="neg">{r.unknown.join(', ')} {r.unknown.length > 1 ? 'are' : 'is'} not counted: the exchange rate is not known. </b>}{known > 0 && <>{r.noStop.length || some ? 'The rest, if every stop is hit: ' : 'If every stop is hit: '}{r.pct !== undefined && <><b>{r.allStops > 0 ? '-' : '+'}{Math.abs(r.pct).toFixed(2)}%</b> of your balance, </>}<b>{r.allStops >= 0 ? cash(-r.allStops, c) : `+${cash(-r.allStops, c)}`}</b>.</>}{biggest ? <> Nearly all of it is <b>{biggest.symbol}</b>.</> : linked.filter((p) => p.together).slice(0, 1).map((p) => <span key={p.a + p.b}> <b>{p.a}</b> and <b>{p.b}</b> usually win and lose together, so treat them as one bigger trade.</span>)}</>}
      foot={<>{known > 0 && <>From where prices are now, the stops are {cash(r.fromNow, c)} away. Everything counted is worth {cash(r.value, c)}{r.leverage !== undefined ? `, ${r.leverage.toFixed(1)} times the balance` : ''}. </>}A stop can fill at a worse price in a fast market or over a gap, and markets that usually move apart can fall together.</>}>
      <div className="an-risk">{r.rows.map((x) => { const pct = d.balance && x.atStop !== undefined ? (100 * x.atStop) / d.balance : null; return (
        <div key={x.id} className="an-risk-row">
          <button className="linkish" onClick={() => setSymbol(x.symbol)} title={`Put ${x.symbol} on the chart`}><b>{x.symbol}</b></button><span>{x.side === 'buy' ? 'Buy' : 'Sell'} {x.size}</span>
          <span className="an-bar">{x.atStop !== undefined && <i className={x.atStop > 0 ? 'bad' : 'good'} style={{ width: `${Math.max(1.5, (100 * Math.abs(x.atStop)) / most)}%` }} />}</span>
          <b className="mono">{x.atStop === undefined ? (r.noStop.includes(x.symbol) ? 'No stop' : 'Rate not known') : `${pct !== null ? `${pct > 0 ? '-' : '+'}${Math.abs(pct).toFixed(2)}%  (${cash(-x.atStop, c)})` : cash(-x.atStop, c)}${x.atStop > 0 ? '' : ' locked in'}`}</b>
          {pct !== null && pct > limit && <span className="an-few">Over your {limit}% a trade</span>}
        </div>); })}</div>
      {linked.length > 0 && <div className="an-links">{linked.map((p) => <span key={p.a + p.b} title="How closely their daily moves matched over the last 60 days. 1 is identical, 0 is unrelated."><b>{p.a}</b> and <b>{p.b}</b> {p.together ? 'win and lose together' : 'offset each other'}</span>)}</div>}
    </Section>
  );
}

// ---------------- 5. how did I handle my trades? ----------------
function Scatter({ dots }: { dots: TradeDot[] }) {
  const [at, setAt] = useState<string | null>(null), H = 280, L = 52, B = 34, tz = useStore((s) => s.settings.timezone);
  const pick = dots.find((d) => d.id === at), maxX = Math.max(1.2, ...dots.map((d) => d.worst)), maxY = Math.max(2.2, ...dots.map((d) => d.best));
  return (<>
    <div className="an-key"><span><i className="k-win" />Won</span><span><i className="k-loss" />Lost</span><span className="an-read mono">{pick ? `${pick.symbol} ${pick.side} ${formatTime(pick.time, tz)}: best ${per(pick.best)}, worst ${per(-pick.worst)}, ended ${per(pick.r)}` : ''}</span></div>
    <Plot height={H + B} label={`${dots.length} finished trades: how far each went against you and how far it went your way`}>{(w) => {
      const x = (v: number) => L + (v / maxX) * (w - L - 12), y = (v: number) => H - (v / maxY) * (H - 12), ticks = (m: number, n: number) => { const s = [0.25, 0.5, 1, 2, 5, 10, 20].find((k) => m / k <= n) ?? 50; return Array.from({ length: Math.floor(m / s) + 1 }, (_, i) => i * s); };
      return <g>
        {ticks(maxY, 6).map((v) => <g key={`y${v}`}><line className="an-grid" x1={L} x2={w} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} textAnchor="end">${Math.round(v * 100)}</text></g>)}
        {ticks(maxX, Math.max(3, w / 110)).map((v) => <text key={`x${v}`} x={x(v)} y={H + 15} textAnchor="middle">{v ? `-$${Math.round(v * 100)}` : '0'}</text>)}
        <line className="an-ref" x1={x(1)} x2={x(1)} y1={0} y2={H} /><text x={x(1) - 5} y={12} textAnchor="end">stop</text>
        <text x={(L + w) / 2} y={H + 31} textAnchor="middle">Furthest against you, for each $100 risked</text>
        <text x={L + 6} y={12}>Best it got to ↑</text>
        {dots.map((d) => { const cx = x(d.worst), cy = y(d.best), s = 4; return <g key={d.id} tabIndex={0} role="img" aria-label={`${d.symbol}: best ${per(d.best)}, worst ${per(-d.worst)}, ended ${per(d.r)}`} onPointerEnter={() => setAt(d.id)} onFocus={() => setAt(d.id)} className={at === d.id ? 'on' : ''}>
          <circle cx={cx} cy={cy} r={12} fill="transparent" />{d.r > 0 ? <circle className="m-win" cx={cx} cy={cy} r={4.5} /> : <path className="m-loss" d={`M${cx - s},${cy - s}l${2 * s},${2 * s}M${cx - s},${cy + s}l${2 * s},${-2 * s}`} />}</g>; })}
      </g>; }}</Plot>
  </>);
}
const WHOSE = { mine: 'How are my trades going?', paper: 'How are the paper trades going?' };
function TradesPart({ d, who }: { d: Loaded<AccountAnalytics>; who: 'mine' | 'paper' }) {
  const s: TradeSet = d[who], e = s.edge;
  const say = e.lo === undefined ? `They all finished within ${e.weeks} ${e.weeks === 1 ? 'week' : 'different weeks'}, so it is too early to say whether this is more than luck.` : e.verdict === 'better' ? 'That is more than luck usually explains.' : e.verdict === 'worse' ? 'That is a bigger loss than luck usually explains.' : 'This could still be luck.';
  return (
    <Section className="an-e" title={WHOSE[who]}
      answer={e.avg !== undefined ? <><b>{e.n}</b> finished trades. On average you {who === 'paper' ? 'would have ' : ''}{e.avg >= 0 ? 'made' : 'lost'} <b>${Math.round(Math.abs(e.avg) * 100)}</b> for every $100 risked. {say}</> : <><b>{s.closed}</b> finished {s.closed === 1 ? 'trade' : 'trades'} so far. At {FEW} this shows whether you are ahead for what you risk. Fewer than that would mostly be luck.</>}
      foot={<>What you risked is the distance from entry to your first stop. {who === 'mine' ? 'Your trades come from the journal, which fills itself in.' : 'Every set-up the checklist graded A or B, scored by fixed rules with no real money. The spread is taken off from 30/12/2026 on; earlier ones do not count it, so they look a little better than they were.'} {e.lo !== undefined && <>For every $100 risked, the true average is likely between {per(e.lo)} and {per(e.hi!)}. </>}Each week counts as one lot, because trades open together win and lose together.</>} />
  );
}
function HandledPart({ d }: { d: Loaded<AccountAnalytics> }) {
  const s = d.mine, h = s.handling, e = s.edge;
  return <Section className="an-e" title="How did I handle my trades?" foot={<>Every figure is for each $100 risked, so big and small trades can be compared. {s.dots.length < s.closed && `${s.closed - s.dots.length} of the ${s.closed} finished trades are not on the chart: their best price was not recorded.`}</>}>
    <div className="an-two">
      <div>{s.dots.length ? <Scatter dots={s.dots} /> : <div className="an-empty">Each finished trade becomes a dot here: how far it went your way, and how far against you, before it ended.</div>}</div>
      <dl className="an-facts">
        <div><dt>Trades that got up by as much as you risked</dt><dd>{h.ran}<small>{h.gaveBack} of them still ended at a loss</small></dd></div>
        <div><dt>How much of the best price you kept</dt><dd>{h.keptPct !== undefined ? `${h.keptPct}%` : '–'}<small>{h.keptPct !== undefined ? 'on a typical trade like that' : `needs ${FEW} such trades, has ${h.ran}`}</small></dd></div>
        <div><dt>How far winners went against you first</dt><dd>{h.heat !== undefined ? per(-h.heat) : '–'}<small>{h.heat !== undefined ? '8 winners in 10 went no further' : `needs ${FEW} winners, has ${h.winners}`}</small></dd></div>
        <div><dt>Losing run to expect</dt><dd>{e.run ? e.run.mid : '–'}<small>{e.run ? `in the next 100 trades. 1 time in 10, ${e.run.bad} or more` : `needs ${WEEKS} weeks of trades, has ${e.weeks}`}</small></dd></div>
        <div><dt>Fall from your best to expect</dt><dd>{e.fall ? per(-e.fall.mid) : '–'}<small>{e.fall ? `in the next 100 trades. 1 time in 10, ${per(-e.fall.bad)} or more` : `needs ${WEEKS} weeks of trades, has ${e.weeks}`}</small></dd></div>
      </dl>
    </div>
  </Section>;
}

// ---------------- the page ----------------
/** Any market the broker lists, not only the favourites. */
function MarketPick({ look }: { look: (s: string) => void }) {
  const all = useStore((s) => s.symbols), [word, setWord] = useState(''), w = word.trim().toUpperCase();
  const hits = w ? all.filter((s) => !s.name.startsWith('$') && (s.name.toUpperCase().includes(w) || (s.description || '').toUpperCase().includes(w))).sort((a, b) => Number(b.name.toUpperCase().startsWith(w)) - Number(a.name.toUpperCase().startsWith(w)) || a.name.length - b.name.length).slice(0, 10) : [], take = (s: string) => { setWord(''); look(s); };
  return <span className="an-pick"><input value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) take(hits[0].name); if (e.key === 'Escape' && word) { e.stopPropagation(); setWord(''); } }} placeholder="Any market" aria-label="Look at any market your broker lists" />{w && <span className="an-hits">{hits.length ? hits.map((s) => <button key={s.name} onClick={() => take(s.name)}><b>{s.name}</b> {s.description}</button>) : <span>No market matches.</span>}</span>}</span>;
}
type View = 'all' | 'open' | 'one' | 'mine' | 'tips' | 'rates';
export function AnalyticsPage({ onClose, start }: { onClose: () => void; start?: View }) {
  const chart = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.symbol || 'AUS200'), list = useStore((s) => s.settings.watchlist), tz = useStore((s) => s.settings.timezone), replay = useStore((s) => s.workspace.replay?.active), limit = useStore((s) => s.settings.trading.maxRiskPct);
  const [view, setView] = useState<View>(start ?? 'all'), [picked, setPicked] = useState<string | null>(null), symbol = picked ?? chart, digits = useStore((s) => s.symbols.find((x) => x.name === symbol)?.digits) ?? 2, live = useStore((s) => s.prices[symbol]), first = useRef(true), page = useRef<HTMLDivElement>(null);
  const show = (v: View) => { setView(v); page.current?.scrollTo(0, 0); }, look = (s: string) => { setPicked(s); show('one'); };
  useEffect(() => { if (first.current) { first.current = false; return; } setPicked(null); show('one'); }, [chart]); // picking a market in the search box at the top shows it here
  const one = view === 'one' && !replay, m = useLive<MarketAnalytics>(one ? `/api/analytics?symbol=${encodeURIComponent(symbol)}` : null, 60), a = useLive<AccountAnalytics>(view === 'mine' && !replay ? '/api/analytics/account' : null, 60);
  const row = useLive<{ row: MarketRow | null }>(one ? `/api/analytics/row?symbol=${encodeURIComponent(symbol)}` : null, 120), alike = useLive<{ partners: Partners | null }>(one && m ? `/api/analytics/alike?symbol=${encodeURIComponent(symbol)}` : null, 600);
  const candles = useLive<Candle[]>(one && m?.range ? `/api/candles?symbol=${encodeURIComponent(symbol)}&tf=15m&count=70` : null, 60);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const markets = [...new Set([symbol, chart, ...list])].slice(0, 14);
  return (
    <div className="dash an" role="region" aria-label="Analytics" ref={page}>
      <div className="an-top">
        <div className="seg an-views" role="group" aria-label="What to look at">{([['all', 'All markets'], ...(IS_DEMO ? [] : [['open', 'Before the open'] as [View, string]]), ['one', 'One market'], ['rates', 'Rates and dates'], ['mine', 'My trades'], ['tips', '15 models']] as [View, string][]).map(([v, t]) => <button key={v} className={view === v ? 'on' : ''} aria-pressed={view === v} onClick={() => show(v)}>{t}</button>)}</div>
        {(view === 'one' || view === 'tips') && !replay && <><h1>{symbol}</h1><span className="mono an-live">{live !== undefined ? live.toFixed(digits) : ''}</span>
          <div className="an-markets" role="group" aria-label="Market">{markets.map((s) => <button key={s} className={s === symbol ? 'on' : ''} aria-pressed={s === symbol} onClick={() => setPicked(s)}>{s}</button>)}</div>
          <MarketPick look={view === 'tips' ? setPicked : look} />
          <button onClick={() => { if (symbol !== chart) setSymbol(symbol); onClose(); }}>Open on the chart</button></>}
      </div>
      {replay ? <div className="an-note">This page looks at live markets, so it is hidden during replay.</div> : <>
        {view === 'all' && <MarketsPart look={look} />}
        {view === 'one' && <div className="an-gridwrap">
          {m?.error && <div className="an-note err">{m.error}</div>}
          {m?.note && <div className="an-note">{m.note}</div>}
          {!m && <><Section className="an-a w-6" title="Is it busy or quiet?" answer={`Reading about a year of ${symbol} candles. The first time takes about 10 seconds.`}><Waiting rows={6} /></Section><Section className="an-b w-6" title="How far has it moved today?"><Waiting rows={7} /></Section></>}
          {m && !m.error && <GlancePart m={m} row={row?.row} partners={alike?.partners} digits={digits} symbol={symbol} />}
          {m?.range && <RangePart r={m.range} to={m.rangeTo} candles={Array.isArray(candles) ? candles : null} digits={digits} />}
          {m && <StandingPart r={row ? row.row : undefined} />}
          {m?.levels && m.levels.length > 0 && !!m.price && <LevelsPart levels={m.levels} digits={digits} price={m.price} />}
          {m?.unusual && (m.unusual.slots.length ? <UnusualPart u={m.unusual} tz={tz} digits={digits} /> : <Section className="an-a w-4" title="Is it busy or quiet?" answer={`Only ${m.unusual.sessions} past days of 15-minute candles, and it needs ${FEW}.`} />)}
          {m && <ProfileMain symbol={symbol} />}
          {m && <PartnersPart p={alike?.partners} loading={!alike} symbol={symbol} look={look} />}
          {m && !m.error && <More key={symbol} what="Stop or target first, how bad one day can get, and the size of its days over the year.">
            {!!m.atr && !!m.price && <TripPart symbol={symbol} atr={m.atr} price={m.price} digits={digits} />}
            <ProfileMore symbol={symbol} />
          </More>}
        </div>}
        {view === 'open' && <BeforeOpenPage />}
        {view === 'rates' && <MacroPart symbol={chart} />}
        {view === 'tips' && <TipsPart symbol={symbol} digits={digits} />}
        {view === 'mine' && <div className="an-gridwrap an-mine">{a ? (a.error ? <Section className="an-e w-4" title="What could I lose right now?" answer={a.error} /> : <><RiskPart d={a} limit={limit} /><BadDayPart d={a.bad ?? null} c={a.currency} /><TradesPart d={a} who="mine" /><More what="Every finished trade as a dot, how you handled them, and the paper trades."><HandledPart d={a} /><TradesPart d={a} who="paper" /></More></>) : <Section className="an-e w-4" title="What could I lose right now?"><Waiting /></Section>}</div>}
      </>}
      {one && m && m.asOf > 0 && <div className="an-end">Finished candles only, up to {formatTime(m.asOf, tz)}. {m.days ? `${m.days} full days since ${formatTime(m.from!, tz).slice(0, 10)} of history.` : ''} It describes what has happened before. It does not say what happens next, and none of it is advice.</div>}
    </div>
  );
}
