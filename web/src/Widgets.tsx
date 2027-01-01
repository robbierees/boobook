import { AsxListWidget } from './AsxList';
import { AsxDayWidget, DividendsWidget } from './AsxDay';
import { EtfListWidget } from './EtfList';
import { YahooSwitch } from './ShareBits';
import { LookText } from './LookText';
import { EmptyChecklist } from './YourAi';
import { scanSet } from '../../shared/yourai';
import { ShowGradeButton, showGrade } from './gradeshow';
import { MarketIcon } from './MarketIcon';
import { PaperWidget } from './Paper';
import { HoursWidget } from './Hours';
import { deskMarket } from '../../shared/desktemplates';
import { onceEach, type MarketsView } from '../../shared/profile';
import { holidayOn } from '../../shared/specialdays';
import { useEffect, useMemo, useState } from 'react';
import type { AddOn, AddOnType, Candle, Tf } from '../../shared/types';
import { formatTime } from '../../shared/sessions';
import { SECTIONS, distance, sectionOf, exchangeList, exchangeListName, exchangesIn } from '../../shared/markets';
import { SHARE_LISTS } from '../../shared/sharelists';
import { positionSize } from '../../shared/sizing';
import type { PlanCheck, PlanDay } from '../../shared/plan';
import type { JournalStats } from '../../shared/myjournal';
import type { ScreenResult } from '../../shared/screener';
import type { Costs, CotContract, CotView, VolView } from '../../shared/positioning';
import { HOUR_WORDS, money, type Earning, type EarningsView } from '../../shared/earnings';
import { CITIES, cityClock, span, weekMinute, zoneClocks, type Face } from '../../shared/widgets';
import { fetchCandles, get } from './api';
import { lastAnswer } from './remember';
import { useMoney } from './money';
import { useStory } from './StoryLine';
import { PlanLines } from './Plan';
import { AnnsWidget, TrackerWidget } from './Mining';
import { marketMenu, setSymbol, useStore } from './store';

/** What every widget is handed: itself, how much room it has, the market it shows, and a way to save its own choices. */
export interface WidgetProps { a: AddOn; face: Face; symbol: string; save: (fn: (a: AddOn) => void) => void }
/** Widgets that show one market. They follow the chart unless pinned from their title bar. */
import { MacroWidget } from './Macro';
export const FOLLOWS_MARKET: AddOnType[] = ['checklist', 'aipic', 'levels', 'range', 'size', 'minichart', 'vol', 'hours', 'costs', 'cot'];

// Two widgets asking the same thing (key levels and the day's range, say) share one request, and an answer is reused for 20 seconds.
const asked = new Map<string, { at: number; p: Promise<unknown> }>();
function ask<T>(url: string): Promise<T> {
  const hit = asked.get(url);
  if (hit && Date.now() - hit.at < 20000) return hit.p as Promise<T>;
  const p = get<T>(url); asked.set(url, { at: Date.now(), p }); p.catch(() => asked.delete(url));
  if (asked.size > 200) for (const [k, v] of asked) if (Date.now() - v.at > 20000) asked.delete(k);
  return p;
}
/** Asks the server again every so often. Keeps the last answer on screen while the next one loads. */
export function usePoll<T>(url: string | null, seconds: number): { d: T | null; failed: boolean } {
  const replay = useStore((s) => s.workspace.replay?.active);
  const [d, setD] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setD(replay ? null : lastAnswer<T>(url)); setFailed(false); // what was on screen last time, until the new answer arrives
    if (!url || replay) return;
    let live = true;
    const load = () => ask<T>(url).then((x) => { if (live) { setD(x); setFailed(false); } if (live && ((x as any)?.unset || (x as any)?.status?.unset)) window.setTimeout(() => { if (live) load(); }, 3000); /* the ticks were only just made and are still being saved */ }).catch(() => { if (live) setFailed(true); });
    load(); const t = window.setInterval(load, seconds * 1000);
    return () => { live = false; window.clearInterval(t); };
  }, [url, seconds, replay]);
  return { d, failed };
}
export const Wait = ({ failed, what }: { failed: boolean; what: string }) => {
  const share = /\$[A-Z0-9][A-Z0-9.\-]*/i.test(what); // the free share prices are one figure a day: trying again will not help
  return <div className="wg-note">{!failed ? `Loading ${what}…` : share ? 'This needs live prices from your broker, and the free share prices are one figure a day. Open one of your broker’s markets to see it.' : `Could not load ${what}. It will try again.`}</div>;
};
export const useDigits = (symbol: string) => useStore((s) => s.symbols.find((x) => x.name === symbol)?.digits ?? 2);
export const px = (n: number | null | undefined, digits: number) => (typeof n === 'number' && Number.isFinite(n) ? n.toFixed(digits) : '–');
const Grade = ({ g }: { g: string }) => <span className={`wg-grade g-${g}`}>{g}</span>;
const Open = ({ symbol, dir }: { symbol: string; dir?: 'long' | 'short' }) => <button className="wg-link" title={dir ? `Open ${symbol} with the reasons drawn on the chart` : `Open ${symbol} on the chart`} onClick={() => (dir ? showGrade(symbol, dir, true) : setSymbol(symbol))} onContextMenu={(e) => marketMenu(e, symbol)}><MarketIcon name={symbol} />{symbol}</button>;

