// What moves currencies and share indices from outside the chart: central banks, bond yields, results against forecasts, special days and the
// overnight handover. Each piece is one component, shown full size in Analytics ("Rates and dates") and on its own as a widget.
import { useEffect, useState, type ReactNode } from 'react';
import { rateWords, type BankBoard, type BankRow } from '../../shared/banks';
import { BANDS, HANDOVER, type Handover } from '../../shared/handover';
import { currenciesFor } from '../../shared/markets';
import { against, figure, type Result, type ResultsPage } from '../../shared/results';
import { EXCHANGES, KIND_WORDS, dayIn, daysAhead, exchangeFor } from '../../shared/specialdays';
import { YIELD_COUNTRIES, pairCountries, type PairYields, type YieldBoard } from '../../shared/yields';
import { Plot, Section, useLive, Waiting } from './analyticsKit';
import { Series } from './plotkit';
import { BeforeOpenPanel } from './BeforeOpen';
import { IS_DEMO, YIELD_PAIRS } from './backend';
import { useStore } from './store';
import type { Face } from '../../shared/widgets';
import type { AddOn } from '../../shared/types';

type Body = { face?: Face };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "10 Dec", with the year when it is more than about half a year away. */
const short = (day: string, now = new Date()) => { const [y, m, d] = day.split('-').map(Number); return `${d} ${MON[m - 1]}${y !== now.getFullYear() && Math.abs(Date.parse(day) - now.getTime()) > 200 * 86400000 ? ` ${y}` : ''}`; };
const withDay = (day: string) => `${WD[new Date(`${day}T00:00:00Z`).getUTCDay()]} ${short(day)}`;
const clock = (t: number, tz: string) => new Date(t * 1000).toLocaleTimeString('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(' ', '');
const left = (t: number, now: number) => { const m = Math.max(0, Math.round((t - now) / 60)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d >= 2 ? `${d} days` : d ? `1 day ${h} h` : h ? `${h} h ${m % 60} min` : `${m} min`; };
const sign = (v: number, d = 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
const Way = ({ v, d = 2, unit = '' }: { v: number; d?: number; unit?: string }) => { const flat = Math.abs(v) < 0.5 / 10 ** d; return <span className="mc-n">{flat ? '' : v > 0 ? '▲ ' : '▼ '}{Math.abs(v).toFixed(d)}{unit}</span>; };
const useNow = () => { const [, tick] = useState(0); useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 30000); return () => window.clearInterval(t); }, []); return Math.floor(Date.now() / 1000); };
const useTz = () => useStore((s) => s.settings.timezone);
const Trouble = ({ list }: { list?: string[] }) => (list?.length ? <p className="mc-note">{list.join(' ')} The last figures read are shown.</p> : null);
const State = ({ d, rows }: { d: { error?: string } | null; rows?: number }) => (d?.error ? <p className="mc-note">This could not be read just now. It will try again.</p> : <Waiting rows={rows} />);

