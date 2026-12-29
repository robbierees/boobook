import { Connections } from './Connections';
import { isShareSymbol } from '../../shared/sharelists';
import { deleteList, newList, renameList, switchList } from '../../shared/watchlists';
import { useShareCloses } from './ShareBits';
import { MicButton } from './voice';
import { THEMES } from './theme';
import { useEffect, useRef, useState, useMemo } from 'react';
import { KNOWLEDGE } from '../../shared/knowledge';
import { Md } from './Md';
import { Diagram } from './Diagram';
import { VISUALS } from '../../shared/visuals';
import type { Outlook } from '../../shared/engine/outlook';
import type { NewsData } from '../../server/news';
import type { ScanData } from '../../server/app';
import type { TimeStats } from '../../shared/engine/scan';
import { DEFAULT_RULE, SETUPS, type BacktestResult, type BacktestRule, type BtStats } from '../../shared/engine/backtest';
import { SECTIONS, sectionOf } from '../../shared/markets';
import type { Analysis } from '../../shared/engine';
import type { IndicatorInstance } from '../../shared/types';
import { defaultParams } from '../../shared/indicators/api';
import { formatTime } from '../../shared/sessions';
import { get, send } from './api';
import { PLUGINS } from './plugins';
import { askConfirm, askText, marketMenu, setRiskPct, runAgent, set, setAlerts, setAiNotes, setPlaybook, setSettings, setSymbol, setTemplates, setWorkspace, toast, useStore, type PublicSettings } from './store';

// ---------------- AI agent ----------------
export function AgentPanel() {
  const agent = useStore((s) => s.agent);
  const max = useStore((s) => s.settings.ai.maxRunsPerDay);
  const maxDraw = useStore((s) => s.settings.ai.maxDrawingsPerChart);
  const replay = useStore((s) => s.workspace.replay?.active);
  const [text, setText] = useState('');
  const [allowMore, setAllowMore] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [agent.log.length]);
  const ask = () => { const t = text.trim(); if (!t || agent.busy) return; setText(''); runAgent(t, false, allowMore); };
  return (
    <div className="agent">
      <div className="agent-top">
        <button className="primary" disabled={agent.busy} onClick={() => runAgent('', true, allowMore)}>{agent.busy ? 'Working…' : 'Analyse'}</button>
        {agent.busy && <button onClick={() => send('POST', '/api/agent/stop', {})}>Stop</button>}
        <button disabled={agent.busy} onClick={() => { send('POST', '/api/agent/reset', {}); set({ agent: { ...agent, log: [] } }); }}>New chat</button>
        <span className="mono">Runs today: {agent.runsToday} / {max}</span>
      </div>
      <label className="check"><input type="checkbox" checked={allowMore} onChange={(e) => setAllowMore(e.target.checked)} /> Allow more than {maxDraw} drawings per chart for the next run</label>
      {replay && <div className="note">Replay is on: the AI only sees candles up to the replay moment, and the symbol and date are hidden from it.</div>}
      <div className="agent-log">
        {!agent.log.length && <div className="note">Press Analyse for a top-down read (W, D, 4h, 1h, 15m), or type a question below. The AI can only use chart tools: it reads candles and measured structures, and draws on its own layer. It cannot trade, run programs or read files. It can search the web if that is switched on in Settings.</div>}
        {chatItems(agent.log, agent.busy).map((m, i) => (
          m.kind === 'text' ? <div key={i} className="msg ai"><Md text={m.text} /></div>
            : m.kind === 'activity' ? <div key={i} className="msg activity">{m.lines.map((l, j) => <div key={j}>{l}</div>)}</div>
            : <div key={i} className={`msg ${m.kind}`}>{m.text}</div>
        ))}
        <div ref={end} />
      </div>
      <div className="agent-input">
        <textarea value={text} placeholder="Ask about the chart…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }} />
        <MicButton onText={(t) => setText((x) => (x ? `${x} ${t}` : t))} title="Speak your question" />
        <button disabled={agent.busy || !text.trim()} onClick={ask}>Send</button>
      </div>
    </div>
  );
}

// Turns the raw run log into chat: the AI's technical steps are folded into one short line, plus what it drew.
type ChatItem = { kind: 'user' | 'text' | 'error'; text: string } | { kind: 'activity'; lines: string[] };
function chatItems(log: { kind: string; text: string }[], busy: boolean): ChatItem[] {
  const out: ChatItem[] = [];
  let steps = 0, drew: string[] = [];
  const flush = (working: boolean) => {
    if (!steps) return;
    out.push({ kind: 'activity', lines: [working ? 'Looking at the charts…' : 'Looked at the charts', ...drew] });
    steps = 0; drew = [];
  };
  for (const m of log) {
    if (m.kind === 'tool') { steps++; if (m.text.startsWith('Drew ')) drew.push(`✏ ${m.text}`); else if (m.text.startsWith('Searched the web') || m.text.startsWith('Read ')) drew.push(`🌐 ${m.text}`); continue; }
    flush(false);
    out.push({ kind: m.kind as 'user' | 'text' | 'error', text: m.text });
  }
  flush(busy);
  if (busy && out.length && out[out.length - 1].kind !== 'activity') out.push({ kind: 'activity', lines: ['Thinking…'] });
  return out;
}

// ---------------- Favourites ----------------
export function WatchlistPanel() {
  const list = useStore((s) => s.settings.watchlist);
  const listName = useStore((s) => s.settings.listName) || 'Favourites';
  const others = useStore((s) => s.settings.otherLists) || [];
  const closes = useShareCloses(list);
  const change = (fn: (s: PublicSettings) => void) => setSettings((s) => { try { fn(s); } catch (e) { toast((e as Error).message); } });
  const prices = useStore((s) => s.prices);
  const prevClose = useStore((s) => s.prevClose);
  const symbols = useStore((s) => s.symbols);
  const current = useStore((s) => s.workspace.panels[s.active].symbol);
  return (
    <div className="list">
      <div className="row wl-pick">
        <select aria-label="Watchlist" value={listName} onChange={(e) => change((s) => switchList(s, e.target.value))}>{[listName, ...others.map((l) => l.name)].map((n) => <option key={n} value={n}>{n}{n === listName ? ` (${list.length})` : ` (${others.find((l) => l.name === n)?.symbols.length ?? 0})`}</option>)}</select>
        <button title="Start a new, empty list" onClick={async () => { const n = await askText('Name the new list', '', 'Create'); if (n !== null) change((s) => newList(s, n)); }}>New</button>
        <button title="Rename this list" onClick={async () => { const n = await askText('Rename this list', listName, 'Rename'); if (n !== null) change((s) => renameList(s, n)); }}>Rename</button>
        <button title="Delete this list" disabled={!others.length} onClick={async () => { if (await askConfirm(`Delete the list “${listName}”?`, 'The markets stay on your broker. Only this list goes.', 'Delete', true)) change((s) => deleteList(s)); }}>Delete</button>
      </div>
      {SECTIONS.map((sec) => {
        const names = list.filter((n) => sectionOf(n, symbols.find((x) => x.name === n)?.description) === sec);
        if (!names.length) return null;
        return (
          <details key={sec} open className="section">
            <summary>{sec} <span className="mono">({names.length})</span></summary>
            {names.map((name) => (
              <div key={name} className={`row${name === current ? ' on' : ''}`} onClick={() => setSymbol(name)} onContextMenu={(e) => marketMenu(e, name)}>
                <b>{name}</b>
                <span className="mono">{prices[name] !== undefined ? prices[name].toFixed(symbols.find((x) => x.name === name)?.digits ?? (isShareSymbol(name) ? 2 : 1)) : closes[name] ? closes[name].price.toFixed(2) : ''}</span>
                {closes[name] && !(prices[name] !== undefined && prevClose[name]) && (() => { const pc = ((closes[name].price - closes[name].prev) / closes[name].prev) * 100; return <span className="mono" style={{ color: pc >= 0 ? '#4ade80' : '#ff7b7b' }} title="The last daily close against the one before">{pc >= 0 ? '▲' : '▼'} {Math.abs(pc).toFixed(2)}%</span>; })()}
                {prices[name] !== undefined && prevClose[name] ? (() => { const ch = prices[name] - prevClose[name], pc = (ch / prevClose[name]) * 100; return <span className="mono" style={{ color: ch >= 0 ? '#4ade80' : '#ff7b7b' }} title="Change since the previous day's close">{ch >= 0 ? '▲' : '▼'} {Math.abs(ch).toFixed(symbols.find((x) => x.name === name)?.digits ?? 1)} ({pc >= 0 ? '+' : ''}{pc.toFixed(2)}%)</span>; })() : null}
                {!symbols.some((x) => x.name === name) && (isShareSymbol(name) ? <span title="A share on free daily prices, not your broker">share</span> : <span className="err">not on this feed</span>)}
                <span className="spacer" />
                <button title="Remove from favourites" onClick={(e) => { e.stopPropagation(); setSettings((x) => { x.watchlist = x.watchlist.filter((y) => y !== name); }); }}>Remove</button>
              </div>
            ))}
          </details>
        );
      })}
      <button disabled={list.includes(current)} onClick={() => setSettings((s) => { s.watchlist = [...s.watchlist, current]; })}>★ Add {current} to {listName}</button>
      <div className="note">Use the search box at the top left to find any symbol on your account, then add it here. Keep several named lists (say “ASX miners”, “Forex majors”, “Ideas”) and switch between them at the top: the list on screen is the one the price strip, the screener and the AI watcher use. Shares can go in a list too. Lists sort themselves into sections (indices, forex, metals and so on). Every favourite shows its live price and its change since the previous day's close.</div>
    </div>
  );
}

