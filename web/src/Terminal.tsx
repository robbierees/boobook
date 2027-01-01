// The information side of the main screen: the quote bar over the charts, and the Market column with depth, levels, announcements and headlines.
// Looking only. Sell and Buy put a plan on the chart, exactly as they do from a market's menu; nothing is ever sent from here.
import { useEffect, useRef, useState, Suspense, useMemo } from 'react';
import { depthMap, type BookSnap } from '../../shared/depthmap';
import { later } from './later';
import { Tick, useSolid } from './plotkit';
import { ladderSums, spreadWords, type Quote } from '../../shared/homerow';
import { currenciesFor } from '../../shared/markets';
import { formatTime } from '../../shared/sessions';
import { isShareSymbol, shareDigits, shareName, tickerOf } from '../../shared/sharelists';
import { useShareCloses } from './ShareBits';
import { get } from './api';
import { MarketIcon } from './MarketIcon';
import { planMarket } from './plans';
import type { Tf } from '../../shared/types';
import { useStory } from './StoryLine';
import { marketMenu, setTf, useStore } from './store';
import { px, useDigits, useLevels, usePoll } from './Widgets';

/** Live bid and ask for a list of markets. The server already has these streaming, so asking costs the broker nothing. */
export function useQuotes(names: string[]): Record<string, Quote> {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({}), replay = useStore((s) => !!s.workspace.replay?.active), key = names.filter((n) => n && !isShareSymbol(n)).slice(0, 48).join(',');
  useEffect(() => {
    if (!key || replay) { setQuotes({}); return; } let on = true, t = 0;
    const go = async () => { if (!document.hidden) { try { const q = await get<Record<string, Quote>>(`/api/quotes?symbols=${encodeURIComponent(key)}`); if (on) setQuotes(q); } catch { if (on) setQuotes({}); } } if (on) t = window.setTimeout(go, 1500); };
    void go(); return () => { on = false; window.clearTimeout(t); };
  }, [key, replay]);
  return quotes;
}

const signed = (n: number, d: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(d)}`;
const span = (secs: number) => { const m = Math.max(0, Math.round(secs / 60)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`; };
interface Hours { hours?: { open: boolean; changes?: number | null } }

export function QuoteBar({ symbol }: { symbol: string }) {
  const own = useDigits(symbol), share = isShareSymbol(symbol), replay = useStore((s) => !!s.workspace.replay?.active), free = useStore((s) => s.status.mode === 'crypto'); // free crypto prices: no account behind them, and the market never shuts
  const about = useStore((s) => s.symbols.find((x) => x.name === symbol)?.description), live = useStore((s) => s.prices[symbol]), before = useStore((s) => s.prevClose[symbol]);
  const day = useShareCloses(share && !replay ? [symbol] : [])[symbol]; // a share has no live price here: its last daily close
  const q = useQuotes([symbol])[symbol], { d } = useLevels(share ? '' : symbol), { d: hrs } = usePoll<Hours>(share ? null : `/api/hours?symbol=${encodeURIComponent(symbol)}`, 60);
  if (replay) return null;
  const L = d && !d.error && d.symbol === symbol ? d : null, at = (n: string) => L?.levels.find((l) => l.name === n)?.price;
  const price = live ?? L?.price ?? day?.price, digits = share && price ? shareDigits(price) : own, prev = before || day?.prev || at("Yesterday's close"), ch = price !== undefined && prev ? price - prev : null, dir = ch === null || ch === 0 ? '' : ch > 0 ? 'up' : 'down';
  const hi = at("Today's high"), lo = at("Today's low"), top = hi === undefined ? undefined : Math.max(hi, price ?? hi), low = lo === undefined ? undefined : Math.min(lo, price ?? lo);
  const h = hrs?.hours, left = h?.changes ? h.changes - Date.now() / 1000 : null;
  const cell = (k: string, v: string, cls = '') => <div className={`qb-c ${cls}`}><i>{k}</i><b>{v}</b></div>;
  return (
    <div className="quotebar" onContextMenu={(e) => marketMenu(e, symbol)}>
      <div className="qb-id"><MarketIcon name={symbol} /><div><b>{symbol.replace(/^\$/, '')}</b><i>{share ? [shareName(tickerOf(symbol)), 'Last daily close'].filter(Boolean).join(' · ') : about && about !== symbol ? about : h ? (h.open ? 'Market open' : 'Market closed') : ''}</i></div></div>
      <div className={`qb-last ${dir}`}><b><Tick v={price}>{px(price, digits)}</Tick></b><span>{ch === null ? '' : `${signed(ch, digits)}`}<br />{ch === null ? '' : `${signed((ch / prev!) * 100, 2)}%`}</span></div>
      {!share && <>
        {cell('Open', px(at("Today's open"), digits))}
        {cell('High', px(top, digits))}
        {cell('Low', px(low, digits))}
        {cell('Prev close', px(prev, digits))}
        <div className="qb-c qb-range" title="Where price sits between today's low and high"><i>Day range</i><div>{top !== undefined && low !== undefined && price !== undefined && top > low && <u style={{ left: `${((price - low) / (top - low)) * 100}%` }} />}</div></div>
        {cell('Avg day used', L && Number.isFinite(L.usedPct) ? `${Math.round(L.usedPct)}%` : '–', 'qb-wide')}
        {free ? cell('Hours', 'Never closes', 'qb-wide') : cell(h && !h.open ? 'Opens in' : h && left === null ? 'Hours' : 'Closes in', left !== null ? span(left) : h?.open ? 'Never closes' : '–', 'qb-wide')}
      </>}
      <span className="spacer" />
      {!share && !free && <div className="qb-deal">
        <button className="sell" title={`Plan a sell on ${symbol}: it draws the entry, stop and target on the chart. Nothing is sent.`} onClick={() => void planMarket(symbol, 'short')}><i>Sell</i><b><Tick v={q?.bid}>{px(q?.bid, digits)}</Tick></b></button>
        <span title="Spread: the gap between Sell and Buy">{q ? spreadWords(q, digits) : '–'}</span>
        <button className="buy" title={`Plan a buy on ${symbol}: it draws the entry, stop and target on the chart. Nothing is sent.`} onClick={() => void planMarket(symbol, 'long')}><i>Buy</i><b><Tick v={q?.ask}>{px(q?.ask, digits)}</Tick></b></button>
      </div>}
    </div>
  );
}

