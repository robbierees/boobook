import { useEffect, useState } from 'react';
import { CARDS } from '../../shared/judgement';
import { MATCH_WORDS } from '../../shared/references';
import { factWords, type SignalFacts } from '../../shared/signalfacts';
import type { Tf } from '../../shared/types';
import { get, send } from './api';
import { formatTime } from '../../shared/sessions';
import { Fold } from './Fold';
import { LookText } from './LookText';
import { checklistSet } from '../../shared/yourai';
import { MarketIcon } from './MarketIcon';
import { CardNote } from './RefNote';
import { askConfirm, showFired, toast, useStore } from './store';

interface Hit { symbol: string; id: string; name: string; tf: Tf; long: boolean; entry: number; stop: number; resting?: boolean; ago: number; time: number; match: keyof typeof MATCH_WORDS; facts: SignalFacts; now: number }
interface Hours { open: boolean; /** no price since this moment although its hours say open */ quiet?: number; changes?: number; holiday?: string; week: { open: number; shut: number }[]; holidays: { name: string; day: number }[] }
interface Found { hits?: Hit[]; problems?: string[]; error?: string }

const DAY = (t: number, tz: string) => new Intl.DateTimeFormat('en-AU', { weekday: 'short', timeZone: tz }).format(t * 1000);
/** Every strategy that has fired on the market on screen and is still alive, each with its card. The AI can then be asked to judge them. */
export function FindTrades({ symbol, digits, busy, looks, children }: { /** the grades, which sit above the answer */ children?: React.ReactNode; symbol: string; digits: number; busy: boolean; looks?: { id: string; time: number; what: string; said: string }[] }) {
  const only = useStore((s) => s.settings.ai.watchOnly || ''), used = useStore((s) => s.agent.runsToday), max = useStore((s) => s.settings.ai.maxRunsPerDay);
  const fired = useStore((s) => s.fired?.key), tz = useStore((s) => s.settings.timezone), answer = looks?.find((l) => l.what === `Looking for a trade on ${symbol} only`);
  const chosen = useStore((s) => checklistSet(s.settings.grade)); // no conditions ticked: the AI has nothing to judge against yet
  const [d, setD] = useState<Found | null>(null), [open, setOpen] = useState(''), [looking, setLooking] = useState(false);
  const [hours, setHours] = useState<Hours | null>(null), [week, setWeek] = useState(false);
  useEffect(() => { setD(null); setOpen(''); setHours(null); if (!symbol || symbol.startsWith('$')) return; let on = true; const read = () => get<{ hours?: Hours | null }>(`/api/hours?symbol=${encodeURIComponent(symbol)}`).then((r) => { if (on) setHours(r.hours ?? null); }, () => {}); void read(); const t = setInterval(read, 300_000); return () => { on = false; clearInterval(t); }; }, [symbol]);
  if (!symbol || symbol.startsWith('$')) return null;
  const find = async () => { setLooking(true); const x = await get<Found>(`/api/strategies?symbol=${encodeURIComponent(symbol)}`).catch((e) => ({ error: String(e.message || e) })); setD(x); setLooking(false); };
  const ask = async () => {
    const now = await get<{ hours?: Hours | null }>(`/api/hours?symbol=${encodeURIComponent(symbol)}`).then((r) => r.hours, () => null);
    if (!(await askConfirm(now && (!now.open || now.quiet) ? `${symbol} is ${now.quiet ? 'not trading' : 'shut'}. Ask the AI anyway?` : `Ask the AI to find a trade on ${symbol}?`, `${now?.quiet ? `${symbol} has had no price since ${formatTime(now.quiet, tz)}, so nothing can be traded now and it may open at a different price. ` : now && !now.open ? `${symbol} is shut${now.holiday ? ` (${now.holiday})` : ''}${now.changes ? ` until ${formatTime(now.changes, tz)}` : ''}, so nothing can be traded now and it may open at a different price. ` : ''}It looks at ${symbol} and no other market: the bigger charts first, then every strategy that has fired here, each against its card. It reports the one it would take, or says there is none. This uses one AI look (${used} of ${max} used today). It can never place a trade.`, 'Look now'))) return;
    const r = await send<{ ok: boolean; error?: string }>('POST', '/api/agent/watch', { symbol }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    toast(r.ok ? `The AI is looking at ${symbol}. Its answer will show here, usually within a few minutes.` : `Not started: ${r.error}`);
  };
  return (<>
    <div className="ai-main">
      <div className="ai-name"><MarketIcon name={symbol} /><b>{symbol}</b>{hours && <span><b className={hours.open && !hours.quiet ? 'up' : 'down'}>{hours.quiet ? 'Not trading' : hours.open ? 'Open' : 'Shut'}</b>{hours.changes && !hours.quiet ? ` ${hours.open ? 'until' : '· opens'} ${formatTime(hours.changes, tz)}` : ''}</span>}</div>
      {children}
      {answer && <div className="ai-says"><div className="row"><b>The AI&apos;s answer</b><span className="mono">{formatTime(answer.time, tz)}</span></div><LookText text={answer.said} /></div>}
      {chosen && <button className="primary ai-ask" disabled={busy} onClick={ask}>{busy ? 'The AI is busy…' : answer ? 'Ask the AI again' : 'Ask the AI to judge'}</button>}
      {only && only !== symbol && <div className="note">The watcher is staying on {only} only at the moment.</div>}
    </div>
    <Fold id="fired" title="What has fired" sum={looking ? 'Looking…' : d?.hits ? `${d.hits.length} live` : ''} onOpen={() => { if (!d) void find(); }}>
      <div className="row"><button disabled={looking} onClick={find}>{looking ? 'Looking…' : d ? 'Look again' : `Look at ${symbol}`}</button></div>
      {d?.error && <div className="note">{d.error}</div>}
      {d?.hits && !d.hits.length && <div className="note">No strategy has a live signal on {symbol} right now. That is normal.</div>}
      {d?.hits?.map((h) => { const k = `${h.symbol}${h.id}${h.tf}${h.time}${h.long}`; return (
        <div key={k} className="found">
          <div className="row" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === k ? '' : k)} title="Show its card and the measured numbers"><span className={`dirpill ${h.long ? 'buy' : 'sell'}`}>{h.long ? 'BUY' : 'SELL'}</span><b>{h.name}</b><span className="mono">{h.tf}</span><span className="spacer" /><span>{open === k ? '▾' : '▸'}</span></div>
          <div className="row wrap mono"><span>{h.resting ? 'Waits at' : 'Entry'} {h.entry.toFixed(digits)}</span><span>Stop {h.stop.toFixed(digits)}</span><span>{h.ago === 0 ? 'last candle' : `${h.ago} ${h.ago === 1 ? 'candle' : 'candles'} ago`}</span><span>Now {h.now > 0 ? '+' : ''}{h.now}%</span></div>
          {open === k && <>
            <ul className="facts">{factWords(h.facts).map((w) => <li key={w}>{w}</li>)}</ul>
            {CARDS[h.id] && <CardNote card={CARDS[h.id]} small />}
            <div className="row"><button className={fired === k ? 'on' : ''} onClick={() => showFired({ key: k, symbol: h.symbol, tf: h.tf, time: h.time, long: h.long, entry: h.entry, stop: h.stop, name: h.name })}>{fired === k ? 'Take it off the chart' : `Show it on the ${h.tf} chart`}</button></div>
          </>}
        </div>); })}
      {(d?.problems?.length ?? 0) > 0 && <div className="note">Could not read: {d!.problems!.slice(0, 3).join('; ')}</div>}
      <div className="note">Plain code, no AI look used. A signal is only a candidate: read its card. Signals that already hit their stop, or ran to twice the risk, are left out.</div>
    </Fold>
    {hours && <Fold id="hours" title="Trading hours" sum={hours.open && !hours.quiet ? 'Open now' : 'Not trading now'}>
      {hours && <div className="row wrap"><span><b className={hours.open && !hours.quiet ? 'up' : 'down'}>{hours.quiet ? 'Not trading' : hours.open ? 'Open' : 'Shut'}</b>{hours.quiet ? ` · no price since ${formatTime(hours.quiet, tz)}, though it is inside its usual hours. Often a half day.` : ''}{!hours.open && hours.holiday ? ` (${hours.holiday})` : ''}{hours.changes && !hours.quiet ? ` ${hours.open ? 'until' : '· opens'} ${formatTime(hours.changes, tz)}` : ''}</span><button onClick={() => setWeek(!week)}>{week ? 'Hide hours' : 'Next 7 days'}</button></div>}
      {hours && week && <div className="found mono">{hours.week.map((w) => <div key={w.open}>{DAY(w.open, tz)} {formatTime(w.open, tz)} to {DAY(w.shut, tz)} {formatTime(w.shut, tz, false)}</div>)}{!hours.week.length && <div>Shut for the next 7 days.</div>}{hours.holidays.filter((h) => h.day * 86400 > Date.now() / 1000 - 86400).map((h) => <div key={h.name + h.day}>Holiday: {h.name}, {formatTime(h.day * 86400, 'UTC').slice(0, 10)}</div>)}<div className="note">From your broker, in your time zone. Breaks under 15 minutes are left out. It does not always list half days, such as New Year's Eve on AUS200.</div></div>}
    </Fold>}
  </>);
}
