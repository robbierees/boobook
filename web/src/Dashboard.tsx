import { MarketIcon } from './MarketIcon';
import { useEffect, useState } from 'react';
import type { NewsData } from '../../server/news';
import type { ScanData } from '../../server/app';
import { formatTime } from '../../shared/sessions';
import { get } from './api';
import { lastAnswer } from './remember';
import { worth } from './TradeActions';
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

function useTiles() {
  const list = useStore((s) => s.settings.watchlist);
  const prices = useStore((s) => s.prices);
  const prev = useStore((s) => s.prevClose);
  return list.slice(0, 30).map((sym) => { const p = prices[sym], pc = prev[sym]; return { sym, p, ch: p !== undefined && pc ? ((p - pc) / pc) * 100 : null }; });
}
const useDigits = () => { const symbols = useStore((s) => s.symbols); return (sym: string) => symbols.find((x) => x.name === sym)?.digits ?? 2; };

/** Balance, open trades, trades closed today, how many favourites are up, AI runs. */
export function AccountTiles() {
  const trades = useStore((s) => s.botTrades);
  const runs = useStore((s) => s.agent.runsToday);
  const maxRuns = useStore((s) => s.settings.ai.maxRunsPerDay);
  const alerts = useStore((s) => s.alerts);
  const tz = useStore((s) => s.settings.timezone);
  const tiles = useTiles(); useNow();
  const known = tiles.filter((t) => t.ch !== null), ups = known.filter((t) => t.ch! >= 0).length;
  const pos = trades?.positions || [], openPos = pos.filter((p) => p.kind === 'position'), waiting = pos.filter((p) => p.kind === 'order');
  const local = new Date(new Date().toLocaleString('en-US', { timeZone: tz })), midnight = new Date(local); midnight.setHours(0, 0, 0, 0);
  const dayStart = Date.now() / 1000 - (local.getTime() - midnight.getTime()) / 1000;
  const closedToday = (trades?.deals || []).filter((d) => d.closing && d.time >= dayStart && d.entryPrice !== undefined);
  const wins = closedToday.filter((d) => (d.side === 'sell' ? d.price > d.entryPrice! : d.price < d.entryPrice!)).length; // a closing sell ends a buy
  return (<>
    <div className="tile hero">
      <span className="lab">{trades?.accountKind === 'live' ? 'Balance · LIVE account' : trades?.accountKind === 'pretend' ? 'Pretend balance' : 'Balance · demo account'}</span>
      <b className="mono big">{trades?.balance !== undefined ? money(trades.balance) : '…'}</b>
      <span>Closed trades only. Open trades count when they close.</span>
    </div>
    <div className="tile stat"><span className="lab">Open trades</span><b className="mono big">{openPos.length}</b><span>{openPos.filter((p) => p.label === 'Boobook').length} yours · {waiting.length} waiting orders</span></div>
    <div className="tile stat"><span className="lab">Closed today</span><b className="mono big">{closedToday.length}</b><span>{closedToday.length ? `${wins} won · ${closedToday.length - wins} lost` : 'None yet today'}</span></div>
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
    <div className="note">Colour strength is today's move (full colour at 2% or more). The small boxes are the trend on each timeframe: blue up, white down, outline no clear trend.{scan ? '' : ' Trends are still scanning…'}</div>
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
            {move !== null && <b className={`mono ${move >= 0 ? 'pos' : 'neg'}`}>{move >= 0 ? '+' : ''}{move.toFixed(d)}{(() => { const m = px === undefined ? undefined : worth(p, px), bal = getState().botTrades?.balance; return m !== undefined && bal ? ` · ${m >= 0 ? '+' : ''}${((m / bal) * 100).toFixed(2)}%` : ''; })()}</b>}
            {p.kind === 'order' && <span>waiting</span>}</div>
          {span !== 0 && <div className="track" title="Left end is the stop, right end is the target. The line is the entry and the dot is the price now."><i className="entry" style={{ left: at(p.price) }} />{px !== undefined && <i className={`now ${move !== null && move < 0 ? 'neg' : ''}`} style={{ left: at(px) }} />}</div>}
          {span !== 0 && <div className="row mono track-lab"><span>Stop {p.stopLoss!.toFixed(d)}</span><span className="spacer" /><span>Target {p.takeProfit!.toFixed(d)}</span></div>}
        </div>);
    })}
    <div className="note">Moves are in price points, then as per cent of your balance.</div>
  </>);
}

/** The next medium and high-impact economic releases, with a countdown. */
export function ComingNews() {
  const news = useShared<NewsData>('/api/news'), now = useNow();
  const coming = (news?.calendar || []).filter((e) => (e.impact === 'High' || e.impact === 'Medium') && e.time > now - 900).sort((a, b) => a.time - b.time).slice(0, 8);
  return (<>
    {!news && <div className="note">Loading the calendar…</div>}
    {news && !coming.length && <div className="note">No medium or high-impact releases left this week.</div>}
    {coming.map((e, i) => (<div key={i} className={`ev ${e.impact} ${e.time - now < 900 ? 'soon' : ''}`}><span className="cur">{e.currency}</span><span className="ev-t">{e.title}</span><span className="mono">{until(e.time - now)}</span></div>))}
  </>);
}

/** The markets where most timeframes point the same way. */
export function Agreeing({ go = justOpen }: { go?: Go }) {
  const scan = useShared<ScanData>('/api/scan');
  const best = [...(scan?.rows || [])].filter((r) => r.agreeDirection !== 'flat').sort((a, b) => b.agree - a.agree).slice(0, 4);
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
    <div className="heads">{(news?.headlines || []).slice(0, max).map((h, i) => (<a key={i} href={h.link} target="_blank" rel="noreferrer noopener"><span className="mono">{formatTime(h.time, tz).split(' ')[1]}</span><b>{h.source}</b><span>{h.title}</span></a>))}</div>
    {news && !news.headlines.length && <div className="note">No headlines could be loaded right now.</div>}
    {!news && <div className="note">Loading headlines…</div>}
  </>);
}

/** The home screen: account, every favourite market at a glance, open trades and what news is coming. Looking only; nothing here places or changes a trade. */
export function Dashboard({ onClose }: { onClose: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const replay = useStore((s) => s.workspace.replay?.active);
  const now = useNow();
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const go: Go = (sym) => { setSymbol(sym); onClose(); };
  return (
    <div className="dash" role="region" aria-label="Dashboard">
      <div className="dash-top">
        <h1>Dashboard</h1>
        <span className="mono">{formatTime(Math.floor(now), tz)}</span>
        <span className="spacer" />
        <button onClick={onClose}>Back to charts</button>
      </div>
      {replay && <div className="note">Replay is running. The dashboard shows live markets, so its numbers are not part of the replay.</div>}
      <div className="dash-grid">
        <AccountTiles />
        <div className="tile wide"><span className="lab">Your markets</span><HeatMap go={go} /></div>
        <div className="tile half"><span className="lab">Open trades</span><OpenTrades go={go} /></div>
        <div className="tile half"><span className="lab">News coming up</span><ComingNews /><span className="lab" style={{ marginTop: 12 }}>Timeframes agreeing</span><Agreeing go={go} /></div>
        <div className="tile wide"><span className="lab">Headlines</span><Headlines /></div>
      </div>
    </div>
  );
}