// ---------------- Markets: everything the broker offers, by section ----------------
export function MarketsPanel() {
  const symbols = useStore((s) => s.symbols);
  const list = useStore((s) => s.settings.watchlist);
  const current = useStore((s) => s.workspace.panels[s.active].symbol);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => {
    const g: Record<string, typeof symbols> = {};
    for (const s of symbols) (g[sectionOf(s.name, s.description)] ??= []).push(s);
    for (const k of Object.keys(g)) g[k].sort((a, b) => a.name.localeCompare(b.name));
    return g;
  }, [symbols]);
  const needle = q.trim().toLowerCase();
  return (
    <div className="list">
      <div className="note">Every market your broker offers on this account ({symbols.length}), by section. Click a name to open it. Press ★ to add it to Favourites.</div>
      <input placeholder="Filter by name, e.g. gold, EUR, oil" value={q} onChange={(e) => setQ(e.target.value)} />
      {SECTIONS.map((sec) => {
        const all = groups[sec] || [];
        const rows = needle ? all.filter((s) => s.name.toLowerCase().includes(needle) || (s.description || '').toLowerCase().includes(needle)) : all;
        if (!rows.length) return null;
        const isOpen = needle ? true : !!open[sec];
        return (
          <details key={sec} className="section" open={isOpen} onToggle={(e) => { const o = (e.target as HTMLDetailsElement).open; if (!needle) setOpen((x) => (x[sec] === o ? x : { ...x, [sec]: o })); }}>
            <summary>{sec} <span className="mono">({rows.length})</span></summary>
            {isOpen && rows.slice(0, 400).map((s) => {
              const fav = list.includes(s.name);
              return (
                <div key={s.name} className={`row${s.name === current ? ' on' : ''}`} onClick={() => setSymbol(s.name)} onContextMenu={(e) => marketMenu(e, s.name)} title={s.description || s.name}>
                  <b>{s.name}</b>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{s.description}</span>
                  <span className="spacer" />
                  <button title={fav ? 'Remove from favourites' : 'Add to favourites'} onClick={(e) => { e.stopPropagation(); setSettings((x) => { x.watchlist = fav ? x.watchlist.filter((y) => y !== s.name) : [...x.watchlist, s.name]; }); }}>{fav ? '★' : '☆'}</button>
                </div>
              );
            })}
            {isOpen && rows.length > 400 && <div className="note">Showing the first 400. Type in the filter box to narrow it down.</div>}
          </details>
        );
      })}
    </div>
  );
}

