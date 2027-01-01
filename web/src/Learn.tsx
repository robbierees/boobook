// The beginners' course: one short lesson at a time, something to touch in each, and a question at the end.
// The lessons and all the sums are in shared/course.ts. Nothing on this page can place an order.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FLAGS, headline, HOLE, HOLE_TOP, raising, RUNGS, trueWidth, ASKS, averageTrade, depositChange, doneLessons, fitOf, followStop, hundred, JUDGED, KINDS, LESSONS, losingRun, nextLesson, planNotes, playTrade, READY, rideEnd, SIGNS, SITUATIONS, TRAITS, WORDS, type Choice, type KindId, type Lesson, type PlayId, type Step } from '../../shared/course';
import { ABOUT, between, day, market, SHARES } from '../../shared/coursedata';
import { closes, crossings, FALLS, fillOf, FLOOR, floorDays, GOLD, macdTries, ORDERS, pc, practice, regular, ROOM, rsiAfter, stretch, STRETCHES, TOP, topDays, VIOLET, BLUE, warm, type Mark, type OrderKind, type Way } from '../../shared/coursescenes';
import { atr, sma } from '../../shared/indicators/math';
import { Plot } from './analyticsKit';
import { BasicChart } from './LearnChart';
import { dateOf, Figure, francChart, RealChart, SHARE_FOOT, WIDE } from './LearnFigures';
import { Series } from './plotkit';
import { setWorkspace, useStore } from './store';

