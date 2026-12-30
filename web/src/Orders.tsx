import { MarketIcon } from './MarketIcon';
import { useState } from 'react';
import { canManage, isOwn } from '../../shared/orders';
import { formatTime } from '../../shared/sessions';
import { TradeHistory } from './History';
import { EditStops, TradeActions, cash, worth } from './TradeActions';
import { marketMenu, openSettings, set, showTrade, useStore } from './store';

type Tab = 'open' | 'waiting' | 'closed';

/** The orders blotter: open trades, waiting orders and closed trades in one table. Your own Boobook trades can be changed or closed here when trading is switched on; the bot's are look-only. */
/** "+0.4R"; a move too small to show is plain 0.0R, never -0.0R. */
export function OrdersPanel({ onHide }: { onHide?: () => void } = {}) {
  const trades = useStore((s) => s.botTrades);
  const prices = useStore((s) => s.prices);
  const symbols = useStore((s) => s.symbols);
  const tradingOn = useStore((s) => s.settings.trading?.enabled);
  const tradingCfg = useStore((s) => s.settings.trading);
  const tz = useStore((s) => s.settings.timezone);
  const focus = useStore((s) => s.focusTrade);
  const [tab, setTab] = useState<Tab>('open');
  const [edit, setEdit] = useState<string | null>(null);
  const d = (sym: string) => symbols.find((x) => x.name === sym)?.digits ?? 2;
  const all = trades?.positions || [];
  const open = all.filter((p) => p.kind === 'position'), waiting = all.filter((p) => p.kind === 'order');
  const rows = tab === 'open' ? open : waiting;
  return (
    <div className={`orders${onHide && tab !== 'closed' && !open.length && !waiting.length ? ' empty' : ''}`} title="Results are in price points, and in money where the exchange rate is known. New trades are placed from a Buy or Sell plan drawn on a chart. Trades can be changed here only while trading is switched on in Settings. Trades placed outside Boobook need the second switch there as well.">
      <div className="subtabs">
        <button className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>Open trades ({open.length})</button>
        <button className={tab === 'waiting' ? 'on' : ''} onClick={() => setTab('waiting')}>Waiting orders ({waiting.length})</button>
        <button className={tab === 'closed' ? 'on' : ''} onClick={() => setTab('closed')}>History</button>
        {tradingOn && <button className="orders-new" title="Open an order ticket for the market on your chart: type the prices, or fill now at the market. Nothing is sent until you press the send button there." onClick={() => set({ orderFor: 'new' })}>+ New order</button>}
        {!tradingOn && trades?.accountKind && <button className="linkish trade-off" title="Trading from Boobook is switched off, so trades can only be looked at" onClick={() => openSettings('Trading')}>Trading is off. Turn it on in Settings</button>}
        <span className="spacer" />
        <span className="mono">{trades?.accountKind ? `${trades.accountKind} account` : ''}</span>
        {onHide && <button className="orders-hide" title="Hide this panel. Bring it back with Open trades on the bar at the bottom." onClick={onHide}>▾ Hide</button>}
      </div>
      <div className="orders-body">
        {tab !== 'closed' && (rows.length ? (
          <table>
            <thead><tr><th>Whose</th><th>Market</th><th>Side</th><th>Size</th><th>{tab === 'open' ? 'Entry' : 'Order price'}</th><th>Stop</th><th>Target</th><th>Now</th><th>{tab === 'open' ? 'Move' : 'Away'}</th><th>Opened</th><th /></tr></thead>
            <tbody>
              {rows.map((p) => {
                const mine = isOwn(p.label), can = canManage(p.label, tradingCfg), px = prices[p.symbol], n = d(p.symbol), dir = p.side === 'buy' ? 1 : -1;
                const move = px === undefined ? null : tab === 'open' ? (px - p.price) * dir : Math.abs(px - p.price);
                const money = tab === 'open' && px !== undefined ? worth(p, px) : undefined;
                return [
                  <tr key={p.id} className={`pick ${focus === p.id ? 'picked' : ''}`} aria-selected={focus === p.id} title="Click to show this on the charts: entry, stop and target. Click again to stop highlighting it." onClick={(e) => { if (!(e.target as HTMLElement).closest('button, input')) showTrade(p); }}>
                    <td><span className={`who ${mine ? 'my' : ''}`}>{mine ? 'MY' : 'OTHER'}</span></td>
                    <td><button className="linkish" title={`Show this on the charts: entry, stop and target`} onClick={() => showTrade(p)} onContextMenu={(e) => marketMenu(e, p.symbol)}><MarketIcon name={p.symbol} />{p.symbol}</button></td>
                    <td><span className={`dirpill ${p.side}`}>{tab === 'open' ? (p.side === 'buy' ? 'LONG' : 'SHORT') : `${p.orderType || 'order'} ${p.side}`}</span></td>
                    <td className="mono" data-l="Size">{p.volume}</td>
                    <td className="mono" data-l={tab === 'open' ? 'Entry' : 'Order price'}>{p.price.toFixed(n)}</td>
                    <td className="mono" data-l="Stop">{p.stopLoss !== undefined ? p.stopLoss.toFixed(n) : 'none'}{p.trailing ? ' ⇢' : ''}</td>
                    <td className="mono" data-l="Target">{p.takeProfit !== undefined ? p.takeProfit.toFixed(n) : 'none'}</td>
                    <td className="mono" data-l="Now">{px !== undefined ? px.toFixed(n) : '…'}</td>
                    <td data-l={tab === 'open' ? 'Move' : 'Away'} className={`mono ${tab === 'open' && move !== null ? (move >= 0 ? 'pos' : 'neg') : ''}`}>{move === null ? '…' : tab === 'open' ? `${move >= 0 ? '+' : ''}${move.toFixed(n)}` : move.toFixed(n)}{money !== undefined && !!trades?.balance && <> · <b title="Per cent of your balance">{money > 0 ? '+' : ''}{((money / trades.balance) * 100).toFixed(2)}%</b></>}{money !== undefined && <> · <b>{cash(money, trades?.currency)}</b></>}</td>
                    <td className="mono">{formatTime(p.openedAt, tz)}</td>
                    <td>{can && tradingOn ? (<span className="row trade-acts">
                      <TradeActions p={p} />
                      <button title="Type a new stop or target" onClick={() => setEdit(edit === p.id ? null : p.id)}>{edit === p.id ? 'Leave as is' : 'Change'}</button>
                    </span>) : can ? 'Trading is off' : <span title="Placed outside Boobook. Settings, Trading has a switch to let you close or change these here.">Placed elsewhere</span>}</td>
                  </tr>,
                  edit === p.id && (
                    <tr key={`${p.id}-edit`}><td colSpan={11}><EditStops p={p} onDone={() => setEdit(null)} /></td></tr>),
                ];
              })}
            </tbody>
          </table>
        ) : <div className="note">{tab === 'open' ? 'No open trades.' : 'No waiting orders.'}</div>)}
        {tab === 'closed' && <TradeHistory />}
      </div>
    </div>
  );
}
