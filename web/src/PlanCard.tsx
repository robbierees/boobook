// The card for a selected buy or sell plan: what it would lose and make, what price is doing to it, and the way to send it.
import { MarketIcon } from './MarketIcon';
import { useEffect, useState } from 'react';
import { sizeFor } from '../../shared/money';
import { movePart, planNow, setMultiple, sizeWords, swingStop, usualGap, type PlanPart, type Side } from '../../shared/tradeplan';
import { TFS, type Drawing, type Tf } from '../../shared/types';
import { fetchCandles } from './api';
import { planOf } from './draw';
import { PastLossesPart } from './PastLosses';
import { useMoney } from './money';
import { flipPlan, followPlans, openTicket, planAlertsOn, togglePlanAlerts } from './plans';
import { removeDrawing, set, setRiskPct, toast, updateDrawing, useStore } from './store';

/** Per cent of the balance, which is how most people size a trade. The money goes beside it. */
const part = (x: number | undefined, balance: number | undefined) => (x !== undefined && balance ? `${((x / balance) * 100).toFixed(2)}%` : '–');
const money = (x: number, c?: string) => `${x.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${c ? ` ${c}` : ''}`;

/** A number you can type over. It only counts once you press Enter or leave the box, so half a number is never used. */
function NumBox({ label, value, digits, onSet, step }: { label: string; value: number | undefined; digits: number; onSet: (v: number) => void; step?: number }) {
  const [text, setText] = useState<string | null>(null), shown = value === undefined ? '' : value.toFixed(digits);
  const done = () => { const v = Number(text); if (text !== null && text.trim() && Number.isFinite(v) && v > 0 && v !== Number(shown)) onSet(v); setText(null); };
  return <label className="pc-num"><span>{label}</span><span className="pc-box">
    {step !== undefined && <button type="button" aria-label={`${label} down`} onClick={() => value !== undefined && onSet(value - step)}>−</button>}
    <input type="text" inputMode="decimal" aria-label={label} value={text ?? shown} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value.replace(',', '.'))} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); setText(null); } }} />
    {step !== undefined && <button type="button" aria-label={`${label} up`} onClick={() => value !== undefined && onSet(value + step)}>+</button>}
  </span></label>;
}

/** Always on the page: alerts set on a plan follow it when it is moved. */
export function PlanFollower() {
  const drawings = useStore((s) => s.drawings), alerts = useStore((s) => s.alerts), any = alerts.some((a) => a.planPart && a.active);
  useEffect(() => { if (!any) return; const t = window.setTimeout(followPlans, 600); return () => clearTimeout(t); }, [drawings, any]);
  return null;
}