// ---------------- central banks ----------------
/** The rate over three years, drawn as the steps it really moves in. */
function Steps({ b, from, now }: { b: BankRow; from: number; now: number }) {
  if (!b.now || !b.steps.length) return null; const pts = b.steps.map((s) => ({ x: (Date.parse(s.day) / 1000 - from) / (now - from), v: s.rate })).filter((p) => p.x >= 0), all = pts.map((p) => p.v), lo = Math.min(...all), hi = Math.max(...all), y = (v: number) => 20 - ((v - lo) / (hi - lo || 1)) * 16;
  const d = pts.map((p, i) => `${i ? `H${(p.x * 100).toFixed(1)}V${y(p.v).toFixed(1)}` : `M${(p.x * 100).toFixed(1)},${y(p.v).toFixed(1)}`}`).join('') + 'H100';
  return <svg className="mc-steps" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label={`${b.short} rate over three years, now ${rateWords(b.now)}`}><path d={d} /></svg>;
}
const next = (b: BankRow, tz: string) => (b.next === undefined ? null : b.noTime ? { day: dayIn(tz, b.next), time: `about ${clock(b.next, tz).replace(':00', '')}` } : { day: dayIn(tz, b.next), time: clock(b.next, tz) });
export function Banks({ face = 'large' }: Body) {
  const d = useLive<BankBoard>('/api/macro/banks', 900), tz = useTz(), now = useNow(); if (!d?.rows) return <State d={d} rows={6} />;
  const rows = d.rows.slice(0, face === 'small' ? 3 : 8), from = now - 3 * 365 * 86400, rates = d.rows.some((b) => b.now);
  return <div className="mc">
    <table className="co-table mc-t mc-banks"><thead><tr><th>Bank</th>{rates && <><th>Rate now</th><th className="mc-l">Last change</th><th className="mc-w">Three years</th></>}<th>Next decision</th></tr></thead>
      <tbody>{rows.map((b) => { const n = next(b, tz), c = b.now?.was !== undefined ? b.now.rate - b.now.was : undefined; return (
        <tr key={b.id} className={b.next !== undefined && b.next - now < 7 * 86400 ? 'on' : ''} title={b.now ? `${b.name}: ${b.rateName}, as at ${withDay(b.now.asOf)}. ${b.now.source}.` : b.name}>
          <td><b className="mc-ccy">{b.currency}</b><a href={b.page} target="_blank" rel="noreferrer">{face === 'large' ? <><span className="mc-full">{b.name}</span><span className="mc-brief">{b.short}</span></> : b.short}</a></td>
          {rates && <><td className="mc-big">{b.now ? rateWords(b.now) : IS_DEMO ? 'own copy' : 'not read'}</td><td className="mc-l">{c !== undefined && b.now?.since ? <><Way v={c} /> <span className="mc-when">{short(b.now.since)}</span></> : ''}</td><td className="mc-w"><Steps b={b} from={from} now={now} /></td></>}
          <td>{n ? <>{withDay(n.day)}<span className="mc-sub">{n.time}, in {left(b.next!, now)}</span></> : 'dates not out yet'}</td>
        </tr>); })}</tbody></table>
    {d.note && <p className="mc-note">{d.note}</p>}<Trouble list={d.problems} />
  </div>;
}
function BanksSection() {
  const d = useLive<BankBoard>('/api/macro/banks', 900), tz = useTz(), now = useNow(), b = d?.rows?.[0], n = b && next(b, tz), r = (d?.rows ?? []).filter((x) => x.now).sort((x, y) => y.now!.rate - x.now!.rate);
  return <Section className="an-e w-6" title="Central banks" answer={b && n && b.next !== undefined ? <>The {b.name} decides next, on {withDay(n.day)}, in {left(b.next, now)}.{r.length > 1 && r.length === d!.rows.length && <> The highest rate is the {r[0].short}’s at {r[0].now!.rate.toFixed(2)}%, the lowest the {r[r.length - 1].short}’s at {r[r.length - 1].now!.rate.toFixed(2)}%.</>}</> : undefined}
    foot={<>A currency often gains when its central bank raises rates, or sounds likely to, and loses when it cuts. What was already expected matters more than the decision itself. Dates come from each bank’s own published list for 2027 and are in your time. The Fed calls each of its dates tentative until the meeting before. Rates come from the banks and the Bank for International Settlements; point at a row for its date. The Bank of Japan’s and New Zealand’s can be a few days behind. Each decision is also flagged along the bottom of the charts.</>}><Banks /></Section>;
}

