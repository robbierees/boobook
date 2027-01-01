// "Before the open": Wall Street's night by sector, beside the ASX sector that goes with it. Full size in Analytics, and a widget.
import { useState } from 'react';
import { openWords, standing, type BeforeOpen, type LeadRow, type PlanShare } from '../../shared/beforeopen';
import { isShareSymbol, tickerOf } from '../../shared/sharelists';
import { YAHOO_OFF } from '../../shared/yahoo';
import type { Face } from '../../shared/widgets';
import { Section, useLive, Waiting, type Loaded } from './analyticsKit';
import { IS_DEMO } from './backend';
import { CheapShares } from './CheapShares';
import { YahooSwitch } from './ShareBits';
import { send } from './api';
import { setSymbol, toast, useStore } from './store';

const pct = (v: number, d = 1) => `${v >= 0.5 / 10 ** d ? '+' : v <= -0.5 / 10 ** d ? '−' : ''}${Math.abs(v).toFixed(d)}%`, tone = (v: number) => (v >= 0.05 ? 'up' : v <= -0.05 ? 'down' : '');
const code = (s: string) => (isShareSymbol(s) ? tickerOf(s) : s).replace(/\.(AX|AU)$/, '');
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const WAY = { up: 'Trending up', down: 'Trending down', sideways: 'Sideways' };
/** One bar either side of a middle line, all rows on one scale. */
const Bar = ({ v, top }: { v: number; top: number }) => <span className="bo-bar" aria-hidden="true"><i className={v < 0 ? 'neg' : ''} style={{ width: `${Math.min(50, (Math.abs(v) / top) * 50)}%`, [v < 0 ? 'right' : 'left']: '50%' }} /></span>;
const clock = (t: number, tz: string) => new Date(t * 1000).toLocaleTimeString('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(' ', '');
const px = (v: number) => v.toFixed(v < 2 ? 3 : 2);
const after = (r: LeadRow) => (!r.big ? 'Quieter than usual' : !r.side ? '' : r.side.carries ? `Kept going ${r.side.went.pct}% of the time` : `Not reliable (${r.side.went.pct ?? '?'}%)`);

export function BeforeOpenPanel({ face = 'large' }: { face?: Face }) {
  const read = useLive<BeforeOpen>('/api/macro/beforeopen', 120), [wrote, setWrote] = useState<BeforeOpen | null>(null), [asking, setAsking] = useState(false), d: Loaded<BeforeOpen> | null = wrote && read && !read.error && wrote.at >= read.at ? wrote : read, tz = useStore((s) => s.settings.timezone), replay = useStore((s) => s.workspace.replay?.active);
  if (replay) return <p className="mc-note">Hidden during replay, because it would give away the date.</p>;
  if (d?.note === YAHOO_OFF) return <div className="mc"><p className="mc-say">{IS_DEMO ? 'This needs daily share prices, which are not shown on this try-it site. On your own copy it lists what each US sector did overnight, the ASX sector that goes with it, and how often nights like it carried on after the open.' : 'This compares US sectors with ASX ones, so it needs daily share prices.'}</p>{!IS_DEMO && <YahooSwitch />}</div>;
  if (!d || d.error || !d.rows) return d?.error ? <p className="mc-note">This could not be read just now. It will try again.</p> : <Waiting rows={8} />;
  const rows = face === 'small' ? d.rows.filter((r) => r.big).slice(0, 4) : d.rows, top = Math.max(1, ...d.rows.map((r) => Math.abs(r.move ?? 0))), live = d.state === 'trading', words = openWords(d);
  const write = async () => { setAsking(true); const r = await send<{ ok: boolean; error?: string; open?: BeforeOpen }>('POST', '/api/plan/write', {}).catch((e) => ({ ok: false, error: String(e.message || e), open: undefined })); setAsking(false); if (r.ok && r.open) setWrote(r.open); toast(r.ok ? 'Written down. It does not change now.' : `Not written: ${r.error}`); };
  const open = (s: string) => { setSymbol(s); window.dispatchEvent(new Event('boobook-charts')); };
  const shares = (r: LeadRow) => r.strong.map((s) => <button key={s.symbol} className="bo-sh" title={`Open ${code(s.symbol)} on the chart`} onClick={() => open(s.symbol)}><b>{code(s.symbol)}</b>{s.month != null && <span className={Math.abs(s.month) < 0.5 ? '' : tone(s.month)}>{pct(s.month, 0)}</span>}</button>);
  const ask = (s: PlanShare, way: 'up' | 'down') => <div key={s.symbol} className="bo-ask"><button className="bo-sh" title={`Open ${code(s.symbol)} on the chart`} onClick={() => open(s.symbol)}><b>{code(s.symbol)}</b><span>{px(s.close)}</span></button><div><span><b>Worth a look</b> if it holds {way === 'up' ? 'above' : 'below'} {px(s.trigger)}</span><span><b>Leave it</b> if it opens {way === 'up' ? 'above' : 'below'} {px(s.tooFar)}, or goes back {way === 'up' ? 'under' : 'over'} {px(s.close)}</span></div></div>;
  return <div className="mc bo">
    <p className="mc-say"><b>{d.day && day(d.day)}</b>{d.opens && <>. Sydney {live ? 'opened' : 'opens'} at {clock(d.opens, tz)} your time.</>}{d.early && ' New York is still trading, so these can change.'}</p>
    {d.note && <p className="mc-note">{d.note}</p>}
    {d.plan && face !== 'small' && <section className="bo-plan"><h3>The plan<span>{d.plan.draft ? (live ? 'Not written before the open today' : d.plan.due ? `Draft. Written down at ${clock(d.plan.due, tz)}, then it does not change` : 'Draft') : `Written ${day(new Date(d.plan.at * 1000).toLocaleDateString('en-CA', { timeZone: tz }))} at ${clock(d.plan.at, tz)}, before the open`}</span>{d.plan.draft && !live && !d.early && !d.more && <button disabled={asking} title="Keep this plan as it is now, without waiting" onClick={() => void write()}>Write it down now</button>}</h3>
      {d.plan.items.length === 0 ? <p>Nothing lines up: no big US move goes with an ASX sector’s own trend. There is no need to trade the open.</p> : <><div className="bo-cards">{d.plan.items.map((i) => <div key={i.id} className="bo-card"><div className="bo-hd"><b>{i.name}</b><span className={i.way}>{i.way === 'up' ? 'Watch for strength' : 'Watch for weakness'}</span></div>{i.shares.map((s) => ask(s, i.way))}{i.way === 'down' && <p>Only useful if you can sell short. Otherwise it is a sector to stay out of.</p>}</div>)}</div>
        <p>Wait half an hour after the open, then check. These are levels to look at, not tested signals, and not advice.</p></>}</section>}
    {face === 'large' && <CheapShares />}
    {words.length > 0 && <ul className="bo-words">{words.map((w) => <li key={w}>{w}</li>)}</ul>}
    {face !== 'small' && d.backdrop.length > 0 && <div className="bo-back" role="group" aria-label="Since Sydney closed">{d.backdrop.map((b) => <button key={b.symbol} onClick={() => open(b.symbol)}><span>{b.name}</span><b className={tone(b.pct)}>{pct(b.pct)}</b></button>)}<span className="bo-cap">since Sydney last closed</span></div>}
    {rows.some((r) => r.move !== undefined) && <table className={`co-table mc-t bo-t${live ? " bo-live" : ""}`}><thead><tr><th>ASX sector</th><th>US overnight</th><th className="bo-x">Own trend</th>{live && <><th>Opening jump</th><th>Since the open</th></>}<th className="bo-x">Opened the same way</th><th className="bo-after">After the open</th><th className="bo-sx">Strongest this month</th></tr></thead>
      <tbody>{rows.map((r) => { const w = standing(r); return <tr key={r.id} className={w === 'with' ? 'on' : ''}>
        <td><b>{r.name}</b><span className="mc-sub">{r.usName}</span></td>
        <td>{r.move === undefined ? 'No price' : <><span className={`bo-n ${tone(r.move)}`}>{pct(r.move)}</span><Bar v={r.move} top={top} /></>}</td>
        <td className="bo-x">{r.trend ? WAY[r.trend] : ''}{w && <span className="mc-sub">{w === 'with' ? 'Same way as the US' : 'Against the US move'}</span>}</td>
        {live && <><td className={r.gap === undefined ? '' : tone(r.gap)}>{r.gap === undefined ? '' : pct(r.gap)}</td><td className={r.since === undefined ? '' : tone(r.since)}>{r.since === undefined ? '' : pct(r.since)}</td></>}
        <td className="bo-x">{r.side?.opened.pct !== undefined && <>{r.side.opened.pct}%<span className="mc-sub">{r.side.n} nights</span></>}</td>
        <td className="bo-after">{r.side?.carries ? <b>{after(r)}</b> : after(r)}{r.side && <span className="mc-sub">{pct(r.side.after, 2)} on average</span>}</td>
        <td className="bo-sx">{shares(r)}</td></tr>; })}</tbody></table>}
    {face !== 'small' && rows.length > 0 && <div className="bo-small">{rows.filter((r) => r.big && standing(r) === 'with').map((r) => <div key={r.id}><b>{r.name}</b> {shares(r)}</div>)}</div>}
    {d.problems.length > 0 && <p className="mc-note">No price just now for {d.problems.slice(0, 6).join(', ')}{d.problems.length > 6 ? ` and ${d.problems.length - 6} more` : ''}.</p>}
  </div>;
}
export function BeforeOpenPage() {
  return <div className="an-gridwrap mc-page"><Section className="an-e w-12" title="Before the open: what the US did, and what it usually means here" foot={<>Each US sector is a large fund that holds it. Each ASX sector is the plain average of its biggest shares, because the official sector indices have no true opening price. The pairs were chosen by what the funds hold, not by which ones fitted best. History is every trading day both markets have in the last ten years. “A night like this” means a US move at least as big as its usual one, in the same direction. “Kept going” means the sector closed beyond its open in the same direction. It is only marked as a real tendency when it is well beyond luck, worth more than 0.1% on average, and still there in both the older and the newer half of those nights. Days where the free source only repeats an old opening price are left out, so today’s jump can be blank. The averages are before costs. “Own trend” compares the sector with its 20 and 50-day averages. Amber rows are a big US move in the same direction as the ASX sector’s own trend. Share prices are free daily ones and can be half an hour behind. The plan takes up to three sectors where a big US move agrees with the ASX sector’s own trend, and two shares from each. “Worth a look” is beyond the last session’s high (or low). “Leave it” is an open more than a usual day’s range away from the last close, because the move has then mostly gone. It tells you where to look first, not what to buy.</>}><BeforeOpenPanel /></Section></div>;
}