const cash = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-AU')}`;
const pct = (n: number, d = 1) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toFixed(d)}%`;
type Play = { done: () => void };
/** Tells the lesson once the task has been met. */
function useMet(met: boolean, done: () => void) { useEffect(() => { if (met) done(); }, [met]); } // eslint-disable-line react-hooks/exhaustive-deps

function Dial({ name, v, set, lo, hi, step = 1, say }: { name: string; v: number; set: (n: number) => void; lo: number; hi: number; step?: number; say?: string }) {
  return <label className="ln-dial"><span>{name}<b className="mono">{say ?? v}</b></span><input type="range" min={lo} max={hi} step={step} value={v} onChange={(e) => set(Number(e.target.value))} /></label>;
}
const Big = ({ name, children, tone = '' }: { name: string; children: ReactNode; tone?: string }) => <div className="ln-big"><span>{name}</span><b className={`mono ${tone}`}>{children}</b></div>;

// ---- the exercises ----

function Leverage({ done }: Play) {
  const [lev, setLev] = useState(5), [move, setMove] = useState(1), ch = depositChange(lev, move); useMet(move === -2 && ch < -50, done);
  return <><Dial name="Borrowed money" v={lev} set={setLev} lo={1} hi={30} say={`${lev} times`} /><Dial name="Price moves" v={move} set={setMove} lo={-5} hi={5} step={0.5} say={pct(move)} />
    <div className="ln-bigs"><Big name="You control">{cash(1000 * lev)}</Big><Big name="You make or lose" tone={ch < 0 ? 'down' : ch > 0 ? 'up' : ''}>{cash(10 * ch)}</Big><Big name="Left of your $1,000">{cash(1000 + 10 * ch)}</Big></div>
    <div className="ln-meter" aria-hidden="true"><i className={ch < 0 ? 'bad' : ''} style={{ width: `${Math.min(100, (100 + ch) / 2.5)}%` }} /></div>
    <p className="ln-small">{ch <= -100 ? 'All of it is gone. In Australia an ordinary client cannot lose more than the account holds, but you can lose all of that.' : ch <= -50 ? 'The broker may close the trade for you before it gets this far.' : 'The same move, multiplied by how much you borrowed.'}</p></>;
}
function Build({ done }: Play) {
  const [c, setC] = useState({ open: 102, high: 105, low: 101, close: 103 }), fix = (x: typeof c) => setC({ ...x, high: Math.max(x.high, x.open, x.close), low: Math.min(x.low, x.open, x.close) }); useMet(c.open === 100 && c.low === 96 && c.close === 104, done);
  const d = (name: string, key: keyof typeof c) => <Dial name={name} v={c[key]} set={(n) => fix(key === 'high' ? { ...c, high: Math.max(n, c.open, c.close) } : key === 'low' ? { ...c, low: Math.min(n, c.open, c.close) } : { ...c, [key]: n })} lo={94} hi={108} />;
  return <div className="ln-two"><RealChart k={[{ time: 0, volume: 1, ...c }]} secret="Your candle" range={[93, 109]} label="The candle you are building" note="An example to practise on." height={300} />
    <div>{d('Open (first price)', 'open')}{d('High', 'high')}{d('Low', 'low')}{d('Close (last price)', 'close')}<p className="ln-small">{c.close > c.open ? 'It closed higher than it opened, so it is an up candle (blue here).' : c.close < c.open ? 'It closed lower than it opened, so it is a down candle (white here).' : 'It closed where it opened. Nobody won.'}</p></div></div>;
}
const WAYS: [Way, string][] = [['up', 'Up'], ['side', 'Sideways'], ['down', 'Down']];
function Trend({ done }: Play) {
  const [n, setN] = useState(() => Math.floor(Math.random() * STRETCHES.length)), [run, setRun] = useState(0), [said, setSaid] = useState<Way | null>(null), s = STRETCHES[n % STRETCHES.length], k = stretch(s), real = s.way; useMet(run >= 4, done);
  return <><RealChart id={s.id} k={k} secret={said === null ? 'Which way is it going?' : undefined} bar="Daily, ten weeks" note={said === null ? 'Real prices. The market and dates are shown after you answer.' : undefined} height={320} />
    <div className="ln-btns">{WAYS.map(([w, name]) => <button key={w} disabled={said !== null} className={said !== null && w === real ? 'right' : said === w ? 'wrong' : ''} onClick={() => { setSaid(w); setRun(w === real ? run + 1 : 0); }}>{name}</button>)}{said !== null && <button className="ln-go" onClick={() => { setSaid(null); setN(n + 1); }}>Next chart</button>}</div>
    <p className="ln-small" aria-live="polite">{said === null ? `${run} right in a row.` : `${said === real ? 'Right. ' : ''}${real === 'side' ? 'It is sideways. It ended close to where it began.' : `It is going ${real}. It ${real === 'up' ? 'rose' : 'fell'} ${Math.abs(pc(k[0].open, k[k.length - 1].close)).toFixed(0)}% over the ten weeks.`}${said === real ? ` ${run} right in a row.` : ''}`}</p></>;
}
function Floor({ done }: Play) {
  const [at, setAt] = useState<number | null>(null), [later, setLater] = useState(false), d = useMemo(floorDays, []), ok = at !== null && at >= FLOOR.lo - 250 && at <= FLOOR.hi + 250; useMet(ok, done);
  return <><RealChart id="btc" k={later ? d.all : d.held} room={later ? 0 : d.all.length - d.held.length} tap={ok ? undefined : setAt} range={[3000, 17300]} bands={ok ? [{ lo: FLOOR.lo, hi: FLOOR.hi, t: later ? '' : 'Support', tone: 'good' }] : []} lines={at !== null && !ok ? [{ at, t: 'You tapped here' }] : []} />
    <div className="ln-btns">{!ok ? <button onClick={() => setAt((FLOOR.lo + FLOOR.hi) / 2)}>Show me</button> : <button onClick={() => setLater(!later)}>{later ? 'Go back to 12 November' : 'Show the next month'}</button>}</div>
    <p className="ln-small" aria-live="polite">{at === null ? 'Look for the height where the big falls stopped.' : !ok ? (at > FLOOR.hi ? 'Too high. Look at where the falls stopped.' : 'Too low. Price had not been down there.') : later ? 'It closed below the support in the middle of November and kept falling.' : 'That is it. February, June and August all turned up from here.'}</p></>;
}
function Spread({ done }: Play) {
  const [mid, setMid] = useState(5000), [paid, setPaid] = useState<number | null>(null), bid = mid - 1, ask = mid + 1, now = paid === null ? 0 : bid - paid; useMet(paid !== null && now >= 0, done);
  return <><div className="ln-quote"><div><span>Sell at</span><b className="mono">{bid}</b></div><div><span>The gap</span><b className="mono">2</b></div><div><span>Buy at</span><b className="mono">{ask}</b></div></div>
    {paid === null ? <div className="ln-btns"><button className="ln-go" onClick={() => setPaid(ask)}>Buy</button></div> : <><Dial name="Price moves to" v={mid} set={setMid} lo={4990} hi={5010} /><div className="ln-bigs"><Big name="You bought at">{paid}</Big><Big name="You could sell at">{bid}</Big><Big name="You are" tone={now < 0 ? 'down' : now > 0 ? 'up' : ''}>{now > 0 ? '+' : ''}{now} points</Big></div></>}</>;
}
const ORDER_NAMES: [OrderKind, string][] = [['market', 'Market order'], ['limit', 'Limit order'], ['stop', 'Stop order']];
function Orders({ done }: Play) {
  const [kind, setKind] = useState<OrderKind | null>(null), [seen, setSeen] = useState<OrderKind[]>([]), k = useMemo(() => between('btc', ORDERS.from, ORDERS.to), []), now = k.findIndex((c) => c.time === day(ORDERS.now)), next = k.slice(now + 1), last = k[now].close; useMet(seen.length === 3, done);
  const ask = kind === 'limit' ? 8900 : kind === 'stop' ? 9500 : last, fill = kind ? fillOf(kind, ask, next) : null, end = k[k.length - 1].close, pick = (x: OrderKind) => { setKind(x); setSeen(seen.includes(x) ? seen : [...seen, x]); };
  return <><RealChart id="btc" k={kind ? k : k.slice(0, now + 1)} room={kind ? 0 : next.length} range={[8800, 12500]} lines={kind && kind !== 'market' ? [{ at: ask, t: kind === 'limit' ? 'Limit: buy at 8,900 or lower' : 'Stop: buy if it reaches 9,500' }] : []} marks={[...(kind ? [] : [{ i: now, at: k[now].high, t: 'You are here' }]), ...(fill ? [{ i: now + 1 + fill.at, at: k[now + 1 + fill.at].low, t: `Bought at ${Math.round(fill.price).toLocaleString('en-AU')}`, where: 'below' as const, tone: 'good' as const }] : [])]} height={340} />
    <div className="ln-btns">{ORDER_NAMES.map(([x, n]) => <button key={x} className={kind === x ? 'on' : ''} onClick={() => pick(x)}>{seen.includes(x) ? '✓ ' : ''}{n}</button>)}</div>
    {kind && <div className="ln-bigs"><Big name="Filled">{fill ? dateOf(next[fill.at].time, false) : 'Never'}</Big><Big name="Price paid">{fill ? Math.round(fill.price).toLocaleString('en-AU') : 'None'}</Big><Big name={`By ${dateOf(k[k.length - 1].time, false)}`} tone={fill ? 'up' : ''}>{fill ? pct(pc(fill.price, end)) : 'Missed it'}</Big></div>}</>;
}
function Stop({ done }: Play) {
  const [seen, setSeen] = useState<{ with?: boolean; without?: boolean }>({}), [now, setNow] = useState<'with' | 'without' | null>(null), k = useMemo(topDays, []), a = k.findIndex((c) => c.time === day(TOP.bought)), buy = k[a].close, stop = buy * (1 - TOP.stopPct / 100), cut = k.findIndex((c, i) => i > a && c.low <= stop), out = Math.min(k[cut].open, stop); useMet(!!seen.with && !!seen.without, done);
  const go = (w: 'with' | 'without') => { setNow(w); setSeen({ ...seen, [w]: true }); }, shown = now === null ? a + 1 : now === 'with' ? cut + 1 : k.length, lost = now === 'with' ? pc(buy, out) : pc(buy, k[k.length - 1].close);
  return <><RealChart id="btc" k={k.slice(0, shown)} room={now === 'without' ? 0 : 14} lines={now === 'without' ? [] : [{ at: stop, t: `Your stop, ${TOP.stopPct}% below`, tone: 'bad', right: true }]} marks={[{ i: a, at: k[a].high, t: 'You buy' }, ...(now === 'with' ? [{ i: cut, at: k[cut].low, t: `Stopped out on ${dateOf(k[cut].time, false)}`, where: 'below' as const, tone: 'bad' as const }] : now === 'without' ? [{ i: k.length - 1, at: k[k.length - 1].low, t: 'Still holding', where: 'left' as const, tone: 'bad' as const }] : [])]} />
    <div className="ln-btns"><button className={now === 'with' ? 'on' : ''} onClick={() => go('with')}>{seen.with ? '✓ ' : ''}With a stop</button><button className={now === 'without' ? 'on' : ''} onClick={() => go('without')}>{seen.without ? '✓ ' : ''}Without a stop</button></div>
    {now && <div className="ln-bigs"><Big name="Result, no borrowed money" tone="down">{pct(lost, 0)}</Big><Big name="On $1,000" tone="down">{cash(10 * lost)}</Big><Big name="How long">{Math.round((k[now === 'with' ? cut : k.length - 1].time - k[a].time) / 86400)} days</Big></div>}</>;
}
function Gap({ done }: Play) {
  const [open, setOpen] = useState(false); useMet(open, done);
  return <>{francChart(open)}{open ? <div className="ln-bigs"><Big name="Planned loss">-0.5%</Big><Big name="Next official rate" tone="down">{pct(pc(1.201, 1.028))}</Big><Big name="With 10 times borrowed" tone="down">All of it</Big></div> : <div className="ln-btns"><button className="ln-go" onClick={() => setOpen(true)}>Show the next day</button></div>}</>;
}
function Hold({ done }: Play) {
  const [lev, setLev] = useState(2), [days, setDays] = useState(10), cost = (1000 * lev * 0.07 * days) / 365; useMet(cost > 100, done);
  return <><Dial name="Borrowed money" v={lev} set={setLev} lo={1} hi={20} say={`${lev} times`} /><Dial name="Nights held" v={days} set={setDays} lo={1} hi={180} />
    <div className="ln-bigs"><Big name="You control">{cash(1000 * lev)}</Big><Big name="Overnight cost" tone="down">{cash(-cost)}</Big><Big name="Of your $1,000" tone="down">{pct(-cost / 10)}</Big></div><p className="ln-small">{cash(1000 * lev)} × 7% ÷ 365 × {days} nights. Price has to move {(cost / (10 * lev)).toFixed(1)}% your way just to cover it.</p></>;
}
function Size({ done }: Play) {
  const [size, setSize] = useState(5000), [far, setFar] = useState(5), lose = (size * far) / 100; useMet(far === 10 && lose === 100, done);
  return <><div className="ln-bigs"><Big name="The stop is">{far}% away</Big><Big name="If the stop is hit" tone="down">{pct(-lose / 100)} ({cash(-lose)})</Big><Big name="Your limit">-1.0% ({cash(-100)})</Big></div>
    <Dial name="Size of the trade" v={size} set={setSize} lo={250} hi={8000} step={250} say={cash(size)} />
    <p className="ln-small" aria-live="polite">{lose > 100 ? 'Too big. You would lose more than 1%.' : lose < 100 ? 'Under 1%. Bring it up to exactly $100 to see the sum.' : far === 5 ? <>Right: $100 ÷ 5% = $2,000. <button onClick={() => setFar(10)}>Now move the stop to 10%</button></> : 'Right: $100 ÷ 10% = $1,000.'}</p></>;
}
function Streak({ done }: Play) {
  const [risk, setRisk] = useState<number | null>(null), seen = useRef(new Set<number>()), [ok, setOk] = useState(false); useMet(ok, done);
  const r = losingRun(risk ?? 1, 10), pick = (n: number) => { setRisk(n); seen.current.add(n); setOk(seen.current.has(1) && seen.current.has(10)); };
  return <><div className="ln-btns">{[1, 2, 5, 10].map((n) => <button key={n} className={risk === n ? 'on' : ''} onClick={() => pick(n)}>Lose {n}% each time</button>)}</div>
    {risk !== null && <><div className="ln-steps" role="img" aria-label={`After ten losses ${r.left.toFixed(0)}% is left`}>{r.steps.map((s, i) => <i key={i} style={{ height: `${s}%` }} />)}</div><div className="ln-bigs"><Big name="Left of $10,000">{cash(100 * r.left)}</Big><Big name="Lost" tone="down">{pct(r.left - 100, 0)}</Big><Big name="Needed to get back">{pct(r.need, 0)}</Big></div></>}</>;
}
function Edge({ done }: Play) {
  const [win, setWin] = useState(50), [size, setSize] = useState(1), [run, setRun] = useState<{ v: number[]; n: number } | null>(null), avg = averageTrade(win, size), [ok, setOk] = useState(false); useMet(ok, done);
  const go = () => { setRun({ v: hundred(win, size, Math.floor(Math.random() * 1e9)), n: (run?.n ?? 0) + 1 }); if (win < 50 && avg > 0) setOk(true); }, end = run?.v.at(-1) ?? 100;
  return <><Dial name="How often you win" v={win} set={(n) => { setWin(n); setRun(null); }} lo={20} hi={90} step={5} say={`${win} in 100`} /><Dial name="A win makes" v={size} set={(n) => { setSize(n); setRun(null); }} lo={0.2} hi={4} step={0.2} say={`${size.toFixed(1)}%`} />
    <div className="ln-bigs"><Big name="A loss costs">1.0%</Big><Big name="Average per trade" tone={avg < -1e-9 ? 'down' : avg > 1e-9 ? 'up' : ''}>{pct(Math.abs(avg) < 1e-9 ? 0 : avg, 2)}</Big>{run && <Big name="After 100 trades" tone={end < 100 ? 'down' : 'up'}>{pct(end - 100, 0)}</Big>}</div>
    <div className="ln-btns"><button className="ln-go" onClick={go}>{run ? 'Run another 100' : 'Run 100 trades'}</button></div>
    {run && <Series v={run.v} at={[100]} label="The account over 100 random trades" tone={end < 100 ? 'down' : 'up'} height={150} say={(n) => n.toFixed(0)} ends={['Start = 100', '100 trades']} />}<p className="ln-small">Trading costs are left out here. In real life they pull the line down a little.</p></>;
}
/** One card at a time, two answers, and the reason. */
function Sort({ cards, yes, no, done }: Play & { cards: { t: string; yes: boolean; why: string }[]; yes: string; no: string }) {
  const [i, setI] = useState(0), [said, setSaid] = useState<boolean | null>(null), [right, setRight] = useState(0), c = cards[i], last = i === cards.length - 1; useMet(last && said !== null, done);
  return <><div className="ln-card"><span>{i + 1} of {cards.length}</span><b>{c.t}</b></div>
    <div className="ln-btns">{[true, false].map((v) => <button key={String(v)} disabled={said !== null} className={said !== null && v === c.yes ? 'right' : said === v ? 'wrong' : ''} onClick={() => { setSaid(v); if (v === c.yes) setRight(right + 1); }}>{v ? yes : no}</button>)}</div>
    {said !== null && <p className="ln-small" aria-live="polite">{said === c.yes ? 'Yes. ' : 'Not this time. '}{c.why} {last ? <b>You got {right} of {cards.length}.</b> : <button onClick={() => { setSaid(null); setI(i + 1); }}>Next one</button>}</p>}</>;
}
function Trade({ done }: Play) {
  const [seed, setSeed] = useState(() => 1 + Math.floor(Math.random() * 1e6)), [side, setSide] = useState<'buy' | 'sell' | null>(null), [far, setFar] = useState<number | null>(null), [aim, setAim] = useState<number | null>(null), [shown, setShown] = useState(0), [going, setGoing] = useState(false), [n, setN] = useState(0); useMet(n >= 2, done);
  const { id, past, next } = useMemo(() => practice(seed), [seed]), entry = past[past.length - 1].close, usual = past.slice(-14).reduce((a, c) => a + c.high - c.low, 0) / 14, step = id === 'eur' ? 0.1 : 0.5, snap = (x: number) => Math.max(step, Math.round(x / step) * step), day1 = (100 * usual) / entry, stopPct = far ?? snap(day1 * 1.5), aimPct = aim ?? snap(day1 * 3), s = side === 'sell' ? -1 : 1, stop = entry * (1 - (s * stopPct) / 100), target = entry * (1 + (s * aimPct) / 100), res = playTrade(next, side ?? 'buy', stop, target), over = !going && shown > 0;
  useEffect(() => {
    if (!going) return; const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, end = res.at + 1;
    if (still || shown >= end) { setShown(end); setGoing(false); setN((x) => x + 1); return; }
    const t = window.setTimeout(() => setShown(shown + 1), 130); return () => window.clearTimeout(t);
  }, [going, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const made = (s * pc(entry, res.price)) / stopPct, all = [...past, ...next.slice(0, shown)], again = () => { setSeed(seed + 1); setSide(null); setFar(null); setAim(null); setShown(0); };
  return <><RealChart id={id} k={all} secret={over ? undefined : 'A real market from the past'} base={entry} room={Math.max(5, 26 - shown)} lines={side ? [{ at: target, t: 'Target', tone: 'good' as const }, { at: entry, t: side === 'buy' ? 'You buy' : 'You sell' }, { at: stop, t: 'Stop', tone: 'bad' as const }] : []} note={over ? undefined : 'Real prices, shown as per cent from the last close. The name and dates appear at the end.'} height={380} />
    {!shown && !going ? <><div className="ln-btns"><button className={side === 'buy' ? 'on' : ''} onClick={() => setSide('buy')}>Buy</button><button className={side === 'sell' ? 'on' : ''} onClick={() => setSide('sell')}>Sell</button><button onClick={again}>No trade here, next market</button></div>
      {side && <><Dial name="Stop" v={stopPct} set={setFar} lo={step} hi={snap(day1 * 6)} step={step} say={`${stopPct.toFixed(1)}% away`} /><Dial name="Target" v={aimPct} set={setAim} lo={step} hi={snap(day1 * 12)} step={step} say={`${aimPct.toFixed(1)}% away`} />
        <div className="ln-bigs"><Big name="You could lose" tone="down">-1.0% ({cash(-100)})</Big><Big name="You could make" tone="up">{pct(aimPct / stopPct)} ({cash((100 * aimPct) / stopPct)})</Big><Big name="Size of the trade">{cash(10000 / stopPct)}</Big></div><div className="ln-btns"><button className="ln-go" onClick={() => setGoing(true)}>Play</button></div></>}</>
      : over ? <><div className="ln-bigs"><Big name="It ended">{res.how === 'stop' ? 'At your stop' : res.how === 'target' ? 'At your target' : 'Time ran out'}</Big><Big name="Your account" tone={made < 0 ? 'down' : 'up'}>{pct(made, 2)} ({cash(100 * made)})</Big><Big name="It was">{ABOUT[id].name}</Big></div>
        <ul className="ln-notes">{planNotes(side!, entry, stop, target, usual).map((x) => <li key={x.t}><b>{x.ok ? '✓' : '!'}</b>{x.t}</li>)}</ul><div className="ln-btns"><button className="ln-go" onClick={again}>Another trade</button></div></>
        : <p className="ln-small" aria-live="polite">Playing. There is nothing to do now but wait.</p>}</>;
}
// ---- indicators ----
function Average({ done }: Play) {
  const [n, setN] = useState(30), seen = useRef({ short: false, long: false }), [ok, setOk] = useState(false); useMet(ok, done);
  const w = useMemo(() => warm('btc', '2023-09-01', '2024-06-30', (k) => [sma(closes(k), n)]), [n]), v = w.v[0], top = w.k.reduce((m, c, i) => (c.close > w.k[m].close ? i : m), 0), turn = v.findIndex((x, i) => i > top && x < v[i - 1]), x = crossings(w.k, v);
  const set = (m: number) => { setN(m); if (m <= 10) seen.current.short = true; if (m >= 60) seen.current.long = true; if (seen.current.short && seen.current.long) setOk(true); };
  return <><RealChart id="btc" k={w.k} over={[{ v, name: `${n}-day average`, color: GOLD }]} marks={turn > 0 ? [{ i: turn, at: v[turn], t: 'The average turns down', where: 'below', tone: 'key' }] : []} height={360} />
    <Dial name="Length of the average" v={n} set={set} lo={5} hi={100} say={`${n} days`} /><div className="ln-bigs"><Big name="Times price crossed it">{x}</Big><Big name="Turned down after the top by">{turn > 0 ? `${turn - top} days` : 'It did not turn'}</Big></div></>;
}
const Pick = ({ v, set, seen, names }: { v: number; set: (n: number) => void; seen: number[]; names: string[] }) => <div className="ln-btns">{names.map((n, i) => <button key={n} className={v === i ? 'on' : ''} onClick={() => set(i)}>{seen.includes(i) ? '✓ ' : ''}{n}</button>)}</div>;
/** Two markets to compare: done once both have been looked at. */
function useBoth(done: () => void): [number, (n: number) => void, number[]] { const [v, setV] = useState(0), [seen, setSeen] = useState([0]); useMet(seen.length > 1, done); return [v, (n) => { setV(n); setSeen((s) => (s.includes(n) ? s : [...s, n])); }, seen]; }
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);
const DUO = [['btc', '2020-10-01', '2021-03-01'], ['eur', '2023-11-01', '2024-08-01']] as const, DUO_NAMES = ['Trending: Bitcoin, 2020 to 2021', 'Sideways: EUR/USD, 2023 to 2024'];
function Rsi({ done }: Play) {
  const [v, set, seen] = useBoth(done), r = useMemo(() => rsiAfter(DUO[v][0], DUO[v][1], DUO[v][2]), [v]), hi = r.hits.filter((h) => h.high), lo = r.hits.filter((h) => !h.high), fall = hi.filter((h) => h.after < 0).length;
  return <><Pick v={v} set={set} seen={seen} names={DUO_NAMES} /><RealChart id={DUO[v][0]} k={r.k} marks={r.hits.map((h, n) => ({ i: h.i, at: h.high ? r.k[h.i].high : r.k[h.i].low, t: ' '.repeat(n), where: h.high ? 'above' : 'below', tone: h.high ? 'bad' : 'good' }) as Mark)} label="Price with the days RSI became overbought or oversold" pane={{ name: 'RSI 14', lines: [{ v: r.v, color: VIOLET, name: 'RSI' }], guides: [30, 70], lo: 10, hi: 95, digits: 0, shade: true }} height={400} />
    <div className="ln-bigs"><Big name="Times it became overbought">{hi.length}</Big><Big name="Price lower 20 days later">{fall} of {hi.length}</Big><Big name="Average 20 days later" tone={mean(hi.map((h) => h.after)) < 0 ? 'down' : 'up'}>{pct(mean(hi.map((h) => h.after)))}</Big>{lo.length > 0 && <Big name={`After oversold (${lo.length})`} tone={mean(lo.map((h) => h.after)) < 0 ? 'down' : 'up'}>{pct(mean(lo.map((h) => h.after)))}</Big>}</div><p className="ln-small">Two short stretches, chosen to show the difference. They are too few to prove a rule.</p></>;
}
function Macd({ done }: Play) {
  const [v, set, seen] = useBoth(done), r = useMemo(() => macdTries(DUO[v][0], DUO[v][1], DUO[v][2]), [v]), won = r.tries.filter((t) => t.pct > 0).length, d = ABOUT[DUO[v][0]].digits;
  return <><Pick v={v} set={set} seen={seen} names={DUO_NAMES} /><RealChart id={DUO[v][0]} k={r.k} spans={r.tries.map((t) => ({ a: t.a, z: t.z, good: t.pct > 0 }))} pane={{ name: 'MACD 12, 26, 9', lines: [{ v: r.line, color: BLUE, name: 'MACD' }, { v: r.signal, color: GOLD, name: 'Signal' }], bars: r.bars, guides: [0], digits: d }} height={400} />
    <div className="ln-bigs"><Big name="Trades">{r.tries.length}</Big><Big name="Made money">{won} of {r.tries.length}</Big><Big name="Best">{pct(Math.max(...r.tries.map((t) => t.pct)))}</Big><Big name="Average" tone={mean(r.tries.map((t) => t.pct)) < 0 ? 'down' : 'up'}>{pct(mean(r.tries.map((t) => t.pct)))}</Big></div></>;
}
function Atr({ done }: Play) {
  const [m, setM] = useState(0.5), w = useMemo(() => warm(ROOM.id, ROOM.from, ROOM.to, (k) => [atr(k, 14)]), []), a = w.k.findIndex((c) => c.time === day(ROOM.bought)), buy = w.k[a].close, one = w.v[0][a], stop = buy - m * one, hit = w.k.findIndex((c, i) => i > a && c.low <= stop), end = w.k[w.k.length - 1].close; useMet(hit < 0, done);
  return <><RealChart id={ROOM.id} k={w.k} lines={[{ at: stop, t: `Stop: ${m} × ATR below`, tone: 'bad', right: true }]} marks={[{ i: a, at: w.k[a].high, t: 'You buy' }, ...(hit > 0 ? [{ i: hit, at: stop, t: `Stopped out on ${dateOf(w.k[hit].time, false)}`, where: 'below' as const, tone: 'bad' as const }] : [{ i: w.k.length - 1, at: w.k[w.k.length - 1].high, t: 'Still in', tone: 'good' as const }])]} range={[buy - 3.2 * one, buy]} height={360} />
    <Dial name="Stop distance" v={m} set={setM} lo={0.5} hi={3} step={0.25} say={`${m} ATR (${((100 * m * one) / buy).toFixed(1)}%)`} /><div className="ln-bigs"><Big name="ATR when you bought">{((100 * one) / buy).toFixed(1)}%</Big><Big name="The trade" tone={hit > 0 ? 'down' : 'up'}>{hit > 0 ? pct(pc(buy, stop)) : pct(pc(buy, end))}</Big><Big name="Size to risk 1% of $10,000">{cash(10000 / ((100 * m * one) / buy))}</Big></div></>;
}
function Volume({ done }: Play) {
  const k = useMemo(() => between('btc', '2022-10-01', '2022-12-20'), []), top = k.reduce((m, c, i) => (c.volume > k[m].volume ? i : m), 0), [at, setAt] = useState<number | null>(null), ok = at !== null && Math.abs(at - top) <= 1; useMet(ok, done);
  return <><RealChart id="btc" k={k} tap={ok ? undefined : (_, i) => setAt(i)} pick={ok ? top : at} pane={{ name: 'Volume, bitcoin traded on Bitstamp', lines: [], bars: k.map((c) => c.volume), lo: 0, digits: 0 }} height={400} />
    {!ok && <div className="ln-btns"><button onClick={() => setAt(top)}>Show me</button></div>}<p className="ln-small" aria-live="polite">{at === null ? 'The bars underneath show volume.' : ok ? `${dateOf(k[top].time)}: ${Math.round(k[top].volume).toLocaleString('en-AU')} bitcoin traded, and price moved ${pct(pc(k[top - 1].close, k[top].close))}.` : `${dateOf(k[at].time)}: ${Math.round(k[at].volume).toLocaleString('en-AU')}. There is a busier day.`}</p></>;
}
function Ready({ done }: Play) {
  const [on, setOn] = useState<boolean[]>(() => READY.map(() => false)), [read, setRead] = useState(false), n = on.filter(Boolean).length; useMet(read, done);
  return <><div className="ln-list">{READY.map((t, i) => <label key={t}><input type="checkbox" checked={on[i]} onChange={() => setOn(on.map((v, k) => (k === i ? !v : v)))} /><span>{t}</span></label>)}</div>
    {read ? <p className="ln-small" aria-live="polite">{n === READY.length ? 'All of them. Start with the smallest size there is, and keep to your plan.' : `${n} of ${READY.length}. Stay on practice money until the rest are true.`}</p> : <div className="ln-btns"><button className="ln-go" onClick={() => setRead(true)}>I have read them</button></div>}</>;
}
const typeCard = (id: KindId, head: string) => <div className="ln-type"><span>{head}</span><b>{KINDS[id].name}</b><dl><div><dt>Holds for</dt><dd>{KINDS[id].holds}</dd></div><div><dt>Time it takes</dt><dd>{KINDS[id].time}</dd></div><div><dt>What it asks of you</dt><dd>{KINDS[id].needs}</dd></div></dl></div>;
/** Eight questions, then the way that fits and the habits to watch. Only the result is kept. */
function Kind({ done }: Play) {
  const [picks, setPicks] = useState<number[]>([]), i = picks.length, over = i >= ASKS.length, fit = over ? fitOf(picks) : null; useMet(over, done);
  useEffect(() => { if (fit) setWorkspace((w) => { w.traderKind = fit.best; }); }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!fit) return <><div className="ln-card"><span>{i + 1} of {ASKS.length}</span><b>{ASKS[i].q}</b></div><div className="ln-choices">{ASKS[i].a.map((a, n) => <button key={`${i}${n}`} onClick={() => setPicks([...picks, n])}><b>{'ABCD'[n]}</b><span>{a.t}</span></button>)}</div>{i > 0 && <div className="ln-btns"><button onClick={() => setPicks(picks.slice(0, -1))}>Back one question</button></div>}</>;
  return <>{fit.notYet && <p className="ln-warn"><b>Not with real money yet.</b> You said you need money fairly soon. That is the worst time to trade. Keep learning with pretend money and sort that out first.</p>}
    <div className="ln-two">{typeCard(fit.best, 'Closest to your answers')}{typeCard(fit.next, fit.slower ? 'You leaned this way, but not yet' : 'Next closest')}</div>
    {fit.slower && <p>Your answers leaned towards day trading, but some of the habits below cost day traders the most. A slower way gives you time to work on them.</p>}
    {(fit.best === 'day' || fit.next === 'day') && <p>Remember that day trading is the one most people lose at. Practise it for months before any real money.</p>}
    {fit.traits.length > 0 && <><h3>Watch out for this in yourself</h3><ul className="ln-notes">{fit.traits.map((t) => <li key={t}><b>!</b>{TRAITS[t]}</li>)}</ul></>}
    <div className="ln-btns"><button onClick={() => setPicks([])}>Take it again</button></div></>;
}
function Mind({ done }: Play) {
  const [a, setA] = useState<'sure' | 'flip' | null>(null), [b, setB] = useState<'sure' | 'flip' | null>(null); useMet(!!a && !!b, done);
  const two = (v: typeof a, set: (x: 'sure' | 'flip') => void, sure: string, flip: string) => <div className="ln-btns"><button className={v === 'sure' ? 'on' : ''} disabled={!!v} onClick={() => set('sure')}>{sure}</button><button className={v === 'flip' ? 'on' : ''} disabled={!!v} onClick={() => set('flip')}>{flip}</button></div>;
  return <><div className="ln-card"><span>First</span><b>You are up. Which do you take?</b></div>{two(a, setA, 'Keep $500 for sure', 'Flip a coin: $1,000 or nothing')}
    {a && <><div className="ln-card"><span>Second</span><b>You are down. Which do you take?</b></div>{two(b, setB, 'Lose $500 for sure', 'Flip a coin: lose $1,000 or nothing')}</>}
    {a && b && <p>{a === 'sure' && b === 'flip' ? 'That is what most people choose. You took the safe win, then gambled to avoid the loss. In trading that means closing winners early and hanging on to losers, which is exactly backwards.' : a === 'flip' && b === 'sure' ? 'That is unusual. You let the win ride and accepted the loss. It is how good traders try to act, though it feels different with real money.' : a === 'sure' ? 'You took the certain answer both times. That is careful, and it helps with losses. Watch that you do not close good trades too early.' : 'You gambled both times. Watch that one with losses, because hoping a loser comes back is what hurts most.'} On average the two choices in each pair are worth the same.</p>}</>;
}
function Ride({ done }: Play) {
  const d = useMemo(() => { const all = between('eth', '2020-09-25', '2021-07-15'), a = all.findIndex((c, i) => i >= 20 && c.close > Math.max(...all.slice(i - 20, i).map((x) => x.high))), stops = followStop(all, 20, Math.min(...all.slice(0, 20).map((c) => c.low))), e = rideEnd(all.slice(a + 1), stops.slice(a + 1)); return { all, a, stops, end: { at: e.at + a + 1, price: e.price } }; }, []);
  const [n, setN] = useState(d.a + 1), [sold, setSold] = useState<number | null>(null), over = sold !== null || n > d.end.at, shown = over ? d.end.at + 1 : n, buy = d.all[d.a].close, gain = (p: number) => pc(buy, p), now = d.all[shown - 1].close; useMet(over, done);
  return <><RealChart id="eth" k={d.all.slice(0, shown)} secret={over ? undefined : 'A real market from the past'} base={buy} room={Math.max(6, d.end.at + 4 - shown)} over={[{ v: d.stops.slice(0, shown).map((v, i) => (i < d.a ? NaN : v)), name: 'Stop: lowest price of the last 20 days', color: '#ff5c6c' }]} marks={[{ i: d.a, at: d.all[d.a].low, t: 'You bought', where: 'below' }, ...(sold !== null ? [{ i: sold, at: d.all[sold].high, t: 'You sold' }] : []), ...(over ? [{ i: d.end.at, at: d.all[d.end.at].high, t: 'The plan sold', tone: 'good' as const }] : [])]} height={380} />
    {!over ? <><div className="ln-bigs"><Big name="You are" tone={gain(now) < 0 ? 'down' : 'up'}>{pct(gain(now))}</Big><Big name="If the stop is hit now" tone={gain(d.stops[shown - 1]) < 0 ? 'down' : 'up'}>{pct(gain(d.stops[shown - 1]))}</Big><Big name="Days held">{shown - 1 - d.a}</Big></div><div className="ln-btns"><button className="ln-go" onClick={() => setN(Math.min(d.end.at + 1, n + 12))}>Stay in</button><button onClick={() => setSold(n - 1)}>Sell now</button></div></>
      : <><div className="ln-bigs">{sold !== null && <Big name="You made" tone={gain(d.all[sold].close) < 0 ? 'down' : 'up'}>{pct(gain(d.all[sold].close), 0)}</Big>}<Big name={sold !== null ? 'The plan made' : 'You followed the plan and made'} tone="up">{pct(gain(d.end.price), 0)}</Big></div><p className="ln-small">{sold === null ? 'You gave some back at the end. Trend followers always do, because nobody knows where the top is.' : 'Each dip along the way looked like the end.'}</p></>}</>;
}
function Grow({ done }: Play) {
  const last = new Date(SHARES[SHARES.length - 1].time * 1000).getUTCFullYear(), [from, setFrom] = useState(1990), [years, setYears] = useState(5), len = Math.min(years, last - from), v = useMemo(() => regular(from, len, 200), [from, len]), e = v[v.length - 1]; useMet(len === 5 && e.worth < e.paid, done);
  return <><figure className="rc"><figcaption><b>$200 a month into Australian shares</b><span>{from} to {from + len}</span><span className="rc-key"><i style={{ background: BLUE }} />Worth</span><span className="rc-key"><i style={{ background: '#fff' }} />Put in</span></figcaption><Plot height={260} label={`${cash(e.paid)} put in became ${cash(e.worth)}`}>{(w) => { const top = Math.max(...v.map((x) => Math.max(x.worth, x.paid))), y = (n: number) => 12 + (1 - n / top) * 220, x = (i: number) => (i / (v.length - 1)) * (w - 80), line = (f: (q: (typeof v)[number]) => number) => v.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(f(q)).toFixed(1)}`).join(''); return <g>{[0, 0.5, 1].map((t) => <g key={t} className="rc-tick"><line x1={0} x2={w - 80} y1={y(top * t)} y2={y(top * t)} /><text x={w - 72} y={y(top * t) + 5}>{cash(top * t)}</text></g>)}<path d={line((q) => q.worth)} className="rc-over" stroke={BLUE} style={{ strokeWidth: 2.5 }} /><path d={line((q) => q.paid)} className="rc-over" stroke="#fff" /><text className="rc-date" x={0} y={254}>{from}</text><text className="rc-date" x={w - 80} y={254} textAnchor="end">{from + len}</text></g>; }}</Plot><p className="rc-foot"><span>{SHARE_FOOT.split(' The scale')[0]}</span></p></figure>
    <Dial name="Start in" v={from} set={setFrom} lo={1960} hi={last - 5} /><Dial name="Keep going for" v={years} set={setYears} lo={5} hi={30} step={5} say={`${len} years`} />
    <div className="ln-bigs"><Big name="You put in">{cash(e.paid)}</Big><Big name="It was worth">{cash(e.worth)}</Big><Big name="Difference" tone={e.worth < e.paid ? 'down' : 'up'}>{pct(pc(e.paid, e.worth), 0)}</Big></div></>;
}
function Mix({ done }: Play) {
  const [n, setN] = useState(100), [used, setUsed] = useState(false); useMet(used && (Math.abs(FALLS[1].pct) * n) / 100 < 20, done);
  return <><Dial name="Share of your money in Australian shares" v={n} set={(x) => { setN(x); setUsed(true); }} lo={0} hi={100} step={5} say={`${n}%, and ${100 - n}% in cash`} />
    <table className="rf-table"><thead><tr><th>Real fall</th><th>When</th><th>Shares</th><th>Your mix</th><th>On $10,000</th></tr></thead><tbody>{FALLS.map((f) => <tr key={f.name}><th scope="row">{f.name}</th><td data-h="When">{new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', month: 'short', year: 'numeric' }).format(f.from * 1000)} to {new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', month: 'short', year: 'numeric' }).format(f.to * 1000)}</td><td data-h="Shares" className="mono">{pct(f.pct, 0)}</td><td data-h="Your mix" className="mono down">{pct((f.pct * n) / 100, 0)}</td><td data-h="On $10,000" className="mono down">{cash((100 * f.pct * n) / 100)}</td></tr>)}</tbody></table><p className="rc-foot"><span>OECD share price index for Australia through FRED, monthly averages, without dividends. Cash is counted as unchanged.</span></p></>;
}
/** A hole cutting a layer: the length in the hole stays 20 metres, the layer gets thinner as the hole leans. */
function Width({ done }: Play) {
  const [ang, setAng] = useState(70), t = trueWidth(20, ang); useMet(t < 10, done);
  return <div className="ln-two"><Plot height={300} label={`The hole meets the layer at ${ang} degrees. 20 metres in the hole, ${t.toFixed(1)} metres thick`}>{(w) => { const px = Math.min(9, w / 34), r = (ang * Math.PI) / 180, cx = w / 2, cy = 156, dx = Math.cos(r) * 10 * px, dy = Math.sin(r) * 10 * px, up = (cy - dy - 34) / Math.sin(r), ux = Math.max(8, cx - dx - Math.cos(r) * up), uy = cy - dy - ((cx - dx - ux) / Math.max(0.001, Math.cos(r))) * Math.sin(r), e = 1.25; return <g><rect width={w} height={300} fill="#000" /><rect x={0} y={cy - dy} width={w} height={2 * dy} fill="#6b4a12" /><line x1={0} x2={w} y1={30} y2={30} stroke="#fff" strokeWidth={1.5} /><text className="rc-word" x={6} y={20}>Surface</text>
    <line x1={ux} y1={Math.max(30, uy)} x2={cx + dx * e} y2={cy + dy * e} stroke="#fff" strokeWidth={2} /><line x1={cx - dx} y1={cy - dy} x2={cx + dx} y2={cy + dy} stroke="var(--key)" strokeWidth={6} /><line x1={w - 26} x2={w - 26} y1={cy - dy} y2={cy + dy} stroke="#fff" strokeWidth={1.5} /><text className="rc-word" x={w - 34} y={cy + 5} textAnchor="end">{t.toFixed(1)} m thick</text><text className="rc-word" x={6} y={292}>Gold line: 20 m in the hole. Brown: the layer with metal.</text></g>; }}</Plot>
    <div><Dial name="Angle between hole and layer" v={ang} set={setAng} lo={15} hi={90} say={`${ang}°`} /><div className="ln-bigs"><Big name="Reported length">20 m</Big><Big name="True width">{t.toFixed(1)} m</Big></div><p className="ln-small">{ang >= 85 ? 'Straight through. The two are the same.' : `The layer is ${Math.round((100 * t) / 20)}% of the length reported.`}</p></div></div>;
}
/** One hole, metre by metre: pick the stretch for the headline, then drop the best metre. */
function Cutoff({ done }: Play) {
  const [a, setA] = useState(5), [b, setB] = useState(7), [drop, setDrop] = useState(false), h = headline(a, b, false), x = headline(a, b, true), best = HOLE.indexOf(h.best, a); useMet(drop && h.m >= 10, done);
  return <><Plot height={230} label={`Grams of gold a tonne in each metre from ${HOLE_TOP} metres down: ${HOLE.join(', ')}`}>{(w) => { const st = w / HOLE.length, y = (g: number) => Math.max(3, (Math.sqrt(g) / Math.sqrt(38)) * 150); return <g>{HOLE.map((g, i) => { const on = i >= a && i <= b && !(drop && i === best); return <g key={i}><rect x={i * st + 2} y={176 - y(g)} width={st - 4} height={y(g)} rx={2} fill={on ? 'var(--key)' : '#000'} stroke={on ? 'none' : '#8b95ab'} /><text className="rc-word" x={i * st + st / 2} y={194} textAnchor="middle">{g}</text>{i % (w < 520 ? 4 : 2) === 0 && <text className="rc-word" x={i ? i * st + st / 2 : 2} y={218} textAnchor={i ? 'middle' : 'start'}>{HOLE_TOP + i} m</text>}</g>; })}</g>; }}</Plot>
    <p className="ln-small">Grams of gold a tonne in each metre. The bars are drawn closer in height than they really are, so the small ones can be seen.</p>
    <Dial name="From" v={a} set={(n) => setA(Math.min(n, b - 1))} lo={0} hi={HOLE.length - 2} say={`${HOLE_TOP + a} m`} /><Dial name="To" v={b} set={(n) => setB(Math.max(n, a + 1))} lo={1} hi={HOLE.length - 1} say={`${HOLE_TOP + b + 1} m`} />
    <div className="ln-bigs"><Big name="Your headline">{h.m} m at {h.grade.toFixed(1)} g/t</Big>{drop && <Big name="Without the best metre">{x.m} m at {x.grade.toFixed(1)} g/t</Big>}</div><div className="ln-btns"><button onClick={() => setDrop(!drop)}>{drop ? 'Put the best metre back' : 'Take out the best metre'}</button></div></>;
}
function Runway({ done }: Play) {
  const [raise, setRaise] = useState(0), [cents, setCents] = useState(3), q = raising(1.8, 1.2, raise, cents); useMet(q.quarters >= 4, done);
  return <><Dial name="Money raised" v={raise} set={setRaise} lo={0} hi={8} step={0.5} say={`$${raise} million`} /><Dial name="Price of the new shares" v={cents} set={setCents} lo={1} hi={4} step={0.5} say={`${cents} cents`} />
    <div className="ln-bigs"><Big name="Money lasts">{q.quarters.toFixed(1)} quarters</Big><Big name="Shares on issue">{Math.round(q.shares)} million</Big><Big name="Your 1% is now">{q.yours.toFixed(2)}%</Big></div>
    <p className="ln-small">It has $1.8 million and spends $1.2 million a quarter. {raise === 0 ? 'Without new money that is four and a half months.' : q.yours < 0.6 ? 'More than 4 in every 10 shares are now new ones.' : 'The lower the price, the more new shares it takes.'}</p></>;
}
const PLAYS: Record<PlayId, (p: Play) => ReactNode> = {
  width: Width, cutoff: Cutoff, runway: Runway, flags: (p) => <Sort {...p} cards={FLAGS} yes="Good sign" no="Warning" />, rung: (p) => <Sort {...p} cards={RUNGS} yes="Yes" no="Not yet" />,
  leverage: Leverage, candle: Build, trend: Trend, floor: Floor, spread: Spread, stop: Stop, gap: Gap, size: Size, streak: Streak, edge: Edge, trade: Trade, ready: Ready, kind: Kind, mind: Mind, ride: Ride, grow: Grow, orders: Orders, hold: Hold, average: Average, rsi: Rsi, macd: Macd, atr: Atr, volume: Volume, mix: Mix,
  plan: (p) => <Sort {...p} cards={JUDGED} yes="Followed the plan" no="Broke the plan" />,
  wait: (p) => <Sort {...p} cards={SITUATIONS.map((x) => ({ t: x.t, yes: x.go, why: x.why }))} yes="Go ahead" no="Wait" />, scam: (p) => <Sort {...p} cards={SIGNS.map((x) => ({ t: x.t, yes: x.bad, why: x.why }))} yes="Warning sign" no="Fine" />,
};