interface Depth { bid?: number; ask?: number; note?: string; error?: string; bids?: { price: number; size: number }[]; asks?: { price: number; size: number }[] }
const Blocks3D = later(() => import('./Blocks3D'), 'Blocks3D'), ROWS = 60, COLS = 30, history = new Map<string, BookSnap[]>();
/** The last minute of the ladder as a landscape: price across, time front to back, size as height. */
function Depth3D({ snaps, digits, n }: { snaps: BookSnap[]; digits: number; n: number }) {
  const m = useMemo(() => depthMap(snaps, ROWS, COLS), [n]), tall = useMemo(() => (m ? m.size.map((x) => x / (m.most || 1)) : []), [m]); if (!m) return null; // `n` counts the looks taken
  const last = snaps[snaps.length - 1], best = last.bids[0]?.price ?? last.asks[0]?.price ?? m.lo, slot = (p: number) => (p - m.lo) / m.step - 0.5;
  return <><p className="ld-say">Height is how much is waiting. A ridge running back is size that has stayed at one price. A gap is where price can move easily.</p>
    <Suspense fallback={<div style={{ height: 340 }} />}><Blocks3D cols={COLS} rows={ROWS} tall={tall} flow={n} height={340} deep={8} turn={-0.42} label="The last minute of waiting orders: green are buyers, red are sellers, height is size."
      tint={(i: number) => { const age = Math.floor(i / COLS) / (ROWS - 1), lit = Math.round(38 + 62 * age ** 1.4), front = Math.floor(i / COLS) === ROWS - 1; return mixed(m.side[i] > 0 ? (front ? '#6dffb0' : '#27c777') : front ? '#ff9aa6' : '#f0465a', lit); }}
      words={[{ text: m.lo.toFixed(digits), col: 0, row: ROWS + 5 }, { text: best.toFixed(digits), col: slot(best), row: ROWS + 5, cls: 'key' }, { text: m.hi.toFixed(digits), col: COLS - 1, row: ROWS + 5 }, { text: 'Now', col: -2.6, row: ROWS - 2 }, { text: m.secs ? `${m.secs}s ago` : '', col: -3.4, row: Math.max(0, ROWS - snaps.length) }]}
      read={(i: number) => { const x = m.at(i); return m.size[i] ? `${m.side[i] > 0 ? 'Buyers' : 'Sellers'} ${m.size[i].toLocaleString('en-AU', { maximumFractionDigits: 1 })} near ${x.price.toFixed(digits)}, ${x.ago ? `${x.ago}s ago` : 'now'}` : null; }} /></Suspense></>;
}
/** A colour at so many per cent of its strength over black. */
const mixed = (hex: string, pct: number) => `#${[1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) * pct) / 100).toString(16).padStart(2, '0')).join('')}`;
/** The ladder: sellers waiting above, buyers waiting below, the price between them. Bar length is size; the fainter bar behind it is everything from the price out to there. */
export function DepthLadder({ symbol }: { symbol: string }) {
  const digits = useDigits(symbol), [d, setD] = useState<Depth | null>(null), before = useRef(new Map<string, number>()), last = useStore((s) => s.prices[symbol]), was = useRef<number | undefined>(undefined), way = useRef(''), [solid, setSolid] = useSolid('depth', false), looks = useRef(0);
  useEffect(() => {
    let on = true; setD(null); before.current = new Map();
    const go = () => { if (!document.hidden) get<Depth>(`/api/depth?symbol=${encodeURIComponent(symbol)}`).then((x) => { if (on) { const t = Date.now(), h = history.get(symbol) || [], fresh = h.length && t - h[h.length - 1].t > 10_000 ? [] : h; if (x.bids?.length || x.asks?.length) { history.set(symbol, [...fresh.slice(1 - ROWS), { t, bids: x.bids || [], asks: x.asks || [] }]); looks.current++; } } if (on) setD((old) => { before.current = new Map([...(old?.bids || []).map((q) => [`b${q.price}`, q.size] as [string, number]), ...(old?.asks || []).map((q) => [`a${q.price}`, q.size] as [string, number])]); return x; }); }).catch(() => undefined); };
    go(); const t = window.setInterval(go, 1000); return () => { on = false; window.clearInterval(t); };
  }, [symbol]);
  if (last !== undefined && was.current !== undefined && last !== was.current) way.current = last > was.current ? 'up' : 'down'; was.current = last;
  const N = 7, bids = (d?.bids || []).slice(0, N), asks = (d?.asks || []).slice(0, N), size = (n: number) => n.toLocaleString('en-AU', { maximumFractionDigits: 1 });
  const { buy, sell, buyPct, most, deep } = ladderSums(bids, asks), biggest = Math.max(0, ...bids.map((x) => x.size), ...asks.map((x) => x.size));
  const row = (x: { price: number; size: number }, i: number, side: 'bid' | 'ask', list: { size: number }[]) => {
    const total = list.slice(0, i + 1).reduce((t, q) => t + q.size, 0), old = before.current.get(`${side[0]}${x.price}`), moved = old === undefined || Math.abs(old - x.size) < 1e-9 ? '' : x.size > old ? ' more' : ' less';
    return <div key={`${side}${x.price}`} className={`ld ${side}${x.size === biggest ? ' wall' : ''}${moved}`} title={`${side === 'bid' ? 'Buyers' : 'Sellers'} waiting at ${x.price.toFixed(digits)}: ${size(x.size)}. From the price out to here: ${size(total)}`}>
      <span className="ld-b">{side === 'bid' && <><s style={{ width: `${(total / deep) * 100}%` }} /><u style={{ width: `${(x.size / most) * 100}%` }} /><b>{size(x.size)}</b></>}</span><span className="ld-p">{x.price.toFixed(digits)}</span><span className="ld-a">{side === 'ask' && <><s style={{ width: `${(total / deep) * 100}%` }} /><u style={{ width: `${(x.size / most) * 100}%` }} /><b>{size(x.size)}</b></>}</span></div>;
  };
  const gap = d?.bid !== undefined && d?.ask !== undefined ? Math.max(0, d.ask - d.bid) : null, lean = Math.abs(buyPct - 50) < 5 ? 'About the same number are waiting to buy and to sell' : buyPct > 50 ? 'More is waiting to be bought than sold near this price' : 'More is waiting to be sold than bought near this price';
  return (
    <section className="tp ladder"><h3>Who is waiting to trade <span className="tp-pick" role="group" aria-label="How to show it"><button aria-pressed={!solid} onClick={() => setSolid(false)}>Ladder</button><button aria-pressed={solid} title="The last minute of waiting orders, as a landscape" onClick={() => setSolid(true)}>3D</button></span></h3>
      {bids.length || asks.length ? <>
        <p className="ld-say" title="These orders can be pulled at any moment, so this is a picture of now, not a forecast.">{lean}</p>
        <div className="ld-bal" role="img" aria-label={`Buyers ${buyPct}%, sellers ${100 - buyPct}% of the size shown`} title={`Buyers ${size(buy)}, sellers ${size(sell)}. This is your broker's own order book, not the whole market.`}><i style={{ width: `${buyPct}%` }}>Buyers {buyPct}%</i><i>{100 - buyPct}% Sellers</i></div>
        {solid ? <Depth3D snaps={history.get(symbol) || []} digits={digits} n={looks.current} /> : <>{asks.length > 0 && <div className="ld-side">{asks.map((x, i) => row(x, i, 'ask', asks)).reverse()}<div className="ld-tell ask"><b>Sellers</b><span>{size(sell)} waiting</span><span>Buying has to use this up for price to pass {asks[asks.length - 1].price.toFixed(digits)}</span></div></div>}
        <div className={`ld-now ${way.current}`}><span>{gap === null ? '' : `Spread ${gap.toFixed(digits)}`}</span><b>{px(last ?? d?.bid, digits)}</b><span>{way.current === 'up' ? '▲ just rose' : way.current === 'down' ? '▼ just fell' : ''}</span></div>
        {bids.length > 0 && <div className="ld-side">{bids.map((x, i) => row(x, i, 'bid', bids))}<div className="ld-tell bid"><b>Buyers</b><span>{size(buy)} waiting</span><span>Selling has to use this up for price to pass {bids[bids.length - 1].price.toFixed(digits)}</span></div></div>}</>}
      </> : <p>{!d ? 'Loading…' : d.error ? d.error : 'Your broker is not showing waiting orders for this market right now. Sell and Buy prices at the top are still live.'}</p>}
    </section>
  );
}

