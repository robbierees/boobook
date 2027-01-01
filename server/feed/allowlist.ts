// SAFETY: every message sent to cTrader must pass through guardOutgoing().
// By default only the view-only message numbers in ALLOWED_OUTGOING are allowed out. The order messages in
// TRADING_OUTGOING (place, cancel, close, change stop and target) are added ONLY while the owner has trading switched on in Settings.
// Everything else - account changes, token refresh - is always refused before it reaches the socket.
// Numbers and names are from the official cTrader Open API reference (help.ctrader.com/open-api).

export const ALLOWED_OUTGOING: Record<number, string> = {
  51: 'ProtoHeartbeatEvent', // heartbeat
  2100: 'ProtoOAApplicationAuthReq', // login (app)
  2102: 'ProtoOAAccountAuthReq', // login (account)
  2149: 'ProtoOAGetAccountListByAccessTokenReq', // login (find the account number for the token)
  2114: 'ProtoOASymbolsListReq', // symbols
  2116: 'ProtoOASymbolByIdReq', // symbol details
  2127: 'ProtoOASubscribeSpotsReq', // live prices
  2129: 'ProtoOAUnsubscribeSpotsReq',
  2135: 'ProtoOASubscribeLiveTrendbarReq', // live candle
  2136: 'ProtoOAUnsubscribeLiveTrendbarReq',
  2137: 'ProtoOAGetTrendbarsReq', // candle history
  // Added 28/12/2026 at the owner's request, to SHOW the bot's trades on the chart. Both only read:
  2121: 'ProtoOATraderReq', // account balance (read-only), added 28/12/2026 at the owner's request
  2124: 'ProtoOAReconcileReq', // read open positions and waiting orders
  2133: 'ProtoOADealListReq', // read past fills
  // Added 28/12/2026 at the owner's request ("add DOM"): depth of market. Market data only, nothing about the account changes.
  2156: 'ProtoOASubscribeDepthQuotesReq',
  2158: 'ProtoOAUnsubscribeDepthQuotesReq',
};

/**
 * Order messages. These are NEVER allowed unless the caller passes trading = true, which the feed only does while the
 * owner has switched trading on in Settings: place an order, cancel a waiting order, close a position, and change the
 * stop and target of a trade Boobook placed. Account changes and token renewal stay blocked always.
 * Added 28/12/2026 at the owner's request ("Yes, add real orders"). Numbers from the official OpenApiModelMessages.proto.
 */
export const TRADING_OUTGOING: Record<number, string> = {
  2106: 'ProtoOANewOrderReq',
  2108: 'ProtoOACancelOrderReq',
  // Added 28/12/2026 at the owner's request ("moving the stop after an order"): change the stop and target of a Boobook trade.
  2109: 'ProtoOAAmendOrderReq', // a waiting order's stop and target
  2110: 'ProtoOAAmendPositionSLTPReq', // an open position's stop and target
  2111: 'ProtoOAClosePositionReq',
};

/** Incoming messages the app reads. Everything else that arrives is dropped unread. */
export const HANDLED_INCOMING: Record<number, string> = {
  50: 'ProtoErrorRes',
  51: 'ProtoHeartbeatEvent',
  2101: 'ProtoOAApplicationAuthRes',
  2103: 'ProtoOAAccountAuthRes',
  2150: 'ProtoOAGetAccountListByAccessTokenRes',
  2115: 'ProtoOASymbolsListRes',
  2117: 'ProtoOASymbolByIdRes',
  2128: 'ProtoOASubscribeSpotsRes',
  2130: 'ProtoOAUnsubscribeSpotsRes',
  2131: 'ProtoOASpotEvent',
  2165: 'ProtoOASubscribeLiveTrendbarRes',
  2166: 'ProtoOAUnsubscribeLiveTrendbarRes',
  2138: 'ProtoOAGetTrendbarsRes',
  2122: 'ProtoOATraderRes',
  2125: 'ProtoOAReconcileRes',
  2134: 'ProtoOADealListRes',
  2155: 'ProtoOADepthEvent',
  2157: 'ProtoOASubscribeDepthQuotesRes',
  2159: 'ProtoOAUnsubscribeDepthQuotesRes',
  2126: 'ProtoOAExecutionEvent', // something changed on the account: re-read positions (read only)
  2132: 'ProtoOAOrderErrorEvent', // the broker refused an order
  2142: 'ProtoOAErrorRes',
  2147: 'ProtoOAAccountsTokenInvalidatedEvent',
  2148: 'ProtoOAClientDisconnectEvent',
  2164: 'ProtoOAAccountDisconnectEvent',
};

export const HISTORY_TYPES = new Set([2137]);

export class BlockedMessageError extends Error {
  constructor(public payloadType: unknown) {
    super(`BLOCKED: message type ${String(payloadType)} is not on the view-only allow list`);
  }
}

export interface OutMsg { clientMsgId?: string; payloadType: number; payload: Record<string, unknown> }

/** Throws unless the message is on the allow list. Returns the exact text to send. */
export function guardOutgoing(msg: OutMsg, trading = false): string {
  const has = (t: Record<number, string>) => Object.prototype.hasOwnProperty.call(t, msg.payloadType);
  if (!msg || typeof msg.payloadType !== 'number' || !(has(ALLOWED_OUTGOING) || (trading === true && has(TRADING_OUTGOING)))) {
    throw new BlockedMessageError(msg?.payloadType);
  }
  // the payload must not smuggle a different type
  const inner = (msg.payload as { payloadType?: unknown } | undefined)?.payloadType;
  if (inner !== undefined && inner !== msg.payloadType) throw new BlockedMessageError(inner);
  return JSON.stringify({ clientMsgId: msg.clientMsgId, payloadType: msg.payloadType, payload: msg.payload ?? {} });
}

/**
 * Rate limiter: at most `perSecond` sends in any rolling second. Three queues: urgent (a chart someone is looking at) always goes
 * first, then 'soon' (charts they are likely to open next), then the rest (background scans). Within a queue it is first come, first served. The total rate is the same either way.
 */
export type Urgency = boolean | 'soon';
export class RateLimiter {
  private stamps: number[] = [];
  private urgent: (() => void)[] = [];
  private soon: (() => void)[] = [];
  private normal: (() => void)[] = [];
  private running = false;
  constructor(private perSecond: number, private clock: () => number = Date.now, private sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), /** the stretch of time the limit is for, in ms */ private per = 1000) {}
  wait(urgent: Urgency = false): Promise<void> {
    return new Promise((go) => { (urgent === 'soon' ? this.soon : urgent ? this.urgent : this.normal).push(go); if (!this.running) void this.run(); });
  }
  private async run() {
    this.running = true;
    while (this.urgent.length || this.soon.length || this.normal.length) {
      const now = this.clock();
      this.stamps = this.stamps.filter((t) => now - t < this.per);
      if (this.stamps.length >= this.perSecond) { await this.sleep(this.per - (now - this.stamps[0]) + 1); continue; } // who goes next is decided after the wait
      this.stamps.push(now);
      (this.urgent.shift() ?? this.soon.shift() ?? this.normal.shift()!)();
    }
    this.running = false;
  }
}
