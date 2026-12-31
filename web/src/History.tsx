// Trade history: every finished trade on the account for the period you pick, what it made after costs, and the totals. Click one to see it on the chart.
import { useEffect, useMemo, useState } from 'react';
import { historyStats, type HistoryReply, type PastTrade } from '../../shared/history';
import { formatTime } from '../../shared/sessions';
import { get } from './api';
import { lastAnswer } from './remember';
import { downloadCsv } from './csv';
import { MarketIcon } from './MarketIcon';
import { marketMenu, showPast, useStore } from './store';
import { cash } from './TradeActions';

const SPANS: [number, string][] = [[7, '7 days'], [30, '30 days'], [90, '3 months'], [365, '1 year']];
const PAGE = 100;
const pct = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(2)}%`;
const tone = (x: number | undefined) => (!x ? '' : x > 0 ? 'pos' : 'neg');
const held = (t: PastTrade) => { if (!t.opened) return '–'; const m = Math.max(1, Math.round((t.closed - t.opened) / 60)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`; };

export function TradeHistory() {
  const trades = useStore((s) => s.botTrades), symbols = useStore((s) => s.symbols), tz = useStore((s) => s.settings.timezone), picked = useStore((s) => s.pastTrade);
  const [days, setDays] = useState(() => Number(localStorage.getItem('boobook-history-days')) || 30), [mine, setMine] = useState(false), [market, setMarket] = useState('');
  const [d, setD] = useState<HistoryReply | null>(() => lastAnswer<HistoryReply>(`/api/history?days=${days}`)), [again, setAgain] = useState(0), [n, setN] = useState(PAGE);
  const lastClose = trades?.deals.reduce((a, x) => (x.closing ? Math.max(a, x.time) : a), 0) ?? 0; // a trade that has just closed brings the list up to date
  useEffect(() => {
    let off = false, timer = 0;
    const ask = () => get<HistoryReply>(`/api/history?days=${days}`).then((r) => { if (off) return; setD(r); if (r.loading) timer = window.setTimeout(ask, 1500); }).catch(() => { if (!off) setD((was) => ({ trades: was?.trades ?? [], loading: 0, error: 'The server is not answering. Press Refresh to try again.' })); });
    void ask(); return () => { off = true; clearTimeout(timer); };
  }, [days, lastClose, again]);
  const pick = (v: number) => { setDays(v); setN(PAGE); try { localStorage.setItem('boobook-history-days', String(v)); } catch { /* private browsing */ } };
  const list = d?.trades ?? [], markets = useMemo(() => [...new Set(list.map((t) => t.symbol))].sort(), [list]), at = markets.includes(market) ? market : '';
  const rows = useMemo(() => list.filter((t) => (!mine || t.own) && (!at || t.symbol === at)), [list, mine, at]), s = useMemo(() => historyStats(rows), [rows]);
  const dp = (sym: string) => symbols.find((x) => x.name === sym)?.digits ?? 2, cur = d?.currency ?? trades?.currency, name = SPANS.find((x) => x[0] === days)?.[1] ?? `${days} days`;
  const save = () => downloadCsv('trade-history', ['Opened', 'Closed', 'Market', 'Side', 'Size', 'Entry', 'Exit', 'Result %', `Result ${cur ?? ''}`.trim(), 'Before costs', 'Commission', 'Overnight and fees', 'Costs', 'Placed from'], rows.map((t) => [t.opened ? formatTime(t.opened, tz) : '', formatTime(t.closed, tz), t.symbol, t.side, t.volume, +t.entry.toFixed(dp(t.symbol)), +t.exit.toFixed(dp(t.symbol)), t.pct === undefined ? '' : +t.pct.toFixed(3), t.net ?? '', t.gross ?? '', t.commission ?? '', t.other ?? '', t.costs ?? '', t.own === undefined ? '' : t.own ? 'Boobook' : 'Elsewhere']));
  const money = rows.some((t) => t.commission !== undefined), other = rows.some((t) => t.other); // the overnight column only when something was charged
  const charge = (x: number | undefined) => (x === undefined ? '–' : !x ? 'none' : cash(x, cur));
  return (
    <div className="hist">
      <div className="hist-bar">
        <span className="group seg">{SPANS.map(([v, t]) => <button key={v} className={days === v ? 'on' : ''} onClick={() => pick(v)}>{t}</button>)}</span>
        <select value={at} aria-label="Market" onChange={(e) => { setMarket(e.target.value); setN(PAGE); }}><option value="">Every market</option>{markets.map((m) => <option key={m}>{m}</option>)}</select>
        <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only trades placed from Boobook</label>
        <button onClick={() => setAgain((x) => x + 1)}>Refresh</button>
        <button disabled={!rows.length} onClick={save}>Save as spreadsheet</button>
      </div>
      {!!rows.length && (
        <div className="hist-sum">
          {s.net !== undefined && <div><span>Result after costs</span><b className={tone(s.net)}>{s.pct !== undefined ? pct(s.pct) : cash(s.net, cur)}</b>{s.pct !== undefined && <em>{cash(s.net, cur)}</em>}</div>}
          <div><span>Trades</span><b>{s.trades}</b><em>{s.wins} won, {s.losses} lost</em></div>
          {s.avgWin !== undefined && <div><span>Average win</span><b className="pos">{cash(s.avgWin, cur)}</b></div>}
          {s.avgLoss !== undefined && <div><span>Average loss</span><b className="neg">{cash(s.avgLoss, cur)}</b></div>}
          {!!s.commission && <div><span>Commission</span><b>{cash(s.commission, cur)}</b><em>already taken off</em></div>}
          {!!s.other && <div><span>Overnight and fees</span><b>{cash(s.other, cur)}</b><em>already counted</em></div>}
        </div>)}
      {!!d?.loading && <div className="note" role="status">Reading older trades from your broker: {d.loading} {d.loading === 1 ? 'week' : 'weeks'} to go. The totals fill in as it goes.</div>}
      {d?.error && <div className="note warn">{d.error}</div>}
      {d?.recentOnly && !d.error && <div className="note">This connection only gives its recent trades, without costs.</div>}
      {!d ? <div className="note">Reading your trade history…</div> : !rows.length ? !d.loading && !d.error && <div className="note">No finished trades in the last {name}{mine || at ? ' that match' : ''}.</div> : (
        <table>
          <thead><tr><th>Closed</th><th>Market</th><th>Was</th><th>Size</th><th>Entry</th><th>Exit</th><th>Held for</th>{money && <><th>Before costs</th><th>Commission</th></>}{other && <th>Overnight and fees</th>}<th>Result after costs</th><th>From</th></tr></thead>
          <tbody>
            {rows.slice(0, n).map((t) => { const g = dp(t.symbol), move = (t.exit - t.entry) * (t.side === 'long' ? 1 : -1); return (
              <tr key={t.id} className={`pick ${picked?.id === t.id ? 'picked' : ''}`} aria-selected={picked?.id === t.id} title="Click to see this trade on the chart. Click again to take it off." onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) showPast(t); }}>
                <td className="mono">{formatTime(t.closed, tz)}</td>
                <td><button className="linkish" title="See this trade on the chart" onClick={() => showPast(t)} onContextMenu={(e) => marketMenu(e, t.symbol)}><MarketIcon name={t.symbol} />{t.symbol}</button></td>
                <td><span className={`dirpill ${t.side === 'long' ? 'buy' : 'sell'}`}>{t.side === 'long' ? 'LONG' : 'SHORT'}</span></td>
                <td className="mono" data-l="Size">{t.volume}{t.part ? ' (rest still open)' : ''}</td>
                <td className="mono" data-l="Entry">{t.entry.toFixed(g)}</td>
                <td className="mono" data-l="Exit">{t.exit.toFixed(g)}</td>
                <td className="mono" data-l="Held for">{held(t)}</td>
                {money && <><td className="mono" data-l="Before costs">{t.gross === undefined ? '–' : cash(t.gross, cur)}</td><td className="mono" data-l="Commission">{charge(t.commission)}</td></>}
                {other && <td className="mono" data-l="Overnight and fees">{charge(t.other)}</td>}
                <td data-l="Result" className={`mono ${tone(t.net ?? move)}`}>{t.net === undefined ? `${move > 0 ? '+' : ''}${move.toFixed(g)}` : <>{t.pct !== undefined && <b>{pct(t.pct)} · </b>}{cash(t.net, cur)}</>}</td>
                <td>{t.own === undefined ? '–' : t.own ? 'Boobook' : 'Elsewhere'}</td>
              </tr>); })}
          </tbody>
        </table>)}
      {rows.length > n && <button className="hist-more" onClick={() => setN(n + PAGE)}>Show {Math.min(PAGE, rows.length - n)} more of {rows.length}</button>}
    </div>
  );
}
