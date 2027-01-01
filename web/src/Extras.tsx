// Three Tools windows: Holdings, Compare markets, and Set-up check + backup.
import { useEffect, useMemo, useRef, useState } from 'react';
import { LineSeries, createChart, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { BACKUP_PARTS, type Backup } from '../../shared/backup';
import { alignDays, commonStart, percentSeries, ratioSeries, type LinePoint } from '../../shared/compare';
import { ImportTrades } from './ImportTrades';
import { EXIT_RULES, type ExitRule, type HistoryPoint, type HoldingRow, type HoldingTotals } from '../../shared/holdings';
import type { DividendRow } from '../../shared/dividends';
import { downloadCsv } from './csv';
import type { GrowthStats } from '../../shared/growth';
import { formatTime } from '../../shared/sessions';
import { isShareSymbol, shareSymbol } from '../../shared/sharelists';
import type { Tf } from '../../shared/types';
import { fetchCandles, get, send } from './api';
import { IS_DEMO } from './backend';
import { setSymbol, setTf, useStore } from './store';

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2>{title}</h2><button onClick={onClose}>Close</button></div>
        {children}
      </div>
    </div>
  );
}
const money = (n: number) => n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number, unit = '') => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}${unit}`;

// ---- Holdings
interface HoldingsData { rows: HoldingRow[]; totals: HoldingTotals[]; at: number; error?: string }
export function HoldingsModal({ onClose }: { onClose: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const [d, setD] = useState<HoldingsData | null>(null);
  const [f, setF] = useState({ ticker: '', qty: '', cost: '', bought: '', note: '', rule: '', ruleValue: '' });
  const setRule = async (r: HoldingRow, rule: string, ruleValue?: number) => take(await send<HoldingsData>('POST', '/api/holdings', { holding: { id: r.id, ticker: r.ticker, qty: r.qty, cost: r.cost, bought: r.bought, note: r.note, rule, ruleValue } }));
  const [msg, setMsg] = useState('');
  const take = (r: HoldingsData) => { if (r.error) { setMsg(r.error); return false; } setMsg(''); setD(r); return true; };
  useEffect(() => { get<HoldingsData>('/api/holdings').then(take).catch((e) => setMsg(String(e.message))); }, []);
  const add = async () => { if (take(await send<HoldingsData>('POST', '/api/holdings', { holding: f }))) setF({ ticker: '', qty: '', cost: '', bought: '', note: '', rule: f.rule, ruleValue: f.ruleValue }); };
  return (
    <Modal title="Holdings" onClose={onClose}>
      <div className="note">The shares you own and what you paid. Bring them in from a file your broker gives you, or type them in. Nothing here connects to a broker, and nothing is bought or sold. Prices are free daily closes, so today's move shows after the market shuts.</div>
      {d && d.totals.length > 0 && (
        <div className="hold-totals">
          {d.totals.map((t) => (
            <div key={t.currency} className="card">
              <div><b>{t.currency}</b> · {t.count} holding{t.count > 1 ? 's' : ''}</div>
              <div className="mono big">{money(t.value)}</div>
              <div className={`mono ${t.gain >= 0 ? 'up' : 'down'}`}>{signed(t.gain)} ({signed(t.gainPct, '%')}) since you bought</div>
              <div className={`mono ${t.dayGain >= 0 ? 'up' : 'down'}`}>{signed(t.dayGain)} on the last trading day</div>
            </div>
          ))}
        </div>
      )}
      {d && d.rows.length > 0 && (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="scr-t cards-phone">
            <thead><tr><th>Share</th><th>Held</th><th>Paid each</th><th>Last close</th><th>Day</th><th>Value</th><th>Gain or loss</th><th>Trend</th><th title="Your own exit rule for this holding. You get a phone message the first day it closes below the exit.">Exit rule</th><th /></tr></thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.id} title={r.note || 'Click to open the daily chart'} style={{ cursor: 'pointer' }} onClick={() => { setSymbol(shareSymbol(r.ticker)); setTf('D'); onClose(); }}>
                  <td data-label="Share"><b>{r.ticker}</b> {r.name}{r.note ? <div>{r.note}</div> : null}</td>
                  <td data-label="Held" className="mono">{r.qty}</td><td data-label="Paid each" className="mono">{money(r.cost)}</td>
                  <td data-label="Last close" className="mono">{r.last === null ? '—' : money(r.last)}</td>
                  <td data-label="Day" className={`mono ${(r.dayPct ?? 0) >= 0 ? 'up' : 'down'}`}>{r.dayPct === null ? '—' : signed(r.dayPct, '%')}</td>
                  <td data-label="Value" className="mono">{r.value === null ? '—' : `${money(r.value)} ${r.currency}`}</td>
                  <td data-label="Gain or loss" className={r.gain === null ? '' : `mono ${r.gain >= 0 ? 'up' : 'down'}`}>{r.gain === null ? r.problem : `${signed(r.gain)} (${signed(r.gainPct ?? 0, '%')})`}</td>
                  <td data-label="Trend">{r.trend}{r.score !== null ? ` · ${r.score}` : ''}{r.hits.includes('above-200') ? ' · above its 200 average' : r.score !== null ? ' · below its 200 average' : ''}</td>
                  <td data-label="Exit rule" onClick={(e) => e.stopPropagation()} style={{ cursor: 'default' }}>
                    <select aria-label={`Exit rule for ${r.ticker}`} value={r.rule || ''} onChange={(e) => setRule(r, e.target.value)}><option value="">No rule</option>{EXIT_RULES.map((x) => <option key={x.id} value={x.id} title={x.about}>{x.name}</option>)}</select>
                    {r.rule && <input key={`${r.rule}${r.ruleValue}`} aria-label="Rule setting" title={EXIT_RULES.find((x) => x.id === r.rule)?.unit} type="number" defaultValue={r.ruleValue} style={{ width: 62, marginLeft: 4 }} onBlur={(e) => { const v = Number(e.target.value); if (v && v !== r.ruleValue) void setRule(r, r.rule!, v); }} />}
                    {r.exit && <div style={{ minWidth: 220, whiteSpace: 'normal' }} className={r.exit.hit ? 'down' : ''}>{r.exit.hit ? '⚠ ' : ''}{r.exit.text}</div>}
                    {r.rule && !r.exit && r.last !== null && <div>Not enough history for this rule yet.</div>}
                  </td>
                  <td data-label=""><button onClick={async (e) => { e.stopPropagation(); take(await send<HoldingsData>('POST', '/api/holdings/delete', { id: r.id })); }}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="note">Prices as at {formatTime(d.at, tz)}. Totals are kept apart for each currency. Dividends and brokerage are not counted in the gain. Information only, not advice.</div>
          <div className="scr-row"><button onClick={() => downloadCsv('holdings', ['Ticker', 'Name', 'Held', 'Paid each', 'Last close', 'Day %', 'Value', 'Currency', 'Gain', 'Gain %', 'Trend', 'Exit rule', 'Exit price', 'Bought', 'Note'], d.rows.map((r) => [r.ticker, r.name, r.qty, r.cost, r.last, r.dayPct, r.value, r.currency, r.gain, r.gainPct, r.trend, r.rule ? EXIT_RULES.find((x) => x.id === r.rule)?.name : '', r.exit?.price, r.bought, r.note]))}>Save as a spreadsheet</button></div>
        </div>
      )}
      {d && d.rows.length > 0 && <HoldingsMore currencies={d.totals.map((t) => t.currency)} stamp={d.at} />}
      {d && !d.rows.length && <div className="note">Nothing yet. Bring in a file from your broker, or add your first holding by hand.</div>}
      {d && <ImportTrades<HoldingsData> have={d.rows} onDone={take} />}
      <div className="card">
        <b>Add one by hand</b>
        <div className="scr-row">
          <label>Ticker <input value={f.ticker} placeholder="BHP.AX or AAPL" size={10} onChange={(e) => setF({ ...f, ticker: e.target.value })} /></label>
          <label>How many <input value={f.qty} inputMode="decimal" size={7} onChange={(e) => setF({ ...f, qty: e.target.value })} /></label>
          <label>Paid each <input value={f.cost} inputMode="decimal" size={7} onChange={(e) => setF({ ...f, cost: e.target.value })} /></label>
          <label>Bought <input type="date" value={f.bought} onChange={(e) => setF({ ...f, bought: e.target.value })} /></label>
          <label>Note <input value={f.note} maxLength={120} size={18} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          <label>Exit rule <select value={f.rule} onChange={(e) => setF({ ...f, rule: e.target.value as ExitRule | '', ruleValue: '' })}><option value="">None</option>{EXIT_RULES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          {f.rule && <label>{EXIT_RULES.find((x) => x.id === f.rule)?.unit} <input value={f.ruleValue} inputMode="decimal" size={4} placeholder={String(EXIT_RULES.find((x) => x.id === f.rule)?.def)} onChange={(e) => setF({ ...f, ruleValue: e.target.value })} /></label>}
          <button className="primary" onClick={add}>Add</button>
        </div>
        <div className="note">ASX shares end in .AX (BHP.AX). US shares are just the code (AAPL).</div>
        <div className="note"><b>Exit rules.</b> Give a holding a rule and Boobook works out its exit price each day from finished daily candles. With phone notifications on, you get one message the first day a holding closes below its exit. Nothing is sold for you.{EXIT_RULES.map((x) => <div key={x.id}><b>{x.name}:</b> {x.about}</div>)}</div>
        {msg && <div className="err">{msg}</div>}
      </div>
    </Modal>
  );
}

// ---- under the holdings table: the value over time against the share index, and dividends
interface HistoryData { currency: string; points: HistoryPoint[]; from: number; assumed: string[]; benchmark: { name: string; points: { time: number; value: number }[] } | null; error?: string }
const ausDate = (d?: string) => (d ? d.split('-').reverse().join('/') : '—');
const DIV_STATE = { 'ex-soon': 'Coming up', 'to-be-paid': 'Waiting to be paid', paid: 'Last one paid', none: '—' };
function HoldingsMore({ currencies, stamp }: { currencies: string[]; stamp: number }) {
  const tz = useStore((s) => s.settings.timezone);
  const [cur, setCur] = useState(currencies[0] || 'AUD');
  const [view, setView] = useState<'growth' | 'value'>('growth');
  const [h, setH] = useState<HistoryData | null>(null);
  const [div, setDiv] = useState<{ rows?: DividendRow[]; error?: string } | null>(null);
  useEffect(() => { if (!currencies.includes(cur)) setCur(currencies[0] || 'AUD'); }, [currencies, cur]);
  useEffect(() => { setH(null); get<HistoryData>(`/api/holdings/history?currency=${cur}`).then(setH).catch((e) => setH({ error: String(e.message) } as HistoryData)); }, [cur, stamp]);
  useEffect(() => { get<{ rows?: DividendRow[]; error?: string }>('/api/dividends').then(setDiv).catch((e) => setDiv({ error: String(e.message) })); }, [stamp]);
  const mine = useMemo(() => (h?.points || []).map((p) => ({ time: p.time, value: view === 'growth' ? p.index : p.value })), [h, view]);
  const bench = useMemo(() => (view === 'growth' && h?.benchmark ? { points: h.benchmark.points, colour: '#ffb020' } : undefined), [h, view]);
  const lastMine = h?.points?.[h.points.length - 1], lastBench = h?.benchmark?.points[h.benchmark.points.length - 1];
  const rows = div?.rows || [], coming = rows.filter((r) => r.state !== 'none');
  return (<>
    <div className="card">
      <div className="row" style={{ flexWrap: 'wrap' }}><b style={{ whiteSpace: 'nowrap' }}>Value over time</b>
        <span className="scr-row" style={{ margin: 0, flexWrap: 'wrap' }}>
          {currencies.length > 1 && currencies.map((c) => <button key={c} className={c === cur ? 'on' : ''} onClick={() => setCur(c)}>{c}</button>)}
          <button className={view === 'growth' ? 'on' : ''} title="Growth of your shares against the share index, both starting at 100" onClick={() => setView('growth')}>Growth against the index</button>
          <button className={view === 'value' ? 'on' : ''} title="What the holdings were worth each day" onClick={() => setView('value')}>Total value</button>
        </span>
      </div>
      {!h && <div className="note">Working it out…</div>}
      {h?.error && <div className="err">{h.error}</div>}
      {h && !h.error && mine.length < 2 && <div className="note">Not enough daily history yet to draw a line.</div>}
      {h && mine.length >= 2 && (<>
        {view === 'growth' && lastMine && <div><span style={{ color: '#4da3ff' }}>■</span> Your {cur} holdings <b className="mono">{signed(lastMine.index - 100, '%')}</b>{h.benchmark && lastBench ? <> · <span style={{ color: '#ffb020' }}>■</span> {h.benchmark.name} <b className="mono">{signed(lastBench.value - 100, '%')}</b></> : ''} since {formatTime(h.from, tz).slice(0, 10)}</div>}
        <LineBox points={mine} colour="#4da3ff" format={(v) => (view === 'growth' ? v.toFixed(1) : money(v))} also={bench} />
        <div className="note">{view === 'growth' ? 'Both lines start at 100. Yours counts only the price change of shares you held on each day, so adding a holding does not look like a gain.' : 'A step up in this line can be a new holding being added, not a gain.'} Each holding counts from its bought date{h.assumed.length ? `; ${[...new Set(h.assumed)].join(', ')} ha${new Set(h.assumed).size > 1 ? 've' : 's'} no bought date, so ${new Set(h.assumed).size > 1 ? 'they count' : 'it counts'} from a year ago` : ''}. Shares you have sold and removed are not in it. Dividends are not counted on either line.</div>
      </>)}
    </div>
    <div className="card" style={{ overflowX: 'auto' }}>
      <b>Dividends</b>
      {!div && <div className="note">Reading the dividend details…</div>}
      {div?.error && <div className="err">{div.error}</div>}
      {div && !div.error && (coming.length ? (
        <table className="scr-t cards-phone">
          <thead><tr><th>Share</th><th>Status</th><th>Each</th><th>Franked</th><th title="Buy before this date to receive the dividend">Ex-date</th><th>Paid on</th><th title="Dividend each, times the shares you held before the ex-date">For your holding</th><th>Yield</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.ticker}><td data-label="Share"><b>{r.ticker}</b> {r.name}{r.note ? <div style={{ whiteSpace: 'normal', minWidth: 200 }}>{r.note}</div> : null}</td><td data-label="Status">{DIV_STATE[r.state]}</td>
              <td data-label="Each" className="mono">{r.amount !== undefined ? `${r.amount} ${r.currency || ''}` : '—'}</td><td data-label="Franked" className="mono">{r.frankingPct !== undefined ? `${r.frankingPct}%` : '—'}</td>
              <td data-label="Ex-date" className="mono">{ausDate(r.exDate)}</td><td data-label="Paid on" className="mono">{ausDate(r.payDate)}</td><td data-label="For your holding" className="mono">{r.income !== undefined && r.entitled ? `${money(r.income)} ${r.currency || ''}` : '—'}</td><td data-label="Yield" className="mono">{r.yieldPct !== undefined ? `${r.yieldPct.toFixed(2)}%` : '—'}</td></tr>
          ))}</tbody>
        </table>
      ) : <div className="note">No dividend is on record for these holdings.</div>)}
      <div className="note">ASX shares show the next ex-date and pay date from the ASX's own company page as soon as the company announces them. Other shares show only the last dividend paid. With phone notifications on, you get a message the day before a holding goes ex-dividend and on the day it is paid. Amounts are before tax.</div>
    </div>
  </>);
}

// ---- Compare markets
const LINE_COLOURS = ['#ffffff', '#4ea1ff', '#ffb020', '#ff5c8a'];
const CMP_KEY = 'boobook-compare';
type CmpSaved = { names: string[]; tf: Tf; mode: 'percent' | 'ratio' };
export function CompareModal({ onClose }: { onClose: () => void }) {
  const symbols = useStore((s) => s.symbols);
  const current = useStore((s) => s.workspace.panels[s.active].symbol);
  const bg = useStore((s) => s.settings.colors.bg);
  const tz = useStore((s) => s.settings.timezone);
  const [o, setO] = useState<CmpSaved>(() => { try { const v = JSON.parse(localStorage.getItem(CMP_KEY) || ''); if (Array.isArray(v.names)) return v; } catch { /* first time */ } return { names: [current, '', '', ''], tf: 'D', mode: 'percent' }; });
  const [lines, setLines] = useState<{ name: string; colour: string; points: LinePoint[] }[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null), chart = useRef<IChartApi | null>(null);
  useEffect(() => { try { localStorage.setItem(CMP_KEY, JSON.stringify(o)); } catch { /* private browsing */ } }, [o]);
  /** What was typed becomes a market your price feed lists, or a share when it starts with $. */
  const resolve = (text: string): string | null => {
    const t = text.trim(); if (!t) return null;
    const hit = symbols.find((s) => s.name.toLowerCase() === t.toLowerCase()); if (hit) return hit.name;
    if (t.startsWith('$')) { const s = shareSymbol(t.slice(1)); return isShareSymbol(s) ? s : null; }
    return null;
  };
  const picked = useMemo(() => o.names.map(resolve), [o.names, symbols]);
  const draw = async () => {
    const want = picked.filter((x): x is string => !!x), bad = o.names.filter((n, i) => n.trim() && !picked[i]);
    if (bad.length) { setMsg(`Not found: ${bad.join(', ')}. Use a name from the market search, or $ and a ticker for a share (for example $BHP.AX).`); return; }
    if (o.mode === 'ratio' ? want.length !== 2 : want.length < 2) { setMsg(o.mode === 'ratio' ? 'Dividing needs exactly two markets.' : 'Enter at least two markets.'); return; }
    if (want.some(isShareSymbol) && o.tf !== 'D' && o.tf !== 'W') { setMsg('Shares only have daily and weekly candles. Pick D or W.'); return; }
    setBusy(true); setMsg('');
    try {
      const data = await Promise.all(want.map(async (s) => alignDays(await fetchCandles(s, o.tf, { count: 600 }), o.tf)));
      if (o.mode === 'ratio') { const pts = ratioSeries(data[0], data[1]); if (pts.length < 2) throw new Error('These two markets have no candles on the same days.'); setLines([{ name: `${want[0]} ÷ ${want[1]}`, colour: LINE_COLOURS[0], points: pts }]); }
      else { const from = commonStart(data); if (from === null) throw new Error('One of the markets has no candles.'); setLines(want.map((s, i) => ({ name: s, colour: LINE_COLOURS[i], points: percentSeries(data[i], from) }))); }
    } catch (e) { setMsg(String((e as Error).message || e)); setLines([]); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!box.current || !lines.length) return;
    const c = createChart(box.current, { autoSize: true, layout: { background: { color: bg }, textColor: '#ffffff', fontFamily: 'Boobook Sans, Segoe UI, sans-serif', fontSize: 13, attributionLogo: false }, grid: { vertLines: { visible: false }, horzLines: { color: '#262626' } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: o.tf !== 'D' && o.tf !== 'W' }, localization: { timeFormatter: (t: number) => formatTime(t, tz) } });
    chart.current = c;
    for (const l of lines) c.addSeries(LineSeries, { color: l.colour, lineWidth: 2, priceLineVisible: false, title: l.name, priceFormat: o.mode === 'percent' ? { type: 'custom', formatter: (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`, minMove: 0.1 } : { type: 'price', precision: 4, minMove: 0.0001 } }).setData(l.points.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    c.timeScale().fitContent();
    return () => { c.remove(); chart.current = null; };
  }, [lines, bg]);
  return (
    <Modal title="Compare markets" onClose={onClose}>
      <div className="note">Put up to four markets on one chart as per cent change from the same day, or divide one by another to see which is stronger (gold against silver, AUS200 against US500). For a share, type $ and its ticker.</div>
      <div className="card">
        <div className="scr-row">
          {o.names.map((n, i) => (
            <label key={i} style={{ color: '#ffffff' }}><span style={{ display: 'inline-block', width: 10, height: 10, background: LINE_COLOURS[i], marginRight: 4 }} />
              <input value={n} list="cmp-markets" size={11} placeholder={i < 2 ? 'market' : 'optional'} onChange={(e) => setO({ ...o, names: o.names.map((x, j) => (j === i ? e.target.value : x)) })} onKeyDown={(e) => { if (e.key === 'Enter') void draw(); }} /></label>
          ))}
          <datalist id="cmp-markets">{symbols.slice(0, 400).map((s) => <option key={s.name} value={s.name} />)}</datalist>
        </div>
        <div className="scr-row">
          <label>Timeframe <span className="seg">{(['1h', '4h', 'D', 'W'] as Tf[]).map((t) => <button key={t} className={o.tf === t ? 'on' : ''} onClick={() => setO({ ...o, tf: t })}>{t}</button>)}</span></label>
          <span className="seg"><button className={o.mode === 'percent' ? 'on' : ''} onClick={() => setO({ ...o, mode: 'percent' })}>Per cent change</button><button className={o.mode === 'ratio' ? 'on' : ''} title="The first market divided by the second. Rising means the first is doing better." onClick={() => setO({ ...o, mode: 'ratio' })}>First ÷ second</button></span>
          <button className="primary" onClick={draw} disabled={busy}>{busy ? 'Loading…' : 'Compare'}</button>
        </div>
        {msg && <div className="err">{msg}</div>}
      </div>
      {lines.length > 0 && (
        <div className="card">
          <div className="scr-row">{lines.map((l) => { const last = l.points[l.points.length - 1]; return <span key={l.name} className="mono" style={{ color: '#ffffff' }}><span style={{ display: 'inline-block', width: 10, height: 10, background: l.colour, marginRight: 4 }} /><b>{l.name}</b> {last ? (o.mode === 'percent' ? `${last.value >= 0 ? '+' : ''}${last.value.toFixed(1)}%` : last.value.toFixed(4)) : ''}</span>; })}</div>
          <div ref={box} className="cmp-chart" />
          <div className="note">{o.mode === 'percent' ? `Every line starts at 0% on ${lines[0].points[0] ? formatTime(lines[0].points[0].time, tz) : ''}, the first candle they all have.` : 'A rising line means the first market is doing better than the second.'}</div>
        </div>
      )}
    </Modal>
  );
}