export function PlanCard({ d }: { d: Drawing }) {
  const side = d.type as Side, buy = side === 'long', name = buy ? 'BUY' : 'SELL';
  const riskPct = useStore((s) => s.riskPct), balance = useStore((s) => s.botTrades?.balance), max = useStore((s) => s.settings.trading?.maxRiskPct ?? 10), trading = useStore((s) => !!s.settings.trading?.enabled);
  const digits = useStore((s) => s.symbols.find((x) => x.name === d.symbol)?.digits ?? 1), live = useStore((s) => s.prices[d.symbol]), alertOn = useStore((s) => planAlertsOn(s.alerts, d.id)), replay = useStore((s) => !!s.workspace.replay?.active);
  const m = useMoney(d.symbol), [small, setSmall] = useState(() => { const v = localStorage.getItem('cv.planSmall'); return v ? v === '1' : matchMedia('(max-width: 760px), (max-height: 500px)').matches; }), [more, setMore] = useState(false);
  const p = planOf(d); if (!p) return null;
  const f = (x: number) => x.toFixed(digits), put = (points: Drawing['points']) => updateDrawing(d.id, { points }), move = (part: PlanPart, v: number) => put(movePart(side, d.points, part, v, digits));
  const want = balance !== undefined ? (balance * riskPct) / 100 : undefined, size = sizeFor(want, p.risk, m.rate, m.step), lose = size ? size * p.risk * m.rate! : undefined, make = size ? size * p.reward * m.rate! : undefined, worth = size && live ? size * live * m.rate! : undefined;
  const now = live !== undefined && !replay ? planNow(side, d.points, live) : null;
  const state = !now ? '' : now.kind === 'past-stop' ? 'Out of date: price has already passed the stop' : now.kind === 'past-target' ? `Waiting: price is beyond your target now, and must ${now.way} ${f(now.away)} to reach ${f(p.entry)}` : now.kind === 'now' ? 'Price is at your entry now' : `Waiting: price must ${now.way} ${f(now.away)} to reach ${f(p.entry)}`;
  const stale = now?.kind === 'past-stop', nudge = Math.max(10 ** -digits, Number((p.risk / 20).toFixed(digits)));
  const shrink = (v: boolean) => { localStorage.setItem('cv.planSmall', v ? '1' : '0'); setSmall(v); };
  const stop = async (kind: 'swing' | 'usual') => {
    const c = await fetchCandles(d.symbol, d.createdTf, { count: 100 }).catch(() => null); if (!c?.length) { toast('The candles could not be read just now. Try again in a moment.'); return; }
    if (kind === 'usual') { move('stop', p.entry - (buy ? 1 : -1) * usualGap(c, p.entry)); return; }
    const v = swingStop(side, p.entry, c, digits); if (v === null) { toast(`No clear ${buy ? 'low below' : 'high above'} your entry on the ${d.createdTf} chart.`); return; }
    move('stop', v);
  };
  const sizeText = size ? sizeWords(size, m.lot) : size === 0 ? 'Too small to trade' : balance === undefined ? 'Needs your balance' : 'Needs an exchange rate';
  const all = !d.showOn?.length, toggleTf = (tf: Tf) => { const cur = all ? [...TFS] : [...d.showOn!], next = cur.includes(tf) ? cur.filter((x) => x !== tf) : [...cur, tf]; updateDrawing(d.id, { showOn: next.length === TFS.length ? [] : next.length ? next : [d.createdTf] }); };
  const send = trading ? <button className="pc-send" disabled={!p.valid || replay} title="Opens the order ticket. Nothing is sent until you press the send button there." onClick={() => openTicket(d.id, now?.kind === 'now')}>Review and send</button>
    : <button className="pc-send off" title="Opens Settings at the trading switch" onClick={() => openTicket(d.id)}>Switch trading on to send</button>;
  return (
    <div className={`plancard ${buy ? 'buy' : 'sell'}${small ? ' small' : ''}`} role="group" aria-label={`${name} plan for ${d.symbol}`}>
      <div className="pc-head"><span className="pc-side">{name}</span><b><MarketIcon name={d.symbol} />{d.symbol}</b><span className="spacer" />
        <button onClick={() => shrink(!small)} aria-expanded={!small}>{small ? 'Change' : 'Smaller'}</button><button aria-label="Close this card (the plan stays on the chart)" title="Close this card. The plan stays on the chart" onClick={() => set({ selected: null })}>✕</button></div>
      {state && <div className={`pc-state${stale ? ' err' : ''}`}>{state}</div>}
      {!p.valid && <div className="err">The stop or the target is on the wrong side of the entry.</div>}
      <div className="pc-sums">
        <div><span>If stopped you lose</span><b className="neg">{part(lose, balance)}</b>{lose !== undefined && <span>{money(lose, m.to)}</span>}</div>
        <div><span>At the target you make</span><b className="pos">{part(make, balance)}</b>{make !== undefined && <span>{money(make, m.to)}</span>}</div>
        {!small && <div><span>Size</span><b>{sizeText}</b></div>}
      </div>
      {!replay && <PastLossesPart symbol={d.symbol} side={side} small={small} />}
      {!small && <>
        <div className="pc-row pc-prices"><NumBox label="Entry" value={p.entry} digits={digits} step={nudge} onSet={(v) => move('entry', v)} /><NumBox label="Stop" value={p.stop} digits={digits} step={nudge} onSet={(v) => move('stop', v)} /><NumBox label="Target" value={p.target} digits={digits} step={nudge} onSet={(v) => move('target', v)} /></div>
        <div>The stop is {((p.risk / p.entry) * 100).toFixed(2)}% from your entry and the target is {((p.reward / p.entry) * 100).toFixed(2)}%.</div>
        <div className="pc-row"><span className="pc-name">Stop</span><button onClick={() => void stop('swing')}>{buy ? 'Below last low' : 'Above last high'}</button><button onClick={() => void stop('usual')} title="One and a half average candles away">Normal distance</button></div>
        <div className="pc-row"><span className="pc-name">Target</span><div className="seg" role="group" aria-label="Target, times the risk">{[1, 1.5, 2, 3].map((x) => <button key={x} className={Math.abs(p.rr - x) < 0.02 ? 'on' : ''} aria-pressed={Math.abs(p.rr - x) < 0.02} onClick={() => put(setMultiple(side, d.points, x, digits))}>{x}×</button>)}</div><span>{p.rr.toFixed(1)} times what you risk</span></div>
        <div className="pc-row"><span className="pc-name">Risk</span><div className="seg" role="group" aria-label="Risk, per cent of the balance">{[0.25, 0.5, 1, 2].filter((x) => x <= max).map((x) => <button key={x} className={riskPct === x ? 'on' : ''} aria-pressed={riskPct === x} onClick={() => setRiskPct(x)}>{x}%</button>)}</div>
          <NumBox label="or %" value={riskPct} digits={2} onSet={(v) => { if (v > max) toast(`Your limit in Settings is ${max}% a trade, so this is set to that.`); setRiskPct(Math.min(max, v)); }} />
          {want !== undefined && <NumBox label={`or ${m.to || 'amount'}`} value={want} digits={2} onSet={(v) => { const pct = (v / balance!) * 100; if (pct > max) toast(`Your limit in Settings is ${max}% a trade, so this is set to that.`); setRiskPct(Math.min(max, pct)); }} />}</div>
        {worth !== undefined && balance ? <div>The whole position is worth about {worth.toLocaleString('en-AU', { maximumFractionDigits: 0 })} {m.to || ''}, {(worth / balance).toFixed(1)} times your balance. The risk setting is shared by every plan.</div> : null}
      </>}
      <div className="pc-row pc-act">{send}<button className={alertOn ? 'on' : ''} aria-pressed={alertOn} title="Tells you when price reaches the entry, the stop or the target. The alerts move with the plan" onClick={() => togglePlanAlerts(d.id)}>{alertOn ? 'Alerts on' : 'Alert me'}</button>
        {!small && <><button onClick={() => flipPlan(d.id)}>Switch to {buy ? 'sell' : 'buy'}</button><button onClick={() => removeDrawing(d.id)}>Delete</button><button aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</button></>}</div>
      {!small && more && <div className="pc-row"><span>Show this plan on</span>{TFS.map((tf) => <button key={tf} className={all || d.showOn!.includes(tf) ? 'on' : ''} onClick={() => toggleTf(tf)}>{tf}</button>)}</div>}
    </div>
  );
}
