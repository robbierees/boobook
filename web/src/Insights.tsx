// Market read-outs: currency strength, seasons and more. Each one is a small panel; the window puts them behind tabs.
import { useEffect, useState, type ComponentType } from 'react';
import type { Breadth, EconData, MoodData, Rotation, SeasonData, StrengthData } from '../../shared/insights';
import { econPeriod } from '../../shared/insights';
import { shareMenu, shareSymbol } from '../../shared/sharelists';
import { SECTIONS } from '../../shared/markets';
import { Md } from './Md';
import { SpeakButton } from './voice';
import { formatTime } from '../../shared/sessions';
import type { Brief, Tf } from '../../shared/types';
import { get, send } from './api';
import { IS_DEMO } from './backend';
import { lastAnswer } from './remember';
import { marketMenu, setSymbol, setTf, useStore } from './store';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const signed = (v: number, d = 2) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`;
type Loaded<T> = (T & { error?: string }) | null;
/** Loads a read-out, and again whenever `key` changes. Hidden during replay, because these look at live markets. */
function useRead<T>(url: string | null, key: string) {
  const [d, setD] = useState<Loaded<T>>(null);
  const [n, setN] = useState(0);
  useEffect(() => { if (!url) return; let on = true; setD(n ? null : (lastAnswer<T & { error?: string }>(url) as Loaded<T>)); get<T & { error?: string }>(url).then((x) => on && setD(x)).catch((e) => on && setD({ error: String(e.message) } as any)); return () => { on = false; }; }, [key, n]);
  return [d, () => setN((x) => x + 1)] as const;
}
const Replay = () => <div className="list"><div className="note">This looks at live markets, so it is hidden during replay.</div></div>;

// ---------------- currency strength ----------------
export function StrengthPanel({ start, onTf }: { /** the timeframe this widget remembers */ start?: Tf; onTf?: (t: Tf) => void } = {}) {
  const replay = useStore((s) => s.workspace.replay?.active);
  const tz = useStore((s) => s.settings.timezone);
  const mode = useStore((s) => s.status.mode);
  const [tf, keepT] = useState<Tf>(IS_DEMO ? 'D' : start ?? 'D'), setT = (v: Tf) => { keepT(v); onTf?.(v); };
  const [d, reload] = useRead<StrengthData>(replay ? null : `/api/strength?tf=${tf}`, `${tf}|${mode}|${replay}`);
  if (replay) return <Replay />;
  const rows = d?.rows ? [...d.rows].sort((a, b) => b.scores[1] - a.scores[1]) : [];
  const max = Math.max(0.0001, ...rows.map((r) => Math.abs(r.scores[1])));
  return (
    <div className="list insight">
      <div className="scr-row"><b>Currency strength</b><span className="seg">{((IS_DEMO ? ['D'] : ['1h', '4h', 'D', 'W']) as Tf[]).map((t) => <button key={t} className={tf === t ? 'on' : ''} onClick={() => setT(t)}>{t}</button>)}</span><button onClick={reload}>Refresh</button>{d?.at ? <span className="mono">{formatTime(d.at, tz)}</span> : null}</div>
      {!d && <div className="note">Measuring every major pair… about 15 seconds the first time.</div>}
      {d?.error && <div className="err">{d.error}</div>}
      {d?.note && <div className="note">{d.note}</div>}
      {rows.length > 0 && (<>
        <table className="bt-t str-t">
          <thead><tr><th>Currency</th><th className="str-bar-h" title="The bar is the last 5 finished candles">Weak ◂ ▸ Strong</th>{d!.windows.map((w) => <th key={w} title={`Average move against the other majors over the last ${w} finished ${tf} candle${w > 1 ? 's' : ''}, in per cent`}>Last {w}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.currency}><td><b>{r.currency}</b></td>
              <td className="str-bar"><i className={r.scores[1] >= 0 ? 'up' : 'down'} style={{ width: `${(50 * Math.abs(r.scores[1])) / max}%`, [r.scores[1] >= 0 ? 'left' : 'right']: '50%' }} /></td>
              {r.scores.map((v, i) => <td key={i} className={v > 0 ? 'pos' : v < 0 ? 'neg' : ''}>{signed(v)}%</td>)}</tr>))}</tbody>
        </table>
        {d!.best && <div className="card">{d!.best.pair && <b style={{ cursor: 'pointer' }} title="Open this pair on the chart" onClick={() => { setSymbol(d!.best!.pair); setTf(tf); }} onContextMenu={(e) => marketMenu(e, d!.best!.pair)}>{d!.best.pair} ›</b>} <span>{d!.best.text}</span></div>}
        <div className="note">Each number is that currency's average move against the other majors, from {d!.pairsUsed} {d!.pairsUsed === 1 ? 'pair' : 'pairs'} {IS_DEMO ? 'in the Bank of Canada’s daily rates.' : 'at your broker, finished candles only.'} It describes what has happened. It does not say what happens next.</div>
        {d!.problems.length > 0 && <div className="note">Could not read: {d!.problems.join(', ')}</div>}
      </>)}
    </div>
  );
}

// ---------------- seasons ----------------
export function SeasonsPanel() {
  const replay = useStore((s) => s.workspace.replay?.active);
  const symbol = useStore((s) => s.workspace.panels[s.active].symbol);
  const mode = useStore((s) => s.status.mode);
  const [d] = useRead<SeasonData>(replay ? null : `/api/seasons?symbol=${encodeURIComponent(symbol)}`, `${symbol}|${mode}|${replay}`);
  if (replay) return <Replay />;
  const now = new Date().getUTCMonth();
  const year = (t: number) => new Date(t * 1000).getUTCFullYear();
  const scale = d?.months ? Math.max(0.5, ...d.months.map((m) => Math.abs(m.avgPct - d.normalPct))) : 1;
  return (
    <div className="list insight">
      <div className="scr-row"><b>Seasons: {symbol}</b>{d?.years ? <span>{d.years} years of {symbol.startsWith('$') ? 'daily share prices from Yahoo' : IS_DEMO ? 'real daily prices from Bitstamp' : "your broker's daily prices"} ({year(d.from)} to {year(d.to)})</span> : null}</div>
      {!d && <div className="note">Reading the daily history… a few seconds the first time.</div>}
      {d?.error && <div className="err">{d.error}</div>}
      {d?.note && <div className="note">{d.note}</div>}
      {d?.months && d.years > 0 && (<>
        <div className="season-grid">{d.months.map((m) => {
          const diff = m.avgPct - d.normalPct, a = Math.min(0.6, (0.6 * Math.abs(diff)) / scale);
          return (
            <div key={m.month} className={`season${m.month === now ? ' now' : ''}`} style={{ background: m.years ? (diff >= 0 ? `rgba(62,224,143,${a})` : `rgba(255,107,129,${a})`) : 'transparent' }}
              title={m.years ? `${MONTHS[m.month]}: finished higher in ${Math.round((m.upPct * m.years) / 100)} of ${m.years} years. Best ${signed(m.best)}%, worst ${signed(m.worst)}%.${m.holds ? ' Leaned the same way in both halves of the history.' : ''}` : 'No history for this month'}>
              <b>{MONTHS[m.month]}{m.holds ? ' ✓' : ''}</b>
              <span className="mono big">{m.years ? `${signed(m.avgPct, 1)}%` : 'n/a'}</span>
              <span className="mono">{m.years ? (m.years >= 30 ? `${m.upPct}% up · ${m.years}y` : `up ${Math.round((m.upPct * m.years) / 100)} of ${m.years}`) : ''}</span>
            </div>);
        })}</div>
        <div className="note">Average change in each calendar month and how often it finished higher. Green is better than this market's normal month ({signed(d.normalPct)}%), red is worse. ✓ means it leaned the same way in both halves of the history. The outlined month is the one we are in.</div>
        <div className="note">Be honest with yourself here: with only {d.years} years, some months look special by luck alone. Treat this as background, not a signal.</div>
      </>)}
    </div>
  );
}

// ---------------- market mood and rotation ----------------
const ROT_ABOUT: Record<Rotation, string> = { leading: 'Strong and still gaining on the list', weakening: 'Strong, but fading', lagging: 'Weak and still falling behind', improving: 'Weak, but turning up' };
function Gauge({ b, title }: { b: Breadth; title: string }) {
  return (
    <div className="gauge" title="0 is extreme fear, 100 is extreme greed. The plain average of the four signals below.">
      <span>{title}</span>
      <span className="mono big">{b.score}</span>
      <b>{b.label}</b>
      <div className="gauge-bar"><i style={{ left: `${b.score}%` }} /></div>
    </div>
  );
}
export function MoodPanel({ start, onList }: { /** the list this widget remembers; without it the last one picked anywhere */ start?: string; onList?: (u: string) => void } = {}) {
  const replay = useStore((s) => s.workspace.replay?.active);
  const tz = useStore((s) => s.settings.timezone);
  const mode = useStore((s) => s.status.mode);
  const [uni, setUni] = useState(() => start || localStorage.getItem('boobook-mood-list') || 'favourites');
  const [d, reload] = useRead<MoodData>(replay ? null : `/api/mood?universe=${encodeURIComponent(uni)}&limit=60`, `${uni}|${mode}|${replay}`);
  if (replay) return <Replay />;
  const pick = (u: string) => { if (onList) onList(u); else localStorage.setItem('boobook-mood-list', u); setUni(u); };
  return (
    <div className="list insight">
      <div className="scr-row"><b>Market mood</b>
        <select value={uni} onChange={(e) => pick(e.target.value)} title="Which markets to measure. Bigger lists take longer the first time: about 2 markets a second on cTrader.">
          <option value="favourites">My favourites</option><option value="all">Every market (first 60)</option>{SECTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
          <optgroup label="Shares and funds (not your broker)">{shareMenu().map(([id, name]) => <option key={id} value={id}>{name}</option>)}</optgroup>
        </select>
        <button onClick={reload}>Refresh</button>{d?.at ? <span className="mono">{formatTime(d.at, tz)}</span> : null}</div>
      {!d && <div className="note">Reading daily candles for up to 60 markets… up to half a minute the first time.</div>}
      {d?.error && <div className="err">{d.error}</div>}
      {d?.note && <div className="note">{d.note}</div>}
      {d?.now && (<>
        <div className="gauges"><Gauge b={d.now} title={`Now · ${d.now.markets} markets`} />{d.weekAgo && <Gauge b={d.weekAgo} title="A week ago" />}</div>
        <table className="bt-t"><thead><tr><th>Signal</th><th>Score (0 to 100)</th></tr></thead>
          <tbody>{d.now.signals.map((s) => <tr key={s.name} title={s.about}><td>{s.name}</td><td className="mono">{s.score}</td></tr>)}</tbody></table>
        <div className="note">{d.now.above50}% of these markets are above their 50-day average and {d.now.above200}% above their 200-day. {d.now.highs}% closed at a one-year high, {d.now.lows}% at a one-year low. This is Boobook's own gauge from {d.shares ? 'daily share prices' : IS_DEMO ? 'real daily prices from Bitstamp' : "your broker's daily prices"}. It is not any published index.</div>
      </>)}
      {d?.rotation && d.rotation.length > 0 && (<>
        <div className="scr-row"><b>Rotation: who is leading this list</b></div>
        <table className="bt-t scr-t"><thead><tr><th>Market</th><th>Rotation</th><th title="Its change over 20 days minus the list's middle change">Against the list, month</th><th>Week</th><th>Month</th><th>50-day</th><th>200-day</th></tr></thead>
          <tbody>{d.rotation.map((r) => (
            <tr key={r.symbol} style={{ cursor: 'pointer' }} title={`${ROT_ABOUT[r.rotation]}. Click to open the daily chart.`} onClick={() => { setSymbol(d.shares ? shareSymbol(r.symbol) : r.symbol); setTf('D'); }} onContextMenu={d.shares ? undefined : (e) => marketMenu(e, r.symbol)}>
              <td><b>{r.symbol}</b>{d.shares && d.names?.[r.symbol] ? ` ${d.names[r.symbol]}` : ''}</td><td><span className={`rot rot-${r.rotation}`}>{r.rotation}</span></td>
              <td className={r.strength > 0 ? 'pos' : 'neg'}>{signed(r.strength)}%</td><td className={r.week > 0 ? 'pos' : 'neg'}>{signed(r.week)}%</td><td className={r.month > 0 ? 'pos' : 'neg'}>{signed(r.month)}%</td>
              <td>{r.above50 ? 'above' : 'below'}</td><td>{r.above200 === null ? 'n/a' : r.above200 ? 'above' : 'below'}</td></tr>))}</tbody></table>
        <div className="note">Leading: strong and still gaining. Weakening: strong but fading. Lagging: weak and falling behind. Improving: weak but turning up. Strength is measured against the middle market of this list, so pick a list of things worth comparing: indices, or the US sector funds list for true sector rotation.{d.shares ? ' This list comes from a free public share-price source, not your broker: daily prices, adjusted for splits and dividends. Click a row to open it as a share chart.' : ''}</div>
      </>)}
      {d?.problems && d.problems.length > 0 && <div className="note">Could not read: {d.problems.join(', ')}</div>}
    </div>
  );
}

// ---------------- the economy ----------------
function Spark({ h }: { h: { year: string; value: number }[] }) {
  if (h.length < 2) return null;
  const v = h.map((p) => p.value), lo = Math.min(...v), hi = Math.max(...v), W = 150, H = 34;
  const pts = h.map((p, i) => `${((i * W) / (h.length - 1)).toFixed(1)},${(H - 3 - ((p.value - lo) / (hi - lo || 1)) * (H - 6)).toFixed(1)}`).join(' ');
  return <svg width={W} height={H} role="img" aria-label={`${h[0].year} to ${h[h.length - 1].year}`}><polyline points={pts} fill="none" stroke="#ffffff" strokeWidth="1.5" /></svg>;
}
export function EconomyPanel() {
  const countries = useStore((s) => s.settings.economyCountries);
  const [d, reload] = useRead<EconData>('/api/economy', countries);
  const span = (h: { year: string }[]) => Math.max(1, Number(h[h.length - 1].year.slice(0, 4)) - Number(h[0].year.slice(0, 4)));
  return (
    <div className="list insight">
      <div className="scr-row"><b>The economy</b><span>Official figures for {countries || 'no countries'}. Change the countries in Settings.</span><button onClick={reload}>Refresh</button></div>
      {!d && <div className="note">Fetching the figures…</div>}
      {d?.error && <div className="err">{d.error}</div>}
      {d?.note && <div className="note">{d.note}</div>}
      {d?.countries?.map((c) => (
        <div key={c.code} className="card"><b>{c.name}</b>
          <div className="econ-grid">{c.series.map((s) => (
            <div key={s.id} className="econ" title={s.latest === null ? 'No free official source publishes this figure for this country' : `Lowest ${s.low}, highest ${s.high}, average ${s.avg} over the years shown. Source: ${s.source}`}>
              <span>{s.name}</span>
              {s.latest === null ? (<><span className="mono big">n/a</span><span>{/rate/i.test(s.name) && !/unemploy/i.test(s.name) ? 'See Analytics, Rates and dates' : 'No free source for this country'}</span></>) : (<>
                <span className="mono big">{s.latest}%</span>
                <span>{econPeriod(s.year, s.freq)}{s.prev !== null ? ` · ${s.latest > s.prev ? '▲ up' : s.latest < s.prev ? '▼ down' : 'same'} from ${s.prev}%` : ''}</span>
                <div className="gauge-bar plain"><i style={{ left: `${s.place}%` }} /></div>
                <span>{s.place! >= 67 ? 'High' : s.place! <= 33 ? 'Low' : 'Middle'} for its last {span(s.history)} years</span>
                <Spark h={s.history} />
                <span>{s.freq === 'yearly' ? 'Yearly' : s.freq === 'quarterly' ? 'Quarterly' : 'Monthly'} · {s.source}</span></>)}
            </div>))}</div>
        </div>))}
      {d?.sources && d.sources.length > 0 && <div className="note">Sources: {d.sources.map((x) => `${x.name} ${x.ok ? '✓' : `✗ (${x.note || 'did not answer'})`}`).join(' · ')}. All free and official, no key needed. Australia comes from the Reserve Bank's own tables and the United States from the Federal Reserve's FRED service, both monthly or quarterly. Other countries get what FRED carries, and yearly World Bank figures for the rest.</div>}
      {d?.problems && d.problems.length > 0 && <div className="note">Could not fetch: {d.problems.join('; ')}</div>}
    </div>
  );
}

// ---------------- briefings ----------------
interface BriefsData { briefs: Brief[]; problem?: string; busy: boolean; on: { day: boolean; week: boolean; time: string }; runsToday: number; maxPerDay: number }
export function BriefsPanel() {
  const tz = useStore((s) => s.settings.timezone);
  const [d, reload] = useRead<BriefsData>('/api/briefs', 'briefs');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { if (!d?.busy) return; const t = setInterval(reload, 5000); return () => clearInterval(t); }, [d?.busy]);
  const write = async (kind: 'day' | 'week') => {
    setMsg('');
    const r = await send<{ ok: boolean; error?: string }>('POST', '/api/briefs', { kind }).catch((e: Error) => ({ ok: false, error: String(e.message) }));
    setMsg(r.ok ? '' : r.error || 'Could not start');
    reload();
  };
  const shown = d?.briefs?.find((b) => b.id === open) || d?.briefs?.[0];
  return (
    <div className="list insight">
      <div className="scr-row"><b>Briefings</b>
        <button className="on" disabled={!!d?.busy} onClick={() => write('day')} title="Uses one AI run">Write a morning brief now</button>
        <button disabled={!!d?.busy} onClick={() => write('week')} title="Uses one AI run">Write a week in review now</button>
        {d ? <span className="mono">AI runs today {d.runsToday}/{d.maxPerDay}</span> : null}</div>
      {d?.error && <div className="err">{d.error}</div>}
      {msg && <div className="note">{msg}</div>}
      {d?.busy && <div className="note">The AI is writing… it usually takes a minute or two and appears below.</div>}
      {!d?.busy && d?.problem && <div className="err">The last briefing was not written: {d.problem}</div>}
      {d?.on && <div className="note">{d.on.day ? `A morning brief is written by itself each weekday at ${d.on.time}.` : 'The automatic morning brief is off.'} {d.on.week ? `A week in review is written each Saturday at ${d.on.time}.` : 'The automatic week in review is off.'} Switch them in Settings, under AI agent. Each one uses one AI run, and goes to your phone if phone notifications are on.</div>}
      {d?.briefs && d.briefs.length > 1 && <div className="scr-row">{d.briefs.slice(0, 12).map((b) => <button key={b.id} className={shown?.id === b.id ? 'on' : ''} onClick={() => setOpen(b.id)}>{b.kind === 'week' ? 'Week · ' : ''}{formatTime(b.time, tz)}</button>)}</div>}
      {shown ? <div className="card"><b>{shown.kind === 'week' ? 'Week in review' : 'Morning brief'} · {formatTime(shown.time, tz)}</b><Md text={shown.text} /><div className="scr-row"><SpeakButton text={shown.text} /></div><div className="note">Written by the AI from the chart tools. Information only, not advice.</div></div>
        : d?.briefs ? <div className="note">No briefings yet. Press a button above to have the AI write one.</div> : null}
    </div>
  );
}

// ---------------- the window ----------------
const TABS: [string, string, ComponentType][] = [
  ['strength', 'Currency strength', StrengthPanel],
  ['seasons', 'Seasons', SeasonsPanel],
  ['mood', 'Mood and rotation', MoodPanel],
  ['economy', 'The economy', EconomyPanel],
  ['briefs', 'Briefings', BriefsPanel],
];
export function InsightsModal({ onClose, first = 'strength' }: { onClose: () => void; first?: string }) {
  const [tab, setTab] = useState(first);
  const Panel = (TABS.find((t) => t[0] === tab) || TABS[0])[2];
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2>Market read-outs</h2><button onClick={onClose}>Close</button></div>
        <div className="scr-row">{TABS.map(([id, name]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{name}</button>)}</div>
        <Panel />
      </div>
    </div>
  );
}
