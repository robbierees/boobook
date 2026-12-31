// Fifteen questions the big trading firms put to maths. Thirteen are worked out live here (shared/models.ts), in plain words
// first with the picture and the method behind it; two cannot be done from a broker's prices and say why.
import { MODEL_REFS } from '../../shared/references';
import { RefNote } from './RefNote';
import { useState, type ReactNode } from 'react';
import { chanceAbove, growthAt, kelly, type MarketModels, type Proof, type TradeModels, type Tree, type WideModels } from '../../shared/models';
import { Plot, Section, Waiting, useLive } from './analyticsKit';
import { useStore } from './store';

const p2 = (x: number, d = 2) => `${x.toFixed(d)}%`, sign = (x: number, d = 2) => `${x > 0 ? '+' : ''}${x.toFixed(d)}%`;
/** A line with an optional flat line to compare it with. */
function Line({ v, at, label, zero }: { v: number[]; at?: number[]; label: string; zero?: boolean }) {
  return <Plot height={92} label={label}>{(w) => { const all = [...v, ...(at ?? []), ...(zero ? [0] : [])], lo = Math.min(...all), hi = Math.max(...all), y = (x: number) => 86 - ((x - lo) / (hi - lo || 1)) * 80; return <>
    {at?.map((a, i) => <line key={i} x1={0} x2={w} y1={y(a)} y2={y(a)} stroke="#ffffff" strokeDasharray="4 4" />)}
    <polyline points={v.map((x, i) => `${(i / Math.max(1, v.length - 1)) * w},${y(x)}`).join(' ')} fill="none" stroke="#4cc9ff" strokeWidth={2} /></>; }}</Plot>;
}
function Fan({ f }: { f: NonNullable<MarketModels['forecast']> }) {
  return <Plot height={92} label={`The next five days: ${sign(f.mid)} in the middle, give or take ${p2(f.band)}`}>{(w) => { const path = [{ mid: 0, lo: 0, hi: 0 }, ...f.path], m = Math.max(...path.flatMap((x) => [Math.abs(x.lo), Math.abs(x.hi)])), x = (i: number) => (i / 5) * w, y = (v: number) => 46 - (v / m) * 42; return <>
    <polygon points={[...path.map((p, i) => `${x(i)},${y(p.hi)}`), ...path.map((p, i) => `${x(i)},${y(p.lo)}`).reverse()].join(' ')} fill="#17336b" /><line x1={0} x2={w} y1={46} y2={46} stroke="#ffffff" strokeDasharray="4 4" />
    <polyline points={path.map((p, i) => `${x(i)},${y(p.mid)}`).join(' ')} fill="none" stroke="#4cc9ff" strokeWidth={2} /></>; }}</Plot>;
}
/** The map: the best connected market in the middle, everything else hung from what it moves most like. */
function Map({ t, open }: { t: Tree; open: Set<string> }) {
  const next = (i: number, from: number) => t.links.filter((l) => l[0] === i || l[1] === i).map((l) => (l[0] === i ? l[1] : l[0])).filter((j) => j !== from), leaves = (i: number, from: number): number => { const n = next(i, from); return n.length ? n.reduce((s, j) => s + leaves(j, i), 0) : 1; };
  const at: { i: number; a: number; d: number }[] = [], put = (i: number, from: number, a0: number, a1: number, d: number) => { at.push({ i, a: (a0 + a1) / 2, d }); let a = a0; for (const j of next(i, from)) { const s = ((a1 - a0) * leaves(j, i)) / leaves(i, from); put(j, i, a, a + s, d + 1); a += s; } }; put(t.hub, -1, 0, 2 * Math.PI, 0);
  const deep = Math.max(...at.map((x) => x.d), 1);
  return <Plot height={330} label={`Map of ${t.names.length} markets. ${t.names[t.hub]} is in the middle.`}>{(w) => { const xy = new globalThis.Map(at.map((x) => [x.i, [w / 2 + Math.cos(x.a) * (x.d / deep) * (w / 2 - 62), 165 + Math.sin(x.a) * (x.d / deep) * 145] as const])); return <>
    {t.links.map(([a, b, c]) => { const [x1, y1] = xy.get(a)!, [x2, y2] = xy.get(b)!; return <line key={`${a}-${b}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={c >= 0.5 ? '#4cc9ff' : '#ffffff'} strokeWidth={c >= 0.5 ? 1 + 4 * c : 1} strokeDasharray={c >= 0.5 ? undefined : '4 4'} />; })}
    {t.names.map((n, i) => { const [x, y] = xy.get(i)!, W = n.length * 8.4 + 14; return <g key={n}><rect x={x - W / 2} y={y - 12} width={W} height={24} rx={6} fill={open.has(n) ? '#17336b' : '#000000'} stroke={open.has(n) ? '#4cc9ff' : '#ffffff'} /><text x={x} y={y + 5} textAnchor="middle" fill="#ffffff" fontSize={14} fontWeight={600}>{n}</text></g>; })}</>; }}</Plot>;
}
function Card({ ask, answer, tip, model, how, wide, children }: { ask: string; answer?: ReactNode; tip: string; model: string; how?: ReactNode; wide?: boolean; children?: ReactNode }) {
  return <div className={wide ? 'wide' : ''}><h3>{ask}</h3>{answer && <p className="an-say">{answer}</p>}{children}<p>{tip}</p>
    <details className="an-foot"><summary>{model}</summary><div>{how}{MODEL_REFS[model] && <RefNote r={MODEL_REFS[model]} />}</div></details></div>;
}
const Num = ({ label, value, set, step = 1 }: { label: string; value: string; set: (v: string) => void; step?: number }) => <label className="an-num">{label}<input type="number" inputMode="decimal" step={step} value={value} onChange={(e) => set(e.target.value)} /></label>;

function FinishCard({ m, digits }: { m: MarketModels; digits: number }) {
  const [text, setText] = useState<string | null>(null), [days, setDays] = useState<1 | 5 | 20>(1), f = m.finish, price = useStore((s) => s.prices[m.symbol]) ?? m.price, level = Number(text ?? price?.toFixed(digits)), ok = !!f && !!price && level > 0;
  const c = ok ? Math.round(100 * chanceAbove(price, level, f.size[days])) : 0;
  return <Card ask="Will it finish above my price?" model="Binary option model" tip="If you cannot name the chance, you cannot say a price is cheap. Try your target here before you set it."
    answer={!f ? 'Needs about 400 days of history.' : ok ? <>About <b>{Math.max(1, Math.min(99, c))}%</b> to finish above {level.toFixed(digits)}, <b>{Math.max(1, Math.min(99, 100 - c))}%</b> below.</> : 'Type a price.'}
    how={<>The N(d2) part of the standard option formula, with no view on direction. {f && <>Checked on {f.n} days it was not fitted on: it said {f.said}% and {f.happened}% happened. </>}It is where price finishes, not whether it touches your price on the way, which happens more often.</>}>
    {f && <div className="an-inputs"><Num label="Price" value={text ?? price?.toFixed(digits) ?? ''} step={10 ** -digits} set={setText} /><div className="seg" role="group" aria-label="How far ahead">{([1, 5, 20] as const).map((d) => <button key={d} className={days === d ? 'on' : ''} aria-pressed={days === d} onClick={() => setDays(d)}>{d} {d === 1 ? 'day' : 'days'}</button>)}</div></div>}</Card>;
}
function KellyCard({ t }: { t: TradeModels }) {
  const r = t.record, risk = useStore((s) => s.riskPct), [win, setWin] = useState<string | null>(null), [pays, setPays] = useState<string | null>(null), w = Number(win ?? (r ? (100 * r.win).toFixed(0) : 40)) / 100, b = Number(pays ?? (r ? r.pays.toFixed(1) : 2)), ok = w > 0 && w < 1 && b > 0, k = ok ? kelly(w, b) : 0, need = 100 / (1 + b);
  return <Card ask="How much is too much?" model="Kelly criterion" tip="Even a winning method drains the account when each trade is too big."
    answer={!ok ? 'Type how often you win and what a win pays.' : k === 0 ? <>{r && win === null && pays === null ? (r.whose === 'mine' ? 'On your trades so far' : 'On the paper trades so far, not yours,') : 'With these numbers'} <b>no size wins</b>. You need to win more than <b>{need.toFixed(0)}%</b> of the time.</> : <>{win !== null || pays !== null ? 'With these numbers, ' : r ? (r.whose === 'mine' ? 'On your trades so far, ' : 'On the paper trades so far, not yours, ') : 'Example: '}risking more than <b>{p2(100 * k, 1)}</b> a trade only makes things worse, and at about double that the account shrinks. You risk <b>{p2(risk)}</b>{risk / 100 > k ? ', which is over it' : ''}.</>}
    how={<>{win === null && pays === null ? (r ? `The figures come from ${r.n} finished ${r.whose === 'mine' ? 'trades of yours' : 'paper trades'}.` : 'The starting figures are only an example: 30 finished trades are needed to use your own.') : 'Using the figures you typed.'} At the most it can take, the account would grow about {ok ? p2(growthAt(w, b, k)) : '–'} a trade on average, with very deep falls along the way. Your true win rate is never known exactly, so people who use this take a quarter to a half of it or less. It is arithmetic, not advice.</>}>
    <div className="an-inputs"><Num label="I win, %" value={win ?? (100 * w).toFixed(0)} set={setWin} /><Num label="A win pays, × the risk" value={pays ?? b.toFixed(1)} step={0.1} set={setPays} /></div></Card>;
}
const proofText = (p: Proof | null, n: number, what: string) => (!p ? <>{what[0].toUpperCase() + what.slice(1)}: <b>{n}</b> finished, and it needs 30 over 10 different days.</> : p.verdict === 'real' ? <>{what[0].toUpperCase() + what.slice(1)}: <b>looks real</b>, not luck.</> : p.verdict === 'none' ? <>{what[0].toUpperCase() + what.slice(1)}: <b>no edge found</b>.</> : <>{what[0].toUpperCase() + what.slice(1)}: <b>too early to say</b> after {p.trades} trades on {p.days} days.</>);

export function TipsPart({ symbol, digits }: { symbol: string; digits: number}) {
  const q = `/api/analytics/models?symbol=${encodeURIComponent(symbol)}`, m = useLive<MarketModels>(q, 300), w = useLive<WideModels>(m ? `${q}&part=wide` : null, 1800), t = useLive<TradeModels>('/api/analytics/models?part=trades', 300), positions = useStore((s) => s.botTrades?.positions), open = new Set((positions || []).filter((x) => x.kind === 'position').map((x) => x.symbol));
  const lead = w?.leads?.find((l) => l.minutes), few = 'Not enough history yet.';
  return <div className="an-gridwrap">
    <Section className="an-full" title="Fifteen questions the big firms ask" answer={<>The maths is running on <b>{symbol}</b> and on your trades. The answer comes first; press the name of the maths to see how it works and how well it has done. The AI reads these too when it checks a set-up.</>} />
    <Section className="an-full" title={`Reading ${symbol}`}>{!m ? <Waiting /> : m.note || m.error ? <div>{m.note || m.error}</div> : <div className="an-tips">
      <Card ask="Is a burst starting?" model="Hawkes process" tip="Busy moments bring more busy moments. It says movement, not which way."
        answer={!m.burst ? few : <><b>{m.burst.now}%</b> chance of a big candle in the next hour. Usually it is <b>{m.burst.usual}%</b>.</>}
        how={m.burst && <>A big candle is one and a half times the usual 15-minute candle for that time of day. In this market each one brings about {m.burst.brings.toFixed(2)} more. {m.burst.better ? 'It beat a plain average on the newest 30% of candles, which it had not seen.' : 'It did not clearly beat a plain average on the newest 30% of candles, so give it little weight here.'} The picture is the last two days; the dashed line is the usual.</>}>{m.burst && <Line v={m.burst.line} at={[m.burst.usual]} label="Chance of a big candle, last two days" />}</Card>
      <Card ask="Is everyone on one side?" model="VPIN" tip="When nearly everyone is suddenly on one side, someone may know something. Standing aside is allowed."
        answer={!m.oneSided ? few : m.oneSided.rank >= 90 ? <><b>Unusually one-sided</b>, mostly {m.oneSided.side}: more than {m.oneSided.rank}% of the time.</> : <><b>{m.oneSided.rank >= 60 ? 'A little one-sided' : 'Normal'}</b>. It is more one-sided than this {100 - m.oneSided.rank}% of the time.</>}
        how="A rough guide. Your broker does not say who bought and who sold, so the split is estimated from how far price moved, the way the 2012 version of this method does it, and volume is a count of price changes. Researchers still argue about how well it warns of trouble.">{m.oneSided && <Line v={m.oneSided.line} label="How one-sided trading has been" />}</Card>
      <Card ask="Is it wild or calm?" model="Heston’s idea, fitted with GARCH" tip="Wild spells come in runs, then settle. In a wild spell, a wider stop and a smaller size keep the risk the same."
        answer={!m.calm ? few : <>A usual day now is <b>±{p2(m.calm.now)}</b>. Normal is ±{p2(m.calm.normal)}. {Math.abs(m.calm.now / m.calm.normal - 1) < 0.08 ? <b>About normal.</b> : <>It should be about ±{p2(m.calm.in20)} in 20 days.</>}</>}
        how={m.calm && <>Half of any difference from normal is usually gone in about {m.calm.half} days. The full Heston model needs option prices, which your broker does not send; this keeps its main idea, a size that is pulled back to normal, and fits it to {m.calm.n} daily candles. The dashed line is normal.</>}>{m.calm && <Line v={m.calm.line} at={[m.calm.normal]} label="Size of a usual day over the last year" />}</Card>
      <FinishCard key={symbol} m={m} digits={digits} />
      <Card ask="What if it jumps?" model="Merton jump-diffusion" tip="Price can skip straight past a stop on news or over a weekend. A stop limits a loss but does not promise the price."
        answer={!m.jumps ? few : <>About <b>{m.jumps.perYear < 1 ? 'one jump day every few years' : `${Math.round(m.jumps.perYear)} jump ${Math.round(m.jumps.perYear) === 1 ? 'day' : 'days'} a year`}</b>. The worst day in 100 from here is about <b>-{p2(m.jumps.worst)}</b>.</>}
        how={m.jumps && <>A jump is a day at least three times the size the market was used to at the time. A bell curve would give fewer than one a year. If days followed a bell curve the worst in 100 would be -{p2(m.jumps.plain)}. In {m.jumps.n} days, {m.jumps.past} fell past the bell curve’s one-in-100 line, and it promised {m.jumps.promised}.{m.jumps.perYear > 0 && ` A jump day now would be about ${p2(m.jumps.size)}, up or down.`}</>} />
      <Card ask="How sure is the forecast?" model="Gaussian process" tip="A forecast without a range is a guess. Look at the range before the middle."
        answer={!m.forecast ? few : m.forecast.sure ? <>Leaning <b>{m.forecast.mid > 0 ? 'up' : 'down'}</b> about {p2(Math.abs(m.forecast.mid))} over 5 days, but anywhere within <b>±{p2(m.forecast.band)}</b> of that is normal.</> : <><b>Not sure.</b> No direction it can stand behind. Over 5 days, ±{p2(m.forecast.band)} is normal.</>}
        how={m.forecast && <>It looks for a slow drift under the daily noise of the last 80 days. The band should hold 8 in 10. Over the last {m.forecast.tests} five-day stretches it held {m.forecast.inside}.</>}>{m.forecast && <Fan f={m.forecast} />}</Card>
    </div>}</Section>
    <Section className="an-full" title="What moves with what?">{!w ? <Waiting /> : w.error ? <div>{w.error}</div> : <div className="an-tips">
      <Card wide ask="Are my markets really one market?" model="Minimum spanning tree" tip="If the markets you trade sit close together here, one bad hour hits all of them."
        answer={!w.tree ? 'Needs at least three of your markets read.' : <>{w.tree.links.some((l) => l[2] >= 0.5) ? <><b>{w.tree.links.filter((l) => l[2] >= 0.5).length} close {w.tree.links.filter((l) => l[2] >= 0.5).length === 1 ? 'link' : 'links'}</b> between your {w.tree.names.length} markets. {w.tree.names[w.tree.hub]} sits in the middle.</> : <><b>No close links</b> between these {w.tree.names.length} markets.</>}{open.size > 0 && ' Your open trades are filled in blue.'}</>}
        how={w.tree && <>Each market is joined to the one it moves most like, using daily changes over 60 days. Thick blue lines are close links (0.5 or more); dashed white lines are weak ones. The average link between all of them is {w.tree.average}.</>}>{w.tree && <Map t={w.tree} open={open} />}</Card>
      <Card ask="Are these links real or a fluke?" model="Marchenko-Pastur law" tip="Compare enough markets and some will match by luck. Only trust the strong matches."
        answer={!w.themes ? 'Needs at least eight markets with a year of days.' : <>Only <b>{w.themes.real}</b> real {w.themes.real === 1 ? 'theme moves' : 'themes move'} {w.themes.markets} markets. The biggest explains <b>{w.themes.biggest}%</b> of everything.</>}
        how={w.themes && <>Over {w.themes.days} days, up to 20 markets from each section. The bars are the strengths found; anything under the white line ({w.themes.line}) is what pure luck would give.</>}>{w.themes && <Plot height={92} label="Strength of each theme">{(W) => { const s = w.themes!, hi = s.top[0], y = (v: number) => 88 - (v / hi) * 84, step = W / s.top.length; return <>{s.top.map((v, i) => <rect key={i} x={i * step + 1} width={Math.max(2, step - 4)} y={y(v)} height={88 - y(v)} rx={2} fill={v > s.line ? '#4cc9ff' : '#5b6472'} />)}<line x1={0} x2={W} y1={y(s.line)} y2={y(s.line)} stroke="#ffffff" strokeDasharray="4 4" /></>; }}</Plot>}</Card>
      <Card ask="Which market moves first?" model="Hayashi-Yoshida estimator" tip="A lead you can see is rare. Fast robots close most of them in less than a second."
        answer={!w.leads.length ? 'No market moves closely enough with this one to compare.' : lead ? <><b>{lead.minutes > 0 ? symbol : lead.other}</b> has been moving about <b>{Math.abs(lead.minutes)} min</b> before {lead.minutes > 0 ? lead.other : symbol}.</> : <><b>No lead to trade.</b> {symbol} and {w.leads.map((l) => l.other).join(', ')} move in the same minute.</>}
        how={<>Tested on the last 1,500 one-minute candles, up to 10 minutes either way.{w.leads.map((l) => ` ${l.other}: link ${l.corr}.`)} Leads shorter than a minute cannot be seen from candles.</>} />
    </div>}</Section>
    <Section className="an-full" title="Your trades">{!t ? <Waiting /> : t.error ? <div>{t.error}</div> : <div className="an-tips">
      <KellyCard t={t} />
      <Card ask="How bad is a really bad day?" model="CVaR" tip="Do not plan around a normal day. Ask whether you could sit through this one."
        answer={<>{t.bad != null ? <>Your open trades would lose about <b>{p2(t.bad)}</b> of your balance on one of the worst 5% of days, with no stops.</> : 'You have no open trades to test.'}{m?.worst != null && <> {symbol} itself falls about <b>{p2(m.worst)}</b> on days like that.</>}</>}
        how="The average of the worst one day in twenty. For your trades it puts each past day’s moves on what you hold now. For the market it uses every day of history read, up to 2,000." />
      <Card ask="Good or just lucky?" model="Wald’s sequential test" tip="A few wins prove very little. Wait for this before you raise your size."
        answer={<>{proofText(t.mine, t.mineN, 'your trades')} {proofText(t.paper, t.paperN, 'paper trades')}</>}
        how={<>It asks, after each day, whether the results fit a method that makes nothing or one that makes at least 20% of what it risks. It stops as soon as one is clearly more likely, and is built to be wrong about 1 time in 20. Trades finished on the same day count once.{(t.mine || t.paper) && ` The picture is ${t.mine ? 'your trades' : 'the paper trades'}: above the top line is real, below the bottom line is nothing there.`}</>}>{(t.mine ?? t.paper) && <Line v={[0, ...(t.mine ?? t.paper)!.line]} at={[(t.mine ?? t.paper)!.limit, -(t.mine ?? t.paper)!.limit]} label="Running score of the test" />}</Card>
      <Card ask="Which set-ups deserve more?" model="Thompson sampling" tip="Give a little to each, keep score, and move slowly toward what works. Do not drop one after a bad week."
        answer={t.arms.length < 2 ? 'Needs two kinds of market with 10 finished paper trades each.' : t.armDays < 10 ? <><b>Too early to say.</b> {t.arms[0].name} is ahead, but on only {t.armDays} {t.armDays === 1 ? 'day' : 'days'} of results. It needs 10.</> : t.arms[0].share >= 80 ? <><b>{t.arms[0].name}</b> set-ups have done best. They came out on top in <b>{t.arms[0].share}%</b> of draws.</> : <><b>No clear winner yet.</b> {t.arms[0].name} is ahead, but came out on top in only {t.arms[0].share}% of draws.</>}
        how="From the paper trades, grouped by kind of market. Each group is drawn thousands of times from what its record allows, and the share is how often it comes out on top. Trades open together win and lose together, so this is a little surer of itself than it should be.">{t.arms.length > 1 && <div className="an-arms">{t.arms.slice(0, 6).map((a) => <div key={a.name}><span>{a.name}</span><span className="an-bar"><i style={{ width: `${Math.max(1.5, a.share)}%` }} /></span><b>{a.share}%</b><small>won {a.won} of {a.n}</small></div>)}</div>}</Card>
    </div>}</Section>
    <Section className="an-full" title="The two it cannot do"><div className="an-tips">
      <Card ask="Will my own order move the price?" model="Kyle’s lambda" answer="Not possible from your broker’s prices." tip="In a thinly traded market a big order pushes the price against you. Use limit orders and smaller sizes there." how="It needs every trade in the market with its size and side. A broker of this kind does not send that, and a made-up figure would be worse than none." />
      <Card ask="Where should I quote both sides?" model="Avellaneda-Stoikov" answer="Not for placing a trade." tip="Firms that buy and sell all day shift their prices when they hold too much. The lesson: too much of one thing is a risk by itself." how="It sets a buying and a selling price for a firm that offers both all day. You take a price; you do not offer two." />
    </div></Section>
  </div>;
}
