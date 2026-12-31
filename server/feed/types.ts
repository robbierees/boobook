import type { EventEmitter } from 'node:events';
import type { AmendChange, OrderPlan, VolumeRules } from '../../shared/orders';
import type { BotTrades, Candle, Depth, FeedStatus, SymbolInfo, Tf } from '../../shared/types';

/** Events: 'bar' (symbol, tf, candle), 'tick' (symbol, price), 'status' (), 'reconnected' (), 'trades-changed' () */
export interface Feed extends EventEmitter {
  mode: 'mock' | 'ctrader' | 'oanda' | 'crypto';
  /** True for a connection that only reads: the app then never offers to send, change or close an order. */
  viewOnly?: boolean;
  start(): Promise<void>;
  stop(): void;
  status(): FeedStatus;
  symbols(): Promise<SymbolInfo[]>;
  /** Up to `count` candles that start before `to` (Unix seconds), oldest first. Includes the forming candle. */
  history(symbol: string, tf: Tf, to: number, count: number, /** someone is looking at this now: goes ahead of background scans in the queue */ urgent?: import('./allowlist').Urgency): Promise<Candle[]>;
  subscribe(symbol: string, tf: Tf): void;
  unsubscribe(symbol: string, tf: Tf): void;
  /** The bot's open positions, waiting orders and recent fills. Read-only. */
  trades(): Promise<BotTrades>;
  /** Every fill from `from` up to `to` (Unix seconds), where the connection can look that far back. `more` = the list was cut short. Read-only. */
  fills?(from: number, to: number): Promise<{ fills: import('../../shared/history').Fill[]; more: boolean }>;
  /** A short code for the account in use, so two accounts' histories are never mixed. Undefined while not connected. */
  accountKey?(): string | undefined;
  /** The broker's depth of market for one market (best prices first). Read-only market data. */
  depth(symbol: string): Promise<Depth>;
  /** Set by the app from Settings. While false, every order message is refused before it reaches the broker. */
  trading: boolean;
  /** While true (and trading is true), trades placed outside Boobook may also be closed or changed. Off unless the owner switched it on. */
  manageOthers: boolean;
  /** The broker's overnight charge for holding a trade, where the broker publishes it. Read-only. */
  swap?(symbol: string): Promise<import('../../shared/positioning').SwapInfo | null>;
  /** A market's own weekly hours and holidays, where the broker gives them. Null when it gives none. Read-only. */
  tradingHours?(symbol: string): Promise<import('../../shared/sessions').TradingHours | null>;
  /** Current sell (bid) and buy (ask) price. */
  quote(symbol: string): Promise<{ bid: number; ask: number }>;
  /** The sell and buy price already streaming in, straight away, or nothing. Never asks the broker. */
  latest?(symbol: string): { bid: number; ask: number } | undefined;
  /** The same, for a background look at a market nobody is watching: lets go of it straight after. */
  peek?(symbol: string): Promise<{ bid: number; ask: number }>;
  /** What 1.0 of price movement on one unit of this market is worth in the account's currency. Null when it cannot be worked out. */
  moneyRate(symbol: string): Promise<import('../../shared/money').MoneyRate | null>;
  /** Smallest, largest and step size for a market, in units. */
  volumeRules(symbol: string): Promise<VolumeRules>;
  /** Sends one checked order. Resolves with what the broker answered. */
  placeOrder(plan: OrderPlan): Promise<{ status: string; positionId?: string; orderId?: string }>;
  /** Closes a position (or just `volume` units of it) or cancels a waiting order, only if Boobook placed it (label check). */
  closeOwn(id: string, volume?: number): Promise<{ status: string }>;
  /** Changes the stop and target of a trade, only if Boobook placed it (label check). */
  /** Anything left out of `change` stays as the broker has it when the message is sent, never as a screen remembers it. */
  amendOwn(id: string, change: AmendChange): Promise<{ status: string }>;
}
