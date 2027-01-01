// Everything you can do to a trade: stop to entry, close half, trailing stop, new stop or target, close. Used by the trades panel, the Depth tab and the chart.
// Each asks first and sends only what is being changed; the server checks everything again against the trade as the broker has it.
import { useState } from 'react';
import { canBreakEven } from '../../shared/orders';
import type { BotPosition } from '../../shared/types';
import { send } from './api';
import { askConfirm, getState, loadTrades, toast, useStore } from './store';

type Reply = { ok: boolean; error?: string; closed?: number; size?: number; status?: string; unknown?: boolean };
const LOST = 'No answer came back, so this may or may not have gone through. Look at the trade below before trying again.';
/** Sends a change. If the answer is lost it says so, never "failed", and reads your trades again. */
export async function postOrder(url: string, body: unknown): Promise<Reply> {
  const r = await send<Reply>('POST', url, body).catch(() => ({ ok: false, unknown: true, error: LOST }) as Reply);
  if (r.unknown) loadTrades();
  return r;
}
const said = (r: Reply, done: string, no: string) => toast(r.ok ? done : r.unknown ? `Not sure: ${r.error}` : `${no}: ${r.error}`);
export const describe = (p: BotPosition) => `${p.side.toUpperCase()} ${p.volume} ${p.symbol} at ${p.price}`;
/** What a move from `from` to `to` is worth on this trade, in the account's own money. Undefined when the exchange rate is not known yet. */
export const worth = (p: BotPosition, to: number, size = p.volume) => (p.rate ? (to - p.price) * (p.side === 'buy' ? 1 : -1) * size * p.rate : undefined);
export const cash = (v: number | undefined, currency?: string) => (v === undefined ? '' : `${v >= 0 ? '+' : '-'}${Math.abs(v).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ''}`);
/** ", about −0.31% of your balance (-31.00 AUD)" for a sentence about a price; empty when it cannot be worked out. */
export const about = (p: BotPosition, to: number, size?: number) => { const v = worth(p, to, size); const b = getState().botTrades, m = cash(v, b?.currency); return v === undefined ? '' : b?.balance ? `, about ${v < 0 ? '−' : '+'}${Math.abs((100 * v) / b.balance).toFixed(2)}% of your balance (${m})` : `, about ${m}`; };

export async function closeTrade(p: BotPosition) {
  const order = p.kind === 'order', px = getState().prices[p.symbol];
  if (!(await askConfirm(order ? 'Take this waiting order away?' : 'Close this trade now at the market price?', `${describe(p)}${order || px === undefined ? '' : `\nPrice is ${px} now${about(p, px)} before fees.`}`, order ? 'Take it away' : 'Close the trade', true, order ? 'Leave it' : 'Keep it open'))) return;
  const r = await postOrder('/api/order/close', { id: p.id });
  said(r, order ? 'Order cancelled' : r.status === 'closed' ? 'Trade closed' : r.status === 'part-closed' ? 'Only part of it has closed so far. Check the trade below.' : 'Close sent to the broker', 'Not done');
}