// ---- Matches your checklist ----
interface Best { symbol: string; direction: 'long' | 'short'; grade: string; met: number; of: number; missing: string[]; blockers: string[] }
/** One row a market: its better side. A market that scores the same both ways has no set-up, so it is left out. */
const oneSide = (l: Best[]) => l.filter((r) => l.every((x) => x.symbol !== r.symbol || x === r || x.met < r.met));
function BestWidget({ face }: WidgetProps) {
  const kind = useStore((s) => { const w = s.workspace; return deskMarket(w?.desk ? (w.desks || []).find((x) => x.id === w.desk) : null); });   // a workspace about one kind of market lists that kind only
  const chosen = useStore((s) => scanSet(s.settings.grade));
  const { d, failed } = usePoll<{ status: { markets: number; graded: number; unset?: boolean }; inSection?: { graded: number; trading: number } | null; best: Best[] }>(chosen ? `/api/gradescan${kind ? `?section=${encodeURIComponent(kind)}` : ''}` : null, 60);
  if (!chosen) return <EmptyChecklist small={face === 'small'} />;
  if (!d?.best) return <Wait failed={failed} what="the graded markets" />;
  const rows = oneSide(d.best).slice(0, face === 'small' ? 3 : face === 'large' ? 12 : 7);
  return (
    <div className="wg">
      {!rows.length && <div className="wg-note">{kind ? `No ${kind} market is graded and trading right now.` : 'No market has been graded yet. The scan fills this in as it goes.'}</div>}
      {rows.map((r) => (
        <div key={r.symbol + r.direction} className="wg-row" title={r.missing.length ? `Still missing: ${r.missing.join(', ')}` : 'Every condition is met'}>
          <Open symbol={r.symbol} dir={r.direction} /><span className={r.direction === 'long' ? 'up' : 'down'}>{r.direction === 'long' ? '▲ buy' : '▼ sell'}</span>
          <span className="spacer" /><span className="mono">{r.met} of {r.of}</span><Grade g={r.grade} />
          {r.blockers.length > 0 && <span className="wg-block" title={r.blockers.join(' ')}>blocked</span>}
        </div>
      ))}
      {face !== 'small' && <div className="wg-foot">{kind && d.inSection ? `${kind} only (this workspace's market): ${d.inSection.graded} graded.` : `${d.status.graded} of ${d.status.markets} markets graded.`} Marked against the conditions you ticked. Press a market to see why on the chart.</div>}
    </div>
  );
}