// ---------------- Alerts ----------------
export function AlertsPanel() {
  const alerts = useStore((s) => s.alerts);
  const symbol = useStore((s) => s.workspace.panels[s.active].symbol);
  const price = useStore((s) => s.prices[symbol]);
  const tz = useStore((s) => s.settings.timezone);
  const [level, setLevel] = useState('');
  const tfNow = useStore((s) => s.workspace.panels[s.active].tf);
  const [cond, setCond] = useState<IndicatorCond>('ema_cross_up');
  const [condTf, setCondTf] = useState<Tf | ''>('');
  const [condVal, setCondVal] = useState('');
  const needsVal = COND_VALUE[cond] !== undefined;
  const share = isShareSymbol(symbol), alertTf: Tf = share ? (condTf === 'W' || (!condTf && tfNow === 'W') ? 'W' : 'D') : condTf || tfNow;
  return (
    <div className="list">
      {share && <div className="note">{symbol.slice(1)} is a share on free daily prices. Its alerts are checked by the app's server against the latest daily close, so they work with this screen closed and go to your phone when phone notifications are on. A price alert can be up to half an hour behind the market.</div>}
      <div className="row">
        <input type="number" style={{ flex: '1 1 120px', minWidth: 0 }} placeholder={`Price for ${symbol}`} value={level} onChange={(e) => setLevel(e.target.value)} />
        <button onClick={() => {
          const p = Number(level);
          if (!level || !Number.isFinite(p)) { toast('Type a price first'); return; }
          setAlerts([...alerts, { id: `a-${Date.now().toString(36)}`, symbol, kind: 'price', price: p, active: true }]); setLevel('');
        }}>Add price alert</button>
      </div>
      <div className="card">
        <b>Indicator alert on {symbol}</b>
        <label className="setting">When<select value={cond} onChange={(e) => { setCond(e.target.value as IndicatorCond); setCondVal(''); }}>{(Object.keys(COND_LABEL) as IndicatorCond[]).map((k) => <option key={k} value={k}>{COND_LABEL[k]}{COND_VALUE[k] !== undefined ? ' …' : ''}</option>)}</select></label>
        {needsVal && <label className="setting">{cond.startsWith('rsi') ? 'RSI level' : 'EMA length'}<input type="number" placeholder={String(COND_VALUE[cond])} value={condVal} onChange={(e) => setCondVal(e.target.value)} /></label>}
        <label className="setting">On timeframe<select value={alertTf} onChange={(e) => setCondTf(e.target.value as Tf)}>{(share ? (['D', 'W'] as Tf[]) : TFS).map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <button onClick={() => {
          const v = condVal ? Number(condVal) : COND_VALUE[cond];
          if (needsVal && !Number.isFinite(v)) { toast('Type a number first'); return; }
          setAlerts([...alerts, { id: `a-${Date.now().toString(36)}`, symbol, kind: 'indicator', cond, tf: alertTf, value: needsVal ? v : undefined, active: true }]);
          toast('Indicator alert added. It is checked each time a candle closes.');
        }}>Add indicator alert</button>
        <div className="note">Checked on finished candles only, once a minute, by the app's server, so it works with this screen closed.</div>
      </div>
      <div className="note">Now: {price ?? '…'}. For a line alert, click one of your lines on the chart and press “Alert on touch”. Price and line alerts sound while this app is open; with phone notifications on they also reach your phone.</div>
      {alerts.map((a) => (
        <div key={a.id} className="row">
          {a.owner === 'ai' && <span className="who my" title="Set by the AI watcher">AI</span>}<b>{a.symbol}</b>
          <span>{a.kind === 'price' ? `price ${a.price}${a.owner === 'ai' && a.note ? `: ${a.note}` : ''}` : a.kind === 'indicator' && a.cond ? `${a.tf}: ${condText(a.cond, a.value)}` : `line: ${a.note || ''}`}</span>
          <span>{a.active ? 'waiting' : a.triggeredAt ? `hit ${formatTime(a.triggeredAt, tz)}` : 'off'}</span>
          {!a.active && <button onClick={() => setAlerts(alerts.map((x) => (x.id === a.id ? { ...x, active: true, triggeredAt: undefined } : x)))}>Re-arm</button>}
          <button onClick={() => setAlerts(alerts.filter((x) => x.id !== a.id))}>Delete</button>
        </div>
      ))}
      {!alerts.length && <div className="note">No alerts yet.</div>}
    </div>
  );
}

// ---------------- Measuring engine results ----------------
export function MeasurePanel() {
  const panel = useStore((s) => s.workspace.panels[s.active]);
  const replay = useStore((s) => s.workspace.replay);
  const show = useStore((s) => s.showMeasures);
  const tz = useStore((s) => s.settings.timezone);
  const [a, setA] = useState<Analysis | null>(null);
  const [err, setErr] = useState('');
  const load = () => {
    get<Analysis>(`/api/measure?symbol=${encodeURIComponent(panel.symbol)}&tf=${panel.tf}${replay?.active ? `&asof=${replay.cursor}` : ''}`).then((x) => { setA(x); setErr(''); }).catch((e) => setErr(String(e.message)));
  };
  useEffect(load, [panel.symbol, panel.tf, replay?.active, replay?.cursor]);
  const items = a?.measures.filter((m) => m.type !== 'swing') || [];
  return (
    <div className="list">
      <div className="row">
        <b>{panel.symbol} {panel.tf}</b>
        <label className="check"><input type="checkbox" checked={show} onChange={(e) => set({ showMeasures: e.target.checked })} /> Show on charts</label>
        <button onClick={load}>Refresh</button>
      </div>
      <div className="note">Plain maths on closed candles only. No AI. {a && Number.isFinite(a.atr) ? `ATR ${a.atr.toFixed(1)} · ${a.swings.length} swings` : ''}</div>
      {err && <div className="err">{err}</div>}
      {items.map((m) => (
        <div key={m.id} className="card">
          <div><b>{m.subtype ? `${m.subtype} ` : ''}{m.type}</b> <span className="mono">score {m.score}</span> · {m.direction} · {m.touches} touches</div>
          <div className="mono">level {m.level.toFixed(1)} · wrong beyond {m.invalidation.toFixed(1)}</div>
          <div className="mono">anchors: {m.anchors.map((x) => `${formatTime(x.time, tz)} @ ${x.price.toFixed(1)}`).join('  |  ')}</div>
          <div className="mono">known since {formatTime(m.confirmedAt, tz)}</div>
          <ul>{m.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      ))}
      {a && !items.length && <div className="note">Nothing clear measured on this timeframe.</div>}
    </div>
  );
}

// ---------------- Outlook (what price did after similar past moments) ----------------
export function OutlookPanel() {
  const panel = useStore((s) => s.workspace.panels[s.active]);
  const replay = useStore((s) => s.workspace.replay);
  const show = useStore((s) => s.showOutlook);
  const digits = useStore((s) => s.symbols.find((x) => x.name === panel.symbol)?.digits ?? 1);
  const [o, setO] = useState<Outlook | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const load = () => {
    setO(undefined);
    get<{ outlook: Outlook | null }>(`/api/outlook?symbol=${encodeURIComponent(panel.symbol)}&tf=${panel.tf}${replay?.active ? `&asof=${replay.cursor}` : ''}`).then((x) => { setO(x.outlook); setErr(''); }).catch((e) => { setErr(String(e.message)); setO(null); });
  };
  useEffect(load, [panel.symbol, panel.tf, replay?.active, replay?.cursor]);
  const pts = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
  return (
    <div className="list">
      <div className="row">
        <b>{panel.symbol} {panel.tf}</b>
        <label className="check"><input type="checkbox" checked={show} onChange={(e) => set({ showOutlook: e.target.checked })} /> Show on charts</label>
        <button onClick={load}>Refresh</button>
      </div>
      <div className="note">What price did next, after the past moments on this chart that looked most like now. Plain maths on closed candles, no AI. It describes the past; it is not a forecast or advice.</div>
      {err && <div className="err">{err}</div>}
      {o === undefined && <div className="note">Working it out…</div>}
      {o === null && !err && <div className="note">Not enough history on this timeframe to compare.</div>}
      {o && (
        <>
          <div className="card">
            <b>Right now</b>
            <ul>{o.state.map((s, i) => <li key={i}>{s}</li>)}</ul>
            <div className="mono">{o.sample} similar moments found, out of {o.searched} compared</div>
          </div>
          {o.horizons.map((h) => (
            <div key={h.bars} className="card">
              <div><b>After {h.bars} candles</b> {h.lean !== 'none' ? <span className="lean">leaned {h.lean}</span> : <span>no clear lean</span>}</div>
              <div className="mono">closed higher {h.higherPct}% of the time (any moment: {h.baselineHigherPct}%)</div>
              <div className="mono">typical move {pts(h.median)} · middle half {pts(h.p25)} to {pts(h.p75)}</div>
              <div className="mono">typical run up {pts(h.bestTypical)} · typical dip {pts(h.worstTypical)}</div>
            </div>
          ))}
          <div className="note">"No clear lean" means similar moments behaved about the same as any other moment, so they tell you nothing extra. Moves are in price points, scaled to today's average candle size ({o.atr.toFixed(digits)}).</div>
        </>
      )}
      {!replay?.active && <TimeOfDay symbol={panel.symbol} />}
    </div>
  );
}

// ---------------- Scan: every favourite at a glance ----------------
const SCAN_TFS = ['W', 'D', '4h', '1h', '15m'] as const;
export function ScanPanel() {
  const replay = useStore((s) => s.workspace.replay?.active);
  const tz = useStore((s) => s.settings.timezone);
  const active = useStore((s) => s.workspace.panels[s.active].symbol);
  const [d, setD] = useState<(ScanData & { error?: string }) | null>(null);
  const load = () => { get<ScanData>('/api/scan').then(setD).catch((e) => setD({ at: 0, rows: [], corr: { symbols: [], matrix: [] }, problems: [String(e.message)] })); };
  useEffect(() => { if (replay) return; load(); const t = window.setInterval(load, 5 * 60 * 1000); return () => window.clearInterval(t); }, [replay]);
  if (replay) return <div className="list"><div className="note">The scan looks at live markets, so it is hidden during replay.</div></div>;
  if (!d) return <div className="list"><div className="note">Scanning your favourites… the first scan takes about 10 seconds.</div></div>;
  const arrow = (t: string) => (t === 'up' ? '▲' : t === 'down' ? '▼' : '–');
  const rows = [...d.rows].sort((a, b) => b.agree - a.agree);
  const me = d.corr.symbols.indexOf(active), meRow = d.rows.find((r) => r.symbol === active);
  const odd = me < 0 || !meRow || meRow.todayMoveAtr === null ? [] : d.rows.filter((r) => r.symbol !== active && r.todayMoveAtr !== null && (d.corr.matrix[me][d.corr.symbols.indexOf(r.symbol)] ?? 0) > 0.5 && Math.sign(r.todayMoveAtr!) !== Math.sign(meRow.todayMoveAtr!) && Math.abs(r.todayMoveAtr! - meRow.todayMoveAtr!) > 0.7);
  return (
    <div className="list">
      <div className="row"><b>Your favourites</b><span className="mono">{d.at ? formatTime(d.at, tz) : ''}</span><button onClick={() => { setD(null); load(); }}>Refresh</button></div>
      {d.error && <div className="err">{d.error}</div>}
      {d.problems.map((p, i) => <div key={i} className="note">Could not scan {p}</div>)}
      <div className="note">Trend on each timeframe (blue ▲ up, white ▼ down, – no clear trend). Markets where more timeframes agree are listed first.</div>
      {rows.map((r) => (
        <div key={r.symbol} className="card">
          <div className="row"><b style={{ cursor: 'pointer' }} onClick={() => setSymbol(r.symbol)} onContextMenu={(e) => marketMenu(e, r.symbol)}>{r.symbol}</b><span className="mono">{r.agreeDirection === 'flat' ? 'mixed' : `${r.agree} of 5 ${r.agreeDirection}`}</span></div>
          <div className="mtf">{SCAN_TFS.map((t) => <span key={t} className={r.trends[t]} title={`${t}: ${r.trends[t]}`}>{t} {arrow(r.trends[t])}</span>)}</div>
          {r.events.map((e, i) => <div key={i} className="mono">{e.direction === 'up' ? '▲' : e.direction === 'down' ? '▼' : '•'} {e.tf} {formatTime(e.time, tz).split(' ')[1]} · <span style={{ fontFamily: 'inherit' }}>{e.text}</span></div>)}
          {!r.events.length && <div className="note">Nothing new in the last 3 candles (15m and 1h).</div>}
        </div>
      ))}
      {d.corr.symbols.length > 1 && (
        <div className="card">
          <b>Do they move together?</b>
          <div className="note">Daily moves over about the last 60 days. +1.0 = always together, 0 = unrelated, -1.0 = opposite.</div>
          <table className="bt-t corr"><thead><tr><th></th>{d.corr.symbols.map((s) => <th key={s}>{s}</th>)}</tr></thead>
            <tbody>{d.corr.symbols.map((a, i) => (<tr key={a}><td>{a}</td>{d.corr.matrix[i].map((v, j) => <td key={j} className={i === j || v === null ? '' : v > 0.5 ? 'pos' : v < -0.5 ? 'neg' : ''}>{i === j ? '' : v === null ? 'n/a' : v.toFixed(2)}</td>)}</tr>))}</tbody></table>
          <div className="mono">Latest daily move, in average-day sizes: {d.rows.map((r) => `${r.symbol} ${r.todayMoveAtr === null ? 'n/a' : (r.todayMoveAtr > 0 ? '+' : '') + r.todayMoveAtr.toFixed(1)}`).join(' · ')}</div>
          {odd.length > 0 && <div className="note">⚠ {active} usually moves with {odd.map((r) => r.symbol).join(' and ')}, but the latest daily move went the other way.</div>}
        </div>
      )}
    </div>
  );
}

// ---------------- Desk: depth of market, key levels, position size ----------------
import { TFS, type Depth, type Tf } from '../../shared/types';
import { OWN_LABEL, isOwn } from '../../shared/orders';
import { COND_LABEL, COND_VALUE, condText, type IndicatorCond } from '../../shared/alerts';
import type { KeyLevels } from '../../server/app';
export function DeskPanel() {
  const symbol = useStore((s) => s.workspace.panels[s.active].symbol);
  const digits = useStore((s) => s.symbols.find((x) => x.name === symbol)?.digits ?? 1);
  const replay = useStore((s) => s.workspace.replay?.active);
  const balance = useStore((s) => s.botTrades?.balance);
  const [d, setD] = useState<(Depth & { error?: string }) | null>(null);
  const [k, setK] = useState<(KeyLevels & { error?: string }) | null>(null);
  const riskPct = useStore((s) => s.riskPct);
  const [stop, setStop] = useState('');
  useEffect(() => {
    if (replay) return; setD(null); setK(null);
    const depth = () => get<Depth>(`/api/depth?symbol=${encodeURIComponent(symbol)}`).then(setD).catch(() => undefined);
    const levels = () => get<KeyLevels>(`/api/levels?symbol=${encodeURIComponent(symbol)}`).then(setK).catch(() => undefined);
    depth(); levels();
    const a = window.setInterval(depth, 1000), b = window.setInterval(levels, 30000);
    return () => { window.clearInterval(a); window.clearInterval(b); };
  }, [symbol, replay]);
  if (replay) return <div className="list"><div className="note">Depth and live levels are hidden during replay.</div></div>;
  const f = (v: number) => v.toFixed(digits);
  const bids = d?.bids || [], asks = d?.asks || [];
  const max = Math.max(1e-9, ...bids.map((x) => x.size), ...asks.map((x) => x.size));
  const sb = bids.reduce((a, x) => a + x.size, 0), sa = asks.reduce((a, x) => a + x.size, 0);
  const price = d?.bid ?? k?.price;
  const stopNum = Number(stop), dist = price !== undefined && stop && Number.isFinite(stopNum) ? Math.abs(price - stopNum) : 0;
  const riskMoney = balance !== undefined ? (balance * riskPct) / 100 : undefined;
  return (
    <div className="list">
      <div className="card">
        <div className="row"><b>{symbol} depth of market</b></div>
        {d?.error && <div className="err">{d.error}</div>}
        {d && !d.error && (
          <>
            <div className="quote"><span>Sell at (bid) <b className="mono">{d.bid !== undefined ? f(d.bid) : 'n/a'}</b></span><span>Spread <b className="mono">{d.bid !== undefined && d.ask !== undefined ? f(d.ask - d.bid) : 'n/a'}</b></span><span>Buy at (ask) <b className="mono">{d.ask !== undefined ? f(d.ask) : 'n/a'}</b></span></div>
            {!bids.length && !asks.length && <div className="note">The broker is not offering a depth list for this market right now (common for index CFDs, and when the market is closed). The bid, ask and spread above are still live.</div>}
            {(bids.length > 0 || asks.length > 0) && (
              <>
                <div className="dom">
                  {[...asks].slice(0, 10).reverse().map((x) => (<div key={`a${x.price}`} className="dom-row ask"><span className="mono">{f(x.price)}</span><i style={{ width: `${Math.round((x.size / max) * 100)}%` }} /><span className="mono">{x.size.toLocaleString('en-AU')}</span></div>))}
                  <div className="dom-mid">▲ sellers above · buyers below ▼</div>
                  {bids.slice(0, 10).map((x) => (<div key={`b${x.price}`} className="dom-row bid"><span className="mono">{f(x.price)}</span><i style={{ width: `${Math.round((x.size / max) * 100)}%` }} /><span className="mono">{x.size.toLocaleString('en-AU')}</span></div>))}
                </div>
                <div className="mono">Buyers {Math.round((sb / (sb + sa || 1)) * 100)}% · sellers {Math.round((sa / (sb + sa || 1)) * 100)}% of the size shown</div>
              </>
            )}
            <div className="note">{d.note || "This is your broker's own order book, not the whole market. Use it for the spread and nearby size, not as a forecast."}</div>
          </>
        )}
        {!d && <div className="note">Loading…</div>}
      </div>
      <div className="card">
        <b>Key levels</b>
        {k?.error && <div className="err">{k.error}</div>}
        {k && !k.error && (
          <>
            <div className="mono">Average day {f(k.atrDaily)} · today so far {f(k.rangeToday)} ({k.usedPct}% used)</div>
            <table className="bt-t"><thead><tr><th>Level</th><th>Price</th><th>Away</th></tr></thead>
              <tbody>{k.levels.map((l) => (<tr key={l.name} className={Math.abs(l.awayAtr || 0) < 0.1 ? 'near' : ''}><td>{l.name}</td><td>{f(l.price)}</td><td>{(l.away || 0) > 0 ? '+' : ''}{f(l.away || 0)}</td></tr>))}</tbody></table>
            <div className="note">Rows with a lime edge are within a tenth of an average day from price.</div>
          </>
        )}
        {!k && <div className="note">Loading…</div>}
      </div>
      <OwnTrades />
      <div className="card">
        <b>Position size helper</b>
        <label className="setting">Risk per trade (% of balance)<input type="number" step="0.25" min={0.1} max={10} value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))} /></label>
        <label className="setting">Stop price<input type="number" step="any" placeholder={price !== undefined ? f(price) : ''} value={stop} onChange={(e) => setStop(e.target.value)} /></label>
        {riskMoney === undefined && <div className="note">The account balance is not known yet.</div>}
        {riskMoney !== undefined && dist > 0 && (
          <div className="mono">Risk {riskMoney.toLocaleString('en-AU', { maximumFractionDigits: 2 })} · stop is {f(dist)} away · size about <b>{(riskMoney / dist).toLocaleString('en-AU', { maximumFractionDigits: 2 })}</b> units</div>
        )}
        {riskMoney !== undefined && !(dist > 0) && <div className="note">Type where your stop would go to see the size.</div>}
        <div className="note">Simple sum: money at risk ÷ distance to the stop. It assumes the market is priced in your account currency and ignores spread and slippage, so treat it as a guide. This app cannot place trades.</div>
      </div>
    </div>
  );
}

