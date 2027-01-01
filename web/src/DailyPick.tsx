import { useState } from 'react';
import { SURE, type AiCall, type CallGroup } from '../../shared/aijournal';
import { ASIA_TIME, sydneyAt, sydneyDay } from '../../shared/beforeopen';
import { EXTRA_REFS } from '../../shared/references';
import { formatTime } from '../../shared/sessions';
import { TF_SECONDS } from '../../shared/timeframes';
import { Fold } from './Fold';
import { MarketIcon } from './MarketIcon';
import { send } from './api';
import { setSettings, showFired, toast, useStore } from './store';
import { usePoll } from './Widgets';

interface View { groups: CallGroup[]; daily?: AiCall[]; names?: Record<string, string>; note?: string }
const HOW: Record<string, string> = { waiting: 'Waiting for its entry', open: 'Running', win: 'Won', loss: 'Lost', expired: 'Ran out of time', missed: 'Never reached its entry' };
/** A strategy's name from its id in the library. */
const strategyWord = (id: string | undefined, names: Record<string, string> = {}): string => (!id || id === 'none' ? 'No named strategy' : EXTRA_REFS[id]?.name ?? names[id] ?? id);
const move = (from: number, to: number) => { const p = (100 * (to - from)) / from; return `${p > 0 ? '+' : ''}${p.toFixed(2)}%`; };