// ---- Checklist for one market ----
interface Side { grade: string; met: number; of: number; checks: { name: string; met: boolean; detail: string }[]; blockers: string[] }
function ChecklistWidget({ face, symbol }: WidgetProps) {
  const chosen = useStore((s) => scanSet(s.settings.grade));
  const { d, failed } = usePoll<{ long: Side; short: Side; error?: string }>(chosen && symbol ? `/api/grade?symbol=${encodeURIComponent(symbol)}` : null, 60);
  if (!chosen) return <EmptyChecklist small={face === 'small'} />;
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d?.long) return <Wait failed={failed} what={`the checklist for ${symbol}`} />;
  const sides: ['long' | 'short', Side][] = [['long', d.long], ['short', d.short]];
  sides.sort((a, b) => b[1].met - a[1].met);
  return (
    <div className="wg">
      {(face === 'large' ? sides : sides.slice(0, 1)).map(([dir, s]) => (
        <div key={dir} className="wg-side">
          <div className="wg-head"><b className={dir === 'long' ? 'up' : 'down'}>{dir === 'long' ? '▲ Buy' : '▼ Sell'}</b><span className="mono">{s.met} of {s.of}</span><Grade g={s.grade} /></div>
          {face !== 'small' && <div><ShowGradeButton symbol={symbol} dir={dir} /></div>}
          {s.blockers.map((b) => <div key={b} className="wg-block">{b}</div>)}
          {face !== 'small' && s.checks.map((c) => (
            <div key={c.name} className="wg-tick" title={c.detail}><span className={c.met ? 'yes' : 'no'}>{c.met ? '✓' : '✗'}</span><span>{c.name}{face === 'large' && <i>{c.detail}</i>}</span></div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ---- What the AI sees ----
const PIC_TFS: Tf[] = ['D', '4h', '1h', '15m', '5m'];
function AiPicWidget({ a, symbol, save }: WidgetProps) {
  const tf = (PIC_TFS as string[]).includes(a.opt?.tf || '') ? a.opt!.tf : '15m';
  const [bad, setBad] = useState(false);
  const [stamp, setStamp] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => { const t = window.setInterval(() => setStamp(Math.floor(Date.now() / 60000)), 60000); return () => window.clearInterval(t); }, []);
  useEffect(() => setBad(false), [symbol, tf]);
  return (
    <div className="wg">
      <div className="wg-tabs">{PIC_TFS.map((t) => <button key={t} className={t === tf ? 'on' : ''} onClick={() => save((x) => { x.opt = { ...x.opt, tf: t }; })}>{t}</button>)}</div>
      {bad ? <div className="wg-note">The picture is drawn by the server, so it shows on your own copy and not on this try-it page.</div>
        : <img className="wg-pic" alt={`${symbol} ${tf} as the AI sees it: candles, trend lines, zones and levels`} src={`/api/chartpic?symbol=${encodeURIComponent(symbol)}&tf=${tf}&t=${stamp}`} onError={() => setBad(true)} />}
    </div>
  );
}

// ---- Recent AI looks ----
interface Look { id: string; time: number; what: string; reported: string[]; said: string }
function LooksWidget({ face }: WidgetProps) {
  const tz = useStore((s) => s.settings.timezone);
  const { d, failed } = usePoll<{ looks?: Look[] }>('/api/setups', 60);
  if (!d) return <Wait failed={failed} what="the AI's looks" />;
  const looks = (d.looks || []).slice(0, face === 'small' ? 1 : face === 'large' ? 8 : 4);
  if (!looks.length) return <div className="wg-note">The AI has not looked at a chart by itself yet. Switch the Watcher on and its looks are listed here.</div>;
  return (
    <div className="wg">
      {looks.map((l) => (
        <div key={l.id} className="wg-look">
          <div className="wg-head"><span className="mono">{formatTime(l.time, tz)}</span><b className={l.reported.length ? 'up' : ''}>{l.reported.length ? `Reported ${l.reported.join(', ')}` : 'Nothing reported'}</b></div>
          <div>{l.what}</div>
          {face !== 'small' && <div className="wg-said"><LookText text={l.said} /></div>}
        </div>
      ))}
    </div>
  );
}

// ---- Sessions clock ----
function SessionsWidget({ face }: WidgetProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 20000); return () => window.clearInterval(t); }, []);
  const ny = weekMinute(now, 'America/New_York');
  const cities = CITIES.map(([name, tz, from, to], i) => { const t = weekMinute(now, tz), h = holidayOn(['AU', 'JP', 'UK', 'US'][i], now.getTime() / 1000), c = cityClock(name, t, from, to, name === 'Sydney' ? 17 * 60 + ((t - ny + 7 * 1440) % (7 * 1440)) : 0); return { ...c, ...(h && (c.open || c.mins < 1440 - (t % 1440)) ? { holiday: h } : {}) }; });
  const zones = zoneClocks(ny).map((z, i) => ({ ...z, holiday: cities[[1, 2, 3][i]].holiday }));
  const next = [...zones].sort((x, y) => (x.on === y.on ? x.mins - y.mins : x.on ? -1 : 1))[0];
  return (
    <div className="wg">
      <div className="wg-head"><b className={next.on && !next.holiday ? 'up' : ''}>{next.on ? `${next.name} is on` : `Next: ${next.name}`}</b><span className="mono">{next.on ? `${span(next.mins)} left` : `in ${span(next.mins)}`}</span></div>
      {next.on && next.holiday && <div className="wg-note">It is a holiday there ({next.holiday}), so expect thin trading.</div>}
      {face !== 'small' && cities.map((c) => (
        <div key={c.name} className="wg-row"><span className={`wg-dot ${c.open && !c.holiday ? 'on' : ''}`} /><b>{c.name}</b><span className="spacer" /><span className="mono">{c.holiday ? 'holiday today' : c.open ? `open, ${span(c.mins)} left` : `opens in ${span(c.mins)}`}</span></div>
      ))}
      {face !== 'small' && zones.map((z) => (
        <div key={z.name} className="wg-row"><span className={`wg-dot ${z.on && !z.holiday ? 'on' : ''}`} /><span>{z.name}</span><span className="spacer" /><span className="mono">{z.on ? `on, ${span(z.mins)} left` : `in ${span(z.mins)}`}</span></div>
      ))}
    </div>
  );
}

// ---- Key levels and the day's range ----
interface Levels { symbol: string; price: number; atrDaily: number; rangeToday: number; usedPct: number; levels: { name: string; price: number; away?: number; awayAtr?: number }[]; error?: string }
export const useLevels = (symbol: string) => usePoll<Levels>(symbol ? `/api/levels?symbol=${encodeURIComponent(symbol)}` : null, 60);
function LevelsWidget({ face, symbol }: WidgetProps) {
  const digits = useDigits(symbol), live = useStore((s) => s.prices[symbol]);
  const { d, failed } = useLevels(symbol), fx = sectionOf(symbol) === 'Forex';
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d?.levels) return <Wait failed={failed} what={`the key levels for ${symbol}`} />;
  const price = live ?? d.price, all = [...d.levels].sort((x, y) => y.price - x.price);
  const above = all.filter((l) => l.price > price), below = all.filter((l) => l.price <= price);
  const show = face === 'small' ? [...above.slice(-1), ...below.slice(0, 1)] : all;
  const row = (l: Levels['levels'][number]) => (
    <div key={l.name + l.price} className="wg-row"><span>{l.name}</span><span className="spacer" /><span className="mono">{px(l.price, digits)}</span><span className={`mono wg-away ${l.price > price ? 'up' : 'down'}`}>{l.price > price ? '+' : '−'}{fx ? distance(symbol, Math.abs(l.price - price), digits ?? 5) : px(Math.abs(l.price - price), digits)}</span></div>
  );
  return (
    <div className="wg">
      {show.filter((l) => l.price > price).map(row)}
      <div className="wg-row wg-now"><b>Price now</b><span className="spacer" /><b className="mono">{px(price, digits)}</b></div>
      {show.filter((l) => l.price <= price).map(row)}
    </div>
  );
}
function RangeWidget({ face, symbol }: WidgetProps) {
  const digits = useDigits(symbol);
  const { d, failed } = useLevels(symbol);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d || typeof d.usedPct !== 'number') return <Wait failed={failed} what={`the day's range for ${symbol}`} />;
  const used = Math.round(d.usedPct);
  return (
    <div className="wg">
      <div className="wg-head"><b className="wg-big mono">{used}%</b><span>of an average day used</span></div>
      <div className="wg-bar" role="img" aria-label={`${used} per cent of an average day's range used`}><i style={{ width: `${Math.min(100, used)}%` }} className={used >= 100 ? 'full' : ''} /></div>
      {face === 'small' && <div className="wg-foot">{px(d.rangeToday, digits)} of {px(d.atrDaily, digits)}</div>}
      {face !== 'small' && <div className="wg-foot">{symbol} has moved {px(d.rangeToday, digits)} today. An average day is {px(d.atrDaily, digits)}.{used >= 100 ? ' It has already moved as far as an average day. That does not stop it going further: Analytics shows how often it has.' : ''}</div>}
    </div>
  );
}

// ---- Trading plan today ----
function PlanWidget({ face }: WidgetProps) {
  const { d, failed } = usePoll<{ day: PlanDay; check: PlanCheck }>('/api/plan/today', 60);
  if (!d?.check) return <Wait failed={failed} what="your trading plan" />;
  if (!d.check.on) return <div className="wg-note">Your trading plan is switched off. Switch it on under Tools, Trading plan, and this shows what you have left today.</div>;
  const ok = !d.check.breaches.length;
  return (
    <div className="wg">
      <div className="wg-head"><b className={ok ? 'up' : 'down'}>{ok ? 'Clear to trade' : `Stop: ${d.check.breaches.length} rule${d.check.breaches.length === 1 ? '' : 's'} broken`}</b></div>
      <div className="wg-row"><span>Trades today</span><span className="spacer" /><b className="mono">{d.day.tradesToday}</b></div>
      <div className="wg-row"><span>Lost today</span><span className="spacer" /><b className="mono">{d.day.lossPct.toFixed(2)}%</b></div>
      <div className="wg-row"><span>Losses in a row</span><span className="spacer" /><b className="mono">{d.day.lossesInRow}</b></div>
      {face !== 'small' && <PlanLines check={d.check} />}
    </div>
  );
}

// ---- Position size ----
function SizeWidget({ a, face, symbol, save }: WidgetProps) {
  const live = useStore((s) => s.prices[symbol]), balance = useStore((s) => s.botTrades?.balance), risk0 = useStore((s) => s.riskPct);
  const digits = useDigits(symbol);
  const m = useMoney(symbol), vpp0 = m.rate ?? 1, step0 = m.step ?? 0.1;
  const o = a.opt || {}, set1 = (k: string, v: string) => save((x) => { x.opt = { ...x.opt, [k]: v }; });
  const num = (s: string | undefined) => (s === undefined || s.trim() === '' ? NaN : Number(s));
  const account = Number.isFinite(num(o.account)) ? num(o.account) : balance ?? NaN, risk = Number.isFinite(num(o.risk)) ? num(o.risk) : risk0 || 1, entry = Number.isFinite(num(o.entry)) ? num(o.entry) : live ?? NaN;
  const res = useMemo(() => {
    if (!o.stop) return { why: 'Type the stop price to see the size.' };
    try { return { out: positionSize({ account, riskPct: risk, entry, stop: num(o.stop), valuePerPoint: Number.isFinite(num(o.vpp)) ? num(o.vpp) : vpp0, step: Number.isFinite(num(o.step)) ? num(o.step) : step0 }) }; } catch (e) { return { why: (e as Error).message }; }
  }, [account, risk, entry, o.stop, o.vpp, o.step, vpp0, step0]);
  const field = (k: string, label: string, placeholder: string, title?: string) => <label title={title}>{label}<input inputMode="decimal" value={o[k] ?? ''} placeholder={placeholder} onChange={(e) => set1(k, e.target.value)} /></label>;
  return (
    <div className="wg">
      <div className="wg-form">
        {field('stop', 'Stop', 'price')}
        {field('entry', 'Entry', Number.isFinite(entry) ? px(entry, digits) : 'price', 'Left empty, the live price is used')}
        {face !== 'small' && field('risk', 'Risk %', String(risk), 'Left empty, your usual risk setting is used')}
        {face !== 'small' && field('account', 'Account', Number.isFinite(account) ? String(Math.round(account)) : 'size', 'Left empty, your balance is used')}
        {face !== 'small' && field('vpp', 'Value of 1.0 move', String(Number(vpp0.toPrecision(5))), `Money made or lost per unit when price moves by 1.0${m.to ? `, in ${m.to}. Left empty, it is worked out from the live exchange rate` : '. Your broker lists it for each market'}.`)}
        {face !== 'small' && field('step', 'Smallest size', String(step0))}
      </div>
      {res.out ? <div className="wg-head"><b className="wg-big mono">{res.out.units}</b><span>{res.out.side === 'buy' ? 'to buy' : 'to sell'}, risking {res.out.actualRisk.toFixed(2)} ({res.out.actualRiskPct.toFixed(2)}%)</span></div> : <div className="wg-note">{res.why}</div>}
    </div>
  );
}

// ---- Mini chart ----
const MINI_TFS: Tf[] = ['15m', '1h', '4h', 'D'];
function MiniChartWidget({ a, face, symbol, save }: WidgetProps) {
  const tf = ((MINI_TFS as string[]).includes(a.opt?.tf || '') ? a.opt!.tf : '1h') as Tf;
  const colors = useStore((s) => s.settings.colors), live = useStore((s) => s.prices[symbol]), digits = useDigits(symbol);
  const replay = useStore((s) => s.workspace.replay?.active), day = useStore((s) => s.prevClose[symbol]);
  const [c, setC] = useState<Candle[] | null>(null), story = useStory(symbol, tf, c);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setC(null); setFailed(false);
    if (!symbol || replay) return;
    let on = true;
    const load = () => fetchCandles(symbol, tf, { count: 200 }).then((x) => { if (on) { setC(x); setFailed(false); } }).catch(() => { if (on) setFailed(true); });
    load(); const t = window.setInterval(load, 60000);
    return () => { on = false; window.clearInterval(t); };
  }, [symbol, tf, replay]);
  if (!c?.length) return <Wait failed={failed} what={`${symbol} ${tf}`} />;
  const bars = c.slice(-80), last = bars[bars.length - 1], close = live ?? last.close;
  const hi = Math.max(...bars.map((b) => b.high), close), lo = Math.min(...bars.map((b) => b.low), close), pad = (hi - lo) * 0.05 || 1;
  const W = 400, H = 200, step = W / bars.length, y = (p: number) => H - ((p - (lo - pad)) / (hi - lo + 2 * pad)) * H;
  const first = day || bars[0].open, pct = first ? ((close - first) / first) * 100 : 0;
  return (
    <div className="wg wg-mini">
      <div className="wg-head">
        <b className="mono">{px(close, digits)}</b><span className={`mono ${pct >= 0 ? 'up' : 'down'}`} title={day ? 'Change since the last daily close' : `Change over the ${bars.length} candles shown`}>{pct >= 0 ? '+' : ''}{pct.toFixed(2)}%</span><span className="spacer" />
        {face !== 'small' && <span className="wg-tabs">{MINI_TFS.map((t) => <button key={t} className={t === tf ? 'on' : ''} onClick={() => save((x) => { x.opt = { ...x.opt, tf: t }; })}>{t}</button>)}</span>}
      </div>
      {story && (face !== 'small' || a.h > 3) && <div className="wg-clip two" title={story.text}><b className={story.way === 'flat' ? '' : story.way}>{story.head}.</b> {story.parts.join('. ')}.</div>}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${symbol} ${tf}: last ${bars.length} candles, now ${px(close, digits)}`} onClick={() => setSymbol(symbol)}>
        {bars.map((b, i) => { const up = b.close >= b.open, col = up ? colors.up : colors.down, x = i * step + step / 2, top = y(Math.max(b.open, b.close)), h = Math.max(1, Math.abs(y(b.open) - y(b.close)));
          return <g key={b.time}><line x1={x} x2={x} y1={y(b.high)} y2={y(b.low)} stroke={col} strokeWidth={1} vectorEffect="non-scaling-stroke" /><rect x={x - step * 0.35} width={step * 0.7} y={top} height={h} fill={col} /></g>; })}
        <line x1={0} x2={W} y1={y(close)} y2={y(close)} stroke="#ffffff" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

// ---- Biggest movers ----
function MoversWidget({ a, face, save }: WidgetProps) {
  const universe = a.opt?.list || 'favourites';
  const symbols = useStore((s) => s.symbols);
  const exchanges = useMemo(() => exchangesIn(symbols.map((s) => s.name)), [symbols]);
  const [older, setOlder] = useState(false); // the last answer kept from before, while a new one is worked out
  const { d, failed } = usePoll<ScreenResult & { error?: string; older?: boolean }>(`/api/screener?universe=${encodeURIComponent(universe)}&tf=D&limit=60&soon=1`, older ? 20 : 300);
  useEffect(() => { setOlder(!!d?.older); }, [d]);
  const kind = (SECTIONS as readonly string[]).includes(universe), now = usePoll<MarketsView>(kind ? '/api/analytics/markets' : null, 60).d, today = kind ? (now?.rows ?? []).filter((r) => r.section === universe && !r.jump && !r.stale && r.usedPct !== undefined) : [], live = today.length >= 5; // today against yesterday's close
  const pick = <label className="wg-pick">From <select value={universe} onChange={(e) => save((x) => { x.opt = { ...x.opt, list: e.target.value }; })}><option value="favourites">My favourites</option>{SECTIONS.map((s) => <option key={s} value={s}>{s}</option>)}{exchanges.map((e) => <option key={e} value={exchangeList(e)}>{exchangeListName(exchangeList(e))}</option>)}{SHARE_LISTS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>;
  if (!live && d?.error) return <div className="wg">{pick}<div className="wg-note">{d.error}</div></div>;
  if (!live && !d?.rows) return <div className="wg">{pick}<Wait failed={failed} what="the movers" /></div>;
  const from: { symbol: string; changePct: number }[] = live ? onceEach(today).map((r) => ({ symbol: r.symbol, changePct: r.dayPct })) : d!.rows, scanned = live ? from.length : d!.scanned;
  const n = face === 'small' ? 2 : face === 'large' ? 8 : 4, sorted = [...from].sort((x, y) => y.changePct - x.changePct);
  const up = sorted.filter((r) => r.changePct > 0).slice(0, n), down = sorted.filter((r) => r.changePct < 0).slice(-n).reverse();
  const row = (r: { symbol: string; changePct: number }) => <div key={r.symbol} className="wg-row"><Open symbol={r.symbol} /><span className="spacer" /><b className={`mono ${r.changePct >= 0 ? 'up' : 'down'}`}>{r.changePct >= 0 ? '+' : ''}{r.changePct.toFixed(2)}%</b></div>;
  return (
    <div className="wg">
      {face !== 'small' && pick}
      {!up.length && !down.length && <div className="wg-note">{scanned ? 'Nothing has moved in this list.' : 'There are no markets in this list. Pick another one above.'}</div>}
      {up.map(row)}{up.length > 0 && down.length > 0 && <hr className="wg-hr" />}{down.map(row)}
      {face !== 'small' && <div className="wg-foot">{live ? `Today so far against yesterday’s close, over ${scanned} markets.` : `Last finished daily candle against the one before, over ${scanned} markets.${d?.older ? ' From the last check. A new one is being worked out.' : ''}`}</div>}
    </div>
  );
}

// ---- My journal stats ----
function JournalWidget({ face }: WidgetProps) {
  const risk = useStore((s) => s.riskPct) || 1;
  const { d, failed } = usePoll<{ stats: JournalStats }>('/api/myjournal', 120);
  if (!d?.stats) return <Wait failed={failed} what="your journal" />;
  const s = d.stats, o = s.overall;
  if (!o.trades) return <div className="wg-note">No finished trades in your journal yet. Add them under Tools, My journal, and the numbers show here.</div>;
  const r = (n: number | null) => (n === null ? '–' : `${n >= 0 ? '+' : ''}${(n * risk).toFixed(2)}%`); // of the balance, at the risk you normally take
  const list = (title: string, rows: JournalStats['bySetup']) => rows.length > 0 && (<><span className="lab">{title}</span>{rows.slice(0, face === 'large' ? 6 : 3).map((b) => (
    <div key={b.name} className="wg-row"><span>{b.name}</span><span className="spacer" /><span className="mono">{b.trades} trades</span><span className="mono">{b.winPct === null ? '–' : b.trades < 30 ? `won ${b.wins}` : `${Math.round(b.winPct)}%`}</span><b className={`mono ${(b.totalR ?? 0) >= 0 ? 'up' : 'down'}`}>{r(b.totalR)}</b></div>))}</>);
  return (
    <div className="wg">
      <div className="wg-head"><b className="wg-big mono">{o.winPct === null ? '–' : o.trades < 30 ? o.wins : `${Math.round(o.winPct)}%`}</b><span>won of {o.trades} trades</span><span className="spacer" /><b className={`mono ${(o.totalR ?? 0) >= 0 ? 'up' : 'down'}`}>{r(o.totalR)}</b></div>
      {face !== 'small' && <div className="wg-row"><span>Average trade</span><span className="spacer" /><b className="mono">{r(o.avgR)}</b></div>}
      {face !== 'small' && list('By set-up', s.bySetup)}
      {face === 'large' && list('By market', s.bySymbol)}
      {face !== 'small' && <div className="wg-foot">Per cent of your balance if each trade risked {risk}%, the risk set in your size helper.</div>}
    </div>
  );
}

// ---- Notes ----
function NotesWidget({ a, save }: WidgetProps) {
  return <textarea className="wg-notes" aria-label="Note" placeholder="Type a note. It is saved as you type." maxLength={4000} value={a.text || ''} onChange={(e) => save((x) => { x.text = e.target.value.slice(0, 4000); })} />;
}

// ---- Correlation grid ----
interface ScanCorr { corr: { symbols: string[]; matrix: (number | null)[][] }; error?: string }
function CorrWidget({ face }: WidgetProps) {
  const { d, failed } = usePoll<ScanCorr>('/api/scan', 300);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d?.corr) return <Wait failed={failed} what="how your favourites move together" />;
  const { symbols, matrix } = d.corr;
  if (symbols.length < 2) return <div className="wg-note">Star at least two markets and this shows how closely they move together.</div>;
  const pairs: { a: string; b: string; v: number }[] = [];
  symbols.forEach((a, i) => symbols.forEach((b, j) => { const v = matrix[i]?.[j]; if (j > i && typeof v === 'number') pairs.push({ a, b, v }); }));
  pairs.sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
  const words = (v: number) => (v >= 0.7 ? 'move together' : v <= -0.7 ? 'move opposite ways' : Math.abs(v) < 0.3 ? 'are close to unrelated' : v > 0 ? 'loosely move together' : 'loosely move opposite ways');
  if (face === 'small') { const t = pairs[0]; return <div className="wg">{t ? <><div className="wg-head"><b className="wg-big mono">{t.v.toFixed(2)}</b><span>{t.a} and {t.b}</span></div><div className="wg-foot">The most linked pair of your favourites: they {words(t.v)}.</div></> : <div className="wg-note">Not enough history yet.</div>}</div>; }
  const cell = (v: number | null | undefined) => (typeof v !== 'number' ? {} : { background: v >= 0 ? `color-mix(in srgb, var(--up) ${Math.round(Math.abs(v) * 55)}%, transparent)` : `color-mix(in srgb, var(--down) ${Math.round(Math.abs(v) * 55)}%, transparent)` });
  return (
    <div className="wg">
      <div className="wg-scroll"><table className="wg-corr"><thead><tr><th />{symbols.map((x) => <th key={x}>{x}</th>)}</tr></thead>
        <tbody>{symbols.map((a, i) => <tr key={a}><th>{a}</th>{symbols.map((b, j) => { const v = matrix[i]?.[j]; return <td key={b} style={i === j ? {} : cell(v)} title={i === j ? a : typeof v === 'number' ? `${a} and ${b} ${words(v)}` : 'Not enough history'}>{i === j ? '·' : typeof v === 'number' ? v.toFixed(2) : '–'}</td>; })}</tr>)}</tbody></table></div>
      <div className="wg-foot">Daily moves. +1 means they always move together, −1 always opposite, 0 unrelated. Two trades in markets near +1 are really one bigger trade.</div>
    </div>
  );
}

// ---- Volatility gauge ----
const VOL_WORD = { quiet: 'Quiet', normal: 'Normal', busy: 'Busy', wild: 'Wild' } as const;
function Gauge({ rank, label }: { rank: number; label: string }) { return <div className="wg-bar" role="img" aria-label={label}><i style={{ width: `${Math.max(2, Math.min(100, rank))}%` }} className={rank >= 90 ? 'full' : ''} /></div>; }
function VolWidget({ face, symbol }: WidgetProps) {
  const yahoo = useStore((x) => x.settings.companyYahoo === true);
  const { d, failed } = usePoll<{ own: VolView | null; fear: { level: number; view: VolView | null } | null; error?: string }>(symbol ? `/api/volatility?symbol=${encodeURIComponent(symbol)}` : null, 300);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d) return <Wait failed={failed} what={`how jumpy ${symbol} is`} />;
  return (
    <div className="wg">
      {d.own ? <>
        <div className="wg-head"><b className="wg-big">{VOL_WORD[d.own.label]}</b><span className="mono">{d.own.atrPct}% a day</span></div>
        <Gauge rank={d.own.rank} label={`${symbol} is jumpier than on ${d.own.rank} per cent of the last ${d.own.days} days`} />
        {face !== 'small' && <div className="wg-foot">{symbol}'s usual daily range is {d.own.atrPct}% of its price. That is bigger than on {d.own.rank}% of its last {d.own.days} days.</div>}
      </> : <div className="wg-note">Not enough daily history for {symbol} yet.</div>}
      {face !== 'small' && /^(Indices|Shares and other)$/.test(sectionOf(symbol)) && (d.fear ? <>
        <div className="wg-head wg-sep"><b className="mono">VIX {d.fear.level.toFixed(1)}</b><span>{d.fear.view ? `${VOL_WORD[d.fear.view.label].toLowerCase()} for the last year` : ''}</span></div>
        {d.fear.view && <Gauge rank={d.fear.view.rank} label={`The VIX is higher than on ${d.fear.view.rank} per cent of the last year`} />}
        {face === 'large' && <div className="wg-foot">The VIX is the US share market's expected swings. Above 20 traders are nervous, above 30 they are frightened.</div>}
      </> : <div className="wg-foot">The VIX (US share market fear index) {yahoo ? 'could not be loaded just now' : 'comes from Yahoo Finance, which is switched off. Switch it on from the Company or Screener page'}.</div>)}
    </div>
  );
}

// ---- Spread and overnight costs ----
const UNIT = { pips: 'pips', percent: '% a year', points: 'points' } as const;
/** Overnight charges are read from the broker but not shown until someone has matched them against the broker's own symbol screen (units differ between brokers). */
export const SWAP_VERIFIED = false;
function CostsWidget({ face, symbol }: WidgetProps) {
  const digits = useDigits(symbol);
  const { d, failed } = usePoll<Costs & { error?: string }>(symbol ? `/api/costs?symbol=${encodeURIComponent(symbol)}` : null, 30);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d || typeof d.spread !== 'number') return <Wait failed={failed} what={`the costs for ${symbol}`} />;
  const sw = d.swap, signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;
  return (
    <div className="wg">
      <div className="wg-head"><b className="wg-big mono">{distance(symbol, d.spread, digits ?? 2).split(' ')[0]}</b><span>{distance(symbol, d.spread, digits ?? 2).split(' ')[1]} spread</span></div>
      {face !== 'small' && <div className="wg-row"><span>Sell at</span><b className="mono">{px(d.bid, digits)}</b><span className="spacer" /><span>Buy at</span><b className="mono">{px(d.ask, digits)}</b></div>}
      {SWAP_VERIFIED && sw ? <>
        <div className="wg-row"><span>Hold a buy overnight</span><span className="spacer" /><b className={`mono ${sw.long >= 0 ? 'up' : 'down'}`}>{signed(sw.long)} {UNIT[sw.unit]}</b></div>
        <div className="wg-row"><span>Hold a sell overnight</span><span className="spacer" /><b className={`mono ${sw.short >= 0 ? 'up' : 'down'}`}>{signed(sw.short)} {UNIT[sw.unit]}</b></div>
        {face !== 'small' && <div className="wg-foot">A minus is charged to you, a plus is paid to you. These are the broker's own figures.{sw.tripleDay ? ` Charged three times over on ${sw.tripleDay}s, to cover the weekend.` : ''}</div>}
      </> : SWAP_VERIFIED && face !== 'small' && <div className="wg-foot">{d.note || 'No overnight charge is published for this market.'}</div>}
    </div>
  );
}

// ---- Positioning ----
const big = (n: number) => { const a = Math.abs(n); return `${n < 0 ? '−' : ''}${a >= 1e6 ? `${(a / 1e6).toFixed(2)}m` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}k` : String(a)}`; };
function CotWidget({ face, symbol }: WidgetProps) {
  const { d, failed } = usePoll<{ rows: (CotContract & { view: CotView | null; problem?: string })[]; source: string; note?: string; error?: string }>(symbol ? `/api/positioning?symbol=${encodeURIComponent(symbol)}` : null, 3600);
  if (d?.error) return <div className="wg-note">{d.error}</div>;
  if (!d?.rows) return <Wait failed={failed} what={`the positioning report for ${symbol}`} />;
  if (!d.rows.length) return <div className="wg-note">{d.note}</div>;
  return (
    <div className="wg">
      {d.rows.slice(0, face === 'small' ? 1 : 2).map((r) => { const v = r.view; return (
        <div key={r.code} className="wg-side">
          <div className="wg-head"><b>{r.name}</b>{v && <span className={`mono ${v.specNet >= 0 ? 'up' : 'down'}`}>{v.specNet >= 0 ? 'net long' : 'net short'} {big(Math.abs(v.specNet))}</span>}</div>
          {!v && <div className="wg-note">{r.problem || 'No report found.'}</div>}
          {v && v.rank !== null && <Gauge rank={v.rank} label={`Speculators are more long than in ${v.rank} per cent of the last ${v.weeks} weeks`} />}
          {v && face !== 'small' && <>
            <div className="wg-foot">{v.read}</div>
            <div className="wg-row"><span>Big speculators</span><span className="spacer" /><span className="mono">{big(v.specLong)} long, {big(v.specShort)} short</span></div>
            {v.specNetChange !== null && <div className="wg-row"><span>Change in a week</span><span className="spacer" /><b className={`mono ${v.specNetChange >= 0 ? 'up' : 'down'}`}>{v.specNetChange >= 0 ? '+' : ''}{big(v.specNetChange)}</b></div>}
            <div className="wg-row"><span>Open interest</span><span className="spacer" /><span className="mono">{big(v.openInterest)} ({v.oiChange >= 0 ? '+' : ''}{big(v.oiChange)})</span></div>
            {face === 'large' && <div className="wg-row"><span>Hedgers (commercials)</span><span className="spacer" /><span className="mono">net {big(v.commNet)}</span></div>}
            {r.note && <div className="wg-foot">{r.note}</div>}
            <div className="wg-foot">Futures market, as at {v.date.split('-').reverse().join('/')}. Published weekly by the US Commodity Futures Trading Commission.</div>
          </>}
        </div>); })}
    </div>
  );
}