/** Trades the owner placed by hand from Boobook, with a close or cancel button each. Bot trades are never listed here. */
function OwnTrades() {
  const trades = useStore((s) => s.botTrades);
  const on = useStore((s) => s.settings.trading?.enabled);
  const mine = (trades?.positions || []).filter((p) => isOwn(p.label));
  const [edit, setEdit] = useState<{ id: string; sl: string; tp: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!on && !mine.length) return null;
  const amend = async (id: string, what: string) => {
    if (!edit) return; setErr('');
    if (!(await askConfirm('Change the stop and target?', `${what}\nNew stop ${edit.sl} · new target ${edit.tp}`, 'Send the change'))) return;
    setBusy(true);
    const r = await send<{ ok: boolean; error?: string }>('POST', '/api/order/amend', { id, stopLoss: Number(edit.sl), takeProfit: Number(edit.tp) }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    setBusy(false);
    if (r.ok) { toast('Stop and target changed'); setEdit(null); } else setErr(r.error || 'Not changed.');
  };
  const close = async (id: string, what: string, kind: string) => {
    if (!(await askConfirm(kind === 'order' ? `Cancel this waiting order?` : `Close this trade now at the market price?`, what, kind === 'order' ? 'Cancel the order' : 'Close the trade', true))) return;
    const r = await send<{ ok: boolean; error?: string }>('POST', '/api/order/close', { id }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    toast(r.ok ? (kind === 'order' ? 'Order cancelled' : 'Close sent to the broker') : `Not done: ${r.error}`);
  };
  return (
    <div className="card">
      <b>Your trades from Boobook</b> <span className="mono">{trades?.accountKind ? `(${trades.accountKind} account)` : ''}</span>
      {!mine.length && <div className="note">None open. Draw a Buy or Sell plan on a chart, select it, and press “Place this trade”.</div>}
      {mine.map((p) => { const what = `${p.side.toUpperCase()} ${p.volume} ${p.symbol} at ${p.price}`; return (
        <div key={p.id} className="own-trade">
          <div className="row"><span className="mono">{p.kind === 'order' ? `Waiting ${p.orderType}: ` : ''}{what}{p.stopLoss ? ` · stop ${p.stopLoss}` : ''}{p.takeProfit ? ` · target ${p.takeProfit}` : ''}</span></div>
          <div className="row">
            <button onClick={() => setEdit(edit?.id === p.id ? null : { id: p.id, sl: String(p.stopLoss ?? ''), tp: String(p.takeProfit ?? '') })}>{edit?.id === p.id ? 'Leave as is' : 'Move stop / target'}</button>
            <button className="danger" onClick={() => close(p.id, what, p.kind)}>{p.kind === 'order' ? 'Cancel' : 'Close'}</button>
          </div>
          {edit?.id === p.id && (
            <>
              <label className="setting">New stop<input type="number" step="any" value={edit.sl} onChange={(e) => setEdit({ ...edit, sl: e.target.value })} /></label>
              <label className="setting">New target<input type="number" step="any" value={edit.tp} onChange={(e) => setEdit({ ...edit, tp: e.target.value })} /></label>
              <button className="primary" disabled={busy} onClick={() => amend(p.id, what)}>{busy ? 'Sending…' : 'Send the change'}</button>
              {err && <div className="err">{err}</div>}
            </>
          )}
        </div>); })}
      <div className="note">Only trades placed from Boobook appear here. The bot's trades cannot be closed from this app.</div>
    </div>
  );
}

// ---------------- Time of day ----------------
function TimeOfDay({ symbol }: { symbol: string }) {
  const digits = useStore((s) => s.symbols.find((x) => x.name === symbol)?.digits ?? 1);
  const [open, setOpen] = useState(false);
  const [t, setT] = useState<TimeStats | null | undefined>(undefined);
  useEffect(() => { if (!open) return; setT(undefined); get<{ stats: TimeStats | null }>(`/api/timestats?symbol=${encodeURIComponent(symbol)}`).then((x) => setT(x.stats)).catch(() => setT(null)); }, [open, symbol]);
  const max = t ? Math.max(...t.byHour.map((h) => h.avgRange), 1e-9) : 1, maxW = t ? Math.max(...t.byWeekday.map((d) => d.avgRange), 1e-9) : 1;
  return (
    <details className="section" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>When does {symbol} move? (time of day)</summary>
      {t === undefined && <div className="note">Working it out… (loads about four months of hourly candles)</div>}
      {t === null && <div className="note">Not enough history to work this out.</div>}
      {t && (
        <>
          <div className="note">Average size of each hour's candle over {t.days} days, in your time zone. Longer bar = bigger moves. The figures after it are how often the day's high / low was made in that hour.</div>
          {t.byHour.filter((h) => h.n > 0).map((h) => (<div key={h.hour} className="hbar"><span>{String(h.hour).padStart(2, '0')}:00</span><i style={{ width: `${Math.round((h.avgRange / max) * 130)}px` }} /><span>{h.avgRange.toFixed(digits)} · {h.highPct}% / {h.lowPct}%</span></div>))}
          {t.firstHour && (
            <div className="card">
              <b>First hour of the cash session ({t.firstHour.sessions} days)</b>
              <div className="mono">later broke above only {t.firstHour.upOnlyPct}% · below only {t.firstHour.downOnlyPct}% · both {t.firstHour.bothPct}% · neither {t.firstHour.neitherPct}%</div>
              <div className="mono">when it broke out, the first break still held at the close {t.firstHour.firstBreakHeldPct}% of the time</div>
            </div>
          )}
          <div className="card"><b>By weekday (average daily range)</b>{t.byWeekday.map((d) => (<div key={d.day} className="hbar"><span>{d.day}</span><i style={{ width: `${Math.round((d.avgRange / maxW) * 130)}px` }} /><span>{d.avgRange.toFixed(digits)} · up {d.upPct}% of {d.n}</span></div>))}</div>
        </>
      )}
    </details>
  );
}

// ---------------- News and economic calendar ----------------
const MY_CURRENCIES = ['AUD', 'USD', 'JPY', 'CNY', 'EUR', 'GBP'];
export function NewsPanel() {
  const replay = useStore((s) => s.workspace.replay?.active);
  const tz = useStore((s) => s.settings.timezone);
  const [d, setD] = useState<(NewsData & { error?: string }) | null>(null);
  const [view, setView] = useState<'calendar' | 'news'>('calendar');
  const [all, setAll] = useState(false);
  const [low, setLow] = useState(false);
  const load = () => { get<NewsData>('/api/news').then(setD).catch((e) => setD({ calendar: [], headlines: [], errors: [String(e.message)], fetchedAt: 0, sources: [] })); };
  useEffect(() => { if (replay) return; load(); const t = window.setInterval(load, 5 * 60 * 1000); return () => window.clearInterval(t); }, [replay]);
  if (replay) return <div className="list"><div className="note">News and the calendar are hidden during replay, because they would give away the date.</div></div>;
  const now = Date.now() / 1000;
  const events = (d?.calendar || []).filter((e) => (all || MY_CURRENCIES.includes(e.currency)) && (low || e.impact === 'High' || e.impact === 'Medium' || e.impact === 'Holiday'));
  const days = [...new Set(events.map((e) => formatTime(e.time, tz).split(' ')[0]))];
  const next = events.find((e) => e.time > now && e.impact === 'High');
  const until = (t: number) => { const m = Math.round((t - now) / 60); return m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.floor(m / 60)} h ${m % 60} min` : `in ${Math.floor(m / 1440)} days`; };
  return (
    <div className="list">
      <div className="row">
        <button className={view === 'calendar' ? 'on' : ''} onClick={() => setView('calendar')}>Calendar</button>
        <button className={view === 'news' ? 'on' : ''} onClick={() => setView('news')}>Headlines</button>
        <button onClick={load}>Refresh</button>
      </div>
      {!d && <div className="note">Loading…</div>}
      {d?.error && <div className="err">{d.error}</div>}
      {d?.errors?.map((e, i) => <div key={i} className="note">Could not load {e}</div>)}
      {d && view === 'calendar' && (
        <>
          <div className="row">
            <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> All currencies</label>
            <label className="check"><input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} /> Low impact too</label>
          </div>
          {next && <div className="card"><b>Next big one:</b> {next.currency} {next.title} <span className="mono">{until(next.time)}</span></div>}
          {days.map((day) => (
            <div key={day}>
              <div className="md-h">{day}</div>
              {events.filter((e) => formatTime(e.time, tz).split(' ')[0] === day).map((e, i) => (
                <div key={i} className={`cal ${e.time < now ? 'past' : ''}`}>
                  <span className="mono">{formatTime(e.time, tz).split(' ')[1]}</span>
                  <span className={`impact ${e.impact}`} title={`${e.impact} impact`}>{e.impact === 'High' ? '●●●' : e.impact === 'Medium' ? '●●' : e.impact === 'Holiday' ? 'hol' : '●'}</span>
                  <b>{e.currency}</b>
                  <span className="cal-t">{e.title}{(e.forecast || e.previous) && <span className="mono"> · {e.forecast ? `forecast ${e.forecast}` : ''}{e.forecast && e.previous ? ', ' : ''}{e.previous ? `previous ${e.previous}` : ''}</span>}</span>
                </div>
              ))}
            </div>
          ))}
          {!events.length && <div className="note">Nothing scheduled for these filters this week.</div>}
          <div className="note">This week's scheduled releases, in your time zone. ●●● = usually moves markets. Source: Forex Factory's free weekly calendar.</div>
        </>
      )}
      {d && view === 'news' && (
        <>
          {d.headlines.map((h, i) => (
            <div key={i} className="cal">
              <span className="mono">{formatTime(h.time, tz)}</span>
              <span className="cal-t">{h.link ? <a href={h.link} target="_blank" rel="noopener noreferrer">{h.title}</a> : h.title} <span className="mono">· {h.source}</span></span>
            </div>
          ))}
          {!d.headlines.length && <div className="note">No headlines loaded.</div>}
          <div className="note">Headlines open on the publisher's own site in a new tab. Sources: {d.sources.slice(1).join(', ')}.</div>
        </>
      )}
    </div>
  );
}

// ---------------- Scorecard ----------------
export function ScorecardPanel() {
  const tz = useStore((s) => s.settings.timezone);
  const [d, setD] = useState<any>(null);
  const load = () => { setD(null); get<any>('/api/scorecard').then(setD).catch(() => setD({ error: true })); };
  useEffect(load, []);
  if (!d) return <div className="note">Working out results…</div>;
  if (d.error) return <div className="err">Could not load the scorecard.</div>;
  const pct = (x: { rate: number | null }) => (x.rate === null ? 'n/a' : `${Math.round(x.rate * 100)}%`);
  const block = (name: string, g: any) => (
    <div className="card">
      <b>{name}</b> <span className="mono">{g.calls} AI calls logged</span>
      <table>
        <thead><tr><th></th><th>Win rate</th><th>Sample (wins+losses)</th><th>Win</th><th>Loss</th><th>Neither</th><th>Untested</th><th>Pending</th></tr></thead>
        <tbody>
          <tr><td>AI</td><td>{pct(g.ai)}</td><td>{g.ai.n}</td><td>{g.ai.win}</td><td>{g.ai.loss}</td><td>{g.ai.neither}</td><td>{g.ai.untested}</td><td>{g.ai.pending}</td></tr>
          <tr><td>Random levels</td><td>{pct(g.baseline)}</td><td>{g.baseline.n}</td><td>{g.baseline.win}</td><td>{g.baseline.loss}</td><td>{g.baseline.neither}</td><td>{g.baseline.untested}</td><td>-</td></tr>
        </tbody>
      </table>
      {g.ai.n < 30 && <div className="note">Sample of {g.ai.n} is too small to mean anything yet. Treat under 30 as noise.</div>}
    </div>
  );
  return (
    <div className="list">
      <div className="row"><b>Scorecard</b><button onClick={load}>Refresh</button></div>
      <div className="note">Rules fixed in advance: only the next {d.rules.horizonBars} candles count. The level must be touched first. Then WIN = price moves {d.rules.targetR}× the risk (distance from level to invalidation) the right way before the invalidation is hit; LOSS = invalidation hit first (or both in one candle). The baseline scores {d.rules.baselineSamples} random levels per call with the same rules and the same risk distance. Live and replay are kept apart.</div>
      {block('Live', d.live)}
      {block('Replay', d.replay)}
      <div className="card"><b>Every AI call</b>
        <table>
          <thead><tr><th>When (Bris)</th><th>Mode</th><th>Symbol</th><th>TF</th><th>Drawing</th><th>Level</th><th>Invalid.</th><th>What happened</th></tr></thead>
          <tbody>{d.rows.slice(0, 200).map((r: any) => (
            <tr key={r.id}><td>{formatTime(r.time, tz)}</td><td>{r.mode}</td><td>{r.symbol}</td><td>{r.tf}</td><td>{r.label} ({r.type})</td><td>{r.level.toFixed(1)}</td><td>{r.invalidation.toFixed(1)}</td><td>{r.outcome}</td></tr>
          ))}</tbody>
        </table>
        {!d.rows.length && <div className="note">No AI calls yet. Press Analyse on the AI tab.</div>}
      </div>
    </div>
  );
}

// ---------------- Indicators + templates ----------------
const IND_INFO: Record<string, [string, string]> = {
  trendlines: ['Structure', 'Draws the best rising and falling lines for you, matched across timeframes.'],
  smc: ['Structure', 'Fair value gaps and order blocks, with failed ones flipped.'],
  'prev-levels': ['Levels', 'Yesterday\'s and last week\'s high and low.'],
  'first-hour': ['Levels', 'The high and low of the first hour of the cash session.'],
  gap: ['Levels', 'The gap between yesterday\'s close and today\'s open.'],
  'volume-profile': ['Volume', 'Where the most trading happened, with the point of control.'],
  vwap: ['Volume', 'The session\'s average price weighted by tick volume.'],
  'trend-filter': ['Trend', 'One long average, green above and red below. Trend followers only buy while price is above it.'],
  'band-breakout': ['Trend', 'Marks where a long trend starts (a close through a wide band) and where it ends (a close back through a closer one).'],
  'percent-trail': ['Trend', 'A stop that trails the highest close by a set percentage and never moves back.'],
  'ma-ribbon': ['Trend', 'A quick group and a slow group of averages. Fanned out and apart = strong trend. Squeezed together = trend tiring.'],
  'linreg-trend': ['Trend', 'The best-fit straight line through recent closes. Green while it slopes up, red while it slopes down.'],
  'trend-score': ['Trend', 'A 0 to 100 score from five plain checks. 80 or more is a strong up-trend, 20 or less a strong down-trend.'],
  supertrend: ['Trend', 'A trailing line under price in an up-trend and over it in a down-trend.'],
  ichimoku: ['Trend', 'Conversion and base lines with the cloud drawn ahead of price.'],
  sma: ['Trend', 'The plain average of the last N closes.'],
  hull: ['Trend', 'A fast average that lags far less than an EMA.'],
  donchian: ['Trend', 'Highest high and lowest low of the last N candles. Good for breakouts.'],
  keltner: ['Trend', 'An average with bands set by the average true range.'],
  pivots: ['Levels', 'Classic pivot, support and resistance levels from the previous day or week.'],
  stochastic: ['Momentum', 'Where the close sits in the recent range, 0 to 100.'],
  adx: ['Momentum', 'How strong the trend is, with +DI and -DI for direction.'],
  cci: ['Momentum', 'How far price is from its average, in units of its usual spread.'],
  'williams-r': ['Momentum', 'Where the close sits in the recent range, 0 to -100.'],
  ema: ['Trend', 'A smoothed average of price. Can be taken from another timeframe.'],
  bollinger: ['Trend', 'An average with bands that widen when price gets busy.'],
  macd: ['Momentum', 'Shows when momentum is building or fading.'],
  rsi: ['Momentum', 'Shows when a move is stretched, on a 0 to 100 scale.'],
  atr: ['Momentum', 'How far price typically moves per candle.'],
};
const IND_GROUPS = ['Structure', 'Levels', 'Volume', 'Trend', 'Momentum', 'Volatility', 'Other'];
export function IndicatorsModal({ onClose }: { onClose: () => void }) {
  const ws = useStore((s) => s.workspace);
  const templates = useStore((s) => s.templates);
  const [name, setName] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const change = (id: string, fn: (i: IndicatorInstance) => void) => setWorkspace((w) => { const i = w.indicators.find((x) => x.id === id); if (i) fn(i); });
  const add = (plugin: string, params: Record<string, unknown>, tag = plugin) => { const id = `${tag}-${Date.now().toString(36)}`; setWorkspace((w) => { w.indicators.push({ id, plugin, params: params as IndicatorInstance['params'], visible: true }); }); setOpenId(id); };
  const remove = (id: string) => setWorkspace((w) => { w.indicators = w.indicators.filter((x) => x.id !== id); });
  const lib = Object.values(PLUGINS).filter((p) => !find.trim() || `${p.name} ${IND_INFO[p.id]?.[1] || p.about || ''}`.toLowerCase().includes(find.trim().toLowerCase()));
  const count = (id: string) => ws.indicators.filter((i) => i.plugin === id).length;
  const shown = ws.indicators.filter((i) => i.visible).length;
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal ind-modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Indicators <button onClick={onClose}>Close</button></h2>
        <div className="ind-cols">
          <div className="ind-lib">
            <div className="ind-h">Add an indicator</div>
            <input className="ind-find" placeholder="Search indicators" value={find} onChange={(e) => setFind(e.target.value)} />
            {IND_GROUPS.map((g) => { const items = lib.filter((p) => (IND_INFO[p.id]?.[0] || p.group || 'Other') === g); if (!items.length) return null; return (
              <div key={g} className="ind-group">
                <span className="lab">{g}</span>
                {items.map((p) => (
                  <button key={p.id} className="ind-item" onClick={() => add(p.id, defaultParams(p))} title={`Add ${p.name} to your charts`}>
                    <span><b>{p.name}</b>{count(p.id) > 0 && <i className="ind-count">{count(p.id)} added</i>}<br /><span>{IND_INFO[p.id]?.[1] || p.about || ''}</span></span>
                    <span className="ind-plus">+</span>
                  </button>))}
              </div>); })}
            {!lib.length && <div className="note">Nothing matches that search.</div>}
            <div className="ind-group">
              <span className="lab">Shortcuts</span>
              <button className="ind-item" onClick={() => add('ema', { period: 20, source: '15m', color: '#4dd0e1' }, 'ema15')}><span><b>15-min EMA on every timeframe</b></span><span className="ind-plus">+</span></button>
              <button className="ind-item" onClick={() => add('ema', { period: 20, source: '1h', color: '#ba68c8' }, 'ema60')}><span><b>60-min EMA on every timeframe</b></span><span className="ind-plus">+</span></button>
            </div>
          </div>
          <div className="ind-mine">
            <div className="ind-h">On your charts <span className="mono">{shown} showing · {ws.indicators.length - shown} hidden</span></div>
            {!ws.indicators.length && <div className="note">Nothing added yet. Pick one from the list on the left.</div>}
            {ws.indicators.map((i) => {
              const p = PLUGINS[i.plugin];
              if (!p) return <div key={i.id} className="ind-row"><div className="ind-row-head"><b>Unknown indicator “{i.plugin}”</b><span className="spacer" /><button className="danger" onClick={() => remove(i.id)}>Remove</button></div></div>;
              const params = { ...defaultParams(p), ...i.params };
              const colours = p.params.filter((d) => d.type === 'color').slice(0, 3);
              const open = openId === i.id;
              return (
                <div key={i.id} className={`ind-row${i.visible ? ' showing' : ''}${open ? ' open' : ''}`}>
                  <div className="ind-row-head">
                    <button role="switch" aria-checked={i.visible} className={`switch${i.visible ? ' on' : ''}`} title={i.visible ? 'Showing. Press to hide.' : 'Hidden. Press to show.'} onClick={() => change(i.id, (x) => { x.visible = !x.visible; })}><i /></button>
                    <b>{p.name}</b>
                    <span className="ind-dots">{colours.map((d) => <i key={d.key} style={{ background: String(params[d.key]) }} />)}</span>
                    <span className="spacer" />
                    {p.params.length > 0 && <button onClick={() => setOpenId(open ? null : i.id)}>{open ? 'Done' : 'Settings'}</button>}
                    <button className="danger" aria-label={`Remove ${p.name}`} title="Remove" onClick={() => remove(i.id)}>✕</button>
                  </div>
                  {open && (
                    <div className="ind-params">
                      {p.params.map((d) => (
                        <label key={d.key}><span>{d.label}</span>
                          {d.type === 'number' && <input type="number" min={d.min} max={d.max} value={Number(params[d.key])} onChange={(e) => change(i.id, (x) => { x.params = { ...params, [d.key]: Number(e.target.value) }; })} />}
                          {d.type === 'color' && <input type="color" value={String(params[d.key])} onChange={(e) => change(i.id, (x) => { x.params = { ...params, [d.key]: e.target.value }; })} />}
                          {d.type === 'boolean' && <input type="checkbox" checked={!!params[d.key]} onChange={(e) => change(i.id, (x) => { x.params = { ...params, [d.key]: e.target.checked }; })} />}
                          {d.type === 'select' && <select value={String(params[d.key])} onChange={(e) => change(i.id, (x) => { x.params = { ...params, [d.key]: e.target.value }; })}>{d.options!.map((o) => <option key={o}>{o}</option>)}</select>}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <div className="ind-h" style={{ marginTop: 16 }}>Saved set-ups</div>
            <div className="note">A set-up remembers your indicators, layout and timeframes so you can switch in one click.</div>
            <div className="row">
              <input placeholder="Name for this set-up" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
              <button className="primary" disabled={!name.trim()} onClick={() => { setTemplates({ ...templates, [name.trim()]: { indicators: structuredClone(ws.indicators), layout: ws.layout, tfs: ws.panels.map((p) => p.tf) } }); setName(''); toast('Set-up saved'); }}>Save</button>
            </div>
            {Object.entries(templates).map(([n, t]) => (
              <div key={n} className="ind-row"><div className="ind-row-head"><b>{n}</b><span className="mono">{t.indicators.filter((x) => x.visible).length} indicators · {t.layout} chart{t.layout === 1 ? '' : 's'}</span><span className="spacer" />
                <button onClick={() => { setWorkspace((w) => { w.indicators = structuredClone(t.indicators); w.layout = t.layout; t.tfs.forEach((tf, k) => { if (w.panels[k]) w.panels[k].tf = tf; }); }); toast(`Set-up “${n}” applied`); }}>Use</button>
                <button className="danger" aria-label={`Delete ${n}`} title="Delete" onClick={() => { const next = { ...templates }; delete next[n]; setTemplates(next); }}>✕</button>
              </div></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------- Bot trade journal ----------------
import type { Bucket, Breakdown, JournalEntry } from '../../shared/journal';
interface JournalData { entries: JournalEntry[]; closed: number; open: number; overall: Bucket | null; groups: Breakdown[]; practice: boolean }
// ---------------- AI track record ----------------
import { verdictFor, type ScoreGroup } from '../../shared/scoring';
type ScoreData = { rules: { horizonBars: number; targetR: number; baselineSamples: number }; live: ScoreGroup; replay: ScoreGroup; rows: { mode: 'live' | 'replay'; symbol: string; tf: string; outcome: string; time: number }[] };
const ratePct = (t: { rate: number | null }) => (t.rate === null ? 'n/a' : `${Math.round(t.rate * 100)}%`);
function splitBy(rows: ScoreData['rows'], mode: 'live' | 'replay', key: 'tf' | 'symbol') {
  const m = new Map<string, { win: number; loss: number }>();
  for (const r of rows) { if (r.mode !== mode || (r.outcome !== 'win' && r.outcome !== 'loss')) continue; const k = mode === 'replay' && key === 'symbol' ? 'hidden from the AI' : r[key]; const x = m.get(k) || { win: 0, loss: 0 }; x[r.outcome]++; m.set(k, x); }
  return [...m.entries()].map(([name, x]) => ({ name, n: x.win + x.loss, pct: Math.round((x.win / (x.win + x.loss)) * 100) })).sort((a, b) => b.n - a.n);
}
function recordHtml(d: ScoreData, when: string): string {
  const sec = (title: string, g: ScoreGroup, mode: 'live' | 'replay') => `<section><h2>${title}</h2><div class="big"><div><span>AI</span><b>${ratePct(g.ai)}</b><i>${g.ai.win} won, ${g.ai.loss} lost</i></div><div><span>Random levels</span><b>${ratePct(g.baseline)}</b><i>same rules</i></div></div><p>${verdictFor(g)}</p><p>${g.calls} calls logged. ${g.ai.neither} went neither way, ${g.ai.untested} were never tested, ${g.ai.pending} still open.</p><table><tr><th>Timeframe</th><th>Finished calls</th><th>Won</th></tr>${splitBy(d.rows, mode, 'tf').map((r) => `<tr><td>${r.name}</td><td>${r.n}</td><td>${r.pct}%</td></tr>`).join('')}</table></section>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Boobook AI track record</title><style>body{background:#000;color:#fff;font:16px/1.5 system-ui,sans-serif;max-width:820px;margin:0 auto;padding:24px}h1{margin:0 0 4px}h2{border-left:4px solid #d4ff3a;padding-left:10px;margin-top:32px}.big{display:flex;gap:16px;flex-wrap:wrap}.big div{flex:1;min-width:200px;border:1px solid #444;border-radius:8px;padding:14px}.big b{display:block;font-size:44px}.big span,.big i{display:block;font-style:normal}table{border-collapse:collapse;width:100%;margin-top:8px}td,th{border:1px solid #444;padding:6px 10px;text-align:left}</style><h1>Boobook AI track record</h1><p>Made ${when}. Every call the AI made is logged when it is made and scored later by fixed rules. Nothing is left out, losses included.</p>${sec('Blind test (date and market hidden from the AI)', d.replay, 'replay')}${sec('Live', d.live, 'live')}<h2>The rules</h2><p>Set in advance and never changed after the fact. Only the next ${d.rules.horizonBars} candles count. The level must be touched first. A win is price moving ${d.rules.targetR} times the risk in the called direction before the invalidation price is hit. If both happen in one candle it counts as a loss. Random levels are ${d.rules.baselineSamples} made-up levels per call, at the same distance and risk, scored the same way.</p><p>This is a record of past analysis, not financial advice and not a promise of future results.</p></html>`;
}
export function TrackRecordModal({ onClose }: { onClose: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const [d, setD] = useState<(ScoreData & { error?: boolean }) | null>(null);
  useEffect(() => { get<ScoreData>('/api/scorecard').then(setD).catch(() => setD({ error: true } as any)); }, []);
  const save = () => {
    if (!d) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([recordHtml(d, formatTime(Math.floor(Date.now() / 1000), tz))], { type: 'text/html' }));
    a.download = 'boobook-ai-track-record.html'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const block = (title: string, g: ScoreGroup, mode: 'live' | 'replay') => (
    <div className="card">
      <b>{title}</b>
      <div className="record-big">
        <div><span>AI</span><b className="mono">{ratePct(g.ai)}</b><span className="mono">{g.ai.win} won · {g.ai.loss} lost</span></div>
        <div><span>Random levels</span><b className="mono">{ratePct(g.baseline)}</b><span>same rules</span></div>
      </div>
      <div>{verdictFor(g)}</div>
      <div className="mono">{g.calls} calls logged · {g.ai.neither} neither · {g.ai.untested} never tested · {g.ai.pending} still open</div>
      {(['tf', 'symbol'] as const).map((k) => { const rows = splitBy(d!.rows, mode, k); return rows.length ? (
        <table key={k} className="bt-t"><thead><tr><th>{k === 'tf' ? 'Timeframe' : 'Market'}</th><th>Finished calls</th><th>Won</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.name}><td>{r.name}</td><td>{r.n}{r.n < 30 ? ' *' : ''}</td><td>{r.pct}%</td></tr>)}</tbody></table>) : null; })}
    </div>
  );
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2>AI track record</h2><button onClick={save} disabled={!d || d.error} title="Saves one file you can send to anyone. It holds the numbers only: no account details, no prices, no drawings.">Save as a page to share</button><button onClick={onClose}>Close</button></div>
        {!d && <div className="note">Working out results…</div>}
        {d?.error && <div className="err">Could not load the results.</div>}
        {d && !d.error && (
          <div className="list">
            <div className="note">Every call the AI makes is logged at the moment it is made and scored later by rules fixed in advance. Nothing is removed, losses included. The fairest test is the blind one: in replay the AI cannot see the date or the market.</div>
            {block('Blind test (replay, date and market hidden)', d.replay, 'replay')}
            {block('Live', d.live, 'live')}
            <div className="note">* under 30 finished calls is too few to mean anything. Rules: only the next {d.rules.horizonBars} candles count; the level must be touched first; a win is {d.rules.targetR}× the risk before the invalidation is hit; both in one candle is a loss. To grow the blind sample, start a replay from the Tools menu and press Analyse at different past dates.</div>
          </div>
        )}
      </div>
    </div>
  );
}

