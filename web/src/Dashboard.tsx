import { dayIn } from '../../shared/specialdays';
import { MarketIcon } from './MarketIcon';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { NewsData } from '../../server/news';
import type { ScanData } from '../../server/app';
import { openNow } from '../../shared/analytics';
import { atPrice, currencies, onceEach, ranked, type MarketRow, type MarketsView } from '../../shared/profile';
import { BANKS, decisions } from '../../shared/banks';
import { SECTIONS, currenciesFor, sectionOf } from '../../shared/markets';
import { formatTime } from '../../shared/sessions';
import { get } from './api';
import { lastAnswer } from './remember';
import { OrdersPanel } from './Orders';
import { Spark } from './PhoneHome';
import { Tick } from './plotkit';
import { NewsTables, TrendStrip, useTrends } from './Terminal';
import { worth } from './TradeActions';
import { usePoll } from './Widgets';
import { getState, marketMenu, setSymbol, useStore } from './store';

const SCAN_TFS = ['W', 'D', '4h', '1h', '15m'] as const;
const money = (n: number) => n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const until = (secs: number) => { const m = Math.round(secs / 60); return m < 0 ? `${-m} min ago` : m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.floor(m / 60)} h ${m % 60} min` : `in ${Math.floor(m / 1440)} d`; };

// The scan and the news are shared by every tile that shows them, and asked for at most once a minute.
const cache = new Map<string, { at: number; p: Promise<unknown> }>();
function shared<T>(url: string): Promise<T> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 60000) return hit.p as Promise<T>;
  const p = get<T>(url); cache.set(url, { at: Date.now(), p }); p.catch(() => cache.delete(url));
  return p;
}
function useShared<T>(url: string): T | null {
  const replay = useStore((s) => s.workspace.replay?.active);
  const [d, setD] = useState<T | null>(() => (replay ? null : lastAnswer<T>(url)));
  useEffect(() => {
    if (replay) return;
    let live = true;
    const load = () => { shared<T>(url).then((x) => { if (live) setD(x); }).catch(() => { /* the tile says it has nothing */ }); };
    load(); const t = window.setInterval(load, 5 * 60 * 1000);
    return () => { live = false; window.clearInterval(t); };
  }, [url, replay]);
  return d;
}
const useNow = () => { const [, tick] = useState(0); useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 30000); return () => window.clearInterval(t); }, []); return Date.now() / 1000; };
type Go = (symbol: string) => void;
const justOpen: Go = (s) => setSymbol(s);

function useTiles(most = 30) {
  const list = useStore((s) => s.settings.watchlist);
  const prices = useStore((s) => s.prices);
  const prev = useStore((s) => s.prevClose);
  return list.slice(0, most).map((sym) => { const p = prices[sym], pc = prev[sym]; return { sym, p, ch: p !== undefined && pc ? ((p - pc) / pc) * 100 : null }; });
}
const useDigits = () => { const symbols = useStore((s) => s.symbols); return (sym: string) => symbols.find((x) => x.name === sym)?.digits ?? 2; };

/** Trades finished since midnight where the user lives, and how many of them made money on price. */
function useClosedToday() {
  const trades = useStore((s) => s.botTrades), tz = useStore((s) => s.settings.timezone); useNow();
  const local = new Date(new Date().toLocaleString('en-US', { timeZone: tz })), midnight = new Date(local); midnight.setHours(0, 0, 0, 0);
  const dayStart = Date.now() / 1000 - (local.getTime() - midnight.getTime()) / 1000;
  const closedToday = (trades?.deals || []).filter((d) => d.closing && d.time >= dayStart && d.entryPrice !== undefined);
  const wins = closedToday.filter((d) => (d.side === 'sell' ? d.price > d.entryPrice! : d.price < d.entryPrice!)).length; // a closing sell ends a buy
  return { n: closedToday.length, won: wins };
}

/** Balance, open trades, trades closed today, how many favourites are up, AI runs. */
export function AccountTiles() {
  const trades = useStore((s) => s.botTrades);
  const runs = useStore((s) => s.agent.runsToday);
  const maxRuns = useStore((s) => s.settings.ai.maxRunsPerDay);
  const alerts = useStore((s) => s.alerts);
  const tiles = useTiles();
  const known = tiles.filter((t) => t.ch !== null), ups = known.filter((t) => t.ch! >= 0).length;
  const pos = trades?.positions || [], openPos = pos.filter((p) => p.kind === 'position'), waiting = pos.filter((p) => p.kind === 'order');
  const { n: closed, won: wins } = useClosedToday();
  return (<>
    <div className="tile hero">
      <span className="lab">{trades?.accountKind === 'live' ? 'Balance · LIVE account' : trades?.accountKind === 'pretend' ? 'Practice balance' : 'Balance · demo account'}</span>
      <b className="mono big">{trades?.balance !== undefined ? money(trades.balance) : '…'}</b>
      <span>Closed trades only. Open trades count when they close.</span>
    </div>
    <div className="tile stat"><span className="lab">Open trades</span><b className="mono big">{openPos.length}</b><span>{openPos.filter((p) => p.label === 'Boobook').length} yours · {waiting.length} waiting orders</span></div>
    <div className="tile stat"><span className="lab">Closed today</span><b className="mono big">{closed}</b><span>{closed ? `${wins} won · ${closed - wins} lost` : 'None yet today'}</span></div>
    <div className="tile stat"><span className="lab">Favourites up today</span><b className="mono big">{known.length ? `${ups}/${known.length}` : '…'}</b><span className="breadth"><i style={{ width: `${known.length ? (ups / known.length) * 100 : 0}%` }} /></span></div>
    <div className="tile stat"><span className="lab">AI runs · alerts</span><b className="mono big">{runs}/{maxRuns}</b><span>{alerts.length} alert{alerts.length === 1 ? '' : 's'} set</span></div>
  </>);
}

/** Every favourite as a coloured tile: price, today's move and the trend on five timeframes. */
export function HeatMap({ go = justOpen }: { go?: Go }) {
  const scan = useShared<ScanData>('/api/scan');
  const tiles = useTiles(), digitsOf = useDigits();
  return (<>
    <div className="heat">
      {tiles.map((t) => { const s = t.ch === null ? 0 : Math.min(1, Math.abs(t.ch) / 2), dir = t.ch === null ? '' : t.ch >= 0 ? 'up' : 'down', row = scan?.rows?.find((r) => r.symbol === t.sym); return (
        <button key={t.sym} className={`heat-tile ${dir}`} style={{ ['--s' as string]: s }} onClick={() => go(t.sym)} onContextMenu={(e) => marketMenu(e, t.sym)} title={`Open ${t.sym} on the charts`}>
          <b><MarketIcon name={t.sym} />{t.sym}</b>
          <span className="mono heat-px">{t.p !== undefined ? t.p.toFixed(digitsOf(t.sym)) : '…'}</span>
          <span className="mono heat-ch">{t.ch === null ? '' : `${t.ch >= 0 ? '▲' : '▼'} ${Math.abs(t.ch).toFixed(2)}%`}</span>
          <span className="heat-tfs">{SCAN_TFS.map((tf) => { const tr = row?.trends[tf]; return <i key={tf} className={tr || 'wait'} title={`${tf}: ${tr || 'scanning'}`}>{tf}</i>; })}</span>
        </button>); })}
      {!tiles.length && <div className="note">Add favourites with the star beside the search box and they appear here.</div>}
    </div>
    <div className="note">The per cent is today's move. The arrows are the trend on each timeframe; a dash means no clear trend.{scan ? '' : ' Trends are still scanning…'}</div>
  </>);
}

/** Open trades and waiting orders, each with a bar from its stop to its target showing where price is now. Looking only. */
export function OpenTrades({ go = justOpen }: { go?: Go }) {
  const trades = useStore((s) => s.botTrades);
  const prices = useStore((s) => s.prices);
  const digitsOf = useDigits();
  const pos = trades?.positions || [];
  return (<>
    {!pos.length && <div className="note">No open trades or waiting orders.</div>}
    {pos.map((p) => {
      const px = prices[p.symbol], d = digitsOf(p.symbol), dir = p.side === 'buy' ? 1 : -1, who = p.label === 'Boobook' ? 'MY' : 'OTHER';
      const move = px !== undefined && p.kind === 'position' ? (px - p.price) * dir : null;
      const span = p.stopLoss !== undefined && p.takeProfit !== undefined ? p.takeProfit - p.stopLoss : 0;
      const at = (v: number) => `${Math.max(0, Math.min(1, (v - p.stopLoss!) / span)) * 100}%`;
      return (
        <div key={p.id} className="trade" onClick={() => go(p.symbol)} onContextMenu={(e) => marketMenu(e, p.symbol)} title={`Open ${p.symbol} on the charts`}>
          <div className="row"><span className={`who ${who === 'MY' ? 'my' : ''}`}>{who}</span><b><MarketIcon name={p.symbol} />{p.symbol}</b><span className={`dirpill ${p.side}`}>{p.kind === 'order' ? `${p.orderType || 'order'} ${p.side}` : p.side === 'buy' ? 'LONG' : 'SHORT'}</span><span className="mono">{p.volume} @ {p.price.toFixed(d)}</span><span className="spacer" />
            {move !== null && <b className={`mono ${move >= 0 ? 'pos' : 'neg'}`}>{(() => { const m = px === undefined ? undefined : worth(p, px), bal = getState().botTrades?.balance; return m !== undefined && bal ? `${m >= 0 ? '+' : ''}${((m / bal) * 100).toFixed(2)}% · ` : ''; })()}{move >= 0 ? '+' : ''}{move.toFixed(d)}</b>}
            {p.kind === 'order' && <span>waiting</span>}</div>
          {span !== 0 && <div className="track" style={{ ['--in' as string]: at(p.price) }} title="Left end is the stop, right end is the target. The line is the entry and the dot is the price now."><i className="entry" style={{ left: at(p.price) }} />{px !== undefined && <i className={`now ${move !== null && move < 0 ? 'neg' : ''}`} style={{ left: at(px) }} />}</div>}
          {span !== 0 && <div className="row mono track-lab"><span>Stop {p.stopLoss!.toFixed(d)}</span><span className="spacer" /><span>Target {p.takeProfit!.toFixed(d)}</span></div>}
        </div>);
    })}
    <div className="note">Result as per cent of your balance, then in price points.</div>
  </>);
}

const STOCKS = /crude oil inventor|natural gas storage|api weekly/i; // rated low by the calendar, but they are what moves oil and gas each week
/**
 * The next releases with the time, what is forecast and what it was before. With a market: that market's currencies, plus
 * anything high impact anywhere, bank holidays in its countries, and the weekly oil and gas stock reports on an energy screen.
 */
export function ComingNews({ symbol, kind }: { symbol?: string; kind?: string | null } = {}) {
  const news = useShared<NewsData>('/api/news'), now = useNow(), tz = useStore((s) => s.settings.timezone), mine = symbol ? currenciesFor(symbol) : [], oil = kind === 'Energy' || (!!symbol && sectionOf(symbol) === 'Energy');
  const coming = (news?.calendar || []).filter((e) => e.time > now - 900 && (e.impact === 'High' || (oil && STOCKS.test(e.title)) || ((e.impact === 'Medium' || e.impact === 'Holiday') && (!mine.length || mine.includes(e.currency))))).sort((a, b) => a.time - b.time).slice(0, 12);
  const today = formatTime(now, tz).split(' ')[0], when = (t: number) => { const [d, clock] = formatTime(t, tz).split(' '); return d === today ? clock : `${d.slice(0, 5)} ${clock}`; };
  const bank = coming.length ? null : BANKS.flatMap((b) => decisions(b).filter((t) => t > now && (!mine.length || mine.includes(b.currency))).slice(0, 1).map((time) => ({ name: b.name, time }))).sort((a, b) => a.time - b.time)[0];
  return (<>
    {!news && <div className="note">Loading the calendar…</div>}
    {news && !coming.length && <div className="note">Nothing more on this week’s calendar. Next week’s list comes out on the weekend.{bank ? ` The next central bank decision is the ${bank.name}, ${when(bank.time)}.` : ''}</div>}
    {coming.map((e, i) => { const h = e.impact === 'Holiday'; return (<div key={i} className={`ev ${e.impact} ${!h && e.time - now < 900 ? 'soon' : ''}`}><span className="cur">{e.currency}</span><span className="ev-t">{e.title}{h && !/holiday/i.test(e.title) ? ' (holiday)' : ''}{(e.forecast || e.previous) && <i className="ev-f">{[e.forecast && `forecast ${e.forecast}`, e.previous && `was ${e.previous}`].filter(Boolean).join(', ')}</i>}</span><span className="mono ev-w">{!h ? when(e.time) : when(e.time).includes(' ') ? when(e.time).split(' ')[0] : 'today'}<i>{h ? '' : until(e.time - now)}</i></span></div>); })}
  </>);
}

/** The markets where most timeframes point the same way. */
export function Agreeing({ go = justOpen }: { go?: Go }) {
  const scan = useShared<ScanData>('/api/scan');
  const best = [...(scan?.rows || [])].filter((r) => r.agreeDirection !== 'flat' && r.agree >= 4).sort((a, b) => b.agree - a.agree).slice(0, 4);
  return (<>
    {!scan && <div className="note">Scanning your favourites… about 10 seconds the first time.</div>}
    {scan && !best.length && <div className="note">No market has a clear direction across timeframes right now.</div>}
    {best.map((r) => (<div key={r.symbol} className="ev" style={{ cursor: 'pointer' }} onClick={() => go(r.symbol)} onContextMenu={(e) => marketMenu(e, r.symbol)}><span className={`cur ${r.agreeDirection}`}>{r.agreeDirection === 'up' ? '▲' : '▼'}</span><span className="ev-t"><b><MarketIcon name={r.symbol} />{r.symbol}</b> {r.agree} of 5 timeframes {r.agreeDirection}</span></div>))}
  </>);
}

export function Headlines({ max = 8 }: { max?: number }) {
  const news = useShared<NewsData>('/api/news');
  const tz = useStore((s) => s.settings.timezone);
  return (<>
    <div className="heads">{(news?.headlines || []).slice(0, max).map((h, i) => (<a key={i} href={h.link} target="_blank" rel="noreferrer noopener"><span className="mono">{dayIn(tz, h.time) === dayIn(tz, Date.now() / 1000) ? formatTime(h.time, tz).split(' ')[1] : dayIn(tz, h.time).slice(8) + '/' + dayIn(tz, h.time).slice(5, 7)}</span><b>{h.source}</b><span>{h.title}</span></a>))}</div>
    {news && !news.headlines.length && <div className="note">No headlines could be loaded right now.</div>}
    {!news && <div className="note">Loading headlines…</div>}
  </>);
}

type Col = 'name' | 'ch' | 'used' | 'r20' | 'r60' | 'place';
const pc = (v: number | undefined, d = 1) => (v === undefined ? '–' : `${+v.toFixed(d) > 0 ? '+' : ''}${(+v.toFixed(d) || 0).toFixed(d)}%`), tone = (v?: number | null) => (!v ? '' : v > 0 ? 'up' : 'down');
/** Every market on your list in one table. Press a heading to sort, a market to chart it. */
function MarketTable({ go, rows }: { go: Go; rows: Map<string, MarketRow> }) {
  const tiles = useTiles(200), digitsOf = useDigits(), range = useStore((s) => s.dayRange), trends = useTrends(), listName = useStore((s) => s.settings.listName) || 'Favourites', [sort, setSort] = useState<{ by: Col; down: boolean } | null>(null);
  const val = (t: (typeof tiles)[number], k: Col) => { const r = rows.get(t.sym); return k === 'name' ? t.sym : k === 'ch' ? t.ch ?? undefined : k === 'used' ? r?.usedPct : r?.[k]; };
  const list = !sort ? tiles : [...tiles].sort((a, b) => { const x = val(a, sort.by), y = val(b, sort.by); if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1; const c = typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number); return sort.down ? -c : c; });
  const head = (k: Col, name: string, why: string, cls = '') => <th className={cls} aria-sort={sort?.by === k ? (sort.down ? 'descending' : 'ascending') : 'none'}><button title={why} onClick={() => setSort((s) => (s?.by !== k ? { by: k, down: k !== 'name' } : s.down === (k !== 'name') ? { by: k, down: !s.down } : null))}>{name}{sort?.by === k ? (sort.down ? ' ▼' : ' ▲') : ''}</button></th>;
  return <section className="tp"><h3>{listName} <span>{tiles.length} markets</span></h3>
    {tiles.length ? <table className="tt dk-markets"><thead><tr>{head('name', 'Market', 'Its name at your broker')}<th className="c-spark">Last day</th><th>Last</th>{head('ch', 'Today', 'Change since yesterday’s close')}<th className="c-range">Low to high today</th>{head('used', 'Day used', 'Today’s high to low against an average day', 'c-mid')}<th className="c-tr" title="Trend on the week, day, 4 hour, 1 hour and 15 minute charts"><span className="dk-tfs"><i>W</i><i>D</i><i>4</i><i>1</i><i>15</i></span></th>{head('r20', '20 days', 'Change over 20 days', 'c-mid')}{head('r60', '60 days', 'Change over 60 days', 'c-mid')}{head('place', 'In its year', 'Where price sits between the lowest and highest price of the last year', 'c-year')}</tr></thead>
      <tbody>{list.map((t) => { const r = rows.get(t.sym), g = range[t.sym], n = digitsOf(t.sym), at = g && t.p !== undefined && g[0] > g[1] ? Math.max(0, Math.min(1, (t.p - g[1]) / (g[0] - g[1]))) * 100 : null; return (
        <tr key={t.sym} onClick={() => go(t.sym)} onContextMenu={(e) => marketMenu(e, t.sym)}>
          <td><button className="dk-name" title={`Open ${t.sym} on the charts`}><MarketIcon name={t.sym} />{t.sym.replace(/^\$/, '')}</button></td>
          <td className="c-spark"><Spark name={t.sym} price={t.p} dir={tone(t.ch)} /></td>
          <td><Tick v={t.p}>{t.p === undefined ? '…' : t.p.toFixed(n)}</Tick></td><td className={tone(t.ch)}>{t.ch === null ? '–' : pc(t.ch, 2)}</td>
          <td className="c-range">{at !== null && <span className="dk-range" title={`Low ${g[1].toFixed(n)}, high ${g[0].toFixed(n)}`}><i style={{ left: `${at}%` }} /></span>}</td>
          <td className="c-mid">{r?.usedPct === undefined ? '–' : `${Math.round(r.usedPct)}%`}</td><td className="c-tr"><TrendStrip t={trends[t.sym]} /></td>
          <td className={`c-mid ${tone(r?.r20)}`}>{pc(r?.r20)}</td><td className={`c-mid ${tone(r?.r60)}`}>{pc(r?.r60)}</td>
          <td className="c-year">{r?.place !== undefined && <span className="dk-range" title={`${Math.round(r.place)} on a scale from the year’s low (0) to its high (100)`}><i style={{ left: `${r.place}%` }} /></span>}</td>
        </tr>); })}</tbody></table> : <p>Add markets with the star beside the search box and they appear here.</p>}
  </section>;
}

/** Each kind of market today: how many are up, and the biggest rise and fall in it. */
function GroupTable({ go, rows, loading }: { go: Go; rows: MarketRow[]; loading: boolean }) {
  const groups = SECTIONS.map((name) => { const all = rows.filter((r) => r.section === name), live = onceEach(all.filter((r) => r.usedPct !== undefined)).sort((a, b) => b.dayPct - a.dayPct); return { name, n: all.length, live, up: live.filter((r) => r.dayPct > 0).length }; }).filter((g) => g.n);
  const one = (r: MarketRow | undefined) => (r ? <button className="dk-name dk-end" title={`Open ${r.symbol} on the charts`} onClick={() => go(r.symbol)}>{r.symbol}<span className={tone(r.dayPct)}>{pc(r.dayPct, 2)}</span></button> : '–');
  return <section className="tp"><h3>Every group today</h3>{groups.length > 0 && groups.every((g) => !g.live.length) ? <p>No market has traded yet today, or they are all shut. This fills in once they open.</p> : groups.length ? <table className="tt dk-groups"><thead><tr><th>Group</th><th title="Markets trading when they were last read today, out of all of them. A dash means shut, or not read yet">Trading today</th><th className="c-share"><span className="not-phone">Share going </span>up</th><th>Biggest rise</th><th>Biggest fall</th></tr></thead><tbody>{groups.map((g) => { const best = g.live[0], worst = g.live[g.live.length - 1], pct = g.live.length ? Math.round((100 * g.up) / g.live.length) : 0; return (
    <tr key={g.name}><td>{g.name}</td><td>{g.live.length ? `${g.live.length} of ${g.n}` : '–'}</td>
      <td className="c-share">{g.name === 'Forex' ? <span title="A pair going up is another currency going down, so pairs have no up or down as a group. See the currencies list."><span className="not-phone">see currencies</span></span> : g.live.length > 0 && <span className="dk-split" role="img" aria-label={`${pct}% up`}><b>{pct}%</b><i><u style={{ width: `${pct}%` }} /></i></span>}</td>
      <td>{one(best && best.dayPct > 0 ? best : undefined)}</td><td>{one(worst && worst.dayPct < 0 ? worst : undefined)}</td></tr>); })}</tbody></table> : <p>{loading ? 'Reading the markets…' : 'No markets read yet.'}</p>}</section>;
}

/** The home screen: account, your markets, open trades, what is moving everywhere, and the news coming up. */
export function Dashboard({ onClose }: { onClose: () => void }) {
  const replay = useStore((s) => s.workspace.replay?.active), t = useStore((s) => s.botTrades), prices = useStore((s) => s.prices), runs = useStore((s) => s.agent.runsToday), maxRuns = useStore((s) => s.settings.ai.maxRunsPerDay), alerts = useStore((s) => s.alerts.length);
  const { d: book } = usePoll<MarketsView & { error?: string }>('/api/analytics/markets', 120), rows = useMemo(() => new Map((book?.rows || []).map((r) => [r.symbol, r])), [book]), good = (book?.rows || []).filter((r) => !r.jump && !r.stale).map((r) => atPrice(r, prices[r.symbol]));
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const go: Go = (sym) => { setSymbol(sym); onClose(); };
  const o = openNow(t?.positions || [], prices, t?.balance), waiting = (t?.positions || []).filter((p) => p.kind === 'order').length, today = useClosedToday(), open = onceEach(good).filter((r) => r.section !== 'Forex' && r.usedPct !== undefined), up = open.filter((r) => r.dayPct > 0).length;
  const moving = ranked(good, 'moving', 10), ccy = currencies(book?.rows || []), most = Math.max(1, ...ccy.map((x) => Math.abs(x.strength)));
  const cell = (name: string, v: ReactNode, cls = '') => <div className={`qb-c ${cls}`}><i>{name}</i><b>{v}</b></div>;
  return (
    <div className="dash dk" role="region" aria-label="Dashboard">
      <h1 className="sr-only">Dashboard</h1>
      {replay && <p className="dk-note">Replay is running. This page shows live markets, so its numbers are not part of the replay.</p>}
      <div className="quotebar dk-strip">
        {getState().status.mode === 'crypto' ? <div className="qb-c dk-bal"><i>Account</i><b>None: prices only</b></div> : <div className="qb-c dk-bal"><i>{t?.accountKind === 'live' ? 'Balance, live account' : t?.accountKind === 'pretend' ? 'Practice balance' : 'Balance, demo account'}</i><b>{t?.balance !== undefined ? money(t.balance) : '…'}</b></div>}
        {cell('Open result', o.resultPct === undefined ? '–' : <span className={tone(+o.resultPct.toFixed(2))}>{pc(o.resultPct, 2)}</span>)}
        {cell('If every stop is hit', o.noStop.length ? <span className="down">{o.noStop.length === 1 ? `${o.noStop[0]} has no stop` : `${o.noStop.length} have no stop`}</span> : o.atStopsPct === undefined ? '–' : <span className={tone(+o.atStopsPct.toFixed(2))}>{pc(o.atStopsPct, 2)}</span>)}
        {cell('Open and waiting', `${o.trades} and ${waiting}`)}{cell('Closed today', today.n ? `${today.won} won, ${today.n - today.won} lost` : 'None')}
        {cell('Markets up today', open.length ? `${Math.round((100 * up) / open.length)}% of ${open.length.toLocaleString('en-AU')}` : '–')}{cell('AI runs', `${runs} of ${maxRuns}`, 'not-phone')}{cell('Alerts set', alerts, 'not-phone')}
      </div>
      <div className="dk-body">
        <div className="dk-main">
          <MarketTable go={go} rows={rows} />
          <div className="trades-dock dk-trades"><OrdersPanel /></div>
          <GroupTable go={go} rows={good} loading={!book} />
        </div>
        <div className="dk-side termcol"><div className="dk-mid">
          <section className="tp"><h3>Moving most today <span>{book?.rows?.length ? `${book.rows.filter((r) => r.usedPct !== undefined).length.toLocaleString('en-AU')} of ${book.rows.length.toLocaleString('en-AU')} read today` : ''}</span></h3>
            {moving.length ? <table className="tt dk-moving"><thead><tr><th>Market</th><th>Today</th><th title="Today’s change against this market’s own normal day. 1 is a full normal day’s move">Times normal</th></tr></thead><tbody>{moving.map((r) => <tr key={r.symbol} onClick={() => go(r.symbol)} onContextMenu={(e) => marketMenu(e, r.symbol)}><td><button className="dk-name"><MarketIcon name={r.symbol} />{r.symbol}</button></td><td className={tone(r.dayPct)}>{pc(r.dayPct, 2)}</td><td>{Math.abs(r.move).toFixed(1)}</td></tr>)}</tbody></table> : <p>{!book ? 'Reading the markets…' : book.error || 'Nothing out of the ordinary, or the markets are shut.'}</p>}
          </section>
          {ccy.length > 2 && <section className="tp"><h3>Currencies this month <span>strongest first</span></h3>{ccy.map((x) => <div key={x.name} className="dk-ccy" title={`${x.name}: stronger in ${x.up} of ${x.n} pairs over 20 days`}><b>{x.name}</b><span><u className={x.strength >= 0 ? 'good' : 'bad'} style={{ width: `${(Math.abs(x.strength) / most) * 50}%`, [x.strength >= 0 ? 'left' : 'right']: '50%' }} /></span><span>{Math.abs(x.strength) < 0.3 ? 'flat' : x.strength > 0 ? 'up' : 'down'}</span></div>)}</section>}
          </div><div className="dk-news"><NewsTables rows={8} /></div>
        </div>
      </div>
    </div>
  );
}
