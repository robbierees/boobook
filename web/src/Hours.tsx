// "When price moves": bars for each hour of the day beside a usual hour, for one market or a group. The sums are in shared/hours.ts.
import { useEffect, useState } from 'react';
import { BUSY, groupHours, hourName, onMyClock, pulse, waitName, type HourBar, type HourGroups, type Pulse } from '../../shared/hours';
import type { Profile } from '../../shared/profile';
import { tzOffsetSeconds } from '../../shared/sessions';
import { isShareSymbol } from '../../shared/sharelists';
import type { Face } from '../../shared/widgets';
import { Plot, Section, Waiting, useLive } from './analyticsKit';
import { useStore } from './store';

/** The hour on the reader's clock, moving on by itself. */
export function useHourNow(tz: string): number {
  const at = () => { const s = Math.floor(Date.now() / 1000); return ((((s + tzOffsetSeconds(tz, s)) % 86400) + 86400) % 86400) / 3600; }, [h, setH] = useState(at);
  useEffect(() => { setH(at()); const t = window.setInterval(() => setH(at()), 30000); return () => window.clearInterval(t); }, [tz]);
  return h;
}
const mine = (bars: HourBar[], theirTz: string, tz: string) => { const s = Math.floor(Date.now() / 1000); return onMyClock(bars, tzOffsetSeconds(theirTz, s), tzOffsetSeconds(tz, s)); };
const times = (x: number) => `${x.toFixed(1)}x`;