export function JournalModal({ onClose }: { onClose: () => void }) {
  const tz = useStore((s) => s.settings.timezone);
  const [j, setJ] = useState<JournalData | null>(null);
  useEffect(() => { get<JournalData>('/api/journal').then(setJ).catch(() => setJ(null)); }, []);
  const pts = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
  const row = (b: Bucket) => (<tr key={b.name}><td>{b.name}</td><td>{b.trades}{b.trades < 30 ? ' *' : ''}</td><td>{b.wonPct}%</td><td>{pts(b.avgPoints)}</td><td>{b.avgAtr === null ? 'n/a' : pts(b.avgAtr)}</td></tr>);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2>Bot trade journal{j?.practice ? ' (pretend trades)' : ''}</h2><button onClick={onClose}>Close</button></div>
        <div className="note">Every bot trade is logged with what the chart looked like when it opened, so you can see in which conditions the bot wins and loses. View only: nothing here touches the bot. It fills in from now on; trades from before today show a result but no conditions.</div>
        {!j && <div className="note">Loading…</div>}
        {j && !j.closed && <div className="note">No closed trades logged yet{j.open ? ` (${j.open} still open)` : ''}. Come back after the bot has closed a few.</div>}
        {j && j.overall && (
          <>
            <table className="bt-t"><thead><tr><th>Condition when the trade opened</th><th>Trades</th><th>Won</th><th>Average points</th><th>Average, in 15m candle sizes</th></tr></thead>
              <tbody>
                {row(j.overall)}
                {j.groups.map((g) => [<tr key={g.group}><td colSpan={5}><b>{g.group}</b></td></tr>, ...g.buckets.map(row)])}
              </tbody></table>
            <div className="note">* fewer than 30 trades: too few to trust, treat as a hint only. Points are before costs.</div>
          </>
        )}
        {j && j.entries.length > 0 && (
          <>
            <h2>Trades</h2>
            <table className="bt-t"><thead><tr><th>Opened</th><th>Market</th><th>Side</th><th>Result</th><th>1h trend</th><th>Daily trend</th><th>Session</th><th>News near</th></tr></thead>
              <tbody>{j.entries.slice(0, 100).map((e) => (
                <tr key={e.id}><td>{e.entryTime ? formatTime(e.entryTime, tz) : 'before the journal'}</td><td>{e.symbol}</td><td>{e.side}</td><td>{e.points === undefined ? 'open' : pts(e.points)}</td>
                  <td>{e.ctx?.trend1h ?? 'n/a'}</td><td>{e.ctx?.trendD ?? 'n/a'}</td><td>{e.ctx ? (e.ctx.inSession ? 'inside' : 'outside') : 'n/a'}</td><td>{e.ctx?.newsNearby == null ? 'n/a' : e.ctx.newsNearby ? 'yes' : 'no'}</td></tr>
              ))}</tbody></table>
          </>
        )}
      </div>
    </div>
  );
}