// ---- a lesson, one screen at a time ----

function Ask({ choices, done }: { choices: Choice[]; done: () => void }) {
  const [said, setSaid] = useState<number | null>(null), c = said === null ? null : choices[said]; useMet(!!c?.ok, done);
  return <><div className="ln-choices">{choices.map((x, i) => <button key={x.t} className={said === i ? (x.ok ? 'right' : 'wrong') : ''} onClick={() => { if (!c?.ok) setSaid(i); }}>{said === i ? <b>{x.ok ? '✓' : '✕'}</b> : <b>{'ABC'[i]}</b>}<span>{x.t}</span></button>)}</div>{c && <p className="ln-well" aria-live="polite">{c.why}{!c.ok && ' Have another go.'}</p>}</>;
}
function LessonView({ l, n, finish, leave }: { l: Lesson; n: number; finish: () => void; leave: () => void }) {
  const [at, setAt] = useState(0), [met, setMet] = useState<Record<number, boolean>>({}), top = useRef<HTMLHeadingElement>(null), s: Step = l.steps[at], open = s.kind === 'say' || met[at], last = at === l.steps.length - 1, done = () => setMet((m) => ({ ...m, [at]: true }));
  useEffect(() => { top.current?.focus({ preventScroll: true }); top.current?.closest('.dash')?.scrollTo({ top: 0 }); }, [at]);
  const Play = s.kind === 'play' ? PLAYS[s.play] : null;
  return <div className="ln-lesson">
    <div className="ln-where"><button onClick={leave}>All lessons</button><span>Lesson {n}: {l.name}</span></div>
    <div className="ln-dots" role="img" aria-label={`Step ${at + 1} of ${l.steps.length}`}>{l.steps.map((_, i) => <i key={i} className={i <= at ? 'on' : ''} />)}</div>
    <h2 ref={top} tabIndex={-1}>{s.h}</h2>
    {s.kind === 'say' ? <div className={`ln-say${WIDE.has(s.pic) ? ' wide' : ''}`}><div className="ln-pic" key={s.pic}><Figure id={s.pic} /></div><div>{s.text.map((t) => { const m = /^([A-Z][^:.]{2,22}):\s(.+)$/s.exec(t); return <p key={t}>{m ? <><b>{m[1]}</b><br />{m[2][0].toUpperCase() + m[2].slice(1)}</> : t}</p>; })}</div></div> : s.kind === 'play' && s.text.map((t) => <p key={t}>{t}</p>)}
    {s.kind === 'say' && s.source && <p className="ln-small">Source: <a href={s.source.url} target="_blank" rel="noopener noreferrer">{s.source.name}</a></p>}
    {s.kind === 'play' && <div className={`ln-task${met[at] ? ' met' : ''}`}><b>{met[at] ? '✓ Done' : 'Try this'}</b><span>{s.task}</span></div>}
    {Play && <div className="ln-play" key={`${l.id}${at}`}><Play done={done} /></div>}
    {s.kind === 'play' && met[at] && <p className="ln-well" aria-live="polite">{s.well}</p>}
    {s.kind === 'ask' && <Ask key={`${l.id}${at}`} choices={s.choices} done={done} />}
    {last && open && <div className="ln-keep"><span>Remember this</span><b>{l.keep}</b></div>}
    <div className="ln-nav">{at > 0 && <button onClick={() => setAt(at - 1)}>Back</button>}<span className="spacer" />{!open && <button onClick={() => { if (last) leave(); else setAt(at + 1); }}>{last ? 'Leave it for now' : 'Skip this'}</button>}<button className="ln-go" disabled={!open} onClick={() => (last ? finish() : setAt(at + 1))}>{last ? 'Finish lesson' : 'Next'}</button></div>
  </div>;
}