// ---- Earnings calendar ----
const dayWord = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
function EarnRow({ r, full }: { r: Earning; full: boolean }) {
  const bits = [r.epsEstimate === null ? '' : `EPS est. ${r.epsEstimate.toFixed(2)}`, r.revenueEstimate === null ? '' : `rev. ${money(r.revenueEstimate)}`].filter(Boolean).join(' · ');
  const when = r.hour ? HOUR_WORDS[r.hour] : r.estimated ? 'date not confirmed' : r.estimated === false ? 'confirmed' : '';
  return <div className="wg-row" title={`${r.name || r.symbol} reports ${dayWord(r.date)}${when ? `, ${when}` : ''}`}><b className="mono">{r.symbol.replace(/\.AX$/, '')}</b>{full && r.name && <span className="wg-wide">{r.name}</span>}<span>{dayWord(r.date)}</span><span className="spacer" />{full && bits && <span className="mono wg-wide">{bits}</span>}<span>{when}</span></div>;
}
/** Off until the dates come from a source that has been checked. Flip this only after you have verified your source against company announcements. */
export const EARNINGS_VERIFIED = false;
function EarningsWidget(p: WidgetProps) {
  if (!EARNINGS_VERIFIED) return <div className="wg-note">The earnings calendar is switched off. Its free date source was checked against the companies' own calendars and one in five was a day out, so no dates are shown.</div>;
  return <EarningsList {...p} />;
}
function EarningsList({ a, face, save }: WidgetProps) {
  const list = a.opt?.list === 'shares-us' ? 'shares-us' : 'shares-asx';
  const [fast, setFast] = useState(true);   // while companies are still being looked up, ask again sooner
  const { d, failed } = usePoll<EarningsView>(`/api/earnings?list=${list}`, fast ? 21 : 900);
  useEffect(() => { if (d) setFast(!!d.loading); }, [d]);
  if (!d) return <Wait failed={failed} what="the reporting dates" />;
  if (d.yahooOff) return <div className="wg wg-scroll"><div className="wg-note">Reporting dates come from Yahoo Finance, which is switched off.</div>{face !== 'small' && <YahooSwitch />}</div>;
  if (!d.ready) return <div className="wg-note">{d.note}</div>;
  const big = d.asx ?? [], filling = d.loading ? ` Still looking up ${d.loading.of - d.loading.done} of ${d.loading.of} companies…` : '';
  const rest = d.coming.filter((r) => !d.yours.some((y) => y.symbol === r.symbol && y.date === r.date));
  if (face === 'small') { const n = d.yours[0] || big[0] || d.coming[0]; return <div className="wg">{n ? <><div className="wg-head"><b className="wg-big mono">{n.symbol.replace(/\.AX$/, '')}</b><span>reports {dayWord(n.date)}</span></div><div className="wg-foot">{d.yours.length ? `${d.yours.length} of yours` : 'None of yours'} and {big.length} of the 50 largest {list === 'shares-us' ? 'US' : 'ASX'} companies report in the next three months.{filling}</div></> : <div className="wg-note">{filling || 'Nothing reports in the next three months.'}</div>}</div>; }
  const full = face === 'large';
  return (
    <div className="wg">
      <div className="wg-scroll">
        <div className="wg-head"><b>Yours</b><span>shares you hold or have starred</span></div>
        {d.yours.length ? d.yours.map((r) => <EarnRow key={r.symbol + r.date} r={r} full={full} />) : <div className="wg-foot">None of yours report in the next three months.</div>}
        <div className="wg-head wg-sep"><b>50 largest</b><label className="wg-pick"><select aria-label="Which list of companies" value={list} onChange={(e) => save((x) => { x.opt = { ...x.opt, list: e.target.value }; })}><option value="shares-asx">ASX</option><option value="shares-us">US</option></select></label><span>next three months</span></div>
        {big.map((r) => <EarnRow key={r.symbol + r.date} r={r} full={full} />)}
        {!big.length && <div className="wg-foot">{filling || 'None of them report in the next three months.'}</div>}
        {d.usNote === 'needs-key' ? (full && <div className="wg-foot wg-sep">Optional: for every US company reporting in the next two weeks, add a free finnhub.io key in Settings, Connections, Earnings calendar.</div>)
          : d.usNote ? <div className="wg-foot wg-sep">{d.usNote}</div>
          : <><div className="wg-head wg-sep"><b>All US companies</b><span>{d.total} in the next two weeks, biggest first each day</span></div>{rest.map((r) => <EarnRow key={r.symbol + r.date} r={r} full={full} />)}</>}
      </div>
      <div className="wg-foot">Dates from Yahoo Finance. "Not confirmed" is the provider's estimate. Check the company's own announcement before relying on one.{big.length ? filling : ''}</div>
    </div>
  );
}