function LevelTable({ symbol }: { symbol: string }) {
  const digits = useDigits(symbol), live = useStore((s) => s.prices[symbol]), { d, failed } = useLevels(symbol);
  const price = live ?? d?.price, rows = d?.levels ? [...d.levels].sort((a, b) => b.price - a.price) : [];
  const merged: { name: string; price: number }[] = []; for (const r of rows) { const last = merged[merged.length - 1]; if (last && last.price === r.price) last.name += `, ${r.name.toLowerCase()}`; else merged.push({ name: r.name, price: r.price }); }
  const cut = price === undefined ? -1 : merged.findIndex((r) => r.price <= price), at = cut < 0 ? merged.length : cut, near = merged.slice(Math.max(0, at - 4), at + 4), mark = Math.min(4, at);
  const line = (r: { name: string; price: number }) => <tr key={r.name}><td title={r.name}>{r.name}</td><td>{r.price.toFixed(digits)}</td><td>{price === undefined ? '' : `${signed(((r.price - price) / price) * 100, 2)}%`}</td></tr>;
  return (
    <section className="tp"><h3>Levels</h3>
      {!merged.length ? <p>{d?.error || (failed ? 'Could not load the levels. It will try again.' : 'Loading…')}</p>
        : <table className="tt levels"><thead><tr><th>Level</th><th>Price</th><th>Away</th></tr></thead><tbody>{near.slice(0, mark).map(line)}{price !== undefined && <tr className="now"><td>Last</td><td>{price.toFixed(digits)}</td><td /></tr>}{near.slice(mark).map(line)}</tbody></table>}
    </section>
  );
}