export function TradeActions({ p }: { p: BotPosition }) {
  const price = useStore((s) => s.prices[p.symbol]);
  const [busy, setBusy] = useState('');
  if (p.kind !== 'position') return <button className="danger" onClick={() => void closeTrade(p)}>Cancel order</button>;
  const what = describe(p), run = async (name: string, fn: () => Promise<unknown>) => { setBusy(name); try { await fn(); } finally { setBusy(''); } };
  const change = (name: string, title: string, body: string, yes: string, more: { stopLoss?: number; seenStop?: number; trailing?: boolean }, done: string) => run(name, async () => {
    if (await askConfirm(title, `${what}\n${body}`, yes)) said(await postOrder('/api/order/amend', { id: p.id, ...more }), done, 'Not changed');
  });
  const be = canBreakEven(p, price), past = p.stopLoss !== undefined && (p.stopLoss - p.price) * (p.side === 'buy' ? 1 : -1) >= 0, off = busy !== '';
  const half = () => run('half', async () => {
    const h = await postOrder('/api/order/close', { id: p.id, half: true, check: true }); // asks what half would be; sends nothing
    if (!h.ok || !h.closed) { toast(h.error || 'Half cannot be worked out right now.'); return; }
    if (!(await askConfirm(`Close ${h.closed} of ${h.size}?`, `${what}\n${h.closed} is closed now at the market price${price !== undefined ? ` (${price}${about(p, price, h.closed)})` : ''}. The other ${Number((h.size! - h.closed).toFixed(6))} keeps its stop and target.`, `Close ${h.closed}`, true, 'Leave it'))) return;
    const r = await postOrder('/api/order/close', { id: p.id, half: true, seen: h.size });
    said(r, r.status === 'closed' ? `Closed ${r.closed} of ${h.size}` : `Close sent for ${r.closed} of ${h.size}`, 'Not done');
  });
  return (<>
    <button disabled={off || !be} title={be ? 'Move the stop to your entry price, so this trade can no longer lose (apart from fees and slippage)' : past ? 'The stop is already at your entry or better' : 'Possible once price is past your entry'}
      onClick={() => change('be', 'Move the stop to your entry?', `The stop moves${p.stopLoss !== undefined ? ` from ${p.stopLoss}${about(p, p.stopLoss)}` : ''} to ${p.price}. If price comes back there the trade closes at about what you paid, before fees and slippage.`, 'Move the stop', { stopLoss: p.price, seenStop: p.stopLoss }, 'Stop moved to your entry')}>{busy === 'be' ? 'Working…' : 'Break-even'}</button>
    <button disabled={off} title="Close half of this trade now at the market price and leave the rest running" onClick={half}>{busy === 'half' ? 'Working…' : 'Close half'}</button>
    {p.trailing
      ? <button className="on" disabled={off} title="Your broker is moving this stop along behind the price. Press to leave it where it is now." onClick={() => change('trail', 'Stop trailing?', 'The stop stays wherever your broker has moved it to and no longer follows the price.', 'Stop trailing', { trailing: false }, 'The stop no longer trails')}>{busy === 'trail' ? 'Working…' : 'Trailing ✓'}</button>
      : <button disabled={off || p.stopLoss === undefined} title={p.stopLoss === undefined ? 'Set a stop first' : 'Let the stop follow the price. Your broker does this, so it works with Boobook closed.'} onClick={() => change('trail', 'Let the stop follow the price?', `The stop starts at ${p.stopLoss} and keeps its distance behind the price${price !== undefined ? ` (about ${Math.abs(price - p.stopLoss!).toPrecision(4).replace(/\.?0+$/, '')})` : ''}. It only ever moves in your favour. Your broker does this, so it carries on with Boobook closed.`, 'Start trailing', { trailing: true }, 'The stop now trails the price')}>{busy === 'trail' ? 'Working…' : 'Trail stop'}</button>}
    <button className="danger" disabled={off} onClick={() => run('close', () => closeTrade(p))}>{busy === 'close' ? 'Working…' : 'Close'}</button>
  </>);
}

/** The boxes for typing a new stop and target. Says in words why the send button cannot be pressed. */
export function EditStops({ p, onDone }: { p: BotPosition; onDone: () => void }) {
  const [was] = useState({ sl: String(p.stopLoss ?? ''), tp: String(p.takeProfit ?? '') }); // as they were when the boxes opened
  const [sl, setSl] = useState(was.sl), [tp, setTp] = useState(was.tp), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const newStop = sl.trim() !== was.sl, newTarget = tp.trim() !== was.tp;
  const why = sl.trim() === '' ? 'Type a stop' : tp.trim() === '' && was.tp ? 'A target can be moved, not removed' : !newStop && !newTarget ? 'Change a price first' : (newStop && !(Number(sl) > 0)) || (newTarget && !(Number(tp) > 0)) ? 'Type a price' : '';
  const go = async () => {
    setErr('');
    const lines = [newStop ? `Stop: ${was.sl || 'none'} to ${sl}${about(p, Number(sl))} if it is hit` : '', newTarget ? `Target: ${was.tp || 'none'} to ${tp}${about(p, Number(tp))} if it is hit` : ''].filter(Boolean);
    if (!(await askConfirm(newStop && newTarget ? 'Change the stop and target?' : newStop ? 'Change the stop?' : 'Change the target?', `${describe(p)}\n${lines.join('\n')}`, 'Send the change'))) return;
    setBusy(true);
    const r = await postOrder('/api/order/amend', { id: p.id, ...(newStop ? { stopLoss: Number(sl), ...(was.sl ? { seenStop: Number(was.sl) } : {}) } : {}), ...(newTarget ? { takeProfit: Number(tp) } : {}) });
    setBusy(false);
    if (r.ok) { toast(newStop && newTarget ? 'Stop and target changed' : newStop ? 'Stop changed' : 'Target changed'); onDone(); } else setErr(r.error || 'Not changed.');
  };
  return (<span className="row edit-stops">
    <label>New stop <input type="number" step="any" value={sl} onChange={(e) => setSl(e.target.value)} /></label>
    <label>New target <input type="number" step="any" value={tp} onChange={(e) => setTp(e.target.value)} /></label>
    <button className="primary" disabled={busy || !!why} onClick={go}>{busy ? 'Sending…' : why || 'Send the change'}</button>
    {err && <span className="err">{err}</span>}
  </span>);
}
