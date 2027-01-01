import { MarketIcon } from './MarketIcon';
import { deskMarket } from '../../shared/desktemplates';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { WatchSetup } from '../../shared/types';
import { kindName, type Play } from '../../shared/playout';
import { formatTime } from '../../shared/sessions';
import { AiJournalCard } from './AiJournal';
import { PlayNow, PlayOut, TradeTypes } from './PlayOut';
import { get, send } from './api';
import { FindTrades } from './FindTrades';
import { Fold } from './Fold';
import { LookText } from './LookText';
import { EmptyChecklist } from './YourAi';
import { scanSet } from '../../shared/yourai';
import { lastAnswer } from './remember';
import { gradePath, ShowGradeButton, showGrade } from './gradeshow';
import { ENTRY_TFS, type EntryTf } from '../../shared/engine/grade';
import { DailyPick } from './DailyPick';
import { WatchSectors } from './WatchSectors';
import { ShareX } from './ShareX';
import { isShareSymbol, shareDigits } from '../../shared/sharelists';
import { marketMenu, askConfirm, openSettings, setSettings, setSymbol, toast, useStore } from './store';

interface Check { id?: string; name: string; met: boolean; detail: string }
interface Side { grade: 'A' | 'B' | 'C'; met: number; of: number; checks: Check[]; blockers: string[]; entry: number; play: Play | null }
interface Now { symbol: string; long: Side; short: Side; records?: Record<string, string>; pastYear?: { long?: string; short?: string }; unset?: boolean; error?: string }

/** The checklist as ticks and crosses. Text stays white; only the mark carries colour. */
function Ticks({ checks }: { checks: Check[] }) {
  return <div className="ticks">{checks.map((c) => (<div key={c.name} className="tick" title={c.detail}><span className={c.met ? 'yes' : 'no'}>{c.met ? '✓' : '✗'}</span><span><b>{c.name}</b><br />{c.detail}</span></div>))}</div>;
}

interface Data { looks?: { id: string; time: number; what: string; reported: string[]; said: string }[]; setups: WatchSetup[]; watch: { on: boolean; runsToday: number; maxPerDay: number; everyMinutes: number; from?: string; to?: string; open?: boolean; aiAlerts: number; instant?: boolean; instantToday?: number; instantPerDay?: number } }