// ---------------- bond yields ----------------
export function Yields({ face = 'large' }: Body) {
  const d = useLive<YieldBoard>('/api/macro/yields', 1800); if (!d?.rows) return <State d={d} rows={5} />; if (d.note && !d.rows.length) return <p className="mc-note">{d.note}</p>;
  return <div className="mc">
    <table className="co-table mc-t"><thead><tr><th>Country</th><th>2 years</th><th className="mc-l">5-day change</th><th>10 years</th><th className="mc-l">5-day change</th><th className="mc-s">As at</th></tr></thead>
      <tbody>{d.rows.map((r) => <tr key={r.country} title={`${YIELD_COUNTRIES[r.country].bond}. ${r.source}.`}><td><b className="mc-ccy">{r.currency}</b>{face === 'small' ? '' : r.name}</td><td className="mc-big">{r.two?.toFixed(2) ?? ''}%</td><td className="mc-l">{r.two5 !== undefined && <Way v={r.two5} />}</td><td className="mc-big">{r.ten?.toFixed(2) ?? ''}%</td><td className="mc-l">{r.ten5 !== undefined && <Way v={r.ten5} />}</td><td className="mc-s">{short(r.asOf)}</td></tr>)}</tbody></table>
    {d.note && face !== 'small' && <p className="mc-note">{d.note}</p>}
    <Trouble list={d.problems} />
  </div>;
}
const PAIRS = ['EURUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'AUDJPY', 'EURJPY', 'EURAUD', 'AUDCAD', 'CADJPY', 'EURCAD'];
const LINK: Record<string, string> = { strong: 'closely with', loose: 'loosely with', none: 'on its own, not with', opposite: 'against' };
export function PairGap({ symbol, face = 'large' }: Body & { symbol: string }) {
  const d = useLive<PairYields>(`/api/macro/pair?symbol=${encodeURIComponent(symbol)}`, 1800), digits = useStore((s) => s.symbols.find((x) => x.name === symbol)?.digits) ?? (symbol.endsWith('JPY') ? 2 : 4); if (!d?.symbol) return <State d={d} rows={4} />; if (!d.points || d.gap === undefined) return <p className="mc-note">{d.note}</p>;
  const p = d.points, a = d.base!, b = d.quote!, when = (i: number) => short(p[i].day), ends: [string, string] = [short(p[0].day), short(p[p.length - 1].day)], h = face === 'large' ? 112 : 74;
  return <div className="mc mc-gap">
    <p className="mc-say">{a.name} pays <b>{Math.abs(d.gap).toFixed(2)} percentage points {d.gap >= 0 ? 'more' : 'less'}</b> than {b.name} on two-year bonds{d.gapWas === undefined ? '' : <>. A month ago it was {Math.abs(d.gapWas).toFixed(2)} {d.gapWas >= 0 ? 'more' : 'less'}{Math.abs(d.gap - d.gapWas) >= 0.05 ? `, so the gap has swung towards ${d.gap > d.gapWas ? a.currency : b.currency}` : ''}</>}.{d.link && <> Over the last {d.link.n} days {symbol} has moved <b>{LINK[d.link.word]}</b> this gap.</>}</p>
    {face !== 'small' && <><h4>{a.name} two-year yield minus {b.name}, %</h4><Series v={p.map((x) => x.gap)} label={`Yield gap for ${symbol}`} when={when} height={h} say={(v) => sign(v)} /><h4>{symbol}</h4><Series v={p.map((x) => x.price)} label={`${symbol} price on the same days`} when={when} height={h} say={(v) => v.toFixed(Math.min(digits, 4))} ends={ends} /></>}
    <p className="mc-note">Last day both countries have: {withDay(d.asOf!)}.{d.note && ` ${d.note}`}</p>
  </div>;
}
const noGap = (s: string) => (/^(XAU|XAG|GOLD|SILVER)/i.test(s) ? 'Gold and silver pay no interest, so they often struggle when these yields rise and do better when they fall. Not always.' : currenciesFor(s).length === 2 ? `There is no official two-year yield for both sides of ${s}, so its yield gap is not shown.` : 'Open a currency pair to see the yield gap behind it.');
const usePair = (symbol: string) => { const list = useStore((s) => s.symbols); if (YIELD_PAIRS) return { have: YIELD_PAIRS, first: YIELD_PAIRS.includes(symbol) ? symbol : YIELD_PAIRS[0] }; const have = PAIRS.filter((p) => list.some((x) => x.name === p)); return { have, first: pairCountries(symbol) ? symbol : have.includes('AUDUSD') ? 'AUDUSD' : have[0] }; };
const Pick = ({ value, list, on, label }: { value: string; list: [string, string][]; on: (v: string) => void; label: string }) => <div className="seg mc-pick" role="group" aria-label={label}>{list.map(([v, t]) => <button key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => on(v)}>{t}</button>)}</div>;
function PairSection({ symbol }: { symbol: string }) {
  const { have, first } = usePair(symbol), [own, setOwn] = useState<string | null>(null), pair = own ?? first;
  return <Section className="an-b w-5" title="The yield gap behind a currency pair" foot={<>Money tends to move to where it earns more, so a pair often follows the gap between its two countries’ two-year yields. It does not always. The link is measured by comparing 60 days of changes in the gap with the same days’ changes in price: 0.5 or more is called close, 0.25 to 0.5 loose, and anything nearer zero is no more than chance would give. When it says “on its own”, leave the gap out of your thinking. The countries’ figures are taken at different times of the day.</>}>
    {pair ? <><Pick label="Currency pair" value={pair} list={[...new Set([...(!YIELD_PAIRS && pairCountries(symbol) ? [symbol] : []), ...have])].map((x) => [x, x])} on={setOwn} /><PairGap symbol={pair} /></> : <p className="mc-note">Your broker lists no pair made of AUD, CAD, EUR, JPY and USD.</p>}
  </Section>;
}