type Way = 'up' | 'down' | 'flat';
interface Scan { rows?: { symbol: string; trends: Record<string, Way> }[] }
const TF5: Tf[] = ['W', 'D', '4h', '1h', '15m'], NAME5: Record<string, string> = { W: 'week', D: 'day', '4h': '4 hour', '1h': '1 hour', '15m': '15 minute' }, WORD: Record<Way, string> = { up: 'up', down: 'down', flat: 'no clear trend' };
/** The trend of each favourite on five timeframes. The server works it out once and keeps it five minutes. */
export function useTrends(): Record<string, Record<string, Way>> { const { d } = usePoll<Scan>('/api/scan', 300); return Object.fromEntries((d?.rows || []).map((r) => [r.symbol, r.trends])); }
export function TrendStrip({ t }: { t?: Record<string, Way> }) {
  return <span className="tstrip" role="img" title={t ? TF5.map((k) => `${NAME5[k]}: ${WORD[t[k]] ?? 'not known'}`).join('\n') : 'Trends are worked out for the first 12 markets in the list'} aria-label={t ? TF5.map((k) => `${NAME5[k]} ${WORD[t[k]] ?? 'not known'}`).join(', ') : 'Trend not worked out'}>{TF5.map((k) => <u key={k} className={t?.[k] ?? 'none'} />)}</span>;
}

