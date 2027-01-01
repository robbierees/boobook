import { useState } from 'react';
import { PASS_REASONS, type AiCall, type CallGroup } from '../../shared/aijournal';
import { formatTime } from '../../shared/sessions';
import { MarketIcon } from './MarketIcon';
import { setSymbol, useStore } from './store';
import { usePoll } from './Widgets';

interface View { since: number; breakeven: number; groups: CallGroup[]; verdict: string; latest: AiCall[]; note?: string }
const RESULT = { open: 'Still running', win: 'Would have won', loss: 'Would have lost', expired: 'Ran out of time' };

/** What the AI picked, what it turned down and why, and how each turned out. Scored by code, never by the AI. */
export function AiJournalCard() {
  const tz = useStore((s) => s.settings.timezone);
  const { d } = usePoll<View>('/api/aijournal', 60);
  const [more, setMore] = useState(false);
  if (!d) return null;
  const main = d.groups.filter((g) => !/^(why|sure|strat|daily)/.test(g.key)), why = d.groups.filter((g) => g.key.startsWith('why:'));
  const row = (g: CallGroup) => (
    <div key={g.key} className="aij-row">
      <b>{g.label}</b>
      <span>{g.all ? <>{g.win} won, {g.loss} lost{g.expired ? `, ${g.expired} timed out` : ''}{g.missed ? `, ${g.missed} missed` : ''}{g.open ? `, ${g.open} running` : ''}{g.rate !== null ? `. ${Math.round(g.rate * 100)}% won` : ''}{g.avgPct !== null ? <>, average <span className={g.avgPct > 0 ? 'up' : g.avgPct < 0 ? 'down' : ''}>{g.avgPct > 0 ? '+' : ''}{g.avgPct}%</span> of the amount risked</> : ''}</> : 'None yet'}</span>
    </div>);
  return (
    <div className="card">
      <div className="row"><b>The AI&apos;s own journal</b></div>
      {d.note ? <div className="note">{d.note}</div> : !d.latest.length ? <div className="note">Nothing written down yet. Each look adds what it picked and what it turned down.</div> : <>
        <div>{d.verdict}</div>
        {main.map(row)}
        {why.length > 0 && <div className="row" style={{ marginTop: 8 }}><b>Why it said no</b></div>}
        {why.map(row)}
        <div className="row" style={{ marginTop: 8 }}><b>Latest</b></div>
        {d.latest.slice(0, more ? 30 : 5).map((c) => (
          <div key={c.id} className="aij-call" onClick={() => setSymbol(c.symbol)} title={`Open ${c.symbol} on the charts`}>
            <div className="row wrap"><b><MarketIcon name={c.symbol} />{c.symbol}</b><span className={`dirpill ${c.direction === 'long' ? 'buy' : 'sell'}`}>{c.direction.toUpperCase()}</span><span>{c.daily ? 'Daily paper pick' : c.picked ? 'Picked' : 'Turned down'}</span><span className="spacer" /><b className={c.same.status === 'win' ? 'up' : c.same.status === 'loss' ? 'down' : ''}>{c.picked ? RESULT[c.same.status].replace('Would have won', 'Won').replace('Would have lost', 'Lost') : RESULT[c.same.status]}</b></div>
            {!c.picked && c.reason !== 'before' && <div>{PASS_REASONS[c.reason ?? 'unsaid']}</div>}
            {c.note && <div>{more ? c.note : c.note.length > 160 ? `${c.note.slice(0, 160)}…` : c.note}</div>}
            <div className="mono">{formatTime(c.at, tz)}</div>
          </div>))}
        {d.latest.length > 5 && <div className="row"><button onClick={() => setMore(!more)}>{more ? 'Show fewer' : 'Show more'}</button></div>}
        <div className="note">Paper only: no order is ever sent. Plain code scores these, not the AI. Winning {Math.round(d.breakeven * 100)}% is break-even on the shared rules. The AI reads this record before every look.{d.latest.some((c) => c.rebuilt) ? ' Looks from before the journal began were entered afterwards, from the candles finished at the time and without the spread.' : ''}</div>
      </>}
    </div>);
}