// ---- Check my set-up, and backup
interface CheckItem { id: string; name: string; state: 'ok' | 'warn' | 'bad'; detail: string; fix?: string; ms: number }
const MARK = { ok: '✓ Working', warn: '! Look at', bad: '✗ Not working' };
export function SetupModal({ onClose }: { onClose: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const [c, setC] = useState<{ at: number; items: CheckItem[]; summary: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [file, setFile] = useState<Backup | null>(null);
  const [want, setWant] = useState<string[]>([]);
  const check = () => { setBusy(true); get<typeof c>('/api/checkup').then(setC).catch((e) => setC({ at: 0, items: [], summary: '', error: String(e.message) })).finally(() => setBusy(false)); };
  useEffect(() => { if (!IS_DEMO) check(); }, []);
  const download = async () => {
    try {
      const b = await get<Backup>('/api/backup'), a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' })); a.download = `boobook-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(a.href);
      setMsg('Backup downloaded. It holds no keys or logins, but it does hold your journal and holdings, so keep it private.');
    } catch (e) { setMsg(String((e as Error).message)); }
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try { const b = JSON.parse(await f.text()); if (b?.boobook_backup !== 1 || !b.parts) throw new Error('x'); setFile(b); setWant(BACKUP_PARTS.map(([k]) => k).filter((k) => b.parts[k] !== undefined)); setMsg(''); }
    catch { setFile(null); setMsg('That is not a Boobook backup file.'); }
  };
  const restore = async () => {
    const r = await send<{ done?: string[]; skipped?: string[]; error?: string }>('POST', '/api/backup/restore', { backup: file, parts: want });
    if (r.error) { setMsg(r.error); return; }
    setMsg(`Brought in: ${(r.done || []).join(', ') || 'nothing'}.${r.skipped?.length ? ` Not brought in: ${r.skipped.join(', ')}. Read this, then reload the page to see the rest.` : ' Reloading…'}`);
    if (!r.skipped?.length) window.setTimeout(() => location.reload(), 1800);
  };
  if (IS_DEMO) return <Modal title="Set-up check and backup" onClose={onClose}><div className="note">This checks your own copy of Boobook and backs it up, so it has nothing to do on the try-it site.</div></Modal>;
  return (
    <Modal title="Set-up check and backup" onClose={onClose}>
      <div className="card">
        <div className="row"><b>Check my set-up</b><button onClick={check} disabled={busy}>{busy ? 'Checking… up to 25 seconds' : 'Check again'}</button></div>
        <div className="note">Tries each part once. It only reads: it never places an order, spends an AI run or messages your phone.</div>
        {c?.error && <div className="err">{c.error}</div>}
        {c && !c.error && <div className="check-sum"><b>{c.summary}</b> <span className="mono">{formatTime(c.at, tz)}</span></div>}
        {c?.items.map((i) => (
          <div key={i.id} className={`chk ${i.state}`}>
            <div className="row"><b>{i.name}</b><span className="mono">{MARK[i.state]}</span></div>
            <div>{i.detail}</div>
            {i.fix && <div><b>What to do:</b> {i.fix}</div>}
          </div>
        ))}
        {c && c.items.some((i) => i.state === 'bad') && <div className="note">Stuck? Copy the lines marked "Not working" to your AI and ask it to fix them. It can read the server log for the detail.</div>}
      </div>
      <div className="card">
        <b>Back up or move everything</b>
        <div className="note">One file with your settings, theme, workspaces, drawings, alerts, templates, trading plan, playbook, journal, scheduled scans and holdings. It never holds keys, your broker login or your private phone channel. Journal chart pictures, uploaded PDFs, comparison lists and any broker file or code of your own stay behind. Moving to a rented server? SERVER-GUIDE.md has the steps.</div>
        <div className="scr-row"><button className="primary" onClick={download}>Download a backup file</button><label className="btn">Bring in a backup file <input type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label></div>
        {file && (
          <div className="sched">
            <div><b>This file was made {file.madeAt ? formatTime(file.madeAt, tz) : 'at an unknown time'}.</b> Tick what to bring in. Each part you tick replaces what is here now (the journal is added to, not replaced).</div>
            <div className="scr-row">{BACKUP_PARTS.filter(([k]) => file.parts[k] !== undefined).map(([k, label]) => <label key={k}><input type="checkbox" checked={want.includes(k)} onChange={() => setWant((w) => (w.includes(k) ? w.filter((x) => x !== k) : [...w, k]))} /> {label}</label>)}</div>
            <div className="scr-row"><button className="primary" disabled={!want.length} onClick={restore}>Bring in the ticked parts</button><button onClick={() => setFile(null)}>Cancel</button></div>
            <div className="note">This computer keeps its own price feed, keys and phone channel, and order placing stays off until you switch it on yourself.</div>
          </div>
        )}
        {msg && <div className="note">{msg}</div>}
      </div>
    </Modal>
  );
}

// ---- Account growth
interface GrowthData { account: string; series: { t: number; b: number }[]; stats: GrowthStats | null; journal: { time: number; value: number }[]; error?: string }
function LineBox({ points, colour, format, also }: { points: { time: number; value: number }[]; colour: string; format: (v: number) => string; also?: { points: { time: number; value: number }[]; colour: string } }) {
  const box = useRef<HTMLDivElement | null>(null);
  const bg = useStore((s) => s.settings.colors.bg);
  useEffect(() => {
    if (!box.current || points.length < 2) return;
    const c = createChart(box.current, { autoSize: true, layout: { background: { color: bg }, textColor: '#ffffff', fontFamily: 'Boobook Sans, Segoe UI, sans-serif', fontSize: 13, attributionLogo: false }, grid: { vertLines: { visible: false }, horzLines: { color: '#262626' } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true } });
    const seen = new Set<number>(), data = points.filter((p) => (seen.has(p.time) ? false : (seen.add(p.time), true))).map((p) => ({ time: p.time as UTCTimestamp, value: p.value }));
    c.addSeries(LineSeries, { color: colour, lineWidth: 2, priceLineVisible: false, priceFormat: { type: 'custom', formatter: format, minMove: 0.01 } }).setData(data);
    if (also && also.points.length >= 2) { const seen2 = new Set<number>(); c.addSeries(LineSeries, { color: also.colour, lineWidth: 2, priceLineVisible: false, priceFormat: { type: 'custom', formatter: format, minMove: 0.01 } }).setData(also.points.filter((p) => (seen2.has(p.time) ? false : (seen2.add(p.time), true))).map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))); }
    c.timeScale().fitContent();
    return () => c.remove();
  }, [points, bg, colour, also]);
  return <div ref={box} className="cmp-chart" style={{ height: 'min(36vh, 320px)' }} />;
}
export function GrowthModal({ onClose }: { onClose: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const [d, setD] = useState<GrowthData | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { get<GrowthData>('/api/growth').then((r) => (r.error ? setMsg(r.error) : setD(r))).catch((e) => setMsg(String(e.message))); }, []);
  const bal = useMemo(() => (d?.series || []).map((p) => ({ time: p.t, value: p.b })), [d]);
  const st = d?.stats, monthName = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <Modal title="Account growth" onClose={onClose}>
      <div className="note">Your account balance over time, as your broker reports it. Boobook writes the balance down whenever it changes (it checks every five minutes), so the line starts the day this feature arrived and fills in from there. Deposits and withdrawals show as steps. {d?.account.endsWith('pretend') ? 'This is the pretend account on practice prices.' : ''}</div>
      {msg && <div className="err">{msg}</div>}
      {st && (
        <div className="hold-totals">
          <div className="card"><div><b>Balance now</b></div><div className="mono big">{money(st.now)}</div><div className={`mono ${st.change >= 0 ? 'up' : 'down'}`}>{signed(st.change)} ({signed(st.changePct, '%')}) since {formatTime(st.from, tz).slice(0, 10)}</div></div>
          <div className="card"><div><b>Highest balance</b></div><div className="mono big">{money(st.peak)}</div><div className="mono">now {st.currentDrawdownPct.toFixed(2)}% under it</div></div>
          <div className="card"><div><b>Worst dip</b></div><div className="mono big">{st.maxDrawdownPct.toFixed(2)}%</div><div className="mono">{st.maxDrawdownPct ? `lowest on ${formatTime(st.maxDrawdownAt, tz).slice(0, 10)}` : 'no dip recorded yet'}</div></div>
        </div>
      )}
      {bal.length >= 2 ? <div className="card"><b>Balance</b><LineBox points={bal} colour="#4da3ff" format={(v) => money(v)} /></div> : d && <div className="note">{bal.length ? 'One reading so far. The line appears once the balance has been written down twice (after your next closed trade, or tomorrow).' : 'No balance has been read from the broker yet. It needs a connected broker account.'}</div>}
      {st && st.months.length > 0 && (
        <div className="card" style={{ overflowX: 'auto' }}>
          <div className="row"><b>Month by month</b><button onClick={() => downloadCsv('account-growth', ['Time', 'Balance'], (d?.series || []).map((p) => [new Date(p.t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC', p.b]))}>Save every reading as a spreadsheet</button></div>
          <table className="scr-t"><thead><tr><th>Month</th><th>Started at</th><th>Ended at</th><th>Change</th><th>Per cent</th></tr></thead>
            <tbody>{[...st.months].reverse().map((m) => <tr key={m.month}><td>{monthName(m.month)}</td><td className="mono">{money(m.start)}</td><td className="mono">{money(m.end)}</td><td className={`mono ${m.change >= 0 ? 'up' : 'down'}`}>{signed(m.change)}</td><td className={`mono ${m.change >= 0 ? 'up' : 'down'}`}>{signed(m.changePct, '%')}</td></tr>)}</tbody></table>
        </div>
      )}
      {d && (d.journal.length >= 2
        ? <div className="card"><b>Your trade journal, in R</b><div className="note">The running total of the results you wrote in your journal, in multiples of what you risked. It ends at {d.journal[d.journal.length - 1].value >= 0 ? '+' : '−'}{Math.abs(d.journal[d.journal.length - 1].value).toFixed(2)}R over {d.journal.length} trades.</div><LineBox points={d.journal} colour="#ffd24d" format={(v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}R`} /></div>
        : <div className="note">Write results in R in your trade journal (Tools, My trade journal) and a second line appears here showing how your own trades add up.</div>)}
      <div className="note">A record of what happened, not a forecast. Information only.</div>
    </Modal>
  );
}