export function LearnPage({ start, onStarted, onClose, onCharts, onPlan }: { /** open this lesson straight away */ start?: string; onStarted?: () => void; onClose: () => void; onCharts: () => void; onPlan: () => void }) {
  const learnt = useStore((s) => s.workspace.learnt), hidden = useStore((s) => s.workspace.hideLearn), kind = useStore((s) => s.workspace.traderKind) as KindId | undefined, [open, setOpen] = useState<string | null>(null), [tab, setTab] = useState<'lessons' | 'chart' | 'words'>('lessons'), [q, setQ] = useState('');
  const n = doneLessons(learnt), next = nextLesson(learnt, kind), i = LESSONS.findIndex((l) => l.id === open), l = LESSONS[i], find = q.trim().toLowerCase(), words = WORDS.filter(([w, t]) => !find || `${w} ${t}`.toLowerCase().includes(find));
  useEffect(() => { if (start && LESSONS.some((x) => x.id === start)) { setTab('lessons'); setOpen(start); } onStarted?.(); }, [start]); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = (id: string) => { setWorkspace((w) => { w.learnt = [...new Set([...(w.learnt || []), id])]; }); setOpen(null); };
  return <div className="dash an ln">
    <div className="an-top"><h1>Learn to trade</h1><div className="seg an-views">{(['lessons', 'chart', 'words'] as const).map((t) => <button key={t} className={tab === t ? 'on' : ''} aria-pressed={tab === t} onClick={() => { setTab(t); setOpen(null); }}>{t === 'lessons' ? 'Lessons' : t === 'chart' ? 'Beginner’s chart' : 'Word list'}</button>)}</div><span className="co-id">{n} of {LESSONS.length} done</span><span className="spacer" /><button onClick={onClose}>Close</button></div>
    {tab === 'chart' ? <BasicChart onCharts={onCharts} /> : tab === 'words' ? <div className="ln-body"><input className="ln-find" aria-label="Find a word" placeholder="Find a word" value={q} onChange={(e) => setQ(e.target.value)} /><dl className="ln-words">{words.map(([w, t]) => <div key={w}><dt>{w}</dt><dd>{t}</dd></div>)}</dl>{!words.length && <p>Not in the list. You can ask the AI what it means.</p>}</div>
      : l ? <LessonView key={l.id} l={l} n={i + 1} finish={() => finish(l.id)} leave={() => setOpen(null)} />
        : <div className="ln-body">
          <div className="ln-hello"><div><h2>{n === 0 ? 'Learn to read a chart and manage risk' : next ? 'Carry on where you left off' : 'You have finished the course'}</h2><p>{next ? `${LESSONS.length} short lessons on real charts. Each one has something to try and a question at the end. Nothing here can place a trade.` : 'Practise on a demo account until following your plan is routine. Every lesson stays open to come back to.'}</p></div>
            {next ? <button className="ln-go" onClick={() => setOpen(next.id)}>{n === 0 ? 'Start lesson 1' : `Next: ${next.name}`}</button> : <div className="ln-btns"><button className="ln-go" onClick={onPlan}>Write my trading plan</button><button onClick={onCharts}>Open the charts</button></div>}</div>
          <div className="ln-progress" role="img" aria-label={`${n} of ${LESSONS.length} lessons done`}><i style={{ width: `${(100 * n) / LESSONS.length}%` }} /></div>
          <p className="ln-warn"><b>Trading can cost you your savings.</b> At least 68% of ordinary Australian clients trading CFDs lost money in 2023 to 2024 (ASIC). Learn first, and only use money you could lose completely.</p>
          {kind && KINDS[kind] && <p className="ln-you"><span>Closest to your answers: <b>{KINDS[kind].name}</b>. {KINDS[kind].needs}</span><button onClick={() => setOpen(KINDS[kind].first)}>Open “{LESSONS.find((x) => x.id === KINDS[kind].first)?.name}”</button></p>}
          <div className="ln-parts">{[...new Set(LESSONS.map((x) => x.part))].map((part) => { const own = LESSONS.filter((x) => x.part === part), got = own.filter((x) => learnt?.includes(x.id)).length; return <section key={part}><h3>{part}<span className="mono">{got}/{own.length}</span></h3><ol className="ln-lessons">{own.map((x) => { const d = learnt?.includes(x.id); return <li key={x.id}><button className={x === next ? 'next' : ''} onClick={() => setOpen(x.id)}><i className={`mono ${d ? 'done' : ''}`}>{d ? '✓' : LESSONS.indexOf(x) + 1}</i><span><b>{x.name}</b><em>{x.about}</em></span><small>{x.mins} min</small></button></li>; })}</ol></section>; })}</div>
          <p className="ln-small">This is general information, not advice about your own money. If trading is causing you stress or debt, the National Debt Helpline is free in Australia on 1800 007 007.</p>
          <label className="ln-hide"><input type="checkbox" checked={!hidden} onChange={() => setWorkspace((w) => { w.hideLearn = !w.hideLearn; })} /><span>Show Learn along the top. It is always under Tools as well.</span></label>
        </div>}
  </div>;
}