/** The AI watcher: it looks over your favourites by itself, sets its own alerts and lists the set-ups it finds. It never trades. */
export function WatcherPanel() {
  const on = useStore((s) => !!s.settings.ai.watch);
  const busy = useStore((s) => s.agent.busy);
  const tz = useStore((s) => s.settings.timezone);
  const symbols = useStore((s) => s.symbols);
  const alerts = useStore((s) => s.alerts);
  const [d, setD] = useState<Data | null>(null);
  const symbol = useStore((s) => s.workspace.panels[0]?.symbol || '');
  const sendFrom = useStore((s) => (s.settings.grade?.sendFrom === 'B' ? 'B' : 'A'));
  const unset = useStore((s) => !scanSet(s.settings.grade)); // nothing ticked yet: nothing is graded, and the AI has nothing to look for
  const [now, setNow] = useState<Now | null>(null);
  const [etf, setEtf] = useState<EntryTf>('15m');
  const [open, setOpen] = useState<string>('');
  const [see, setSee] = useState<string>('');
  const [noPic, setNoPic] = useState(false);
  const [big, setBig] = useState(''), [share, setShare] = useState<{ s: WatchSetup; n: number } | null>(null);
  const [all, setAll] = useState<{ status: { on: boolean; markets: number; ruledOut?: number; graded: number; trading: number; doneThisPass: number; lastPassAt: number; passes: number; problem: string }; inSection?: { graded: number; trading: number } | null; best: { symbol: string; direction: 'long' | 'short'; grade: string; met: number; of: number; missing: string[]; blockers: string[] }[] } | null>(null);
  const deskKind = useStore((s) => { const w = s.workspace; return deskMarket(w?.desk ? (w.desks || []).find((x) => x.id === w.desk) : null); });   // a workspace about one kind of market lists that kind only
  const [wide, setWide] = useState(false);
  const kind = wide ? null : deskKind;
  useEffect(() => {
    let live = true;
    const load = () => get<NonNullable<typeof all>>(`/api/gradescan${kind ? `?section=${encodeURIComponent(kind)}` : ''}`).then((x) => { if (live && x && (x as any).status) setAll(x); }).catch(() => { /* keep what we have */ });
    load(); const t = window.setInterval(load, 60000);
    return () => { live = false; window.clearInterval(t); };
  }, [kind, unset]);
  useEffect(() => {
    let live = true; setNow(symbol ? lastAnswer<Now>(gradePath(symbol, etf)) : null); if (unset) return;
    if (!symbol || symbol.startsWith('$')) return;
    const load = () => get<Now>(gradePath(symbol, etf)).then((x) => { if (!live) return; if (x.unset) window.setTimeout(() => { if (live) load(); }, 3000); /* the ticks are still being saved */ else setNow(x); }).catch((e) => { if (live) setNow({ symbol, error: String(e.message || e) } as Now); });
    load(); const t = window.setInterval(load, 60000);
    return () => { live = false; window.clearInterval(t); };
  }, [symbol, etf, unset]);
  useEffect(() => {
    let live = true;
    const load = () => get<Data>('/api/setups').then((x) => { if (live) setD(x); }).catch(() => { /* keep what we have */ });
    load(); const t = window.setInterval(load, 30000);
    return () => { live = false; window.clearInterval(t); };
  }, [busy, on]);
  const dg = (sym: string) => symbols.find((x) => x.name === sym)?.digits ?? 2;
  const mine = alerts.filter((a) => a.owner === 'ai' && a.active);
  const setups = [...(d?.setups || [])].reverse();
  const hours = d?.watch.from && d.watch.to && d.watch.from !== d.watch.to ? `between ${d.watch.from} and ${d.watch.to}` : 'across the whole day';
  const toggle = async () => {
    if (!on && unset) { toast('Choose your own checklist conditions first, so your AI knows what to look for.'); openSettings('Set-up checklist'); return; }
    if (!on && !(await askConfirm('Switch the AI watcher on?', `This is your own AI, using your own AI account. It will look over the markets that best match your checklist, in your sectors, up to ${d?.watch.maxPerDay ?? 6} times a day, spread ${hours}, and again when one of its own alerts triggers. Each look uses your AI credit. It can set alerts and report set-ups. It can never place or change a trade.`, 'Switch it on'))) return;
    setSettings((s) => { s.ai.watch = !on; });
  };
  const runNow = async () => { const r = await send<{ ok: boolean; error?: string }>('POST', '/api/agent/watch', {}).catch((e) => ({ ok: false, error: String(e.message || e) })); toast(r.ok ? 'Watch run started. Follow it in the AI chat.' : `Not started: ${r.error}`); };
  const only = useStore((s) => s.settings.ai.watchOnly || '');
  const top = all?.best[0], newest = setups[0];
  return (
    <div className="list watcher">
      <div className={`ai-status${on ? ' on' : ''}`}><span className={`dot ${on ? 'ok' : ''}`} /><b>{on ? 'Watcher is on' : 'Watcher is off'}</b><span>{d ? `${d.watch.runsToday} ${d.watch.runsToday === 1 ? 'look' : 'looks'} today` : ''}</span><span className="spacer" />{on ? <button disabled={busy} title="Have the AI look now, inside the sectors you chose. It uses one AI look" onClick={runNow}>{busy ? 'Looking…' : 'Look now'}</button> : <button onClick={toggle}>Switch on</button>}</div>
      <FindTrades symbol={symbol} digits={dg(symbol)} busy={busy} looks={d?.looks}>
        {unset && <EmptyChecklist ai />}
        {!unset && !now?.long && !now?.error && <div>Working out the grade…</div>}
        {!unset && now?.error && <div className="note">{now.error}</div>}
        {!unset && now?.long && (['long', 'short'] as const).map((k) => { const g = now[k]; return (
          <div key={k} className="ai-grade">
            <button className="ai-side" aria-expanded={open === k} onClick={() => setOpen(open === k ? '' : k)} title="Show the trade type, how it should go, and each condition">
              <span className={`dirpill ${k === 'long' ? 'buy' : 'sell'}`}>{k.toUpperCase()}</span><span className={`gradepill g${g.grade}`}>Grade {g.grade}</span><span className="ai-kind">{g.play ? `${kindName(g.play.kind, k)}${g.play.forming ? ' (still forming)' : ''}` : 'No clear trade'}</span><span className="mono">{g.met}/{g.of}</span><span aria-hidden="true">{open === k ? '▾' : '▸'}</span>
            </button>
            {open === k && <><div className="row"><ShowGradeButton symbol={now.symbol} dir={k} tf={etf} /></div><PlayNow symbol={now.symbol} play={g.play} dir={k} entry={g.entry} record={g.play ? now.pastYear?.[k] ?? now.records?.[g.play.kind] : undefined} digits={dg(now.symbol)} /><Ticks checks={g.checks} /></>}
          </div>); })}
        {!unset && now?.long && now.long.blockers.length > 0 && <div><b>Blocked right now:</b> {now.long.blockers.join('; ')}</div>}
      </FindTrades>
      <WatchSectors />
      <DailyPick digits={dg} />
      <Fold id="found" title="Set-ups found" sum={newest ? `${setups.length} · newest ${newest.symbol}` : 'None yet'}>
        {setups.length > 0 && <div className="row"><span className="spacer" />{setups.length > 0 && <button onClick={async () => { if (await askConfirm('Clear the set-ups list?', 'Only the list is cleared.', 'Clear', true)) { await send('POST', '/api/setups/clear', {}); setD(d ? { ...d, setups: [] } : d); } }}>Clear</button>}</div>}
      {!setups.length && <div className="note">Nothing reported yet. Only grade A and B set-ups are listed, so most looks report nothing.</div>}
      {setups.map((s) => { const n = isShareSymbol(s.symbol) ? shareDigits(s.entry ?? s.invalidation ?? 1) : dg(s.symbol); return (
        <div key={s.id} className="card setup" onClick={() => setSymbol(s.symbol)} onContextMenu={(e) => marketMenu(e, s.symbol)} title={`Open ${s.symbol} on the charts`}>
          <div className="row"><b><MarketIcon name={s.symbol} />{s.symbol}</b><span className={`dirpill ${s.direction === 'long' ? 'buy' : 'sell'}`}>{s.direction.toUpperCase()}</span><span className="mono">{s.tf}</span><span className="spacer" />{s.sent && <span className="mono" title="This one was sent to your phone">SENT</span>}{s.grade ? <span className={`gradepill g${s.grade}`} title="From the fixed checklist, worked out by code">Grade {s.grade} · {s.met} of {s.of}</span> : <span className="quality" title="The AI's own quality score out of 100 (before the checklist existed)">{s.quality}</span>}</div>
          <b>{s.title}</b>
          <div>{s.summary}</div>{s.play && <PlayOut play={s.play} dir={s.direction} stop={s.invalidation} target={s.target} record={s.record} models={s.models} digits={n} />}{s.careful?.map((w) => <div key={w} className="warnline">{w}</div>)}
          <div className="row wrap mono">{s.entry !== undefined && <span>Entry area {s.entry.toFixed(n)}</span>}<span>Wrong at {s.invalidation?.toFixed(n)}</span>{s.target !== undefined && <span>Objective {s.target.toFixed(n)}</span>}</div>
          {s.checks && <Ticks checks={s.checks} />}
          {s.pic && <img className="aipic" title="Press to open full size" onClick={(e) => { e.stopPropagation(); setBig(`/api/chartpic?setup=${s.id}`); }} src={`/api/chartpic?setup=${s.id}`} alt="The entry chart as the AI saw it" />}
          <div className="row"><span className="mono">{formatTime(s.time, tz)}</span><span className="spacer" /><button title="Makes the picture and the words. You check them and press Post yourself" onClick={(e) => { e.stopPropagation(); setShare({ s, n }); }}>Share on X</button></div>
        </div>); })}
      </Fold>
      {all && !unset && (
        <Fold id="best" title={kind ? `${kind} matching your checklist` : all.status.on ? 'Every market, by your checklist' : 'Your favourites, by your checklist'} sum={top ? `${top.symbol} ${top.direction} · ${top.grade}` : 'None yet'}>
          {deskKind && <div className="row"><button title={wide ? `Back to ${deskKind} only, the market this workspace is about` : 'Look across every kind of market for a moment'} onClick={() => setWide(!wide)}>{wide ? `${deskKind} only` : 'Every market'}</button></div>}
          {kind && all.inSection && <div className="mono">{all.inSection.graded} {kind} {all.inSection.graded === 1 ? 'market' : 'markets'} graded · {all.inSection.trading} trading now</div>}
          {!kind && <div className="mono">{all.status.on ? `${all.status.markets} markets · ${all.status.graded} graded · ${all.status.ruledOut ?? 0} ruled out on trend · ${all.status.trading} trading now${all.status.passes ? '' : ` · first trip: ${all.status.doneThisPass} done`}` : 'Whole-account scan is off (Settings, Set-up checklist)'}</div>}
          {all.status.problem && <div className="note">{all.status.problem}</div>}
          {all.best.map((x) => (
            <div key={x.symbol + x.direction} className="row" style={{ cursor: 'pointer' }} onClick={() => showGrade(x.symbol, x.direction, true)} onContextMenu={(e) => marketMenu(e, x.symbol)} title={x.missing.length ? `Not met: ${x.missing.join('; ')}${x.blockers.length ? `. Blocked: ${x.blockers.join('; ')}` : ''}` : 'Every condition met'}>
              <b><MarketIcon name={x.symbol} />{x.symbol}</b><span className={`dirpill ${x.direction === 'long' ? 'buy' : 'sell'}`}>{x.direction.toUpperCase()}</span><b className="mono">{x.met} of {x.of}</b><span className="spacer" /><span className={`gradepill g${x.grade}`}>Grade {x.grade}</span>
            </div>))}
          {all.status.on && !all.best.length && <div className="note">{kind ? `No ${kind} market is graded and trading right now.` : 'Nothing graded yet. The first trip round every market takes a while.'}</div>}
          <div className="note">Press a market to open it with the reasons drawn on the chart. Plain code, no AI run used.{kind ? ` This workspace is about ${kind}, so only ${kind} is listed. Change that with Market on the workspace bar.` : ' The watcher starts each look from the top of this list.'}</div>
        </Fold>)}
      {mine.length > 0 && (
        <Fold id="waits" title="Levels the AI is waiting on" sum={String(mine.length)}>
          {mine.map((a) => (<div key={a.id} className="ev" style={{ cursor: 'pointer' }} onClick={() => setSymbol(a.symbol)} onContextMenu={(e) => marketMenu(e, a.symbol)}><span className="cur">{a.symbol}</span><span className="ev-t"><b className="mono">{a.price}</b> {a.note}</span></div>))}
        </Fold>
      )}
      <Fold id="grade" title="How the grade is worked out" sum={`${etf} entry`}>
        <div className="row wrap"><span>Entry chart:</span>{ENTRY_TFS.map((t) => <button key={t} className={etf === t ? 'on' : ''} title={`Grade ${symbol} for an entry on the ${t} chart`} onClick={() => setEtf(t)}>{t}</button>)}</div>
        <div className="row wrap"><span>What the AI sees:</span>{(['D', '4h', '1h', '15m', '5m'] as const).map((t) => <button key={t} className={see === t ? 'on' : ''} onClick={() => setSee(see === t ? '' : t)}>{t}</button>)}</div>
        {see && noPic && <div className="note">Pictures are drawn by the server, so they are not on this try-it site. On your own copy this shows the chart exactly as the AI sees it.</div>}
        {see && !noPic && <img className="aipic" key={symbol + see} onError={() => setNoPic(true)} title="Press to open full size" onClick={() => setBig(`/api/chartpic?symbol=${encodeURIComponent(symbol)}&tf=${see}`)} src={`/api/chartpic?symbol=${encodeURIComponent(symbol)}&tf=${see}`} alt={`${symbol} ${see} as the AI sees it`} />}
        <div className="note">A count of the conditions you ticked, worked out by plain code from finished candles, the same way every time. It does not say a trade will win. Reward against risk is added once there is a stop and a target. Your phone gets the best set-up of each look, from grade {sendFrom} up. Which conditions count is under Settings, Set-up checklist.</div>
      </Fold>
      {(d?.looks?.length ?? 0) > 0 && <Fold id="looks" title="Recent looks" sum={formatTime(d!.looks![0].time, tz)}>
        {d!.looks!.map((l) => (
          <div key={l.id} style={{ marginTop: 8 }}>
            <div className="row wrap mono"><span>{formatTime(l.time, tz)}</span><span>{l.what}</span><span className="spacer" /><b>{l.reported.length ? 'REPORTED' : 'Nothing reported'}</b></div>
            <LookText text={l.said} />
          </div>))}
        <div className="note">Every look is listed, including the ones that found nothing, with the AI's reason.</div>
      </Fold>}
      <Fold id="journal" title="The AI's own journal"><AiJournalCard /></Fold>
      <Fold id="types" title="The trade types"><TradeTypes /></Fold>
      <Fold id="watcher" title="Watcher settings" sum={on ? 'On' : 'Off'}>
        <div className="row wrap"><button onClick={toggle}>{on ? 'Switch the watcher off' : 'Switch the watcher on'}</button>{!on && <button disabled={busy} onClick={runNow}>{busy ? 'The AI is busy…' : 'Look once now'}</button>}</div>
        <div>{d ? `${d.watch.runsToday} of ${d.watch.maxPerDay} looks today` : '…'}, {hours}{d?.watch.open === false ? ' (outside those hours now)' : ''}.{d?.watch.instant ? ` ${d.watch.instantToday} of ${d.watch.instantPerDay} straight-away looks, taken the moment a market reaches the grade you are sent.` : ''}</div>
        {symbol && !symbol.startsWith('$') && <label className="row"><input type="checkbox" checked={only === symbol} onChange={(e) => { const yes = e.target.checked; setSettings((s) => { s.ai.watchOnly = yes ? symbol : ''; }); }} /> Keep the AI watcher on {symbol} only</label>}
        <div className="note">Your AI checks the markets that best match your checklist, in your sectors, top down, sets its own alerts at measured levels, and comes back when price gets there. The hours and how many looks a day are under Settings, AI agent.</div>
      </Fold>
      {share && createPortal(<ShareX s={share.s} digits={share.n} onClose={() => setShare(null)} />, document.body)}
      {big && <div className="aipicbig" onClick={() => setBig('')} title="Press anywhere to close"><img src={big} alt="The chart as the AI sees it, full size" /></div>}
      <div className="note">This is your AI, working from your rules. Change them under Settings, Set-up checklist, or write your own in Playbook. It can never place a trade. Its set-ups are a reading of the chart, for information only, not financial advice.</div>
    </div>
  );
}