// ---------------- results against forecasts ----------------
const Beat = ({ r }: { r: Result }) => { const v = against(r); return v === null ? <>{r.actual === undefined ? 'not out yet' : ''}</> : v === 0 ? <>as expected</> : <>{v > 0 ? '▲' : '▼'} {figure(Math.abs(v), r)} {v > 0 ? 'above' : 'below'}</>; };
export function Results({ face = 'large' }: Body) {
  const d = useLive<ResultsPage>('/api/macro/results', 120), tz = useTz(), now = useNow(); if (!d?.rows) return <State d={d} rows={5} />; if (d.note) return <p className="mc-note">{d.note}</p>;
  const n = face === 'small' ? 3 : face === 'medium' ? 8 : 14, rows = d.rows.slice(0, n), ahead = d.next.slice(0, face === 'small' ? 1 : 6);
  return <div className="mc">
    {rows.length ? <table className="co-table mc-t mc-res"><thead><tr><th>Release</th><th className="mc-l">Expected</th><th>Result</th><th>Against forecast</th><th className="mc-w">Next hour</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key} title={`${r.title}. Before: ${r.previous === null ? 'not given' : figure(r.previous, r)}. ${r.source}.`}><td><b className="mc-ccy">{r.currency}</b>{r.name}<span className="mc-sub">{withDay(dayIn(tz, r.time))}, {clock(r.time, tz)}</span></td><td className="mc-l">{r.forecast === null ? 'none given' : figure(r.forecast, r)}</td><td className="mc-big">{r.actual === undefined ? '' : figure(r.actual, r)}</td><td><Beat r={r} /></td><td className="mc-w">{r.move ? `${r.move.symbol} ${sign(r.move.pct)}%` : ''}</td></tr>)}</tbody></table>
      : <p className="mc-note">No covered release has come out since this was switched on. Forecasts are saved before each one, so the list fills from the next release on.</p>}
    {rows.length > 0 && rows.length < 5 && face !== 'small' && <p className="mc-note">This list started on {withDay(dayIn(tz, rows[rows.length - 1].time))} and grows with each release.</p>}
    {!!ahead.length && face !== 'small' && <><h4>Coming up</h4><table className="co-table mc-t"><tbody>{ahead.map((x) => <tr key={`${x.time}${x.name}`}><td><b className="mc-ccy">{x.currency}</b>{x.name}</td><td>{x.forecast === null ? 'no forecast yet' : `${figure(x.forecast, x)} expected`}</td><td>{withDay(dayIn(tz, x.time))}, {clock(x.time, tz)}</td><td className="mc-l">{left(x.time, now)}</td></tr>)}</tbody></table></>}
    <Trouble list={d.problems} />
  </div>;
}

