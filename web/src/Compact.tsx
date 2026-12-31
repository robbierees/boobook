// The small face of the older add-ons: when one is shrunk to a small box it shows its headline here in place of the full panel.
// Make the widget bigger, or press its full-screen button, and the full panel is back.
import { MarketIcon } from './MarketIcon';
import type { AddOnType, Brief, Depth, Tf } from '../../shared/types';
import type { EconData, MoodData, SeasonData, StrengthData } from '../../shared/insights';
import type { HistorySays } from '../../shared/historysays';
import { historyHead, historyUrl } from './HistorySays';
import { happenedUrl } from './Happened';
import { headOf, type HappenedPage } from '../../shared/happened';
import type { Outlook } from '../../shared/engine/outlook';
import type { ScreenResult } from '../../shared/screener';
import type { Costs } from '../../shared/positioning';
import { span } from '../../shared/widgets';
import { useStory } from './StoryLine';
import { Wait, px, useDigits, useLevels, usePoll } from './Widgets';
import { marketMenu, setSymbol, useStore } from './store';

interface NewsData { calendar: { title: string; currency: string; time: number; impact: string }[]; headlines: { source: string; title: string; time: number }[] }
interface ScanData { rows: { symbol: string; trends: Record<string, 'up' | 'down' | 'flat'>; agree: number; agreeDirection: 'up' | 'down' | 'flat' }[]; error?: string }
const Line = ({ big, rest, tone }: { big: React.ReactNode; rest?: React.ReactNode; tone?: 'up' | 'down' }) => <div className="wg-head"><b className={`wg-big mono ${tone || ''}`}>{big}</b>{rest && <span>{rest}</span>}</div>;
const Foot = ({ children }: { children: React.ReactNode }) => <div className="wg-foot">{children}</div>;
const ARROW = { up: '▲', down: '▼', flat: '–' } as const;

