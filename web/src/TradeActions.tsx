// Buttons for one open trade: stop to entry, close half, trailing stop. Each asks first, and the server checks everything again.
import { canBreakEven } from '../../shared/orders';
import type { BotPosition } from '../../shared/types';
import { send } from './api';
import { askConfirm, toast, useStore } from './store';

type Reply = { ok: boolean; error?: string; closed?: number };
export const postOrder = (url: string, body: unknown) => send<Reply>('POST', url, body).catch((e) => ({ ok: false, error: String(e.message || e) }) as Reply);
/** An empty target box means "no target". The server only accepts that for a trade that has none. */
export const targetOf = (text: string) => (text.trim() === '' ? null : Number(text));

export function TradeActions({ p }: { p: BotPosition }) {
  const price = useStore((s) => s.prices[p.symbol]);
  if (p.kind !== 'position') return null;
  const what = `${p.side.toUpperCase()} ${p.volume} ${p.symbol} at ${p.price}`;
  const change = async (title: string, body: string, yes: string, more: { stopLoss?: number; trailing?: boolean }, done: string) => {
    if (!(await askConfirm(title, body, yes))) return;
    const r = await postOrder('/api/order/amend', { id: p.id, stopLoss: more.stopLoss ?? p.stopLoss, takeProfit: p.takeProfit ?? null, ...(more.trailing === undefined ? {} : { trailing: more.trailing }) });
    toast(r.ok ? done : `Not changed: ${r.error}`);
  };
  const be = canBreakEven(p, price), past = p.stopLoss !== undefined && (p.stopLoss - p.price) * (p.side === 'buy' ? 1 : -1) >= 0;
  return (<>
    <button disabled={!be} title={be ? 'Move the stop to your entry price, so this trade can no longer lose (apart from fees and slippage)' : past ? 'The stop is already at your entry or better' : 'Possible once price is past your entry'}
      onClick={() => change('Move the stop to your entry?', `${what}\nThe stop moves to ${p.price}. If price comes back there the trade closes at about what you paid, before fees and slippage.`, 'Move the stop', { stopLoss: p.price }, 'Stop moved to your entry')}>Break-even</button>
    <button title="Close half of this trade now at the market price and leave the rest running" onClick={async () => {
      if (!(await askConfirm('Close half of this trade now?', `${what}\nHalf is closed at the market price, rounded down to the broker's size steps. The rest keeps its stop and target.`, 'Close half', true))) return;
      const r = await postOrder('/api/order/close', { id: p.id, half: true });
      toast(r.ok ? `Close sent for ${r.closed} of ${p.volume}` : `Not done: ${r.error}`);
    }}>Close half</button>
    {p.trailing
      ? <button className="on" title="Your broker is moving this stop along behind the price. Press to leave it where it is now." onClick={() => change('Stop trailing?', `${what}\nThe stop stays where it is now and no longer follows the price.`, 'Stop trailing', { trailing: false }, 'The stop no longer trails')}>Trailing ✓</button>
      : <button disabled={p.stopLoss === undefined} title={p.stopLoss === undefined ? 'Set a stop first' : 'Let the stop follow the price. Your broker does this, so it works with Boobook closed.'} onClick={() => change('Let the stop follow the price?', `${what}\nThe stop starts at ${p.stopLoss} and keeps that distance behind the price${price !== undefined ? ` (about ${Math.abs(price - p.stopLoss!).toPrecision(4).replace(/\.?0+$/, '')})` : ''}. It only ever moves in your favour. Your broker does this, so it carries on with Boobook closed.`, 'Start trailing', { trailing: true }, 'The stop now trails the price')}>Trail stop</button>}
  </>);
}