// ---------------- special days ----------------
export function Days({ face = 'large', ex }: Body & { ex?: string }) {
  const now = useNow(), [all, setAll] = useState(false), whole = daysAhead(now, ex, 999), list = all ? whole : whole.slice(0, face === 'small' ? 6 : 12), groups: { day: string; rows: typeof list }[] = []; for (const d of list) { const g = groups[groups.length - 1]; if (g?.day === d.day) g.rows.push(d); else groups.push({ day: d.day, rows: [d] }); }
  if (!list.length) return <p className="mc-note">The 2027 list has finished. Next year’s days need adding.</p>;
  const name = (id: string) => EXCHANGES.find((x) => x.id === id)!.index, merge = (rows: typeof list) => { const m = new Map<string, { d: (typeof list)[number]; ix: string[] }>(); for (const d of rows) { const k = `${d.kind}|${d.at ?? ''}|${d.name}`, h = m.get(k); if (h) h.ix.push(name(d.ex)); else m.set(k, { d, ix: [name(d.ex)] }); } return [...m.values()]; };
  return <div className="mc"><div className="mc-days">{groups.map((g) => <div key={g.day} className="mc-day"><b>{withDay(g.day)}</b><div>{merge(g.rows).map(({ d, ix }) => <p key={d.kind + d.name + ix[0]}><span className={`mc-kind k-${d.kind}`}>{KIND_WORDS[d.kind]}</span><span>{d.name}{d.at ? `, ${d.at} local time` : ''}{!ex && <span className="mc-sub">{ix.join(', ')}</span>}</span></p>)}</div></div>)}</div>{face !== 'small' && whole.length > list.length && <button className="mc-all" onClick={() => setAll(true)}>Show the rest of the year ({whole.length - list.length} more)</button>}{all && <button className="mc-all" onClick={() => setAll(false)}>Show fewer</button>}</div>;
}
const EX: [string, string][] = [['', 'All'], ...EXCHANGES.map((e) => [e.id, e.index] as [string, string])];
function DaysSection({ symbol }: { symbol: string }) {
  const [ex, setEx] = useState(exchangeFor(symbol)?.id ?? '');
  return <Section className="an-a w-3 w-tall" title="Special days for share indices" foot={<>On a closed day or an early close the index can still be quoted by your broker, but with few real buyers and sellers behind it. Expiry is when big futures and options contracts run out: trading is often heavy and the closing minutes can jump about. An index change is when index funds must buy the companies going in and sell the ones going out. Dates are each exchange’s own, times are local there. Closed days come from the exchanges’ 2027 calendars; the Australian ones from several published calendars that agree, because the ASX does not allow its site to be read by programs. Expiry and index days follow each one’s published rule. Hang Seng and DAX index changes are left out because their exact day could not be confirmed.</>}><Pick label="Which index" value={ex} list={EX} on={setEx} /><Days ex={ex || undefined} /></Section>;
}

