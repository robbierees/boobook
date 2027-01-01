// Every market the broker lists, side by side, and the deeper profile of one market. The sums are in shared/profile.ts.
import { MarketIcon } from './MarketIcon';
import { Fragment, useEffect, useMemo, useState, Suspense } from 'react';
import { FEW } from '../../shared/analytics';
import { SECTIONS, exchangeOf } from '../../shared/markets';
import { ALIKE, OWN_Z, currencies, onceEach, ranked, sameThing, type MarketRow, type MarketsView, type Matrix, type Partners, type Profile, type Rank } from '../../shared/profile';
import { formatTime, tzOffsetSeconds } from '../../shared/sessions';
import { More, Plot, Section, Waiting, useLive } from './analyticsKit';
import { HourGroupsPart, MarketHours } from './Hours';
import { hourName } from '../../shared/hours';
import { later } from './later';
import { AXIS, Scale, Series, useSolid } from './plotkit';
import { useStore } from './store';

type Look = (symbol: string) => void;
const pc = (v: number | undefined, d = 1) => (v === undefined ? '–' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`), num = (v: number | undefined, d = 1) => (v === undefined ? '–' : (+v.toFixed(d) === 0 ? '0.0' : `${v > 0 ? '+' : ''}${v.toFixed(d)}`));
const tone = (v: number | undefined) => (v === undefined || v === 0 ? '' : v > 0 ? 'pos' : 'neg'), share = (n: number, of: number) => (of ? Math.round((100 * n) / of) : 0);

// ---------------- all markets ----------------
const FIRST: Col[] = ['symbol', 'dayPct', 'r20', 'r60'];
/** The four lists at the top, in plain words, and what the figure beside each market is. */
const LISTS: [Rank, string, string][] = [['moving', 'Biggest moves for that market', 'Today’s change, and how it compares with that market’s normal day'], ['strongest', 'Rising over 1, 3 and 12 months', 'Change over 3 months'], ['weakest', 'Falling over 1, 3 and 12 months', 'Change over 3 months'], ['cheap', 'Cheapest spread', 'Share of a normal day’s move that the spread takes']];
type Col = 'symbol' | 'dayPct' | 'move' | 'own' | 'r20' | 'r60' | 'trend' | 'sizeRank' | 'place' | 'cost';
const valueOf = (r: MarketRow, k: Col): string | number | undefined => ((k === 'dayPct' || k === 'move') && r.usedPct === undefined ? undefined : k === 'own' ? r.own?.z : r[k]);
const COLS: [Col, string, string][] = [
  ['symbol', 'Market', 'Its name at your broker'], ['dayPct', 'Today', 'Change since the last close'], ['move', 'Times normal', 'Today’s change against this market’s own normal day. 1 is a full normal day’s move'], ['own', 'Beyond its index', 'Today’s move beyond what its index or group explains. 2.5 or more is unusual and marked'],
  ['r20', '20 days', 'Change over 20 days'], ['r60', '60 days', 'Change over 60 days'], ['trend', '1, 3, 12 months', 'The trend at three speeds, each counted in this market’s own typical size, and their average. Sorted by the average'],
  ['sizeRank', 'Day size', 'Its days are bigger now than on this share of days in the last year'], ['place', 'In its year', 'Where price sits between the lowest (0) and highest (100) price of the last year'], ['cost', 'Spread', 'The usual gap between buying and selling as a share of a normal day’s move. Smaller is cheaper'],
];
export function MarketsPart({ look }: { look: Look }) {
  const [soon, setSoon] = useState(true), v = useLive<MarketsView>('/api/analytics/markets', soon ? 15 : 120), favs = useStore((s) => s.settings.watchlist), tz = useStore((s) => s.settings.timezone);
  const [group, setGroup] = useState('all'), [word, setWord] = useState(''), [sort, setSort] = useState<{ by: Col; down: boolean }>({ by: 'dayPct', down: true }), [many, setMany] = useState(40), [wide, setWide] = useState(() => window.innerWidth > 1500), [at, setAt] = useState<string | null>(null);
  const rows = useMemo(() => { const w = word.trim().toUpperCase(); return (v?.rows || []).filter((r) => (group === 'all' || (group === 'fav' ? favs.includes(r.symbol) : group === 'au' ? exchangeOf(r.symbol) === 'AU' : r.section === group)) && (!w || r.symbol.toUpperCase().includes(w))); }, [v, group, word, favs]);
  const good = useMemo(() => rows.filter((r) => !r.jump && !r.stale), [rows]);
  const sorted = useMemo(() => { const k = sort.by, s = [...rows]; s.sort((a, b) => { const x = valueOf(a, k), y = valueOf(b, k); if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1; const c = typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number); return sort.down ? -c : c; }); return s; }, [rows, sort]);
  const top = useMemo(() => { const out: string[] = []; for (const r of sorted) { if (out.length >= 14) break; if (!r.jump && !r.stale && !out.some((o) => sameThing(o, r.symbol))) out.push(r.symbol); } return out; }, [sorted]);
  const filling = !!v && !v.error && v.scanning && v.rows.length < v.listed * 0.97; useEffect(() => { if (v) setSoon(filling); }, [v, filling]);
  if (v?.error) return <div className="an-gridwrap"><div className="an-note err">{v.error}</div></div>;
  if (v && !v.rows.length) return <div className="an-gridwrap"><Section className="an-full" title="Every market at your broker" answer={`Reading ${v.listed.toLocaleString('en-AU')} markets in the background. The first ones show here within a minute, favourites first.`}><Waiting rows={8} /></Section></div>;
  if (!v) return <div className="an-gridwrap"><Section className="an-full" title="Every market at your broker" answer="Putting the list together."><Waiting rows={8} /></Section></div>;
  const count = onceEach(good).filter((r) => r.section !== 'Forex'), live = count.filter((r) => r.usedPct !== undefined), up = live.filter((r) => r.dayPct > 0).length, ccy = currencies(v.rows);
  const filters: [string, string][] = [['all', 'Every market'], ['fav', 'Favourites'], ...SECTIONS.filter((s) => filling || v.rows.some((r) => r.section === s)).map((s) => [s, s] as [string, string]), ...(v.rows.some((r) => exchangeOf(r.symbol) === 'AU') ? [['au', 'Australian shares'] as [string, string]] : [])];
  const groups = [...SECTIONS.map((s) => [s as string, v.rows.filter((r) => r.section === s)] as const), ['Australian shares', v.rows.filter((r) => exchangeOf(r.symbol) === 'AU')] as const].map(([name, all]) => { const g = all.filter((r) => !r.jump && !r.stale); return { name, g: onceEach(g), live: onceEach(g).filter((r) => r.usedPct !== undefined) }; }).filter((x) => x.g.length >= 3);
  return (
    <div className="an-gridwrap am">
      <div className="an-filter"><div className="seg" role="group" aria-label="Which markets">{filters.map(([id, name]) => <button key={id} className={group === id ? 'on' : ''} aria-pressed={group === id} onClick={() => { setGroup(id); setMany(40); }}>{name}</button>)}</div><input value={word} onChange={(e) => setWord(e.target.value)} placeholder="Find a market" aria-label="Find a market in this list" /><span>{rows.length.toLocaleString('en-AU')} markets{filling ? `. ${v.rows.length.toLocaleString('en-AU')} of ${v.listed.toLocaleString('en-AU')} read so far: the rest fill in over about an hour` : ''}</span></div>
      {v.note && <div className="an-note">{v.note}</div>}
      <Section className="an-full am-move" title="What is moving today?" answer={good.length ? (live.length > 0 ? <>Of the <b>{live.length.toLocaleString('en-AU')}</b> open markets read so far, <b>{share(up, live.length)}%</b> are up.</> : count.length ? 'These markets are shut right now.' : 'A currency pair going up is another one going down, so pairs are not counted as up or down.') : 'No markets match.'}
        foot={<>A rising or falling market is one where the change over 1, 3 and 12 months all point the same way and are big for that market. The strongest six are shown, in order of their 3-month change. The spread leaves out your broker’s commission, which shares usually pay. All of this says what has happened, not what happens next.</>}>
        <div className="an-ranks">{LISTS.map(([k, name, what]) => { const list = ranked(good, k, 6); if (k === 'strongest' || k === 'weakest') list.sort((a, b) => ((b.r60 ?? 0) - (a.r60 ?? 0)) * (k === 'strongest' ? 1 : -1)); return <div key={k}><h3>{name}</h3><div className="an-what">{what}</div>{!list.length && <div className="an-few">{k === 'cheap' && !good.some((r) => (r.costN ?? 0) >= 3) ? 'Filling in. It needs three hourly readings of each market’s spread.' : (k === 'strongest' || k === 'weakest') && !good.some((r) => r.speeds) ? 'Filling in. It needs more than a year of days.' : 'None right now.'}</div>}{list.map((r) => <button key={r.symbol} onClick={() => look(r.symbol)} title={`Open ${r.symbol}`}><span>{r.symbol}</span><span className={`mono ${k === 'moving' ? tone(r.dayPct) : k === 'cheap' ? '' : tone(r.r60)}`}>{k === 'moving' ? pc(r.dayPct) : k === 'cheap' ? `${r.cost!.toFixed(1)}%` : pc(r.r60)}{k === 'moving' && <small> {Math.abs(r.move).toFixed(1)}× normal</small>}</span></button>)}</div>; })}</div>
      </Section>
      <HourGroupsPart />
      <Section className="an-full am-groups" title="Which groups are up today?" answer={(() => { const s = groups.filter((g) => g.name !== 'Australian shares' && g.name !== 'Forex' && g.live.length >= 3).map((g) => ({ name: g.name, up: share(g.live.filter((r) => r.dayPct > 0).length, g.live.length) })).sort((a, b) => b.up - a.up); return s.length > 1 ? <><b>{s[0].up}%</b> of {s[0].name.toLowerCase()} are up, the most of any group. The fewest are in {s[s.length - 1].name.toLowerCase()}, with <b>{s[s.length - 1].up}%</b> up.</> : 'Not enough groups are open right now to compare.'; })()} foot="A long rise means price is above its average of the last 200 days. Australian shares are also counted inside Shares and other. A currency pair has no up or down as a group, so each currency is shown on its own: how it has done over 20 days across every pair it is in.">
        <div className="an-tablewrap"><table className="an-table"><thead><tr><th>Group</th><th>Markets read</th><th>Up today</th><th>In a long rise</th></tr></thead><tbody>{groups.filter((g) => g.name !== 'Forex').map(({ name, g, live: l }) => { const b = g.filter((r) => r.above200 !== undefined); return <tr key={name}><td>{name}</td><td className="mono">{g.length}</td><td className="mono">{l.length ? `${share(l.filter((r) => r.dayPct > 0).length, l.length)}%` : 'shut'}</td><td className="mono">{b.length ? `${share(b.filter((r) => r.above200).length, b.length)}%` : '–'}</td></tr>; })}</tbody></table></div>
        {ccy.length > 2 && <><h3 className="an-h3">Currencies this month, strongest first</h3><div className="an-ccy">{ccy.map((x) => <span key={x.name} title={`${x.name}: stronger in ${x.up} of ${x.n} pairs`}><b>{x.name}</b><Lean v={x.strength} /><span>{Math.abs(x.strength) < 0.3 ? 'flat' : x.strength > 0 ? 'up' : 'down'}</span></span>)}</div></>}
      </Section>
      <Section className="an-full am-table" title="All markets" answer="Press a market to open it. Press a heading to sort." foot={<> Each market is read again about once an hour, and the time beside its name shows when. A share split makes the longer changes wrong, so a market with a jump that looks like one is marked and kept out of the rankings.</>}>
        <button style={{ alignSelf: 'flex-start' }} aria-expanded={wide} onClick={() => setWide(!wide)}>{wide ? 'Fewer columns' : 'More columns'}</button>
        <div className="an-tablewrap"><table className="an-table"><thead><tr>{COLS.filter(([k]) => wide || FIRST.includes(k)).map(([k, name, why]) => <th key={k} aria-sort={sort.by === k ? (sort.down ? 'descending' : 'ascending') : 'none'}><button className={sort.by === k ? 'on' : ''} title={why} onClick={() => setSort((s) => ({ by: k, down: s.by === k ? !s.down : k !== 'symbol' && k !== 'cost' }))}>{name}{sort.by === k ? (sort.down ? ' ▼' : ' ▲') : ''}</button></th>)}</tr></thead>
          <tbody>{sorted.slice(0, many).map((r) => { const cell: Record<Col, React.ReactNode> = {
            symbol: <td><button className="linkish" onClick={() => look(r.symbol)}><b><MarketIcon name={r.symbol} />{r.symbol}</b></button> <small>{r.jump ? 'looks like a share split' : r.big ? 'had a day over 40%' : r.stale ? 'not trading' : formatTime(r.at, tz, false)}</small></td>,
            dayPct: <td className={`mono ${r.usedPct === undefined ? '' : tone(r.dayPct)}`}>{r.usedPct === undefined ? <span title="Shut, or not read yet today">–</span> : pc(r.dayPct, 2)}</td>, move: <td className="mono">{r.usedPct === undefined ? '–' : num(r.move)}</td>,
            own: <td className="mono">{r.own && r.usedPct !== undefined ? (Math.abs(r.own.z) >= OWN_Z ? <b title={`Unusual beyond ${r.own.against}`}>{num(r.own.z)} !</b> : num(r.own.z)) : '–'}</td>,
            r20: <td className={`mono ${tone(r.r20)}`}>{pc(r.r20)}</td>, r60: <td className={`mono ${tone(r.r60)}`}>{pc(r.r60)}</td>, trend: <td className="mono">{r.speeds ? <>{r.speeds.map((x, i) => <Lean key={i} v={x} />)}{num(r.trend)}</> : '–'}</td>,
            sizeRank: <td className="mono"><span className="an-meter"><b className="plain" style={{ width: `${r.sizeRank ?? 0}%` }} /></span>{r.sizeRank === undefined ? '–' : `${r.sizeRank}%`}</td>, place: <td className="mono"><span className="an-meter">{r.place !== undefined && <i style={{ left: `${r.place}%` }} />}</span>{r.place ?? '–'}</td>, cost: <td className="mono">{r.cost !== undefined ? `${r.cost.toFixed(1)}%` : '–'}</td> };
            return <tr key={r.symbol}>{COLS.filter(([k]) => wide || FIRST.includes(k)).map(([k]) => <Fragment key={k}>{cell[k]}</Fragment>)}</tr>; })}</tbody></table></div>
        {sorted.length > many && <button style={{ alignSelf: 'flex-start' }} onClick={() => setMany(many + 100)}>Show 100 more ({(sorted.length - many).toLocaleString('en-AU')} left)</button>}
      </Section>
      <More what="A map of every market, and which markets really move as one.">
      <Section className="an-full" title="A map of every market this month" answer={at ? (() => { const r = good.find((x) => x.symbol === at); return r ? <><b>{r.symbol}</b>: {pc(r.r20)} in 20 days. Its days are bigger now than on {r.sizeRank}% of the last year.</> : null; })() : 'Higher means it has risen more than it usually does. Further right means its days are bigger than usual.'} foot="Point at a dot to see it. Press it to open that market. Strength beyond 3 is drawn at the edge.">
        <MarketMap rows={good} at={at} setAt={setAt} look={look} />
      </Section>
      <MatrixPart symbols={top} look={look} />
      </More>
    </div>
  );
}
/** A bar that leans right for strong and left for weak. */
const Lean = ({ v }: { v?: number }) => { const w = Math.min(50, (Math.abs(v ?? 0) / 3) * 50); return <span className="an-meter mid" aria-hidden="true">{v !== undefined && <b className={v < 0 ? 'neg' : ''} style={v < 0 ? { right: '50%', width: `${w}%` } : { left: '50%', width: `${w}%` }} />}</span>; };

function MarketMap({ rows, at, setAt, look }: { rows: MarketRow[]; at: string | null; setAt: (s: string | null) => void; look: Look }) {
  const pts = rows.filter((r) => r.strength !== undefined && r.sizeRank !== undefined), H = 330, L = 34, B = 34;
  if (!pts.length) return <div className="an-empty">Needs markets with at least a year of history.</div>;
  return <Plot height={H + B} label={`${pts.length} markets placed by strength and by how big their days are`}>{(w) => {
    const x = (r: MarketRow) => L + 8 + (r.sizeRank! / 100) * (w - L - 20), y = (v: number) => 26 + ((3 - Math.max(-3, Math.min(3, v))) / 6) * (H - 48), named: { r: MarketRow; x: number; y: number; end: boolean }[] = [], order = [...pts].sort((a, b) => b.strength! - a.strength!), want = [...order.slice(0, 7), ...order.slice(-7).reverse()], wide = 74;
    for (const r of pts.length <= 14 ? pts : want) { const cx = x(r), cy = y(r.strength!), end = cx > w - wide; if (!named.some((n) => Math.abs(n.y - cy) < 15 && Math.abs((n.end ? n.x - wide : n.x) - (end ? cx - wide : cx)) < wide)) named.push({ r, x: cx, y: cy, end }); }
    const near = (e: React.PointerEvent | React.MouseEvent) => { const b = (e.currentTarget as SVGGElement).ownerSVGElement!.getBoundingClientRect(), px = ((e.clientX - b.left) / b.width) * w, py = ((e.clientY - b.top) / b.height) * (H + B); let best: MarketRow | null = null, d = 18 * 18; for (const r of pts) { const q = (x(r) - px) ** 2 + (y(r.strength!) - py) ** 2; if (q < d) { d = q; best = r; } } return best; };
    return <g onPointerMove={(e) => { const r = near(e); setAt(r ? r.symbol : null); }} onPointerLeave={() => setAt(null)} onClick={(e) => { const r = near(e); if (r) look(r.symbol); }}>
      <rect width={w} height={H} fill="transparent" />
      {[-2, 0, 2].map((v) => <g key={v}><line className={v ? 'an-grid' : 'an-axis'} x1={L} x2={w} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} textAnchor="end">{v > 0 ? `+${v}` : v}</text></g>)}
      <text x={L + 4} y={H + 16}>Calmer than usual</text><text x={w - 4} y={H + 16} textAnchor="end">Bigger days than usual →</text><text x={L + 6} y={12}>Strong ↑</text><text x={L + 6} y={H - 2}>Weak ↓</text>
      {pts.map((r) => <circle key={r.symbol} className={`m-dot${at === r.symbol ? ' on' : ''}`} cx={x(r)} cy={y(r.strength!)} r={at === r.symbol ? 6 : pts.length > 300 ? 3 : 4.5} />)}
      {named.map((n) => <text key={n.r.symbol} x={n.x + (n.end ? -8 : 8)} y={n.y + 4} textAnchor={n.end ? 'end' : 'start'} style={{ paintOrder: 'stroke', stroke: '#000', strokeWidth: 3, fontWeight: 600 }}>{n.r.symbol}</text>)}
    </g>; }}</Plot>;
}
/** Blue moves together, pink moves apart, black unrelated. */
const mix = (c: number) => `color-mix(in srgb, var(${c >= 0 ? '--blue' : '--down'}) ${Math.round(Math.abs(c) * (c >= 0 ? 90 : 62))}%, #0b0f18)`;
function MatrixPart({ symbols, look }: { symbols: string[]; look: Look }) {
  const d = useLive<Matrix>(symbols.length > 1 ? `/api/analytics/alike?symbols=${encodeURIComponent(symbols.join(','))}` : null, 600); if (symbols.length < 2) return null;
  const pairs = d?.m ? d.symbols.flatMap((a, i) => d.symbols.slice(0, i).map((b, j) => ({ a, b, c: d.m[i][j] }))).filter((p): p is { a: string; b: string; c: number } => p.c !== null) : [], tight = pairs.filter((p) => p.c >= 0.7).sort((x, y) => y.c - x.c);
  return <Section className="an-full" title="Which of these move together?" answer={!d ? undefined : d.error ? d.error : tight.length ? <><b>{tight.length}</b> of these {pairs.length} pairs move closely together, most of all <b>{tight[0].a}</b> and <b>{tight[0].b}</b>. Buying both is close to buying one of them twice.</> : 'No two of these move closely together.'} foot="The first 14 markets in the list above, in the order you sorted it. How closely their daily changes matched over 60 days: 1 is identical, 0 is unrelated, -1 is opposite. Days are matched by date, and markets that close at different hours can look less alike than they are.">
    {d?.m ? <div className="an-heatwrap"><div className="an-heat corr" style={{ gridTemplateColumns: `112px repeat(${d.symbols.length}, minmax(46px, 1fr))` }}><span />{d.symbols.map((s) => <span key={s} className="c-top" title={s}>{s}</span>)}{d.symbols.map((a, i) => [<span key={a} className="c-name"><button className="linkish" onClick={() => look(a)}>{a}</button></span>, ...d.m[i].map((c, j) => <span key={`${a}${j}`} title={`${a} and ${d.symbols[j]}: ${c ?? 'too few shared days'}`} style={{ background: i === j ? '#1a2338' : c === null ? 'transparent' : mix(c) }}>{i === j ? '' : c === null ? '–' : c.toFixed(1).replace('-0.0', '0.0')}</span>)])}</div></div> : <Waiting rows={5} />}
  </Section>;
}

// ---------------- the deeper profile of one market ----------------
type Prof = { profile: Profile | null; note?: string };
const useProfile = (symbol: string) => useLive<Prof>(`/api/analytics/profile?symbol=${encodeURIComponent(symbol)}`, 1800);
export function ProfileMain({ symbol }: { symbol: string }) {
  const d = useProfile(symbol), tz = useStore((s) => s.settings.timezone); if (!d) return <Section className="an-full w-8 w-tall" title="What time does it move most?"><Waiting rows={2} /></Section>;
  if (!d.profile) return d.note || d.error ? <div className="an-note">{d.note || d.error}</div> : null;
  return d.profile.clock ? <ClockPart c={d.profile.clock} tz={tz} symbol={symbol} vol={d.profile.vol.now} /> : null;
}
export function ProfileMore({ symbol }: { symbol: string }) {
  const p = useProfile(symbol)?.profile, tz = useStore((s) => s.settings.timezone); return p ? <><VolPart p={p} tz={tz} /><MovesPart p={p} tz={tz} /></> : null;
}
function VolPart({ p, tz }: { p: Profile; tz: string }) {
  const l = p.vol.line;
  return <Section className="an-h w-6" title="Are its days bigger than usual?" answer={<>A normal day is now <b>{p.vol.now.toFixed(2)}%</b> of the price{p.vol.rank !== undefined && <>, bigger than on <b>{p.vol.rank}%</b> of days in the last year</>}. The middle of the year was {p.vol.usual.toFixed(2)}%.</>} foot="A normal day is the average of the last 14 days, high to low. When days are bigger, the same size of trade with the same stop is hit more often.">
    <div className="an-key"><span><i className="k-line" />Average day, high to low</span><span><i className="k-dash" />Middle of the year</span></div>
    <Series v={l.map((x) => x.pct)} at={[p.vol.usual]} height={180} say={(n) => `${n.toFixed(2)}%`} when={(k) => formatTime(l[k].time, tz).slice(0, 10)} ends={[formatTime(l[0].time, tz).slice(3, 10), formatTime(l[l.length - 1].time, tz).slice(3, 10)]} label={`Average day over the last year, now ${p.vol.now.toFixed(2)}%`} />
  </Section>;
}
function MovesPart({ p, tz }: { p: Profile; tz: string }) {
  const m = p.moves, [at, setAt] = useState<number | null>(null), top = Math.max(...m.bins.map((b) => b.n)), H = 190, end = m.bins.length - 1, name = (i: number) => (i === 0 ? `below ${m.bins[0].to}%` : i === end ? `${m.bins[end].from}% or more` : `${m.bins[i].from}% to ${m.bins[i].to}%`), mine = Math.max(0, Math.min(end, m.bins.findIndex((b, i) => m.last.pct < b.to || i === end)));
  return <Section className="an-h w-6" title="How bad can one day get?" answer={<>One day in 20 it fell <b>{Math.abs(m.bad).toFixed(1)}%</b> or more, and one in 20 it rose <b>{m.good.toFixed(1)}%</b> or more. The worst was <b>{m.worst.pct.toFixed(1)}%</b> on {formatTime(m.worst.time, tz).slice(0, 10)}.</>} foot={`${m.n.toLocaleString('en-AU')} daily changes since ${formatTime(p.from, tz).slice(0, 10)}, last close to next close. The best day was ${pc(m.best.pct)} on ${formatTime(m.best.time, tz).slice(0, 10)}. A worse day than any here is always possible.`}>
    <div className="an-key"><span><i style={{ background: '#fff' }} />Last finished day ({pc(m.last.pct, 2)})</span><span><i style={{ background: 'var(--down)' }} />Worst 1 in 20</span><span><i style={{ background: 'var(--up)' }} />Best 1 in 20</span><span className="an-read mono">{at !== null ? `${name(at)}: ${m.bins[at].n} days (${((100 * m.bins[at].n) / m.n).toFixed(1)}%)` : ''}</span></div>
    <Plot height={H + 20} label="How often each size of daily change happened">{(w) => { const right = w - AXIS, s = right / m.bins.length; return <g onPointerLeave={() => setAt(null)}><Scale lo={0} hi={(100 * top) / m.n} y={(v) => H - ((v * m.n) / 100 / top) * (H - 10)} right={right} want={3} say={(v) => `${+v.toFixed(1)}%`} /><line className="an-axis" x1={0} x2={right} y1={H} y2={H} />{m.bins.map((b, i) => { const h = (b.n / top) * (H - 10); return <g key={i} onPointerEnter={() => setAt(i)}><rect x={i * s} width={s} height={H} fill="transparent" /><rect className={`m-bar${i === mine ? ' on' : b.to <= m.bad ? ' bad' : b.from >= m.good ? ' good' : ''}`} x={i * s + 1} width={Math.max(1, s - 2)} y={H - h} height={h} opacity={at === null || at === i ? 1 : 0.6} />{(i - m.bins.length / 2) % Math.ceil(60 / s) === 0 && i > 0 && <text x={i * s} y={H + 16} textAnchor="middle">{b.from}%</text>}</g>; })}</g>; }}</Plot>
  </Section>;
}
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const Blocks3D = later(() => import('./Blocks3D'), 'Blocks3D');
/** Dark blue for quiet through to pale blue for busy. */
const shade = (f: number) => { const a = [22, 48, 112], b = [130, 180, 255]; return `#${a.map((x, i) => Math.round(x + (b[i] - x) * Math.min(1, f)).toString(16).padStart(2, '0')).join('')}`; };
function ClockPart({ c, tz, symbol, vol }: { c: NonNullable<Profile['clock']>; tz: string; symbol: string; vol: number }) {
  const [bars, setBars] = useState(true);
  const [solid, setSolid] = useSolid('hours', true), now = Math.floor(Date.now() / 1000), theirs = tzOffsetSeconds(c.tz, now), shift = (tzOffsetSeconds(tz, now) - theirs) / 3600, t = new Date((now + theirs) * 1000), h12 = (h: number) => { const v = ((h % 24) + 24) % 24, m = Math.round((v % 1) * 60); return `${String(Math.floor(v)).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }, city = c.tz.split('/')[1].replace('_', ' '), top = Math.max(...c.cells.map((x) => x.x));
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => c.cells.some((x) => x.day === d)), cell = (i: number) => c.cells.find((q) => q.day === days[Math.floor(i / c.hours.length)] && q.hour === c.hours[i % c.hours.length]);
  const least = Math.min(...c.cells.map((x) => x.x)), tall = useMemo(() => Array.from({ length: days.length * c.hours.length }, (_, i) => (cell(i)?.x ?? 0) / (top || 1)), [c]);
  const big = window.innerWidth >= 1900 ? 640 : 400;
  return <Section className="an-full w-8 w-tall" title="What time does it move most?" answer={<>Usually busiest from <b>{hourName(c.busiest + shift)}</b> and quietest from <b>{hourName(c.quietest + shift)}</b>, your time.</>} foot={`1.0 is an average hour, 2.0 is twice that. Hours are counted on ${city}’s own clock, so daylight saving does not blur them. By hour shows them in your time, and the day by day views on ${city}’s. The marked hour is now. It shows when price usually moves, never which way. Blank means fewer than ${FEW} past hours.`}>
    <div className="seg" role="group" aria-label="How to show it"><button className={bars ? 'on' : ''} aria-pressed={bars} onClick={() => setBars(true)}>By hour</button><button className={!bars && solid ? 'on' : ''} aria-pressed={!bars && solid} onClick={() => { setBars(false); setSolid(true); }}>By day, 3D</button><button className={!bars && !solid ? 'on' : ''} aria-pressed={!bars && !solid} onClick={() => { setBars(false); setSolid(false); }}>By day, table</button></div>
    {bars && <MarketHours clock={c} vol={vol} tz={tz} symbol={symbol} height={window.innerWidth >= 1900 ? 400 : 260} />}
    {!bars && solid && <Suspense fallback={<div style={{ height: big }} />}><Blocks3D cols={c.hours.length} rows={days.length} tall={tall} height={big} deep={5} turn={window.innerWidth > 1100 ? -0.2 : -0.38} label={`How much it moves in each hour of each day. Busiest from ${h12(c.busiest + shift)}.`}
      tint={(i: number) => { const x = cell(i); return !x ? '#1b202a' : t.getUTCDay() === x.day && t.getUTCHours() === x.hour ? '#ffb224' : shade((x.x - least) / (top - least || 1)); }}
      words={[...days.map((d, r) => ({ text: DAYS[d], col: -2, row: r })), ...c.hours.flatMap((h, k) => (k % 3 === 0 ? [{ text: h12(h + shift), col: k, row: days.length + 0.35 }] : []))]}
      read={(i: number) => { const x = cell(i); return x ? `${DAYS[x.day]} ${h12(x.hour)} in ${city}, ${h12(x.hour + shift)} yours: ${x.x.toFixed(1)} times an average hour` : null; }} /></Suspense>}
    {!bars && !solid && <div className="an-heatwrap"><div className="an-heat" style={{ gridTemplateColumns: `44px repeat(${c.hours.length}, minmax(34px, 1fr))` }}><span />{c.hours.map((h) => <span key={h} className="h">{String(h).padStart(2, '0')}</span>)}{days.map((d) => [<span key={d} className="h">{DAYS[d]}</span>, ...c.hours.map((h) => { const x = c.cells.find((q) => q.day === d && q.hour === h); return <span key={`${d}${h}`} className={t.getUTCDay() === d && t.getUTCHours() === h ? 'now' : ''} title={x ? `${DAYS[d]} ${h12(h)} ${city}: ${x.x.toFixed(2)} times an average hour, ${x.n} past hours` : undefined} style={x ? { background: `color-mix(in srgb, var(--blue) ${Math.round(8 + (82 * x.x) / top)}%, #05070c)` } : undefined}>{x ? x.x.toFixed(1) : ''}</span>; })])}</div></div>}
  </Section>;
}
export function PartnersPart({ p, loading, symbol, look }: { p?: Partners | null; loading: boolean; symbol: string; look: Look }) {
  const list = (title: string, rows: { symbol: string; corr: number }[], none: string) => <div><h3>{title}</h3>{rows.length ? rows.map((r) => <div key={r.symbol} className="an-pair"><button className="linkish" onClick={() => look(r.symbol)}><b>{r.symbol}</b></button><span className="an-bar"><i className={r.corr < 0 ? 'bad' : ''} style={{ width: `${Math.abs(r.corr) * 100}%` }} /></span><b className="mono">{r.corr.toFixed(2)}</b></div>) : <div className="an-few">{none}</div>}</div>;
  return <Section className="an-full w-4" title="What moves like it?" answer={loading ? undefined : !p ? `${symbol} has not been read into the market list yet. It fills in as the background scan reaches it.` : p.alike.length ? <><b>{p.alike[0].symbol}</b> has moved most like it over 60 days. Buying both adds to the same risk.{p.opposite.length > 0 && <> <b>{p.opposite[0].symbol}</b> usually goes the other way.</>}</> : `None of ${p.compared.toLocaleString('en-AU')} markets has moved closely with it over 60 days.`} foot={`Compared with ${p ? p.compared.toLocaleString('en-AU') : 'every'} markets. 1 is identical, 0 is unrelated. Only matches of ${ALIKE} or more are listed. With this many markets, weaker matches turn up by luck. Markets that trade at different hours, such as Australian and US shares, look less alike than they are. How they moved together can change without warning.`}>
    {loading ? <Waiting /> : p && <div className="an-cols">{list('Moves with it', p.alike, 'Nothing close enough.')}{list('Moves against it', p.opposite, 'Nothing close enough.')}</div>}
  </Section>;
}