export function HourBars({ bars, now, height, label }: { bars: HourBar[]; now: number; height: number; label: string }) {
  const [at, setAt] = useState<number | null>(null), top = Math.max(1.3, ...bars.map((b) => b.x)), least = Math.min(...bars.map((b) => b.x)), best = Math.max(...bars.map((b) => b.x)), H = height - 26, y = (v: number) => H - (v / top) * (H - 20), on = at === null ? undefined : bars.find((b) => Math.floor(b.hour) === at);
  return <div className="hr">
    <div className="an-key"><span><i className="hr-busy" />Busy</span><span><i className="hr-rest" />Quieter</span><span><i className="hr-now" />Now</span><span><i className="k-dash" />Usual hour</span><span className="an-read mono">{on ? `${hourName(on.hour)}: ${on.x.toFixed(2)} times usual` : ''}</span></div>
    <Plot height={height} label={label}>{(w) => { const s = w / 24, step = [1, 2, 3, 4, 6].find((k) => s * k >= 46) ?? 6; return <g onPointerLeave={() => setAt(null)}>
      {bars.map((b) => { const k = Math.floor(b.hour), x = k * s, here = ((now - b.hour) % 24 + 24) % 24 < 1, t = y(b.x), r = Math.min(4, (s - 2) / 2), say = s >= 34 ? b.x >= BUSY || b.x === least : b.x === best; return <g key={k} onPointerEnter={() => setAt(k)} onPointerDown={() => setAt(k)}>
        <rect x={x} y={0} width={s} height={height} fill="transparent" />
        <path className={b.x >= BUSY ? 'hr-busy' : 'hr-rest'} opacity={at === null || at === k ? 1 : 0.65} d={`M${x + 1},${H}V${t + r}q0,${-r} ${r},${-r}H${x + s - 1 - r}q${r},0 ${r},${r}V${H}Z`} />
        {here && <rect className="hr-now" x={x + 1} y={H + 1} width={s - 2} height={4} />}
        {say && <text x={Math.max(14, Math.min(w - 14, x + s / 2))} y={t - 5} textAnchor="middle" className="hr-v">{times(b.x)}</text>}</g>; })}
      <line className="an-ref" x1={0} x2={w} y1={y(1)} y2={y(1)} pointerEvents="none" />
      {Array.from({ length: 24 }, (_, k) => k % step === 0 && <text key={k} x={step === 1 ? k * s + s / 2 : Math.max(15, k * s + s / 2)} y={height - 3} textAnchor="middle">{hourName(k).replace(' ', '')}</text>)}</g>; }}</Plot></div>;
}
/** The one line: what this hour is usually like, and when that changes. */
function Say({ p, usual }: { p: Pulse; usual?: number }) {
  const then = p.at !== undefined && p.inHours !== undefined ? <> {p.kind === 'busy' ? 'It usually settles at' : 'The next busy stretch usually starts at'} <b>{hourName(p.at)}</b>, in {waitName(p.inHours)}.</> : null;
  return <>{p.kind === 'shut' ? 'It does not usually trade at this hour.' : p.kind === 'usual' ? <>This is usually an <b>ordinary</b> hour.</> : <>This is usually a <b>{p.kind}</b> hour, <b>{p.x!.toFixed(1)} times</b> the usual one.</>}{usual && p.x ? <> A normal move now is about <b>{(usual * p.x).toFixed(usual * p.x < 0.1 ? 3 : 2)}%</b> of the price, high to low.</> : null}{then}</>;
}
type Prof = { profile: Profile | null; note?: string };
/** One market's hours, used at the front of Analytics. */
export function MarketHours({ clock, vol, tz, symbol, height = 230 }: { clock: NonNullable<Profile['clock']>; vol?: number; tz: string; symbol: string; height?: number }) {
  const now = useHourNow(tz), bars = mine(clock.byHour, clock.tz, tz), p = pulse(bars, now);
  return <><p className="hr-say"><Say p={p} usual={vol !== undefined ? vol * clock.base : undefined} /></p><HourBars bars={bars} now={now} height={height} label={`How much ${symbol} moves in each hour of the day`} /></>;
}
export function HoursWidget({ symbol, face }: { symbol: string; face: Face }) {
  const tz = useStore((s) => s.settings.timezone), now = useHourNow(tz), share = !symbol || isShareSymbol(symbol), d = useLive<Prof>(share ? null : `/api/analytics/profile?symbol=${encodeURIComponent(symbol)}`, 1800), c = d?.profile?.clock;
  if (share) return <div className="wg-note">This needs candles through the day. Put a market from your broker on the chart.</div>;
  if (!d) return <div className="wg"><Waiting rows={3} /></div>;
  if (!c) return <div className="wg-note">{d.error || d.note || `Not enough past hours for ${symbol} yet.`}</div>;
  if (face === 'small') return <div className="wg"><p className="hr-say"><Say p={pulse(mine(c.byHour, c.tz, tz), now)} /></p></div>;
  return <div className="wg"><MarketHours clock={c} vol={d.profile!.vol.now} tz={tz} symbol={symbol} height={face === 'large' ? 230 : 170} />{face === 'large' && <div className="wg-foot">Your time. It shows when price usually moves, never which way.</div>}</div>;
}
/** The three groups, as on the all markets page. */
export function HourGroupsPart() {
  const [soon, setSoon] = useState(true), d = useLive<HourGroups>('/api/analytics/hours', soon ? 6 : 3600), tz = useStore((s) => s.settings.timezone), now = useHourNow(tz);
  useEffect(() => { if (d) setSoon(!!d.more); }, [d]);
  const sets = (d?.groups ?? []).map((g) => ({ ...g, bars: groupHours(g.markets.map((m) => mine(m.byHour, m.tz, tz))) })), ready = sets.filter((g) => g.bars.length), on = ready.filter((g) => pulse(g.bars, now).kind === 'busy');
  return <Section className="an-full am-hours" title="When does price move?" answer={d?.error ? d.error : !ready.length ? 'Counting past hours. The first look takes a minute.' : sets.length === 1 ? <Say p={pulse(ready[0].bars, now)} /> : on.length ? <>This is usually a busy hour for <b>{on.length === 3 ? 'all three groups' : on.map((g) => g.name.toLowerCase()).join(', and for ')}</b>.</> : <>This is not usually a busy hour for any of these groups.</>}
    foot={<>Each bar is the usual size of that hour, high to low, beside that market’s average hour, over roughly the last year. Hours are counted on each market’s own clock and then moved to your time, so daylight saving does not blur them. Every market in a group counts once: {ready.map((g) => `${g.name.toLowerCase()}: ${g.markets.map((m) => m.symbol).join(', ')}`).join('. ')}. Busy means at least {BUSY} times the usual hour. It shows when, never which way.</>}>
    {!ready.length ? !d?.error && <Waiting rows={5} /> : <div className="hr-groups">{sets.map((g) => <div key={g.id}><h3 className="an-h3">{g.name}</h3>{g.bars.length ? <>{sets.length > 1 && <p className="hr-say"><Say p={pulse(g.bars, now)} /></p>}<HourBars bars={g.bars} now={now} height={210} label={`How much ${g.name.toLowerCase()} move in each hour of the day`} /></> : <Waiting rows={3} />}</div>)}</div>}
    {d?.more && ready.length > 0 && <div className="an-what">Still counting. {sets.reduce((n, g) => n + g.markets.length, 0)} of {sets.reduce((n, g) => n + g.of, 0)} markets read.</div>}
  </Section>;
}