function PushHelp() {
  const push = useStore((s) => s.settings.push);
  const [msg, setMsg] = useState('');
  return (
    <>
      <div className="note">Off unless you switch it on. When on, short alert texts (market, price, your alert note) are sent through the free ntfy service on the internet to reach your phone. Anyone who knew your private channel name below could read them, so keep it to yourself. No account details or balances are ever sent.</div>
      {push.enabled && push.topic && (
        <>
          <div className="note">On your phone: 1. Install the free app called <b>ntfy</b>. 2. Tap + and subscribe to this channel name exactly:</div>
          <div className="mono" style={{ userSelect: 'all', wordBreak: 'break-all' }}>{push.topic}</div>
          <div className="row"><button onClick={() => { setMsg('Sending…'); send<{ ok: boolean; error: string }>('POST', '/api/push/test', {}).then((r) => setMsg(r.ok ? 'Sent. It should reach your phone within a few seconds.' : `Not sent: ${r.error}`)).catch((e) => setMsg(String(e.message))); }}>Send a test</button><button title="Sends this week's digest to your phone now, so you can see what Saturday's message looks like. No AI run is used." onClick={() => { setMsg('Putting the digest together…'); send<{ ok: boolean; error: string }>('POST', '/api/digest/send', {}).then((r) => setMsg(r.ok ? 'Digest sent to your phone.' : `Not sent: ${r.error}`)).catch((e) => setMsg(String(e.message))); }}>Send the weekly digest now</button><span>{msg}</span></div>
        </>
      )}
      {push.enabled && !push.topic && <div className="note">Making your private channel name…</div>}
      {push.enabled && <div className="note">If the free service is busy, a message waits and is tried again by itself for up to three hours. For a second way through, paste a Discord or Slack webhook address in “Backup channel” above: a message the first service refuses is sent there instead. {push.backupUrl ? 'A backup channel is set.' : 'No backup channel is set.'}</div>}
    </>
  );
}