/** The new widgets by type. `Desk.tsx` draws the frame around whichever one this returns. */
export function widgetBody(p: WidgetProps): React.ReactNode | undefined {
  switch (p.a.type) {
    case 'banks': case 'yields': case 'results': case 'days': case 'handover': case 'beforeopen': return <MacroWidget {...p} />;
    case 'asxall': return <AsxListWidget start={p.a.opt?.band} onBand={(v) => p.save((x) => { x.opt = { ...x.opt, band: v }; })} />;
    case 'asxetfs': return <EtfListWidget />;
    case 'asxday': return <AsxDayWidget />;
    case 'divs': return <DividendsWidget />;
    case 'anns': return <AnnsWidget {...p} />;
    case 'tracker': return <TrackerWidget {...p} />;
    case 'paper': return <PaperWidget {...p} />;
    case 'best': return <BestWidget {...p} />;
    case 'checklist': return <ChecklistWidget {...p} />;
    case 'aipic': return <AiPicWidget {...p} />;
    case 'looks': return <LooksWidget {...p} />;
    case 'sessions': return <SessionsWidget {...p} />;
    case 'levels': return <LevelsWidget {...p} />;
    case 'range': return <RangeWidget {...p} />;
    case 'plan': return <PlanWidget {...p} />;
    case 'size': return <SizeWidget {...p} />;
    case 'minichart': return <MiniChartWidget {...p} />;
    case 'movers': return <MoversWidget {...p} />;
    case 'journal': return <JournalWidget {...p} />;
    case 'notes': return <NotesWidget {...p} />;
    case 'corr': return <CorrWidget {...p} />;
    case 'hours': return <HoursWidget symbol={p.symbol} face={p.face} />;
    case 'vol': return <VolWidget {...p} />;
    case 'costs': return <CostsWidget {...p} />;
    case 'cot': return <CotWidget {...p} />;
    case 'earnings': return <EarningsWidget {...p} />;
    default: return undefined;
  }
}