// ---------------- the overnight handover ----------------
const CITY: Record<string, string> = { AUS200: 'Sydney', JPN225: 'Tokyo', HK50: 'Hong Kong' };
const moved = (v: number) => (Math.abs(v) < 0.05 ? 'barely moved' : `${v > 0 ? 'rose' : 'fell'} ${Math.abs(v).toFixed(1)}%`);
function handoverWords(d: Handover, tz: string): ReactNode {
  if (d.us === undefined || d.moved === undefined && d.gap === undefined) return d.note ?? null; const city = CITY[d.symbol] ?? 'the market', b = d.band !== undefined ? d.bands?.[d.band] : undefined;
  return <>{d.state === 'trading' ? <>{d.usName} {moved(d.us)} while {city} was shut, and {d.symbol} opened {Math.abs(d.gap!) < 0.05 ? 'level' : `${Math.abs(d.gap!).toFixed(1)}% ${d.gap! > 0 ? 'higher' : 'lower'}`}. It has {moved(d.since!).replace('rose', 'risen').replace('fell', 'fallen')} since.</> : <>Since {city} closed, {d.usName} has {moved(d.us).replace('rose', 'risen').replace('fell', 'fallen')} and {d.symbol} has {moved(d.moved!).replace('rose', 'risen').replace('fell', 'fallen')}{d.opens ? <>. It opens {withDay(dayIn(tz, d.opens))} at {clock(d.opens, tz)}</> : ''}.</>}{b && b.n > 0 && b.n < 30 && <> Only {b.n} past nights were like this, too few to lean on.</>}{b && b.n >= 30 && <> After {b.n} past nights like this it opened {sign(b.gap)}% on average, then moved {sign(b.day)}% by the close.</>}</>;
}
/** For each kind of US night: the average opening jump and the average move after the open, side by side on one scale. */
function NightBars({ d }: { d: Handover }) {
  const b = d.bands!, top = Math.max(0.2, ...b.flatMap((x) => [Math.abs(x.gap), Math.abs(x.day)])), H = 150;
  return <Plot height={H + 26} label={`${d.symbol}: average opening jump and average move after the open, by what the US did`}>{(w) => { const col = w / 5, tight = col < 100, y = (v: number) => H / 2 - (v / top) * (H / 2 - 20), bw = Math.min(34, col / 3.4), off = tight ? col / 4 : bw / 2 + 12, names = w < 560 ? ['≤ −1%', '−1 to −0.3', '±0.3', '0.3 to 1', '≥ +1%'] : BANDS.map((x) => x.name);
    return <g>{b.map((x, i) => { const m = i * col + col / 2, bar = (v: number, at: number, c: string) => <><rect className={c} x={at} width={bw} y={Math.min(y(0), y(v))} height={Math.max(1.5, Math.abs(y(v) - y(0)))} rx={1.5} /><text x={at + bw / 2} y={v >= 0 ? y(v) - 5 : y(v) + 15} textAnchor="middle" className={tight ? 'mc-tight' : undefined}>{sign(v)}</text></>; return <g key={x.n + BANDS[i].name}>{i === d.band && <rect className="mc-here" x={i * col + 3} y={0} width={col - 6} height={H + 24} />}{bar(x.gap, m - off - bw / 2, 'mc-gapbar')}{bar(x.day, m + off - bw / 2, 'mc-daybar')}<text x={m} y={H + 17} textAnchor="middle" className={tight ? 'mc-tight' : undefined}>{names[i]}</text></g>; })}<line className="pk-zero" x1={0} x2={w} y1={y(0)} y2={y(0)} /></g>; }}</Plot>;
}
const odd = (o?: { k: number; n: number; pct?: number }) => (!o ? '' : o.pct === undefined ? `${o.k} of ${o.n}` : `${o.pct}%`);
export function Night({ symbol, face = 'large' }: Body & { symbol: string }) {
  const d = useLive<Handover>(`/api/macro/handover?symbol=${encodeURIComponent(symbol)}`, 60), tz = useTz(); if (!d?.symbol) return <State d={d} rows={5} />;
  return <div className="mc"><p className="mc-say">{handoverWords(d, tz)}</p>{d.note && d.us !== undefined && <p className="mc-note">{d.note}</p>}
    {d.bands && face !== 'small' && <><p className="mc-key"><i className="mc-gapbar" />Opening jump<i className="mc-daybar" />From the open to the close{d.band !== undefined && <><i className="mc-here" />Now</>}<span>average, %, by what {d.usName} did overnight</span></p><NightBars d={d} />
      {face === 'large' && <table className="co-table mc-t"><thead><tr><th>{d.usName} overnight</th><th>Nights</th><th>Opened the same way</th><th>Kept going after the open</th></tr></thead><tbody>{d.bands.map((b, i) => <tr key={BANDS[i].name} className={i === d.band ? 'on' : ''}><td>{BANDS[i].name}</td><td>{b.n}</td><td>{odd(b.opened)}</td><td>{odd(b.went)}</td></tr>)}</tbody></table>}
      <p className="mc-note">The US night explains about <b>{d.inGap}%</b> of how big the opening jump was, and about <b>{d.inDay}%</b> of what happened after it. {d.nights} nights since {d.from && new Date(d.from * 1000).getFullYear()}.</p></>}
  </div>;
}
function NightSection({ symbol }: { symbol: string }) {
  const [m, setM] = useState(HANDOVER.includes(symbol) ? symbol : 'AUS200');
  return <Section className="an-e w-6" title="The overnight handover" foot={<>Sydney, Tokyo and Hong Kong are shut while New York trades. This takes {m}’s last close and its next open, and the move in US500 between the two, from your broker’s own candles over the last five years. Nights with no full US session, and half days, are left out. “Kept going” counts days that closed beyond their open in the same direction as the US night: near 50% means the night told you nothing about the day. Once the market is open the news is already in the price.</>}><Pick label="Which market" value={m} list={HANDOVER.map((x) => [x, x])} on={setM} /><Night symbol={m} /></Section>;
}