// ---------------- Settings ----------------
const LABELS: Record<string, string> = {
  defaultSymbol: 'Default symbol', timezone: 'Show times in (timezone)', sessionTimezone: 'Cash session timezone', sessionOpen: 'Cash session opens (exchange time)', sessionClose: 'Cash session closes (exchange time)',
  showSession: 'Show session open/close lines', staleSeconds: 'FEED DOWN warning after (seconds without a price)', alertSound: 'Alert sound', alertVolume: 'Alert volume (0 to 1)',
  'colors.up': 'Up candle', 'colors.down': 'Down candle', 'colors.user': 'My drawings', 'colors.ai': 'AI drawings', 'colors.session': 'Session lines', 'colors.bg': 'Background', 'colors.grid': 'Grid line colour', showGrid: 'Show grid lines',
  'theme.primary': 'Main colour (selected buttons, chips, glow)', 'theme.highlight': 'Highlight colour (markers, active tab)', 'theme.up': 'Up / profit colour', 'theme.down': 'Down / loss colour', 'theme.tint': 'Background glow', 'theme.accent': 'Main action buttons',
  'trading.enabled': 'Let me place trades from a buy/sell plan', 'trading.maxRiskPct': 'Most I can risk on one trade (% of balance)', 'trading.maxOpen': 'Most Boobook trades open at once',
  'push.digest': 'Weekly digest every Saturday (your markets, holdings, scans, next week’s news)', 'push.digestTime': 'Weekly digest time (24-hour, like 08:00)',
  'push.backupUrl': 'Backup channel: a Discord or Slack webhook address (optional)',
  'push.enabled': 'Send notifications to my phone', 'push.alerts': 'My price and line alerts', 'push.news': 'High-impact news 15 minutes before', 'push.scanEvents': 'New events on my favourites (can be busy)',
  'ai.watch': 'Watcher: let the AI look over my favourites by itself', 'ai.watchEveryMinutes': 'Watcher: minutes between looks (15 or more)', 'ai.watchMaxPerDay': 'Watcher: most looks a day',
  'ai.model': 'AI model (sonnet, opus or haiku)', 'ai.provider': 'AI provider (claude or other)', 'ai.otherUrl': 'Other AI: address', 'ai.otherModel': 'Other AI: model name', 'ai.maxDrawingsPerChart': 'Most AI drawings per chart', 'ai.brief': 'Morning brief: the AI writes one each weekday', 'ai.briefTime': 'Morning brief time (your display timezone, HH:MM)', 'ai.weekReview': 'Week in review: the AI writes one each Saturday', economyCountries: 'Economy read-out: countries (two-letter codes, e.g. AU,US,GB)', shareTickers: 'My share list for the screener and mood (tickers, e.g. BHP.AX, CBA.AX, AAPL)', libraryRepo: 'Add-on library: GitHub repository (owner/name, empty = the official one)', 'ai.dailyRun': 'Run once a day before the ASX open', 'ai.dailyRunTime': 'Daily run time (Sydney time)', 'ai.dailyRunSymbol': 'Daily run symbol', 'ai.maxRunsPerDay': 'Most AI runs per day', 'ai.webAccess': 'Let the AI search and read the web (off during replay)',
  'engine.swingStrength': 'Swing strength (candles each side)', 'engine.atrPeriod': 'ATR length', 'engine.zoneTolAtr': 'Zone tolerance (× ATR)', 'engine.lineTolAtr': 'Line tolerance (× ATR)', 'engine.minTouches': 'Fewest touches to count',
  'scoring.horizonBars': 'Scorecard: candles that count after a call', 'scoring.targetR': 'Scorecard: win needs this many × risk', 'scoring.baselineSamples': 'Scorecard: random levels per call',
};
const GROUPS: [string, string[]][] = [
  ['General', ['defaultSymbol', 'timezone', 'economyCountries', 'shareTickers', 'libraryRepo', 'staleSeconds', 'alertSound', 'alertVolume']],
  ['ASX cash session', ['showSession', 'sessionTimezone', 'sessionOpen', 'sessionClose']],
  ['Colours', ['colors.up', 'colors.down', 'colors.user', 'colors.ai', 'colors.session', 'colors.bg', 'showGrid', 'colors.grid']],
  ['Theme', ['theme.primary', 'theme.highlight', 'theme.up', 'theme.down', 'theme.tint', 'theme.accent']],
  ['Trading', ['trading.enabled', 'trading.maxRiskPct', 'trading.maxOpen']],
  ['Phone notifications', ['push.enabled', 'push.alerts', 'push.news', 'push.scanEvents', 'push.digest', 'push.digestTime', 'push.backupUrl']],
  ['AI agent', ['ai.model', 'ai.provider', 'ai.otherUrl', 'ai.otherModel', 'ai.maxDrawingsPerChart', 'ai.maxRunsPerDay', 'ai.webAccess', 'ai.watch', 'ai.watchEveryMinutes', 'ai.watchMaxPerDay', 'ai.brief', 'ai.briefTime', 'ai.weekReview', 'ai.dailyRun', 'ai.dailyRunTime', 'ai.dailyRunSymbol']],
  ['Measuring engine', ['engine.swingStrength', 'engine.atrPeriod', 'engine.zoneTolAtr', 'engine.lineTolAtr', 'engine.minTouches']],
  ['Scorecard rules', ['scoring.horizonBars', 'scoring.targetR', 'scoring.baselineSamples']],
];

export function SettingsModal({ onClose, onFeed }: { onClose: () => void; onFeed: (mode: 'mock' | 'ctrader' | 'oanda' | 'crypto', confirm?: string) => void }) {
  const s = useStore((x) => x.settings);
  const status = useStore((x) => x.status);
  const read = (path: string) => path.split('.').reduce((o: any, k) => o?.[k], s);
  const write = (path: string, v: unknown) => setSettings((x: PublicSettings) => { const ks = path.split('.'); let o: any = x; for (const k of ks.slice(0, -1)) o = o[k]; o[ks[ks.length - 1]] = v; });
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Settings <button onClick={onClose}>Close</button></h2>
        <Connections />
        <div className="card">
          <b>Price feed: {status.mode === 'mock' ? 'FAKE PRICES (safe practice mode)' : `${status.mode === 'oanda' ? 'OANDA' : status.mode === 'crypto' ? 'Free crypto prices' : 'cTrader'} (${status.state})`}</b>
          <div className="note">Real prices come from one broker at a time. cTrader only reads prices and trades unless you switch Trading on below, and it never renews a login token. OANDA is the same: it only reads unless Trading is switched on.</div>
          {status.mode !== 'mock' && status.state !== 'live' && status.detail && <div className="note"><b>{status.detail}</b></div>}
          <div className="row">
            <button disabled={status.mode === 'mock'} onClick={() => onFeed('mock')}>Use fake prices</button>
            <button disabled={status.mode === 'ctrader'} onClick={async () => { if (await askConfirm('Connect to cTrader for real prices?', 'If another program (such as a trading bot) uses the same login, do this when it has no open trades and check it is still connected afterwards.', 'Connect')) onFeed('ctrader', 'I understand this connects to cTrader'); }}>Connect to cTrader (real prices)</button>
            <button disabled={status.mode === 'crypto'} title="Real Bitcoin, Ethereum and other crypto prices from Binance's public data. No account, no key, view only." onClick={() => onFeed('crypto')}>Free crypto prices (no broker)</button>
            <button disabled={status.mode === 'oanda'} onClick={async () => { if (await askConfirm('Connect to OANDA for real prices?', 'Boobook reads prices, candles, your balance and your trades from OANDA. It can only send orders if you switch Trading on in Settings. Start with a practice account. Add your OANDA details under Connections first.', 'Connect')) onFeed('oanda', 'I understand this connects to OANDA'); }}>Connect to OANDA (real prices)</button>
          </div>
        </div>
        {GROUPS.map(([title, keys]) => (
          <div key={title} className="card">
            <b>{title}</b>
            {keys.map((k) => {
              const v = read(k);
              return (
                <label key={k} className="setting">{LABELS[k] || k}
                  {typeof v === 'boolean' ? <input type="checkbox" checked={v} onChange={(e) => write(k, e.target.checked)} />
                    : typeof v === 'number' ? <input type="number" step="any" value={v} onChange={(e) => write(k, Number(e.target.value))} />
                    : k.startsWith('colors.') || k.startsWith('theme.') ? <input type="color" value={v} onChange={(e) => write(k, e.target.value)} />
                    : <input value={v ?? ''} onChange={(e) => write(k, e.target.value)} />}
                </label>
              );
            })}
            {title === 'Theme' && (<>
              <div className="row" style={{ flexWrap: 'wrap' }}>{THEMES.map((t) => (<button key={t.id} className="swatch" onClick={() => write('theme', { ...t.theme })}><i style={{ background: t.theme.primary }} /><i style={{ background: t.theme.highlight }} /><i style={{ background: t.theme.tint }} />{t.name}</button>))}</div>
              <div className="note">Pick a ready-made theme, then fine-tune any colour above. This colours the app itself; candle colours are under Colours. Text always stays white so it is easy to read.</div>
            </>)}
            {title === 'Phone notifications' && <PushHelp />}
            {title === 'Trading' && <div className="note">Off by default. When on, the Buy and Sell plan tools get a “Place this trade” button, and you can move the stop and target of your own trades under Analysis, Depth. Every order shows a confirm box first, goes to the same cTrader account the bot uses, and is refused if it breaks the limits above. At most 20 orders a day. The bot's trades cannot be touched from here, and the AI can never place, change or close a trade.</div>}
          </div>
        ))}
        {location.protocol === 'https:'
          ? <><div className="note">Everything saves automatically on your cloud computer, with backup copies. Only your signed-in email can open this address.</div>
            <form method="post" action="/auth/logout"><button type="submit">Sign out on this device</button></form></>
          : <div className="note">Everything saves automatically on this PC (folder: my-charts\data), with backup copies in data\backups.</div>}
        <div className="note">Charts are drawn with TradingView Lightweight Charts™. Copyright (c) 2025 TradingView, Inc. <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" style={{ color: '#ffffff' }}>https://www.tradingview.com/</a></div>
      </div>
    </div>
  );
}