function ReadLine({ symbol, tf, on }: { symbol: string; tf: Tf; on: boolean }) {
  const s = useStory(symbol, tf);
  return <button className={`rd${on ? ' on' : ''}`} title={`${s?.text ?? ''}\n\nPress to put this timeframe on the chart. It describes finished candles; it is not a forecast.`} onClick={() => setTf(tf)}><b>{tf}</b>{s ? <><i className={s.way}>{s.way === 'up' ? '▲' : s.way === 'down' ? '▼' : '◆'}</i><span className={s.way === 'flat' ? '' : s.way}>{s.head}</span></> : <span>…</span>}</button>;
}
/** What the market is doing on each timeframe, one line each. */
function ReadTable({ symbol }: { symbol: string }) {
  const tf = useStore((s) => s.workspace.panels[Math.min(s.active, s.workspace.layout - 1)]?.tf);
  return <section className="tp"><h3>Read <span>press one to chart it</span></h3>{TF5.map((k) => <ReadLine key={k} symbol={symbol} tf={k} on={k === tf} />)}</section>;
}

interface News { calendar?: { title: string; currency: string; time: number; impact: string; forecast?: string; previous?: string }[]; headlines?: { source: string; title: string; time: number; link: string }[] }
/** Coming announcements for this market's currencies, and the headlines. */
export function NewsTables({ symbol, rows = 5 }: { /** left out: medium and high-impact news for every currency */ symbol?: string; rows?: number }) {
  const tz = useStore((s) => s.settings.timezone), replay = useStore((s) => !!s.workspace.replay?.active), { d, failed } = usePoll<News>('/api/news', 120);
  if (replay) return null;
  const now = Date.now() / 1000, ccy = symbol ? currenciesFor(symbol) : [], today = formatTime(now, tz).split(' ')[0];
  const next = (d?.calendar || []).filter((e) => e.time > now - 1800 && e.impact !== 'Holiday' && (ccy.includes(e.currency) || e.impact === 'High' || (!symbol && e.impact === 'Medium'))).sort((a, b) => a.time - b.time).slice(0, rows);
  const when = (t: number) => { const [day, clock] = formatTime(t, tz).split(' '); return day === today ? clock : `${day.slice(0, 5)} ${clock}`; };
  const ago = (t: number) => { const m = Math.max(0, Math.round((now - t) / 60)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
  return <>
    <section className="tp"><h3>Coming up <span>{symbol ? [...ccy, 'all high impact'].join(', ') : 'medium and high impact'}</span></h3>
      {next.length ? <table className="tt cal"><thead><tr><th>Time</th><th>Ccy</th><th>Event</th><th>Fcst</th><th>Prev</th></tr></thead><tbody>{next.map((e) => <tr key={`${e.time}${e.title}`} className={e.impact === 'High' ? 'big' : ''} title={`${e.title} · ${e.impact} impact`}><td>{when(e.time)}</td><td>{e.currency}</td><td>{e.title}</td><td>{e.forecast || '–'}</td><td>{e.previous || '–'}</td></tr>)}</tbody></table> : <p>{d ? 'Nothing more on this week’s calendar' : failed ? 'Could not load the calendar' : 'Loading…'}</p>}
    </section>
    <section className="tp grow"><h3>Headlines</h3>
      {(d?.headlines || []).slice(0, 30).map((h, i) => <a key={i} href={h.link} target="_blank" rel="noreferrer noopener" title={`${h.source}, ${formatTime(h.time, tz)}\n${h.title}`}><time>{ago(h.time)}</time><span>{h.title}</span></a>)}
      {d && !d.headlines?.length && <p>No headlines right now</p>}
    </section>
  </>;
}
/** Depth, the nearest levels and the read of every timeframe for the market on the active chart. */
export function MarketColumn({ symbol }: { symbol: string }) {
  const replay = useStore((s) => !!s.workspace.replay?.active);
  if (replay) return <p className="tp-off">Hidden during replay, so nothing gives away what happened next.</p>;
  const share = isShareSymbol(symbol);
  return <div className="termcol">{!share && <><DepthLadder symbol={symbol} /><LevelTable symbol={symbol} /><ReadTable symbol={symbol} /></>}<div className={share ? '' : 'only-mid'}><NewsTables symbol={symbol} /></div></div>;
}
