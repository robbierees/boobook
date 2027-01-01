// The screener: pick rules, pick a list of markets and a timeframe, and see which markets match.
import { MarketIcon } from './MarketIcon';
import { useEffect, useMemo, useState } from 'react';
import { downloadCsv } from './csv';
import type { RunResult } from '../../shared/scans';
import { SECTIONS } from '../../shared/markets';
import { NUMS, SCREEN_RULES, screenFilter, type Ranges, type ScreenResult, type ScreenRow } from '../../shared/screener';
import { formatTime } from '../../shared/sessions';
import type { Tf } from '../../shared/types';
import { get, send } from './api';
import { IS_DEMO } from './backend';
import { BIG_LISTS, TOP_STEPS, TURNOVER_STEPS, isBigList, narrow, sectorsIn, type SavedScan } from '../../shared/scans';
import { bigMoney } from '../../shared/sharedetails';
import { AsxSwitch, YahooSwitch } from './ShareBits';
import { YAHOO_OFF } from '../../shared/yahoo';
import { marketMenu, setSymbol, setTf, useStore } from './store';
import { isShareList, shareDigits, shareMenu, shareSymbol } from '../../shared/sharelists';

const TFS: Tf[] = ['15m', '30m', '1h', '2h', '4h', 'D', 'W'];
const PRESETS: [string, string[], string, Tf?][] = [
  ['Trend scan: buy signal', ['high-20', 'strong-run', 'above-200'], 'The trend-follower\'s weekly rule: a weekly close at a new 20-week high after a run of 30% or more, in a market above its 200 average. Sets the timeframe to weekly.', 'W'],
  ['Trend scan: close to a signal', ['near-high', 'strong-run', 'above-200'], 'The same strong run, and within 5% under the high. Sets the timeframe to weekly.', 'W'],
  ['Up-trends breaking out', ['above-200', 'high-20'], 'Above the 200 average and at a new 20-candle closing high.'],
  ['Strong up-trends', ['strong-up'], 'Trend score of 80 or more.'],
  ['Strong down-trends', ['strong-down'], 'Trend score of 20 or less.'],
  ['Dips in an up-trend', ['above-200', 'rsi-low'], 'Above the 200 average but RSI under 30.'],
  ['Fresh turns up', ['st-up'], 'Supertrend flipped up in the last 3 candles.'],
  ['Coiling', ['squeeze'], 'Gone quiet: a squeeze is on.'],
];
export const SHORT: Record<string, string> = Object.fromEntries(SCREEN_RULES.map((r) => [r.id, r.name.replace(/ \(.*\)$/, '')]));
const KEY = 'boobook-screener';
type Saved = { universe: string; tf: Tf; rules: string[]; match: 'all' | 'any'; limit?: number; sector?: string; minTurnover?: number; top?: number; f?: Ranges };
const load = (): Saved => { try { return { universe: 'favourites', tf: 'D', rules: ['above-200', 'high-20'], match: 'all', limit: 60, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { universe: 'favourites', tf: 'D', rules: ['above-200', 'high-20'], match: 'all', limit: 60 }; } };
type Col = 'symbol' | 'close' | 'changePct' | 'rsi' | 'score' | 'hits' | 'sector' | 'cap' | 'turnover';

export function ScreenerPanel() {
  const replay = useStore((s) => s.workspace.replay?.active);
  const tz = useStore((s) => s.settings.timezone);
  const symbols = useStore((s) => s.symbols);
  const mode = useStore((s) => s.status.mode);
  const [o, setO] = useState<Saved>(load);
  const [d, setD] = useState<(ScreenResult & { error?: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [sort, setSort] = useState<{ col: Col; down: boolean }>({ col: 'hits', down: true });
  const big = isBigList(o.universe);
  const [pick, setPick] = useState(false);
  const presetNow = PRESETS.find(([, rules, , tf]) => rules.length === o.rules.length && rules.every((r) => o.rules.includes(r)) && o.match === 'all' && (!tf || tf === o.tf))?.[0] || '';
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* private browsing */ } }, [o]);
  const run = (fresh = false) => {
    setBusy(true);
    get<ScreenResult & { error?: string }>(`/api/screener?${new URLSearchParams({ universe: o.universe, tf: o.tf, limit: String(o.limit || 60), ...(fresh ? { fresh: '1' } : {}) })}`)
      .then(setD).catch((e) => setD({ error: String(e.message) } as any)).finally(() => setBusy(false));
  };
  useEffect(() => { if (!replay) run(); }, [o.universe, o.tf, o.limit, replay, mode]); // changing the rules filters what is already loaded: no new scan
  const rows = useMemo(() => {
    const list = screenFilter(big ? narrow(d?.rows || [], o) : d?.rows || [], o.rules, o.match);
    const val = (r: ScreenRow): number | string => (sort.col === 'symbol' ? r.symbol : sort.col === 'sector' ? r.sector || '' : sort.col === 'hits' ? r.hits.length : r[sort.col] ?? -Infinity);
    return [...list].sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number); return sort.down ? -c : c; });
  }, [d, o.rules, o.match, sort, big, o.sector, o.minTurnover, o.top]);
  const sectors = useMemo(() => (big ? sectorsIn(d?.rows || []) : []), [d, big]);
  const sized = !!d?.rows?.some((r) => r.turnover), valued = !!d?.rows?.some((r) => r.cap);
  if (replay) return <div className="list"><div className="note">The screener looks at live markets, so it is hidden during replay.</div></div>;
  const toggle = (id: string) => setO((s) => ({ ...s, rules: s.rules.includes(id) ? s.rules.filter((x) => x !== id) : [...s.rules, id] }));
  const digits = (n: string) => symbols.find((s) => s.name === n)?.digits ?? 2;
  const th = (col: Col, label: string, title?: string) => <th title={title} style={{ cursor: 'pointer' }} onClick={() => setSort((s) => ({ col, down: s.col === col ? !s.down : col !== 'symbol' }))}>{label}{sort.col === col ? (sort.down ? ' ▼' : ' ▲') : ''}</th>;
  const slow = mode === 'crypto' ? 4 : mode === 'mock' ? 50 : 2, secs = Math.max(2, Math.round((o.limit || 60) / slow));
  return (
    <div className="list screener">
      <div className="scr-row"><button onClick={() => window.dispatchEvent(new Event('boobook-screener'))}>Open the full screener</button><span>Ranges on price, gains, size and more, small charts, and your own saved screens.</span></div>
      <div className="card">
        <div className="scr-row">
          <label>Markets <select value={o.universe} onChange={(e) => setO({ ...o, universe: e.target.value })}>
            <option value="favourites">My favourites</option>
            {SECTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            <option value="all">Every market</option>
            <optgroup label="Shares and funds (not your broker)">{shareMenu().map(([id, name]) => <option key={id} value={id}>{name}</option>)}</optgroup>
            {!IS_DEMO && <optgroup label="Whole share markets (scanned in the background)">{BIG_LISTS.map((l) => <option key={l.id} value={l.id} title={l.about}>{l.name}</option>)}</optgroup>}
          </select></label>
          <label>Timeframe <span className="seg">{TFS.map((t) => <button key={t} className={o.tf === t ? 'on' : ''} onClick={() => setO({ ...o, tf: t })}>{t}</button>)}</span></label>
          {o.universe !== 'favourites' && !isShareList(o.universe) && !isBigList(o.universe) && <label title="A broker only hands out a couple of candle requests a second, so a bigger scan takes longer.">Check up to <select value={o.limit} onChange={(e) => setO({ ...o, limit: Number(e.target.value) })}>{[30, 60, 100, 150].map((n) => <option key={n} value={n}>{n} markets</option>)}</select></label>}
          {!isBigList(o.universe) && <button onClick={() => run(true)} disabled={busy}>{busy ? 'Scanning…' : 'Scan again'}</button>}
        </div>
        {isBigList(o.universe) && <BigBar list={o.universe} onDone={() => run()} />}
        {big && d?.rows && d.rows.length > 0 && (sized
          ? <div className="scr-row"><b>Narrow it down:</b>
            {sectors.length > 0 && <label>Industry <select value={o.sector || ''} onChange={(e) => setO({ ...o, sector: e.target.value })}><option value="">Every industry</option>{sectors.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>}
            <label title={valued ? 'By company value' : 'By dollars traded a day, because this exchange\'s free list does not give company values'}>Size <select value={o.top || 0} onChange={(e) => setO({ ...o, top: Number(e.target.value) })}>{TOP_STEPS.map(([n, name]) => <option key={n} value={n}>{name}</option>)}</select></label>
            <label title="Average dollars traded a day over the last 20 days">Traded <select value={o.minTurnover || 0} onChange={(e) => setO({ ...o, minTurnover: Number(e.target.value) })}>{TURNOVER_STEPS.map(([n, name]) => <option key={n} value={n}>{name}</option>)}</select></label>
            {(o.sector || o.top || o.minTurnover) ? <button onClick={() => setO({ ...o, sector: '', top: 0, minTurnover: 0 })}>Clear</button> : null}
          </div>
          : <div className="note">This result was read before the industry and size filters were added. Press “Read it again” once to switch them on.</div>)}
        <div className="scr-row">
          <label>Ready-made scan <select value={presetNow} onChange={(e) => { const p = PRESETS.find((x) => x[0] === e.target.value); if (p) setO({ ...o, rules: p[1], match: 'all', tf: p[3] || o.tf }); }}>
            <option value="">{o.rules.length ? 'Your own rules' : 'Choose one…'}</option>
            {PRESETS.map(([name, , about]) => <option key={name} value={name} title={about}>{name}</option>)}
          </select></label>
          {presetNow && <span className="scr-about">{PRESETS.find((x) => x[0] === presetNow)?.[2]}</span>}
        </div>
        <div className="scr-row scr-chosen">
          <b>Rules ({o.rules.length})</b>
          {o.rules.map((id) => <button key={id} className="on chip" title="Click to remove this rule" onClick={() => toggle(id)}>{SHORT[id] || id} ✕</button>)}
          {!o.rules.length && <span>None chosen, so every market is shown.</span>}
          {o.rules.length > 1 && <span className="seg"><button className={o.match === 'all' ? 'on' : ''} title="A market must match every rule" onClick={() => setO({ ...o, match: 'all' })}>All</button><button className={o.match === 'any' ? 'on' : ''} title="A market needs to match at least one rule" onClick={() => setO({ ...o, match: 'any' })}>Any</button></span>}
          {o.rules.length > 0 && <button onClick={() => setO({ ...o, rules: [] })}>Clear</button>}
          <button aria-expanded={pick} onClick={() => setPick((x) => !x)}>{pick ? 'Hide the rule list ▴' : 'Add or change rules ▾'}</button>
        </div>
        {pick && (
          <div className="scr-rules">
            {(['Trend', 'Breakout', 'Momentum', 'Quiet'] as const).map((g) => (
              <div key={g} className="scr-group"><b>{g}</b><div>{SCREEN_RULES.filter((r) => r.group === g).map((r) => <button key={r.id} title={r.about} className={`chip${o.rules.includes(r.id) ? ' on' : ''}`} onClick={() => toggle(r.id)}>{r.name}</button>)}</div></div>
            ))}
          </div>
        )}
      </div>
      <Schedules now={big ? o : { ...o, sector: '', top: 0, minTurnover: 0 }} />
      {d?.error && (d.error === YAHOO_OFF ? <YahooSwitch /> : <div className="err">{d.error}</div>)}
      {busy && !d?.rows && <div className="note">Scanning… about {secs} seconds for this list.</div>}
      {d?.rows && (
        <div className="card">
          <div className="row"><b>{rows.length} of {d.rows.length} markets match{big && (o.sector || o.top || o.minTurnover) ? ' after narrowing' : ''}{o.rules.length ? '' : ' (no rules chosen, showing all)'}</b><span className="mono">{d.tf} · {formatTime(d.at, tz)}</span></div>
          {d.note && <div className="note">{d.note}{d.shares ? '' : ' Favourites are checked first. Raise "Check up to" for more.'}</div>}
          {rows.length > 0 && <div className="scr-row"><button title="Every matching row, to open in Excel, Numbers or Google Sheets" onClick={() => downloadCsv(`screener-${d.tf}`, ['Market', 'Name', 'Last close', 'Change %', 'RSI', 'Trend score', 'Industry', 'Company value', 'Traded a day', 'Matched'], rows.map((r) => [r.symbol, d.names?.[r.symbol] || '', r.close, r.changePct, r.rsi, r.score, r.sector, r.cap, r.turnover, r.hits.map((h) => SHORT[h] || h).join('; ')]))}>Save as a spreadsheet</button></div>}
          {rows.length > 0 && (
            <table className="bt-t scr-t">
              <thead><tr>{th('symbol', 'Market')}{th('close', 'Last close')}{th('changePct', 'Change', 'The last finished candle against the one before it')}{th('rsi', 'RSI')}{th('score', 'Trend', 'Trend score, 0 to 100. 80 or more is a strong up-trend, 20 or less a strong down-trend.')}{big && sectors.length > 0 && th('sector', 'Industry')}{big && valued && th('cap', 'Company value')}{big && sized && th('turnover', 'Traded a day', 'Average dollars traded a day over the last 20 days')}{th('hits', 'Rules matched')}</tr></thead>
              <tbody>{rows.slice(0, 200).map((r) => (
                <tr key={r.symbol} title={d.shares ? 'Click to open this share as a chart (free daily prices, not your broker)' : 'Click to open this market on the chart at this timeframe'} style={{ cursor: 'pointer' }} onClick={() => { setSymbol(d.shares ? shareSymbol(r.symbol) : r.symbol); setTf(d.tf); }} onContextMenu={d.shares ? undefined : (e) => marketMenu(e, r.symbol)}>
                  <td><b><MarketIcon name={d.shares ? shareSymbol(r.symbol) : r.symbol} />{r.symbol}</b>{d.shares && d.names?.[r.symbol] ? ` ${d.names[r.symbol]}` : ''}</td><td>{d.shares ? r.close.toFixed(shareDigits(r.close)) : r.close.toFixed(digits(r.symbol))}</td>
                  <td className={r.changePct > 0 ? 'pos' : r.changePct < 0 ? 'neg' : ''}>{r.changePct > 0 ? '+' : ''}{r.changePct.toFixed(2)}%</td>
                  <td>{r.rsi ?? 'n/a'}</td><td>{r.score ?? 'n/a'}</td>
                  {big && sectors.length > 0 && <td>{r.sector || ''}</td>}{big && valued && <td>{bigMoney(r.cap)}</td>}{big && sized && <td>{bigMoney(r.turnover)}</td>}
                  <td className="scr-hits">{r.hits.map((h) => <span key={h} className={o.rules.includes(h) ? 'on' : ''}>{SHORT[h] || h}</span>)}</td>
                </tr>))}</tbody>
            </table>)}
          {!rows.length && <div className="note">Nothing matches right now. Try fewer rules, "Match any rule", another timeframe or a bigger list.</div>}
          {d.problems.length > 0 && <div className="note">Could not check: {d.problems.join(', ')}</div>}
          <div className="note">Rules read finished candles only, so a result does not flicker while a candle is forming. A match is something to look at, not advice to trade.</div>
        </div>)}
    </div>
  );
}

interface BigStatus { list: string; name: string; running: boolean; done: number; total: number; at: number; kept: number; note?: string; error?: string; off?: string }
/** The controls for a whole-market list: start, progress and stop. */
export function BigBar({ list, onDone }: { list: string; onDone: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const [st, setSt] = useState<BigStatus | null>(null);
  useEffect(() => {
    let was = false, alive = true;
    const read = () => get<BigStatus>(`/api/bigscan?${new URLSearchParams({ list })}`).then((x) => { if (!alive) return; setSt(x); if (was && !x.running) onDone(); was = x.running; }).catch((e) => alive && setSt({ error: String(e.message) } as BigStatus));
    read(); const t = window.setInterval(read, 4000);
    return () => { alive = false; window.clearInterval(t); };
  }, [list]);
  if (!st) return null;
  if (st.error) return <div className="scr-row"><span className="err">{st.error}</span></div>;
  if (st.off === YAHOO_OFF) return <div className="scr-row asx-off"><YahooSwitch /></div>;
  if (st.off) return <div className="scr-row asx-off"><p>{st.off} “ASX shares (50 largest)” works without it, and so does your own share list.</p><AsxSwitch /></div>;
  const go = (what: 'start' | 'stop') => send<BigStatus>('POST', `/api/bigscan/${what}`, { list }).then((x) => what === 'start' && setSt(x)).catch(() => undefined);
  return (
    <div className="scr-row">
      {st.running
        ? <><b>Reading {st.name.toLowerCase().replace('asx', 'ASX').replace(' us ', ' US ')}: {st.done} of {st.total || '…'}</b><span className="bar"><i style={{ width: `${st.total ? Math.round((st.done / st.total) * 100) : 0}%` }} /></span><button onClick={() => go('stop')}>Stop</button></>
        : <><button className="primary" onClick={() => go('start')}>{st.at ? 'Read it again' : 'Read the whole market'}</button><span>{st.at ? `${st.kept.toLocaleString('en-AU')} shares, read ${formatTime(st.at, tz)}.` : 'Not read yet.'}</span>{st.note && <span className="err">{st.note}</span>}</>}
    </div>
  );
}

/** Scheduled scans: save the set-up on screen so it runs by itself and sends new matches to your phone. */
interface HistData { results?: RunResult[]; error?: string }
/** Past runs of one scheduled scan: what matched, and how those matches have moved since. */
function ScanHistory({ id }: { id: string }) {
  const tz = useStore((s) => s.settings.timezone);
  const [d, setD] = useState<HistData | null>(null);
  const [open, setOpen] = useState(0);
  useEffect(() => { get<HistData>(`/api/scans/history?id=${id}`).then(setD).catch((e) => setD({ error: String(e.message) })); }, [id]);
  if (!d) return <div className="note">Reading the history…</div>;
  if (d.error) return <div className="err">{d.error}</div>;
  const rs = d.results || [], pct = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)}%`), cls = (n: number | null) => (n === null ? '' : n > 0 ? 'pos' : n < 0 ? 'neg' : '');
  if (!rs.length) return <div className="note">No history yet. Each run from now on is written down (once a day), with the price of every match, so you can see here how they went afterwards.</div>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="bt-t scr-t cards-phone">
        <thead><tr><th>Run</th><th>Matches</th><th title="Average change of that run's matches from the price at the run to the latest close">Average since</th><th>Higher now</th><th>Best</th><th>Worst</th><th /></tr></thead>
        <tbody>{rs.slice(0, 30).map((r) => (
          <tr key={r.at}><td data-label="Run">{formatTime(r.at, tz)}</td><td data-label="Matches">{r.matches}</td><td data-label="Average since" className={cls(r.avgPct)}>{pct(r.avgPct)}</td><td data-label="Higher now">{r.winnersPct === null ? '—' : `${r.winnersPct}%`}</td>
            <td data-label="Best">{r.best ? `${r.best.symbol} ${pct(r.best.pct)}` : '—'}</td><td data-label="Worst">{r.worst ? `${r.worst.symbol} ${pct(r.worst.pct)}` : '—'}</td>
            <td data-label=""><button onClick={() => setOpen(open === r.at ? 0 : r.at)}>{open === r.at ? 'Hide' : 'Each match'}</button></td></tr>
        ))}</tbody>
      </table>
      {rs.filter((r) => r.at === open).map((r) => (
        <div key={r.at} className="scr-hist">{r.rows.map((x) => <span key={x.symbol} className={cls(x.pct)}><b>{x.symbol}</b> {x.then} → {x.now ?? '—'} ({pct(x.pct)})</span>)}</div>
      ))}
      <div className="row"><span className="note">The last {Math.min(rs.length, 30)} run{Math.min(rs.length, 30) === 1 ? '' : 's'}. A match that has since left the list has no latest price. Past results do not promise future ones.</span>
        <button onClick={() => downloadCsv('scan-history', ['Run', 'Market', 'Price at the run', 'Latest close', 'Change %'], rs.flatMap((r) => r.rows.map((x) => [new Date(r.at * 1000).toISOString().slice(0, 10), x.symbol, x.then, x.now, x.pct])))}>Save as a spreadsheet</button></div>
    </div>
  );
}

export function Schedules({ now }: { now: Saved }) {
  const [hist, setHist] = useState('');
  const tz = useStore((s) => s.settings.timezone);
  const [d, setD] = useState<{ scans: SavedScan[]; phone: boolean; error?: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', when: 'daily' as 'daily' | 'weekly', time: '17:00' });
  const [msg, setMsg] = useState('');
  const read = () => get<{ scans: SavedScan[]; phone: boolean }>('/api/scans').then(setD).catch(() => undefined);
  useEffect(() => { read(); }, []);
  useEffect(() => { if (!open) return; const t = window.setInterval(read, 8000); return () => window.clearInterval(t); }, [open]);
  const post = (url: string, body: unknown) => send<{ scans?: SavedScan[]; error?: string }>('POST', url, body).then((r) => { setMsg(r.error || ''); if (r.scans) setD((x) => ({ phone: !!x?.phone, scans: r.scans! })); return !r.error; }).catch((e) => { setMsg(String(e.message)); return false; });
  const listName = (u: string) => (u === 'favourites' ? 'My favourites' : u === 'all' ? 'Every market' : shareMenu().find(([id]) => id === u)?.[1] || BIG_LISTS.find((l) => l.id === u)?.name || u);
  const n = d?.scans.length || 0;
  const what = (s: { rules: string[]; match: string; f?: Ranges; sector?: string }) => [s.sector || '', ...NUMS.filter((x) => s.f?.[x.k]).map((x) => { const [a, b] = s.f![x.k]!; return `${x.name} ${a !== null && b !== null ? `${a} to ${b}` : a !== null ? `${a.toLocaleString('en-AU')} or more` : `${b!.toLocaleString('en-AU')} or less`}`; }), s.rules.length ? `${s.rules.length > 1 ? (s.match === 'all' ? 'all of: ' : 'any of: ') : ''}${s.rules.map((r) => SHORT[r] || r).join(', ')}` : ''].filter(Boolean).join(' · ');
  return (
    <div className="card">
      <div className="row" style={{ cursor: 'pointer', flexWrap: 'wrap' }} onClick={() => setOpen(!open)}><b style={{ whiteSpace: 'nowrap' }}>{open ? '▾' : '▸'} Scheduled scans ({n})</b><span>Run a set-up by itself and get new matches on your phone</span></div>
      {open && (
        <>
          {d && !d.phone && <div className="note">Phone notifications are off, so a scheduled scan will run and show its matches here but cannot message you. Switch them on in Settings, Phone notifications.</div>}
          {d?.scans.map((s) => (
            <div key={s.id} className="sched">
              <div className="row"><b>{s.name}</b><span className="mono">{s.when === 'daily' ? 'Mon to Fri' : 'Saturdays'} {s.time} · {s.on ? 'on' : 'off'}</span></div>
              <div>{listName(s.universe)} · {s.tf} · {what(s)}</div>
              <div>{s.lastRun ? `Last ran ${formatTime(s.lastRun, tz)}: ${s.lastNote || ''}` : 'Has not run yet.'}{s.lastHits?.length ? ` Matching now: ${s.lastHits.slice(0, 25).join(', ')}${s.lastHits.length > 25 ? '…' : ''}` : ''}</div>
              <div className="scr-row">
                <button onClick={() => post('/api/scans', { scan: { ...s, on: !s.on } })}>{s.on ? 'Switch off' : 'Switch on'}</button>
                <button onClick={() => { void post('/api/scans/run', { id: s.id }); setMsg('Running now. The result shows here in a moment.'); window.setTimeout(read, 5000); }}>Run now</button>
                <button onClick={() => post('/api/scans/delete', { id: s.id })}>Delete</button>
                <button title="What each past run matched, and how those matches have gone since" onClick={() => setHist(hist === s.id ? '' : s.id)}>{hist === s.id ? 'Hide history' : 'History'}</button>
              </div>
              {hist === s.id && <ScanHistory id={s.id} />}
            </div>
          ))}
          <div className="sched">
            <div><b>Schedule the set-up on screen:</b> {listName(now.universe)} · {now.tf} · {what(now) || 'no filters or rules chosen yet'}</div>
            <div className="scr-row">
              <label>Name <input value={f.name} maxLength={50} placeholder="e.g. ASX buy signals" onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
              <label>Run <select value={f.when} onChange={(e) => setF({ ...f, when: e.target.value as 'daily' | 'weekly' })}><option value="daily">every weekday</option><option value="weekly">every Saturday</option></select></label>
              <label title={`In your display timezone (${tz})`}>at <input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></label>
              <button className="primary" onClick={async () => { if (await post('/api/scans', { scan: { ...f, universe: now.universe, tf: now.tf, rules: now.rules, match: now.match, sector: now.sector, minTurnover: now.minTurnover, top: now.top, f: now.f, on: true } })) { setF({ ...f, name: '' }); setMsg('Saved. It will run by itself at that time.'); } }}>Save schedule</button>
            </div>
            {msg && <div className="note">{msg}</div>}
            <div className="note">You are told only about matches that are new since the last run. Times are in your display timezone. Daily share prices settle after each market closes, so about 17:00 Brisbane suits ASX shares and about 08:00 suits US shares.</div>
          </div>
        </>
      )}
    </div>
  );
}