function Favourites() {
  const list = useStore((s) => s.settings.watchlist), prices = useStore((s) => s.prices), prev = useStore((s) => s.prevClose), symbols = useStore((s) => s.symbols);
  if (!list.length) return <div className="wg-note">No favourites yet. Star a market to see it here.</div>;
  return <div className="wg">{list.slice(0, 4).map((n) => { const p = prices[n], c = prev[n], pct = p !== undefined && c ? ((p - c) / c) * 100 : null; return (
    <div key={n} className="wg-row"><button className="wg-link" onClick={() => setSymbol(n)} onContextMenu={(e) => marketMenu(e, n)}><MarketIcon name={n} />{n}</button><span className="spacer" /><span className="mono wg-wide">{px(p, symbols.find((x) => x.name === n)?.digits ?? 2)}</span>{pct !== null && <b className={`mono ${pct >= 0 ? 'up' : 'down'}`}>{pct >= 0 ? '+' : ''}{pct.toFixed(2)}%</b>}</div>); })}
    {list.length > 4 && <Foot>and {list.length - 4} more</Foot>}</div>;
}
function Markets() {
  const { d, failed } = usePoll<ScreenResult & { error?: string }>('/api/screener?universe=favourites&tf=D&limit=60', 300), total = useStore((s) => s.symbols.length);
  if (!d?.rows?.length) return failed || d ? <div className="wg-note">{total.toLocaleString('en-AU')} markets on your broker. Make this bigger to look through them.</div> : <Wait failed={failed} what="the markets" />;
  const by = [...d.rows].sort((a, b) => b.changePct - a.changePct), ends = by.length > 1 ? [by[0], by[by.length - 1]] : by;
  return <div className="wg">{ends.map((r, i) => <div key={r.symbol} className="wg-row"><span>{i ? 'Weakest' : 'Strongest'}</span><button className="wg-link" onClick={() => setSymbol(r.symbol)}><MarketIcon name={r.symbol} />{r.symbol}</button><span className="spacer" /><b className={`mono ${r.changePct >= 0 ? 'up' : 'down'}`}>{r.changePct >= 0 ? '+' : ''}{r.changePct.toFixed(2)}%</b></div>)}<Foot>Of your favourites, last finished day. {total.toLocaleString('en-AU')} markets on your broker.</Foot></div>;
}
function DepthSmall({ symbol }: { symbol: string }) {
  const digits = useDigits(symbol), { d, failed } = usePoll<Costs & { error?: string }>(symbol ? `/api/costs?symbol=${encodeURIComponent(symbol)}` : null, 30), lv = useLevels(symbol).d?.levels, near = d && lv?.length ? [...lv].sort((a, b) => Math.abs(a.price - d.bid) - Math.abs(b.price - d.bid))[0] : null;
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d || typeof d.bid !== 'number') return <Wait failed={failed} what={`${symbol} prices`} />;
  return <div className="wg"><div className="wg-row"><span>Sell at</span><b className="mono down">{px(d.bid, digits)}</b><span className="spacer" /><span>Buy at</span><b className="mono up">{px(d.ask, digits)}</b></div><div className="wg-row"><span>Spread</span><b className="mono">{px(d.spread, digits)}</b><span className="spacer" />{near && <><span>{near.name}</span><b className="mono">{px(near.price, digits)}</b></>}</div></div>;
}
function useScan() { return usePoll<ScanData>('/api/scan', 300); }
function ScanSmall({ symbol }: { symbol: string }) {
  const { d, failed } = useScan();
  if (!d?.rows) return <Wait failed={failed} what="the scan" />;
  const r = d.rows.find((x) => x.symbol === symbol) || d.rows[0];
  if (!r) return <div className="wg-note">Star a market and its trend on every timeframe shows here.</div>;
  return <div className="wg"><div className="wg-head"><b>{r.symbol}</b><span>{r.agree} timeframes agree{r.agreeDirection !== 'flat' ? ` ${r.agreeDirection}` : ''}</span></div>
    <div className="wg-row">{Object.entries(r.trends).map(([tf, t]) => <span key={tf} className={`mono ${t === 'up' ? 'up' : t === 'down' ? 'down' : ''}`} title={`${tf} trend is ${t}`}>{tf} {ARROW[t]}</span>)}</div></div>;
}
function HeatSmall() {
  const { d, failed } = useScan();
  if (!d?.rows) return <Wait failed={failed} what="your favourites" />;
  const of = (way: 'up' | 'down') => d.rows.filter((r) => r.agreeDirection === way).sort((a, b) => b.agree - a.agree);
  return <div className="wg">{(['up', 'down'] as const).map((w) => { const l = of(w); return <div key={w} className="wg-clip two"><b className={w}>{ARROW[w]} {l.length} {w === 'up' ? 'rising' : 'falling'}</b> {l.slice(0, 5).map((r) => r.symbol).join(', ')}</div>; })}<Foot>Of {d.rows.length} favourites, by where most timeframes point.</Foot></div>;
}
function ScreenerSmall() {
  const { d, failed } = usePoll<ScreenResult & { error?: string }>('/api/screener?universe=favourites&tf=D&limit=60', 300);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d?.rows) return <Wait failed={failed} what="the screener" />;
  const top = [...d.rows].filter((r) => r.score !== null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 3);
  if (!top.length) return <div className="wg-note">Nothing scanned yet.</div>;
  return <div className="wg"><div className="wg-head"><b>Strongest trends</b><span>daily chart</span></div>{top.map((r) => <div key={r.symbol} className="wg-row"><button className="wg-link" onClick={() => setSymbol(r.symbol)}><MarketIcon name={r.symbol} />{r.symbol}</button><span className="spacer" /><b className="mono">{r.score}</b></div>)}</div>;
}
function StrengthSmall() {
  const { d, failed } = usePoll<StrengthData & { error?: string }>('/api/strength?tf=D', 300), symbols = useStore((s) => s.symbols);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d?.rows) return <Wait failed={failed} what="currency strength" />;
  const rows = [...d.rows].filter((r) => Number.isFinite(r.scores?.[1])).sort((a, b) => b.scores[1] - a.scores[1]);
  if (rows.length < 2) return <div className="wg-note">{d.note || 'Not enough currency pairs on this broker to compare.'}</div>;
  const hi = rows[0].currency, lo = rows[rows.length - 1].currency, pair = symbols.find((s) => s.name === hi + lo || s.name === lo + hi)?.name;
  return <div className="wg"><div className="wg-row"><span>Strongest</span><b className="mono up">{hi}</b><span className="spacer" /><span>Weakest</span><b className="mono down">{lo}</b></div>{pair && <Foot>Furthest apart: <button className="wg-link" onClick={() => setSymbol(pair)}>{pair}</button></Foot>}</div>;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function SeasonsSmall({ symbol }: { symbol: string }) {
  const { d, failed } = usePoll<SeasonData & { error?: string }>(symbol ? `/api/seasons?symbol=${encodeURIComponent(symbol)}` : null, 3600);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d?.months) return <Wait failed={failed} what={`${symbol}'s seasons`} />;
  const now = new Date().getMonth(), m = d.months.find((x) => x.month === now); // months are numbered 0 (January) to 11, as the full panel reads them
  if (!m || !m.years) return <div className="wg-note">{d.note || 'Not enough years of history.'}</div>;
  return <div className="wg"><Line big={`${m.avgPct >= 0 ? '+' : ''}${m.avgPct.toFixed(1)}%`} tone={m.avgPct >= 0 ? 'up' : 'down'} rest={`${symbol} in a usual ${MONTHS[m.month]}`} /><Foot>Up in {Math.round((m.upPct * m.years) / 100)} of {m.years} years.</Foot></div>;
}
function MoodSmall() {
  const { d, failed } = usePoll<MoodData & { error?: string }>('/api/mood?universe=favourites&limit=60', 600);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d) return <Wait failed={failed} what="the mood" />;
  if (!d.now) return <div className="wg-note">{d.note || 'Not enough markets to read a mood.'}</div>;
  return <div className="wg"><Line big={Math.round(d.now.score)} rest={d.now.label} /><div className="wg-bar" role="img" aria-label={`Mood score ${Math.round(d.now.score)} out of 100`}><i style={{ width: `${Math.max(2, Math.min(100, d.now.score))}%` }} /></div><Foot>0 is fear, 100 is greed.{d.weekAgo ? ` A week ago: ${Math.round(d.weekAgo.score)}.` : ''}</Foot></div>;
}
function EconomySmall() {
  const { d, failed } = usePoll<EconData & { error?: string }>('/api/economy', 3600);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d?.countries) return <Wait failed={failed} what="the economy" />;
  const c = d.countries[0];
  if (!c) return <div className="wg-note">Pick countries in Settings to see their figures.</div>;
  return <div className="wg"><div className="wg-head"><b>{c.name}</b></div>{c.series.slice(0, 3).map((s) => <div key={s.id} className="wg-row"><span>{s.name}</span><span className="spacer" /><b className="mono">{s.latest === null ? '–' : `${s.latest}${s.unit.startsWith('%') ? '%' : ''}`}</b></div>)}</div>;
}
function BriefsSmall() {
  const { d, failed } = usePoll<{ briefs: Brief[] }>('/api/briefs', 300);
  if (!d?.briefs) return <Wait failed={failed} what="the briefings" />;
  const b = d.briefs[0];
  if (!b) return <div className="wg-note">No briefing written yet. Make this bigger to ask for one.</div>;
  return <div className="wg"><div className="wg-head"><b>{b.kind === 'week' ? 'Week in review' : 'Morning brief'}</b><span className="mono">{new Date(b.time * 1000).toLocaleDateString('en-AU')}</span></div><div className="wg-clip">{b.text.replace(/[#*_>`]/g, '').trim().slice(0, 260)}</div></div>;
}
function useNews() { return usePoll<NewsData>('/api/news', 300); }
function CalendarSmall() {
  const { d, failed } = useNews();
  if (!d?.calendar) return <Wait failed={failed} what="the calendar" />;
  const now = Date.now() / 1000, after = (i: string) => d.calendar.filter((e) => e.time > now && e.impact === i).sort((a, b) => a.time - b.time)[0], next = after('High') || after('Medium'); // the same two kinds the big view lists
  if (!next) return <div className="wg-note">No medium or high-impact releases left this week.</div>;
  return <div className="wg"><Line big={span((next.time - now) / 60)} rest={`until the next ${next.impact === 'High' ? 'big ' : ''}release`} /><Foot>{next.currency} {next.title}</Foot></div>;
}
function HeadlinesSmall() {
  const { d, failed } = useNews();
  if (!d?.headlines) return <Wait failed={failed} what="the headlines" />;
  const h = [...d.headlines].sort((a, b) => b.time - a.time).slice(0, 2);
  if (!h.length) return <div className="wg-note">No headlines just now.</div>;
  return <div className="wg">{h.map((x) => <div key={x.title} className="wg-clip two"><b>{x.source}:</b> {x.title}</div>)}</div>;
}
function AlertsSmall() {
  const alerts = useStore((s) => s.alerts), prices = useStore((s) => s.prices), on = alerts.filter((a) => a.active);
  if (!on.length) return <div className="wg-note">No alerts waiting. Right-click a price on a chart to add one.</div>;
  const near = on.filter((a) => typeof a.price === 'number' && prices[a.symbol]).map((a) => ({ a, pct: (Math.abs(a.price! - prices[a.symbol]) / prices[a.symbol]) * 100 })).sort((x, y) => x.pct - y.pct).slice(0, 3);
  return <div className="wg"><div className="wg-head"><b>{on.length} waiting</b>{near.length > 0 && <span>nearest first</span>}</div>{near.map(({ a, pct }) => <div key={a.id} className="wg-row"><button className="wg-link" onClick={() => setSymbol(a.symbol)}><MarketIcon name={a.symbol} />{a.symbol}</button><span className="mono">{a.price}</span><span className="spacer" /><b className="mono">{pct.toFixed(2)}% away</b></div>)}</div>;
}
function AiSmall() {
  const agent = useStore((s) => s.agent), max = useStore((s) => s.settings.ai.maxRunsPerDay);
  const last = [...agent.log].reverse().find((m) => m.kind === 'text');
  return <div className="wg"><div className="wg-head"><b>{agent.busy ? 'The AI is working…' : 'AI'}</b><span className="mono">{agent.runsToday} of {max} runs today</span></div><div className="wg-clip">{last ? last.text.replace(/[#*_>`]/g, '').slice(0, 260) : 'Make this bigger to ask the AI or run Analyse.'}</div></div>;
}
function WatcherSmall() {
  const { d, failed } = usePoll<{ setups: { symbol: string; direction?: string; grade?: string }[]; watch: { on: boolean; runsToday: number; maxPerDay: number }; looks?: { reported: string[] }[] }>('/api/setups', 60);
  if (!d?.watch) return <Wait failed={failed} what="the watcher" />;
  const s = d.setups[0];
  return <div className="wg"><div className="wg-head"><b className={d.watch.on ? 'up' : ''}>{d.watch.on ? 'Watching' : 'Watcher is off'}</b><span className="mono">{d.watch.runsToday} of {d.watch.maxPerDay} looks today</span></div><Foot>{s ? `Latest set-up: ${s.symbol}${s.direction ? ` ${s.direction}` : ''}${s.grade ? `, grade ${s.grade}` : ''}.` : 'No set-up reported yet.'}</Foot></div>;
}
function HappenedSmall({ symbol }: { symbol: string }) {
  const replay = useStore((x) => x.workspace.replay?.active), { d, failed } = usePoll<HappenedPage & { error?: string }>(symbol && !replay ? happenedUrl(symbol) : null, 300);
  if (replay) return <div className="wg-note">Hidden during replay.</div>;
  if (d?.error || d?.note) return <div className="wg-note">{d.error ?? d.note}</div>;
  if (!d?.result) return <Wait failed={failed} what="past moments" />;
  return <div className="wg"><div className="wg-head"><b>{d.words}</b></div><div className="wg-clip">{headOf(d.result, 2)}</div></div>;
}
function HistorySmall({ symbol, tf }: { symbol: string; tf: string }) {
  const replay = useStore((x) => x.workspace.replay?.active), { d, failed } = usePoll<HistorySays & { error?: string }>(symbol && !replay ? historyUrl(symbol, tf) : null, 120);
  if (replay) return <div className="wg-note">Hidden during replay.</div>;
  if (d?.error || d?.note) return <div className="wg-note">{d.error ?? d.note}</div>;
  if (!d) return <Wait failed={failed} what="past moments" />;
  const f = d.facts.find((x) => x.favours) ?? d.facts[0]; if (!f) return <div className="wg-note">Not enough history to say anything.</div>;
  return <div className="wg"><div className="wg-head"><b>{symbol} {tf}</b></div><div className="wg-clip"><b>{historyHead(d)}</b> {f.rows ? (d.facts.some((x) => x.tag) ? '' : `${f.title}.`) : `${f.title}. `}{f.rows ? '' : f.bar ? `${f.bar.goodName} ${f.bar.good} of ${f.n}${f.bar.usualPct !== undefined ? `, usual ${f.bar.usualPct}%` : ''}.` : f.text}</div></div>;
}
function OutlookSmall({ symbol, tf }: { symbol: string; tf: string }) {
  const { d, failed } = usePoll<{ outlook: Outlook | null; error?: string }>(symbol ? `/api/outlook?symbol=${encodeURIComponent(symbol)}&tf=${tf}` : null, 300);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d) return <Wait failed={failed} what="the outlook" />;
  const h = d.outlook?.horizons?.[0];
  if (!d.outlook || !h) return <div className="wg-note">Not enough similar past moments to say anything.</div>;
  return <div className="wg"><Line big={`${Math.round(h.higherPct)}%`} tone={h.lean === 'up' ? 'up' : h.lean === 'down' ? 'down' : undefined} rest={`closed higher ${h.bars} candles later`} /><Foot>{symbol} {tf}: {d.outlook.sample} similar past moments. Usually {Math.round(h.baselineHigherPct)}%.{h.lean === 'none' ? ' No real lean.' : ''}</Foot></div>;
}
function MeasureSmall({ symbol, tf }: { symbol: string; tf: string }) {
  const s = useStory(symbol, tf as Tf), replay = useStore((x) => x.workspace.replay?.active);
  if (!s) return <div className="wg-note">{replay ? 'Not shown during replay.' : `Reading ${symbol} ${tf}…`}</div>;
  return <div className="wg"><div className="wg-head"><b>{symbol} {tf}</b></div><div className="wg-clip"><b className={s.way === 'flat' ? '' : s.way}>{s.head}.</b> {s.parts.join('. ')}.</div></div>;
}
function TradesSmall() {
  const t = useStore((s) => s.botTrades), prices = useStore((s) => s.prices);
  if (!t) return <div className="wg-note">Loading your trades…</div>;
  const open = t.positions.filter((p) => p.kind === 'position'), waiting = t.positions.length - open.length;
  if (!t.positions.length) return <div className="wg-note">Nothing open or waiting.</div>;
  return <div className="wg">{open.slice(0, 3).map((p) => { const now = prices[p.symbol], dir = p.side === 'buy' ? 1 : -1, pct = now === undefined ? null : ((now - p.price) * dir / p.price) * 100, money = now !== undefined && p.rate && t.balance ? ((now - p.price) * dir * p.volume * p.rate / t.balance) * 100 : null; return (
    <div key={p.id} className="wg-row"><button className="wg-link" onClick={() => setSymbol(p.symbol)}><MarketIcon name={p.symbol} />{p.symbol}</button><span>{p.side === 'buy' ? 'long' : 'short'}</span><span className="spacer" />{(money ?? pct) !== null && <b className={`mono ${(money ?? pct)! >= 0 ? 'up' : 'down'}`} title={money !== null ? 'Per cent of your balance' : 'How far price has moved from the entry'}>{(money ?? pct)! >= 0 ? '+' : ''}{(money ?? pct)!.toFixed(2)}%</b>}</div>); })}
    {(open.length > 3 || waiting > 0) && <Foot>{[open.length > 3 && `${open.length - 3} more open`, waiting > 0 && `${waiting} waiting`].filter(Boolean).join(' · ')}</Foot>}</div>;
}
const OrdersSmall = TradesSmall;
function AccountSmall() {
  const t = useStore((s) => s.botTrades);
  if (!t) return <div className="wg-note">Loading your account…</div>;
  return <div className="wg"><Line big={t.balance === undefined ? '–' : t.balance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} rest={t.accountKind === 'live' ? 'balance' : t.accountKind === 'demo' ? 'balance (demo)' : 'pretend balance'} /><Foot>Closed trades only. {t.positions.filter((p) => p.kind === 'position').length} open.</Foot></div>;
}
function ScoresSmall() {
  const { d, failed } = usePoll<{ live?: { ai: Record<string, number>; calls: number }; error?: boolean }>('/api/scorecard', 600);
  if (!d) return <Wait failed={failed} what="the AI's scores" />;
  const g = d.live, win = g?.ai.win || 0, loss = g?.ai.loss || 0;
  if (!g || win + loss === 0) return <div className="wg-note">No AI calls have finished yet, so there is no score.</div>;
  return <div className="wg"><Line big={`${Math.round((100 * win) / (win + loss))}%`} rest={`of the AI's calls reached target`} /><Foot>{win} reached target, {loss} were invalidated first, of {g.calls} live calls.</Foot></div>;
}

/** The headline view of an older add-on, or undefined when it has none (the charts) and should show in full. */
export function compactBody(type: AddOnType, symbol: string, tf: string): React.ReactNode | undefined {
  switch (type) {
    case 'favourites': return <Favourites />;
    case 'markets': return <Markets />;
    case 'depth': return <DepthSmall symbol={symbol} />;
    case 'scan': return <ScanSmall symbol={symbol} />;
    case 'heat': return <HeatSmall />;
    case 'screener': return <ScreenerSmall />;
    case 'strength': return <StrengthSmall />;
    case 'seasons': return <SeasonsSmall symbol={symbol} />;
    case 'mood': return <MoodSmall />;
    case 'economy': return <EconomySmall />;
    case 'briefs': return <BriefsSmall />;
    case 'calendar': return <CalendarSmall />;
    case 'headlines': case 'news': return <HeadlinesSmall />;
    case 'alerts': return <AlertsSmall />;
    case 'ai': return <AiSmall />;
    case 'watcher': return <WatcherSmall />;
    case 'history': return <HistorySmall symbol={symbol} tf={tf} />;
    case 'happened': return <HappenedSmall symbol={symbol} />;
    case 'outlook': return <OutlookSmall symbol={symbol} tf={tf} />;
    case 'measure': return <MeasureSmall symbol={symbol} tf={tf} />;
    case 'trades': return <TradesSmall />;
    case 'orders': return <OrdersSmall />;
    case 'account': return <AccountSmall />;
    case 'scores': return <ScoresSmall />;
    default: return undefined;
  }
}