// ---------------- the page and the widgets ----------------
export function MacroPart({ symbol }: { symbol: string }) {
  return <div className="an-gridwrap mc-page"><BanksSection />{!IS_DEMO && <NightSection symbol={symbol} />}<Section className={IS_DEMO ? 'an-e w-6' : 'an-a w-4'} title="Government bond yields" foot={<>A yield is what a government pays to borrow. Two-year yields follow what traders expect the central bank to do; ten-year yields add growth and inflation. Each figure is the country’s own official one, published once a day after trading. Australia’s comes out about a week late.</>}><Yields /></Section><PairSection symbol={symbol} />{!IS_DEMO && <Section className="an-b w-9" title="Results against forecasts" foot={<>The forecast is the one in the news calendar before the release. The result is read from the official statistics source once it is out, usually within the hour, and the first figure is kept even if it is later revised. Above or below is not the same as good or bad: a high jobless figure usually hurts a currency, a high inflation figure often lifts it. Covered so far: the main US releases, and inflation and unemployment for the UK and the euro area.</>}><Results /></Section>}<DaysSection symbol={symbol} /></div>;
}
/** The widgets. `opt` remembers which index or market was picked. */
export function MacroWidget({ a, face, symbol, save }: { a: AddOn; face: Face; symbol: string; save: (fn: (x: AddOn) => void) => void }) {
  const { first } = usePair(symbol), replay = useStore((s) => s.workspace.replay?.active), set = (k: string, v: string) => save((x) => { x.opt = { ...x.opt, [k]: v }; }); if (replay) return <div className="wg-note">Hidden during replay, because it would give away the date.</div>;
  if (a.type === 'beforeopen') return <div className="wg mc-wg"><BeforeOpenPanel face={face} /></div>;
  const night = a.opt?.market && HANDOVER.includes(a.opt.market) ? a.opt.market : HANDOVER.includes(symbol) ? symbol : 'AUS200';
  return <div className="wg mc-wg">{a.type === 'banks' ? <Banks face={face} /> : a.type === 'results' ? <Results face={face} /> : a.type === 'yields' ? <><Yields face={face} />{first && face !== 'small' && (pairCountries(symbol) || YIELD_PAIRS ? <PairGap symbol={first} face={face === 'large' ? 'medium' : 'small'} /> : <p className="mc-note">{noGap(symbol)}</p>)}</> : a.type === 'days' ? <>{face !== 'small' && <Pick label="Which index" value={a.opt?.ex ?? ''} list={EX} on={(v) => set('ex', v)} />}<Days face={face} ex={a.opt?.ex || undefined} /></> : <>{face !== 'small' && <Pick label="Which market" value={night} list={HANDOVER.map((x) => [x, x])} on={(v) => set('market', v)} />}<Night symbol={night} face={face} /></>}</div>;
}
