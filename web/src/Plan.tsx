// Trading plan: the owner's own rules, written once. Every order placed from the chart is checked against it first.
import { useEffect, useState } from 'react';
import { DEFAULT_PLAN, type PlanCheck, type TradingPlan } from '../../shared/plan';
import { SETUPS } from '../../shared/engine/backtest';
import { get } from './api';
import { setPlan, useStore } from './store';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ZONES = ['Australia/Brisbane', 'Australia/Sydney', 'Asia/Tokyo', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'UTC'];
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

/** The plan's verdict lines: what is broken first, then what is fine. */
export function PlanLines({ check }: { check: PlanCheck }) {
  if (!check.on) return null;
  return (
    <div className="plan-lines">
      {check.breaches.map((b) => <div key={b} className="plan-bad">✕ {b}</div>)}
      {check.passed.map((b) => <div key={b} className="plan-ok">✓ {b}</div>)}
    </div>
  );
}

export function PlanModal({ onClose }: { onClose: () => void }) {
  const saved = useStore((x) => x.plan), playbook = useStore((x) => x.playbook), watch = useStore((x) => x.settings.watchlist);
  const [p, setP] = useState<TradingPlan>(saved);
  const [markets, setMarkets] = useState(saved.markets.join(', '));
  const [checklist, setChecklist] = useState(saved.checklist.join('\n'));
  const [today, setToday] = useState<{ day: { tradesToday: number; lossPct: number; lossesInRow: number }; check: PlanCheck } | null>(null);
  const [done, setDone] = useState(false);
  const loadToday = () => get<typeof today>('/api/plan/today').then(setToday).catch(() => { /* older server */ });
  useEffect(() => { loadToday(); }, []);
  const up = (over: Partial<TradingPlan>) => { setP({ ...p, ...over }); setDone(false); };
  const num = (k: keyof TradingPlan, label: string, step: number, hint: string) => (
    <label className="setting" title={hint}>{label}<input type="number" step={step} min={0} value={String(p[k])} onChange={(e) => up({ [k]: Number(e.target.value) } as Partial<TradingPlan>)} /></label>
  );
  const names = [...SETUPS.map((s) => s.name), ...playbook.map((x) => x.title)];
  const save = () => {
    const next = { ...p, markets: markets.split(',').map((x) => x.trim().toUpperCase()).filter(Boolean), checklist: lines(checklist), setups: p.setups.filter((s) => names.includes(s)) };
    setPlan(next); setP(next); setDone(true); setTimeout(loadToday, 600);
  };
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <h2>Trading plan <button onClick={onClose}>Close</button></h2>
        <div className="note">Your own rules, written once while you are calm. Every trade you place from the chart is checked against them before it is sent, and the AI reads them before it describes a trade idea. Boobook does not write the plan for you, and none of this is financial advice.</div>
        <div className="card">
          <label className="check"><input type="checkbox" checked={p.on} onChange={(e) => up({ on: e.target.checked })} /> Use this plan</label>
          <label className="check"><input type="checkbox" checked={p.enforce} disabled={!p.on} onChange={(e) => up({ enforce: e.target.checked })} /> Refuse any order that breaks it (off = warn me, but let me decide)</label>
          {today?.check.on && (<>
            <b>Today so far</b>
            <div>{today.day.tradesToday} trade{today.day.tradesToday === 1 ? '' : 's'} sent from Boobook · account {today.day.lossPct > 0 ? `down ${today.day.lossPct.toFixed(2)}%` : 'not down'} · {today.day.lossesInRow} losing in a row</div>
            <PlanLines check={today.check} />
          </>)}
        </div>
        <div className="card">
          <b>What and when</b>
          <label className="setting">Markets I trade (commas between them, empty = any)<input value={markets} placeholder="US500, GER40, AUS200" onChange={(e) => { setMarkets(e.target.value); setDone(false); }} /></label>
          {watch?.length > 0 && <button onClick={() => { setMarkets(watch.join(', ')); setDone(false); }}>Use my favourites</button>}
          <div className="plan-row">
            <label className="setting">Trade from<input type="time" value={p.from} onChange={(e) => up({ from: e.target.value })} /></label>
            <label className="setting">until<input type="time" value={p.to} onChange={(e) => up({ to: e.target.value })} /></label>
            <label className="setting">in this time<select value={p.tz} onChange={(e) => up({ tz: e.target.value })}>{ZONES.map((z) => <option key={z} value={z}>{z.split('/').pop()!.replace('_', ' ')}</option>)}</select></label>
          </div>
          <div className="note">Leave both times empty to allow any hour. A window can run past midnight (22:00 until 02:00).</div>
          <div className="plan-row">{DAYS.map((d, i) => <label key={d} className="check"><input type="checkbox" checked={p.days.includes(i + 1)} onChange={(e) => up({ days: e.target.checked ? [...p.days, i + 1].sort() : p.days.filter((x) => x !== i + 1) })} /> {d}</label>)}</div>
        </div>
        <div className="card">
          <b>Risk and limits</b>
          <div className="plan-row">
            {num('riskPct', 'Most I risk on one trade (% of balance)', 0.25, 'Checked against the stop distance and size of each order')}
            {num('minRR', 'Smallest reward for the risk (0 = no rule)', 0.5, '2 means the target must be at least twice as far as the stop')}
          </div>
          <div className="plan-row">
            {num('maxTradesPerDay', 'Most trades in a day (0 = no rule)', 1, 'Counts orders sent from Boobook today')}
            {num('maxDailyLossPct', 'Stop for the day when down (% of balance, 0 = no rule)', 0.5, 'Measured from the first balance Boobook saw today')}
            {num('stopAfterLosses', 'Stop after this many losses in a row (0 = no rule)', 1, 'Counts trades closed today')}
          </div>
          <div className="note">The daily loss and the losing run are measured on the whole account, so the bot's trades count too. The trade count is only the orders you send from Boobook.</div>
        </div>
        <div className="card">
          <b>The setups I take</b>
          <div className="note">Tick the ones that are yours. Your own Playbook strategies are at the end of the list. The AI will tell you when an idea is not one of these.</div>
          <div className="plan-setups">{names.map((n) => <label key={n} className="check"><input type="checkbox" checked={p.setups.includes(n)} onChange={(e) => up({ setups: e.target.checked ? [...p.setups, n] : p.setups.filter((x) => x !== n) })} /> {n}</label>)}</div>
        </div>
        <div className="card">
          <b>Before every trade</b>
          <div className="note">One line each. You tick every line on the order ticket before the Send button works.</div>
          <textarea rows={5} value={checklist} onChange={(e) => { setChecklist(e.target.value); setDone(false); }} />
          <b>Anything else, in my own words</b>
          <textarea rows={5} value={p.rules} placeholder="For example: no trades in the first 5 minutes of a session. Move the stop to break-even at 1R. Never add to a loser." onChange={(e) => up({ rules: e.target.value })} />
        </div>
        <div className="dialog-buttons">
          <button onClick={() => { setP({ ...DEFAULT_PLAN, on: p.on }); setMarkets(''); setChecklist(DEFAULT_PLAN.checklist.join('\n')); setDone(false); }}>Start again from the example</button>
          <button className="primary" onClick={save}>{done ? 'Saved ✓' : 'Save plan'}</button>
        </div>
      </div>
    </div>
  );
}