// ---------------- Playbook: the AI's strategy library, your own strategies, and the AI's memory ----------------
export function PlaybookModal({ onClose }: { onClose: () => void }) {
  const mine = useStore((x) => x.playbook);
  const notes = useStore((x) => x.aiNotes);
  const [edit, setEdit] = useState<{ id: string; title: string; body: string } | null>(null);
  const cats = [...new Set(KNOWLEDGE.map((k) => k.category))];
  const saveEdit = () => {
    if (!edit || !edit.title.trim() || !edit.body.trim()) return;
    const entry = { id: edit.id, title: edit.title.trim(), body: edit.body.trim(), updatedAt: Math.floor(Date.now() / 1000) };
    setPlaybook(mine.some((x) => x.id === edit.id) ? mine.map((x) => (x.id === edit.id ? entry : x)) : [...mine, entry]);
    setEdit(null);
  };
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Playbook <button onClick={onClose}>Close</button></h2>
        <div className="note">This is what the AI knows. Entries marked ▣ have a picture, and the AI reads the same picture described in words. It reads your own strategies first, then the built-in library, and checks each rule against the chart. It explains; it never places trades, and none of this is financial advice.</div>
        <div className="card">
          <b>My strategies ({mine.length})</b>
          <div className="note">Write your own rules in plain words, for example how the bot trades, or the setups you like. The AI treats these as the priority.</div>
          {mine.map((x) => (
            <details key={x.id} className="section">
              <summary>{x.title}</summary>
              <div className="kb-body">{x.body}</div>
              <div className="row"><button onClick={() => setEdit({ id: x.id, title: x.title, body: x.body })}>Edit</button><button onClick={async () => { if (await askConfirm(`Delete "${x.title}"?`, 'This cannot be undone.', 'Delete', true)) setPlaybook(mine.filter((y) => y.id !== x.id)); }}>Delete</button></div>
            </details>
          ))}
          {edit ? (
            <div className="kb-edit">
              <input value={edit.title} placeholder="Name of the strategy" onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
              <textarea value={edit.body} rows={9} placeholder={'Describe it in plain words. For example:\n- When I look for it (market, timeframe, time of day)\n- The conditions that must all be true\n- Where the idea is wrong (stop)\n- Where I take profit'} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
              <div className="row"><button className="primary" disabled={!edit.title.trim() || !edit.body.trim()} onClick={saveEdit}>Save</button><button onClick={() => setEdit(null)}>Cancel</button></div>
            </div>
          ) : <button onClick={() => setEdit({ id: String(Date.now()), title: '', body: '' })}>+ Add a strategy</button>}
        </div>
        <div className="card">
          <b>What the AI remembers about you ({notes.length})</b>
          <div className="note">Tell the AI in chat, for example "remember I only trade AUS200 in the cash session", and it appears here.</div>
          {notes.map((n, i) => (<div key={i} className="row"><span style={{ flex: 1 }}>{n}</span><button onClick={() => setAiNotes(notes.filter((_, j) => j !== i))}>Forget</button></div>))}
        </div>
        <div className="card">
          <b>Built-in library ({KNOWLEDGE.length})</b>
          {cats.map((c) => (
            <div key={c}>
              <div className="md-h">{c}</div>
              {KNOWLEDGE.filter((k) => k.category === c).map((k) => (
                <details key={k.id} className="section">
                  <summary>{k.title}{VISUALS[k.id] ? ' ▣' : ''}</summary>
                  <div className="note">{k.summary}</div>
                  {VISUALS[k.id] && <><Diagram v={VISUALS[k.id]} /><div className="kb-body"><b>What it looks like: </b>{VISUALS[k.id].looks}</div></>}
                  <div className="kb-body">{k.body}</div>
                </details>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- Strategy back-tester ----------------
export function BacktestModal({ onClose }: { onClose: () => void }) {
  const panel = useStore((s) => s.workspace.panels[s.active]);
  const replay = useStore((s) => s.workspace.replay);
  const tz = useStore((s) => s.settings.timezone);
  const digits = useStore((s) => s.symbols.find((x) => x.name === panel.symbol)?.digits ?? 1);
  const [rule, setRule] = useState<BacktestRule>(DEFAULT_RULE);
  const [r, setR] = useState<BacktestResult | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true); setMsg(''); setR(null);
    const qs = new URLSearchParams({ symbol: panel.symbol, tf: panel.tf, setup: rule.setup, direction: rule.direction, withTrend: rule.withTrend ? '1' : '0', targetR: String(rule.targetR), maxBars: String(rule.maxBars), stopPadAtr: String(rule.stopPadAtr), cost: String(rule.cost) });
    if (replay?.active) qs.set('asof', String(replay.cursor));
    get<{ result: BacktestResult | null }>(`/api/backtest?${qs}`).then((x) => { setR(x.result); if (!x.result) setMsg('Not enough history on this timeframe to test.'); }).catch((e) => setMsg(String(e.message))).finally(() => setBusy(false));
  };
  const num = (k: keyof BacktestRule, label: string, step: number, min: number) => (
    <label className="bt-f">{label}<input type="number" step={step} min={min} value={rule[k] as number} onChange={(e) => setRule({ ...rule, [k]: Number(e.target.value) })} /></label>
  );
  const R = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}R`;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const row = (name: string, s: BtStats) => (<tr><td>{name}</td><td>{s.trades}</td><td>{pct(s.winRate)}</td><td>{R(s.avgR)}</td><td>{R(s.totalR)}</td></tr>);
  const curve = (eq: number[]) => {
    const W = 520, H = 130, lo = Math.min(0, ...eq), hi = Math.max(0, ...eq), y = (v: number) => 8 + ((hi - v) / (hi - lo || 1)) * (H - 16), x = (i: number) => 6 + (i / Math.max(1, eq.length - 1)) * (W - 12);
    return (
      <svg className="diagram" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Running total of results">
        <rect width={W} height={H} fill="#000000" /><line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="#ffffff" strokeDasharray="4 4" />
        <polyline points={eq.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="#d4ff3a" strokeWidth="2" />
      </svg>
    );
  };
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Back-test a strategy <button onClick={onClose}>Close</button></h2>
        <div className="note">Tests a rule on past candles of <b>{panel.symbol} {panel.tf}</b> (the chart you have selected). Plain maths, no AI, no future candles. Results are in "R": 1R is the amount risked on a trade, so +2R is a win of twice the risk and -1R is a full loss. Past results are not a promise.</div>
        <div className="card">
          <label className="bt-f">Setup<select value={rule.setup} onChange={(e) => setRule({ ...rule, setup: e.target.value as BacktestRule['setup'] })}>{SETUPS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <div className="note">{SETUPS.find((s) => s.id === rule.setup)!.rule}</div>
          <div className="row wrap">
            <label className="bt-f">Direction<select value={rule.direction} onChange={(e) => setRule({ ...rule, direction: e.target.value as BacktestRule['direction'] })}><option value="both">Buys and sells</option><option value="long">Buys only</option><option value="short">Sells only</option></select></label>
            {num('targetR', 'Target (× risk)', 0.5, 0.5)}
            {num('maxBars', 'Give up after (candles)', 5, 1)}
            {num('stopPadAtr', 'Extra stop room (× ATR)', 0.05, 0)}
            {num('cost', 'Cost per trade (points)', 0.1, 0)}
          </div>
          <label className="check"><input type="checkbox" checked={rule.withTrend} onChange={(e) => setRule({ ...rule, withTrend: e.target.checked })} /> Only trade with the trend (price beyond a rising or falling 50 EMA)</label>
          <div className="row"><button className="primary" disabled={busy} onClick={run}>{busy ? 'Testing… (loading history can take a few seconds)' : 'Run test'}</button></div>
        </div>
        {msg && <div className="err">{msg}</div>}
        {r && (
          <>
            <div className="card">
              <b>{r.verdict}</b>
              {r.warnings.map((w, i) => <div key={i} className="note">⚠ {w}</div>)}
              <div className="mono">{r.candles} candles, {formatTime(r.from, tz)} to {formatTime(r.to, tz)}</div>
            </div>
            {r.stats.trades > 0 && (
              <>
                <div className="card">
                  <table className="bt-t"><thead><tr><th></th><th>Trades</th><th>Won</th><th>Average</th><th>Total</th></tr></thead>
                    <tbody>
                      {row('This strategy', r.stats)}
                      <tr><td>Random entries (average of {r.random.runs} runs)</td><td>{r.stats.trades}</td><td>{pct(r.random.winRate)}</td><td>{R(r.random.avgR)}</td><td>{R(r.random.avgR * r.stats.trades)}</td></tr>
                      {row('First half of trades', r.halves[0])}{row('Second half of trades', r.halves[1])}
                    </tbody></table>
                  <div className="mono">did better than {r.random.beatPct}% of random runs · worst losing streak {r.stats.maxLosingStreak} · biggest fall from a peak {r.stats.maxDrawdownR.toFixed(1)}R · profit factor {r.stats.profitFactor === null ? 'n/a' : r.stats.profitFactor.toFixed(2)} · held {r.stats.avgBarsHeld.toFixed(0)} candles on average</div>
                  <div className="note">"Random entries" uses the same stop size, target and time limit at random moments. If the strategy is not clearly better than that, the rule itself adds nothing.</div>
                </div>
                <div className="card"><b>Running total (R)</b>{curve(r.equity)}</div>
                <details className="section"><summary>All {r.trades.length} trades</summary>
                  <table className="bt-t"><thead><tr><th>Entered</th><th>Side</th><th>Entry</th><th>Stop</th><th>Target</th><th>Ended by</th><th>Result</th></tr></thead>
                    <tbody>{[...r.trades].reverse().map((t, i) => (<tr key={i}><td>{formatTime(t.entryTime, tz)}</td><td>{t.long ? 'buy' : 'sell'}</td><td>{t.entry.toFixed(digits)}</td><td>{t.stop.toFixed(digits)}</td><td>{t.target.toFixed(digits)}</td><td>{t.how === 'time' ? 'time limit' : t.how}</td><td>{R(t.r)}</td></tr>))}</tbody></table>
                </details>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
