import { useEffect, useState } from 'react';
import { CARDS } from '../../shared/judgement';
import { MATCH_WORDS } from '../../shared/references';
import { factWords, type SignalFacts } from '../../shared/signalfacts';
import type { Tf } from '../../shared/types';
import { get, send } from './api';
import { formatTime } from '../../shared/sessions';
import { LookText } from './LookText';
import { CardNote } from './RefNote';
import { askConfirm, setSettings, showFired, toast, useStore } from './store';

interface Hit { symbol: string; id: string; name: string; tf: Tf; long: boolean; entry: number; stop: number; resting?: boolean; ago: number; time: number; match: keyof typeof MATCH_WORDS; facts: SignalFacts; now: number }
interface Found { hits?: Hit[]; problems?: string[]; error?: string }

/** Every strategy that has fired on the market on screen and is still alive, each with its card. The AI can then be asked to judge them. */
export function FindTrades({ symbol, digits, busy, looks }: { symbol: string; digits: number; busy: boolean; looks?: { id: string; time: number; what: string; said: string }[] }) {
  const only = useStore((s) => s.settings.ai.watchOnly || ''), used = useStore((s) => s.agent.runsToday), max = useStore((s) => s.settings.ai.maxRunsPerDay);
  const fired = useStore((s) => s.fired?.key), tz = useStore((s) => s.settings.timezone), answer = looks?.find((l) => l.what === `Looking for a trade on ${symbol} only`);
  const [d, setD] = useState<Found | null>(null), [open, setOpen] = useState(''), [looking, setLooking] = useState(false);
  useEffect(() => { setD(null); setOpen(''); }, [symbol]);
  if (!symbol || symbol.startsWith('$')) return null;
  const find = async () => { setLooking(true); const x = await get<Found>(`/api/strategies?symbol=${encodeURIComponent(symbol)}`).catch((e) => ({ error: String(e.message || e) })); setD(x); setLooking(false); };
  const ask = async () => {
    if (!(await askConfirm(`Ask the AI to find a trade on ${symbol}?`, `It looks at ${symbol} and no other market: the bigger charts first, then every strategy that has fired here, each against its card. It reports the one it would take, or says there is none. This uses one AI look (${used} of ${max} used today). It can never place a trade.`, 'Look now'))) return;
    const r = await send<{ ok: boolean; error?: string }>('POST', '/api/agent/watch', { symbol }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    toast(r.ok ? `The AI is looking at ${symbol}. Its answer will show here, usually within a few minutes.` : `Not started: ${r.error}`);
  };
  return (
    <div className="card find-trades">
      <div className="row"><b>Find trades on {symbol}</b></div>
      <div className="row wrap"><button disabled={looking} onClick={find}>{looking ? 'Looking…' : 'Show what has fired'}</button><button className="primary" disabled={busy} onClick={ask}>{busy ? 'The AI is busy…' : 'Ask the AI to judge'}</button></div>
      {answer && <div className="found"><b>The AI's answer</b> <span className="mono">{formatTime(answer.time, tz)}</span><LookText text={answer.said} /></div>}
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
      <label className="row"><input type="checkbox" checked={only === symbol} onChange={(e) => { const on = e.target.checked; setSettings((s) => { s.ai.watchOnly = on ? symbol : ''; }); }} /> Keep the AI watcher on {symbol} only</label>
      {only && only !== symbol && <div className="note">The watcher is staying on {only} only at the moment.</div>}
      <div className="note">What has fired is plain code and uses no AI look. A signal is only a candidate: read its card. Signals that already hit their stop, or ran to twice the risk, are left out.</div>
    </div>
  );
}