/** The one trade a day the AI has to name on paper, and how those have gone. */
export function DailyPick({ digits }: { digits: (symbol: string) => number }) {
  const on = useStore((s) => s.settings.ai.dailyPick === true), at = useStore((s) => s.settings.ai.dailyPickTime || '18:00'), early = useStore((s) => s.settings.ai.asiaPick === true), earlySyd = useStore((s) => s.settings.ai.asiaPickTime || ASIA_TIME), tz = useStore((s) => s.settings.timezone), earlyUnix = sydneyAt(sydneyDay(Date.now() / 1000), earlySyd), earlyAt = earlyUnix ? formatTime(earlyUnix, tz, false) : earlySyd, fired = useStore((s) => s.fired?.key);
  const { d } = usePoll<View>('/api/aijournal', 60), list = d?.daily ?? [], all = d?.groups.find((g) => g.key === 'daily'), asia = d?.groups.find((g) => g.key === 'daily-asia'), by = d?.groups.filter((g) => g.key.startsWith('strat:')) ?? [], sure = d?.groups.filter((g) => g.key.startsWith('sure:')) ?? [];
  const [asking, setAsking] = useState(false), busy = useStore((s) => s.agent.busy);
  const now = async (asia: boolean) => { setAsking(true); const r = await send<{ ok: boolean; error?: string }>('POST', '/api/agent/pick', { asia }).catch((e) => ({ ok: false, error: String(e.message || e) })); setAsking(false); toast(r.ok ? 'Looking now. Follow it in the AI chat.' : `Not started: ${r.error}`); };
  const score = (g: CallGroup) => `${g.win} won, ${g.loss} lost${g.expired ? `, ${g.expired} timed out` : ''}${g.missed ? `, ${g.missed} missed` : ''}${g.open ? `, ${g.open} running` : ''}${g.avgPct !== null ? `. Average ${g.avgPct > 0 ? '+' : ''}${g.avgPct}% of the amount risked` : ''}`;
  const one = list[0], rest = list.slice(1);
  const card = (c: AiCall, full: boolean) => {
    const p = c.own, tf = c.same.tf ?? '15m', st = p?.status ?? c.same.status, n = digits(c.symbol), key = `pick-${c.id}`;
    return (
      <div key={c.id} className="dp">
        <div className="row wrap"><b><MarketIcon name={c.symbol} />{c.symbol}</b><span className={`dirpill ${c.direction === 'long' ? 'buy' : 'sell'}`}>{c.direction.toUpperCase()}</span><span>{tf} chart{c.asia ? ', Asian session' : ''}</span><span className="spacer" /><b className={st === 'win' ? 'up' : st === 'loss' ? 'down' : ''}>{HOW[st]}{p?.r !== undefined ? ` ${p.r > 0 ? '+' : ''}${Math.round(p.r * 100)}% of the risk` : ''}</b></div>
        <div><b>{strategyWord(c.strategy, d?.names)}</b>{c.sure ? `. ${SURE[c.sure]}` : ''}</div>
        {full && p && <div className="dp-px"><span>Entry<b className="mono">{p.entry.toFixed(n)}</b></span><span>Wrong at<b className="mono">{p.stop.toFixed(n)}</b><i>{move(p.entry, p.stop)}</i></span><span>Target<b className="mono">{p.target.toFixed(n)}</b><i>{move(p.entry, p.target)}</i></span></div>}
        <div>{full || c.note.length < 150 ? c.note : `${c.note.slice(0, 150)}…`}</div>
        <div className="row wrap"><span className="mono">{formatTime(c.at, tz)}</span><span className="spacer" />{p && <button className={fired === key ? 'on' : ''} onClick={() => showFired({ key, symbol: c.symbol, tf, time: c.same.from - TF_SECONDS[tf], long: c.direction === 'long', entry: p.entry, stop: p.stop, target: p.target, name: 'Paper pick' })}>{fired === key ? 'Take it off the chart' : 'Show it on the chart'}</button>}</div>
      </div>);
  };
  return (
    <Fold id="pick" title="The AI's daily paper pick" sum={!on && !early ? 'Off' : one ? `${one.symbol} ${one.direction} · ${HOW[one.own?.status ?? one.same.status]}` : `First one at ${early ? earlyAt : at}`}>
      {d?.note ? <div className="note">{d.note}</div> : <>
        <label className="row" style={{ flexWrap: 'nowrap' }}><input type="checkbox" style={{ flexShrink: 0 }} checked={on} onChange={(e) => { const yes = e.target.checked; setSettings((s) => { s.ai.dailyPick = yes; }); }} /> Name one paper trade each weekday at {at}</label>
        <label className="row" style={{ flexWrap: 'nowrap' }}><input type="checkbox" style={{ flexShrink: 0 }} checked={early} onChange={(e) => { const yes = e.target.checked; setSettings((s) => { s.ai.asiaPick = yes; }); }} /> And one for the Asian session at {earlyAt}, half an hour after the ASX opens (it moves with Sydney’s daylight saving)</label>
        <div className="row wrap"><button disabled={busy || asking} onClick={() => void now(false)}>Name one now</button><button disabled={busy || asking} onClick={() => void now(true)}>Name an Asian session one now</button><span>{busy ? 'The AI is working.' : 'Uses one AI run.'}</span></div>
        {!one && <div className="note">{on || early ? 'No pick yet.' : 'Switch it on and the AI has to name its best trade once a day, so it builds a record of its own to learn from.'} Each one uses one AI run a day.</div>}
        {one && card(one, true)}
        {all && <div className="dp-sum"><b>All daily picks</b> {score(all)}{all.win + all.loss < 20 ? '. Too few to judge yet.' : ''}</div>}
        {asia && <div><b>Asian session only</b> {score(asia)}</div>}
        {sure.length > 0 && sure.map((g) => <div key={g.key}><b>{g.label}</b> {score(g)}</div>)}
        {by.length > 0 && <><div className="dp-sum"><b>By strategy</b></div>{by.map((g) => <div key={g.key}><b>{strategyWord(g.label, d?.names)}</b> {score(g)}</div>)}</>}
        {rest.length > 0 && <div className="dp-sum"><b>Earlier picks</b></div>}
        {rest.map((c) => card(c, false))}
        <div className="note">Paper only: no order is ever sent and nothing goes to your phone. Plain code scores each pick at the AI&apos;s own prices, with the spread taken off. The AI reads this record before every look. The times are under Settings, AI agent.</div>
      </>}
    </Fold>);
}
