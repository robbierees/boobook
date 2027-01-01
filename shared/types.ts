import type { ListGroup, NamedList } from './watchlists';
// Shared types used by the server, the browser app and the tests.

/** The timeframes brokers give, and any other number of minutes or hours, which Boobook builds itself (shared/timeframes.ts). */
export type Tf = `${number}m` | `${number}h` | 'D' | 'W' | 'M';
export const TFS: Tf[] = ['1m', '5m', '15m', '30m', '1h', '2h', '4h', 'D', 'W', 'M'];
/** How the candles are drawn. Only the look changes: every price, indicator and measurement still uses the real candles. */
export type ChartStyle = 'candles' | 'heikin' | 'bars' | 'line' | 'hollow' | 'volume' | 'highlow' | 'columns' | 'markers' | 'step' | 'area' | 'hlc' | 'baseline' | 'renko' | 'linebreak' | 'kagi' | 'pnf' | 'range';

/** One candle. `time` is the bar's start, in Unix seconds (UTC). `volume` is tick volume. */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SymbolInfo {
  name: string;
  description?: string;
  digits: number;
}

export interface Point {
  time: number; // Unix seconds
  price: number;
}

/** 'long' and 'short' are trade plans: points are [entry, stop, target]. They are drawings only; nothing is sent to the broker. */
export type DrawingType =
  | 'trend' | 'ray' | 'extended' | 'info' | 'angle' | 'hline' | 'hray' | 'vline' | 'cross' | 'channel' | 'regress' | 'flat'
  | 'disjoint' | 'pitch' | 'schiff' | 'mschiff' | 'inpitch' | 'fib' | 'fibext' | 'fibchan' | 'fibtime' | 'fibtimeext' | 'fibfan' | 'fibarc'
  | 'fibcircle' | 'fibspiral' | 'fibwedge' | 'pitchfan' | 'gannbox' | 'gannsq' | 'gannfix' | 'gannfan' | 'xabcd' | 'cypher' | 'abcd' | 'hs'
  | 'tripat' | 'drives' | 'ell5' | 'ellabc' | 'elltri' | 'ellwxy' | 'ellwxyxz' | 'cyclic' | 'cycles' | 'sine' | 'long' | 'short'
  | 'forecast' | 'barspat' | 'ghost' | 'sector' | 'avwap' | 'rangevp' | 'anchvp' | 'measure' | 'pricerange' | 'daterange' | 'rect' | 'rotrect'
  | 'circle' | 'ellipse' | 'tri' | 'path' | 'poly' | 'arc' | 'curve' | 'dcurve' | 'brush' | 'marker' | 'arrow' | 'bigarrow'
  | 'arrowup' | 'arrowdown' | 'text' | 'note' | 'pricenote' | 'pricelabel' | 'callout' | 'comment' | 'pin' | 'flag' | 'signpost' | 'table'
  | 'icon';

export interface Drawing {
  id: string;
  owner: 'user' | 'ai';
  origin?: 'ai'; // set when an AI drawing was kept by the user
  symbol: string;
  type: DrawingType;
  points: Point[]; // as many as shared/drawtools.ts says, in the order they were clicked
  text?: string;
  color?: string;
  width?: number;
  /** Broken lines instead of solid ones. */
  dash?: 'dash' | 'dot';
  /** Cannot be moved, rubbed out or cleared until it is unlocked. */
  locked?: boolean;
  /** Level lines, when they are not the tool's own. */
  levels?: number[];
  /** Channels and fibs: carries on to the right edge, or stops at its last click. Unset = the tool's own way (shared/lines.ts). */
  run?: boolean;
  createdTf: Tf;
  /** Your own name for it, in the drawings list. */
  name?: string;
  /** Switched off in the drawings list: kept, and any alert on it still works, but not shown. */
  hidden?: boolean;
  /** Timeframes this drawing shows on. Empty or missing = all timeframes. */
  showOn?: Tf[];
  // AI extras
  label?: string;
  reason?: string;
  score?: number;
  invalidation?: number;
  direction?: 'up' | 'down';
  measureId?: string;
  createdAt?: number; // Unix seconds
  replay?: boolean;
}

export interface IndicatorInstance {
  id: string; // unique instance id
  plugin: string; // plugin file id
  params: Record<string, number | string | boolean>;
  visible: boolean;
}

export interface PanelState {
  symbol: string;
  tf: Tf;
}

export interface Theme { primary: string; highlight: string; up: string; down: string; tint: string; accent: string }

/** One add-on (a tile) in a custom workspace. `w` is its width in twelfths of the screen, `h` its height in quarters. */
export type AddOnType = 'charts' | 'favourites' | 'markets' | 'depth' | 'scan' | 'screener' | 'strength' | 'seasons' | 'mood' | 'economy' | 'briefs' | 'news' | 'alerts' | 'drawings' | 'ai' | 'history' | 'outlook' | 'measure' | 'heat' | 'trades' | 'calendar' | 'headlines' | 'account' | 'scores' | 'orders' | 'watcher'
  | 'best' | 'checklist' | 'aipic' | 'looks' | 'sessions' | 'levels' | 'range' | 'plan' | 'size' | 'minichart' | 'movers' | 'journal' | 'notes' | 'corr' | 'vol' | 'hours' | 'costs' | 'cot' | 'earnings' | 'anns' | 'tracker' | 'paper' | 'happened' | 'banks' | 'yields' | 'results' | 'days' | 'handover' | 'beforeopen' | 'asxall' | 'asxetfs' | 'asxday' | 'divs';
/**
 * One widget on a screen. `x`, `y`, `w`, `h` are cells on a grid 12 columns wide with 12 rows to a screen height (see shared/widgets.ts);
 * a widget saved before dragging existed has no x and y, and its h counts quarter-screens. `symbol` pins it to one market
 * (left out, it follows the chart). `opt` holds the widget's own choices (a timeframe, a list), `text` a note's words.
 */
export interface AddOn { id: string; type: AddOnType; w: number; h: number; x?: number; y?: number; symbol?: string; /** folded to its title bar: the height to go back to when opened */ min?: number; opt?: Record<string, string>; text?: string }
/** The charts a workspace was showing, kept so each workspace has its own. */
export interface ChartSet { layout: Layout; panels: PanelState[]; split?: Split }
/** How many charts show at once. */
export type Layout = 1 | 2 | 4 | 6 | 8;
export const LAYOUTS: Layout[] = [1, 2, 4, 6, 8];
/** Where the dividers sit, as shares of the width and height. `cols` and `rows` are for three or more across or down. */
export interface Split { x: number; y: number; cols?: number[]; rows?: number[] }
/** A custom workspace: a named screen built from add-ons. */
export interface Desk { id: string; name: string; addons: AddOn[]; charts?: ChartSet; /** the kind of market this workspace is about ('' = any); lists on it show that kind only. Unset = guessed from the name */ section?: string; /** widgets cannot be moved, resized or closed while this is on */ locked?: boolean }

export interface Workspace {
  /** Custom workspaces, the one showing now (null = the built-in Charts screen) and the Charts screen's own charts. */
  desks?: Desk[];
  desk?: string | null;
  home?: ChartSet;
  layout: Layout;
  panels: PanelState[]; // at least 4 entries, more once 6 or 8 charts have been used; the first `layout` are shown
  /** The timeframe buttons along the top, when they have been changed. Includes your own, such as 45m. */
  tfBar?: Tf[];
  /** Big economic announcements marked along the bottom of the charts. On unless switched off. */
  newsMarks?: boolean;
  /** The line under each chart's title saying what the chart is doing. On unless switched off. */
  story?: boolean;
  linkSymbol: boolean;
  /** Show smoothed Heikin Ashi candles instead of the real ones (display only). */
  heikin?: boolean; // from before chartStyle existed; still read
  chartStyle?: ChartStyle;
  /** How big a brick or box is on the charts built from price, in average candles (1 unless changed), and how many blocks or boxes make a turn. */
  brick?: { times?: number; lines?: number; turn?: number };
  /** price scale where equal distances are equal per cent moves */
  logScale?: boolean;
  /** The small price box that follows the mouse over a chart (on unless switched off). */
  hoverBox?: boolean;
  /** The favourites running across the top. Off unless switched on: the list beside the charts has them all. */
  favStrip?: boolean;
  /** Line ends snap to nearby candle highs and lows, and to support and resistance. On unless switched off. */
  magnet?: boolean;
  /** Drawing tools on the bar beside the chart, the look each one starts with, and whether a tool stays in hand after use. */
  pins?: DrawingType[];
  penStyle?: Partial<Record<DrawingType, { color?: string; width?: number; dash?: 'dash' | 'dot'; levels?: number[]; run?: boolean }>>;
  keepTool?: boolean;
  /** Lessons finished in the beginners' course, and whether its tab along the top is put away. */
  learnt?: string[];
  hideLearn?: boolean;
  /** Which way of trading was closest to your answers in the course. */
  traderKind?: string;
  /** Your own drawings are hidden for now. */
  hideDrawings?: boolean;
  linkCrosshair: boolean;
  indicators: IndicatorInstance[];
  showAiLayer: boolean;
  showBotTrades: boolean;
  /** Where the dividers between charts sit, as a share of the width / height (0.5 = middle). */
  split?: Split;
  replay: { active: boolean; cursor: number } | null; // cursor = Unix seconds, data visible strictly before it
}

export interface Alert {
  id: string;
  symbol: string;
  kind: 'price' | 'drawing' | 'indicator' | 'move';
  price?: number;
  /** Indicator alerts: the rule, its timeframe, an optional number, and the last candle already checked. */
  cond?: import('./alerts').IndicatorCond;
  /** An alert on any indicator from the list (instead of `cond`), and a per-cent-move alert. */
  ind?: import('./alerts').IndRule;
  move?: import('./alerts').MoveRule;
  tf?: Tf;
  value?: number;
  lastBar?: number;
  /** when it was last switched back on */ armedAt?: number;
  /** the price it went off at */ hitAt?: number;
  /** which side of the price it was set on: for reading, not for checking */ dir?: 'up' | 'down';
  /** Share alerts only: the last daily close the server saw, so a cross is caught even across a restart. */
  seen?: number;
  drawingId?: string;
  /** Price alerts set on a buy or sell plan (`drawingId`): which of its lines this one stays on. */
  planPart?: 'entry' | 'stop' | 'target';
  note?: string;
  /** AI alerts: what has to happen on the 15-minute chart after the touch before a look is spent. */
  needs?: 'close_above' | 'close_below' | 'candle_done';
  /** Set on alerts the AI watcher made for itself. The AI can only change or remove these. */
  owner?: 'ai';
  active: boolean;
  triggeredAt?: number;
  /** Goes off again and again, at most once in this many minutes. Unset = once, then it stops. */
  again?: number;
  /** Stops by itself at this moment (Unix seconds). */
  until?: number;
  /** It reached `until` without going off. */
  expired?: boolean;
}
/** One line of the alert history: what went off, when, and at what price. */
export interface AlertHit { id: string; time: number; symbol: string; text: string; price?: number; owner?: 'ai' }

/** A set-up the AI watcher reported. Information only: nothing is ever traded from it. */
export interface WatchSetup { /** warnings from the user's own past losses, when it was reported */ careful?: string[]; id: string; time: number; symbol: string; direction: 'long' | 'short'; tf: string; quality: number; title: string; summary: string; entry?: number; invalidation?: number; target?: number;
  /** From the fixed checklist (shared/engine/grade.ts), worked out by code. */
  grade?: 'A' | 'B' | 'C'; met?: number; of?: number; rr?: number; checks?: { name: string; met: boolean; detail: string }[]; sent?: boolean;
  /** The trade type, worked out by code, with how that type has gone on paper and what the models say about this one (shared/playout.ts). */
  play?: import('./playout').Play; record?: string; models?: string[];
  /** A picture of the 15-minute chart as the AI saw it when it reported, kept on the server. */
  pic?: boolean }

export interface Settings {
  feedMode: FeedMode;
  defaultSymbol: string;
  watchlist: string[];
  /** The name of the list in `watchlist`, and your other named lists waiting to be switched to. */
  listName: string;
  otherLists: NamedList[];
  /** your own categories in the list in use */ listGroups: ListGroup[];
  timezone: string; // display timezone
  sessionTimezone: string; // exchange timezone for the cash session
  /** Countries on the economy read-out: two-letter codes, e.g. AU,US,GB */
  economyCountries: string;
  /** Everything from Yahoo Finance: share charts, whole-market share scans, company figures, reporting dates and the VIX. Off until the owner has read shared/yahoo.ts and switched it on. */
  companyYahoo?: boolean;
  /** When the plan before the ASX opens is written, HH:MM by Sydney's clock. */
  openPlanTime?: string;
  /** your own saved screens on the Screener page */ screens?: import('./scans').Screen[];
  /** Read the ASX's own website automatically: announcements, company pages and the company list. Off until the owner switches it on: the ASX's terms ask for its written permission first. */
  asxAuto?: boolean;
  /** The user's own share list for the screener and mood read-out: tickers as Yahoo Finance writes them, e.g. BHP.AX, AAPL. */
  shareTickers: string;
  /** Where the add-on library's shared shelf lives: a public GitHub repository, owner/name. Empty = the official one. */
  libraryRepo: string;
  sessionOpen: string; // HH:MM in sessionTimezone
  sessionClose: string;
  /** The countdown to the candle's close, under the price on each chart. */
  showTimer: boolean;
  showSession: boolean;
  /** fill the trade journal in from the account's own trades */ journalAuto: boolean;
  /** the past-losses check counts only trades opened since this moment (seconds); 0 = all of them */ lossesFrom: number;
  staleSeconds: number; // FEED DOWN after this many seconds without a price while market is open
  colors: { up: string; down: string; user: string; ai: string; session: string; bg: string; grid: string };
  showGrid: boolean;
  /** Colours of the app itself (not the candles). Text is always white. */
  theme: Theme;
  look: number; // bumped when the default look changes, so saved settings pick the new look up once
  alertSound: boolean;
  /** show a card on screen when something happens (the bell keeps the list either way) */
  noticePopups: boolean;
  alertVolume: number; // 0..1
  /** Phone notifications through the ntfy app. Off until the owner switches it on. The topic is a private random name made by the server. */
  push: { enabled: boolean; topic: string; alerts: boolean; news: boolean; scanEvents: boolean; /** one summary message each Saturday at digestTime (display timezone) */ digest: boolean; digestTime: string; /** optional second channel used when the first refuses a message: a Discord or Slack webhook address */ backupUrl: string };
  /** Placing trades by hand from a buy/sell plan. Off until the owner switches it on. The AI can never place trades. */
  trading: { enabled: boolean; maxRiskPct: number; maxOpen: number; /** also let the owner close or change trades placed outside Boobook (a bot, the broker's app) */ others?: boolean };
  ai: {
    model: string;
    /** 'claude' = Claude Code on this computer (or an Anthropic key). 'other' = any OpenAI-compatible service: ChatGPT, Gemini, OpenRouter, a local model. */
    provider: 'claude' | 'other';
    otherUrl: string;
    otherModel: string;
    maxDrawingsPerChart: number;
    /** Briefings: the AI writes a short morning brief on your favourites at this time each weekday, and a week in review on Saturday. Off until switched on. */
    brief: boolean;
    briefTime: string; // HH:MM in the display timezone
    weekReview: boolean;
    dailyRun: boolean;
    dailyRunTime: string; // HH:MM in sessionTimezone
    dailyRunSymbol: string;
    maxRunsPerDay: number;
    webAccess: boolean; // may the AI search and read the public web (never during replay)
    /** The watcher: the AI looks over the favourites by itself on a timer, sets its own alerts and reports set-ups. Off until switched on. */
    watch: boolean;
    watchEveryMinutes: number;
    watchMaxPerDay: number;
    /** The hours looks may be spent in (HH:MM, display timezone). The day's looks are spread evenly across them. Both empty = all day. */
    watchFrom: string;
    watchTo: string;
    /** Keep every look by itself on this one market. Empty = the best of the favourites. */
    watchOnly: string;
    /** The sectors every look stays inside (shared/watchsectors.ts). Empty = everywhere. */ watchSectors?: string[];
    /** One AI look a day that must name its best trade, on paper only, so it builds a record of its own picks. */ dailyPick?: boolean; /** HH:MM, display timezone */ dailyPickTime?: string; /** A second one for the Asian session, starting from what Wall Street did overnight. */ asiaPick?: boolean; asiaPickTime?: string;
    /** the saved screen whose matches the Watcher also looks through: its id, or '' */ watchScreen?: string;
    /** Wake the AI straight away when the background scan grades a market high enough to be sent. */
    watchInstant: boolean;
    /** Most of those straight-away looks in a day. */
    watchInstantPerDay: number;
  };
  /** The set-up checklist: which conditions count, and the lowest grade that is sent to the phone (A or B). */
  grade: { sendFrom: string; allMarkets: boolean; trendHigh: boolean; trendMid: boolean; structure: boolean; value: boolean; reference: boolean; confluence: boolean; trigger: boolean; session: boolean; reward: boolean };
  engine: {
    swingStrength: number; // bars each side
    atrPeriod: number;
    zoneTolAtr: number;
    lineTolAtr: number;
    minTouches: number;
  };
  scoring: {
    horizonBars: number; // bars after the call that decide the outcome
    targetR: number; // win = price moves this many R before the invalidation level is hit
    baselineSamples: number; // random levels per call
  };
  tokenFile: string; // server-side only path to the bot's key file. Never sent to the browser.
}

export const DEFAULT_SETTINGS: Settings = {
  feedMode: 'mock',
  defaultSymbol: 'AUS200',
  watchlist: ['AUS200', 'US500', 'JPN225', 'HK50'],
  listName: 'Favourites',
  otherLists: [], listGroups: [],
  timezone: 'Australia/Brisbane',
  sessionTimezone: 'Australia/Sydney',
  economyCountries: 'AU,US',
  companyYahoo: false, openPlanTime: '09:30',
  asxAuto: false,
  shareTickers: '',
  libraryRepo: '',
  sessionOpen: '10:00',
  sessionClose: '16:00',
  showTimer: true,
  showSession: false,
  journalAuto: true, lossesFrom: 0,
  staleSeconds: 30,
  colors: { up: '#2962ff', down: '#ffffff', user: '#ffd54a', ai: '#4fc3f7', session: '#b388ff', bg: '#000000', grid: '#1f1f1f' },
  showGrid: false,
  theme: { primary: '#2962ff', highlight: '#4cc9ff', up: '#3ee08f', down: '#ff6b81', tint: '#0c1a3d', accent: '#d4ff3a' },
  look: 5,
  alertSound: true,
  noticePopups: true,
  alertVolume: 0.6,
  push: { enabled: false, topic: '', alerts: true, news: true, scanEvents: false, digest: true, digestTime: '08:00', backupUrl: '' },
  trading: { enabled: false, maxRiskPct: 1, maxOpen: 3, others: false },
  ai: { watchOnly: '', model: 'sonnet', provider: 'claude', otherUrl: 'https://api.openai.com/v1', otherModel: 'gpt-4o', maxDrawingsPerChart: 6, brief: false, briefTime: '08:30', weekReview: false, dailyRun: false, dailyRunTime: '09:30', dailyRunSymbol: 'AUS200', maxRunsPerDay: 20, webAccess: true, watch: false, watchEveryMinutes: 60, watchMaxPerDay: 6, watchFrom: '07:00', watchTo: '23:00', watchInstant: true, watchInstantPerDay: 8, dailyPick: false, dailyPickTime: '18:00', asiaPick: false, asiaPickTime: '10:30' },
  grade: { sendFrom: 'A', allMarkets: true, /* blank on purpose: every person ticks their own conditions, and nothing is graded until they do */ trendHigh: false, trendMid: false, structure: false, value: false, reference: false, confluence: false, trigger: false, session: false, reward: false },
  engine: { swingStrength: 3, atrPeriod: 14, zoneTolAtr: 0.5, lineTolAtr: 0.25, minTouches: 2 },
  scoring: { horizonBars: 20, targetR: 1, baselineSamples: 20 },
  tokenFile: '', // blank = this copy's own private keys file (data/keys.env), filled in from Settings
};

export const DEFAULT_WORKSPACE: Workspace = {
  layout: 4,
  panels: [
    { symbol: 'AUS200', tf: 'W' },
    { symbol: 'AUS200', tf: 'D' },
    { symbol: 'AUS200', tf: '1h' },
    { symbol: 'AUS200', tf: '15m' },
  ],
  linkSymbol: true,
  linkCrosshair: true,
  indicators: [ // clean charts to start: trend lines, support and resistance only; the rest are one tick away under Indicators
    { id: 'trendlines', plugin: 'trendlines', params: {}, visible: true },
    { id: 'support-resistance', plugin: 'support-resistance', params: {}, visible: true },
    { id: 'ema20', plugin: 'ema', params: { period: 20, color: '#ffb74d' }, visible: false },
    { id: 'sessvwap', plugin: 'vwap', params: { color: '#f48fb1' }, visible: false },
    { id: 'pdhl', plugin: 'prev-levels', params: { day: true, week: true }, visible: false },
    { id: 'smc', plugin: 'smc', params: {}, visible: false },
  ],
  showAiLayer: true,
  showBotTrades: true,
  replay: null,
};

/** One of the bot's open positions or waiting orders, as cTrader reports it. Read-only. */
export interface BotPosition {
  id: string; kind: 'position' | 'order'; symbol: string; side: 'buy' | 'sell';
  volume: number; price: number; stopLoss?: number; takeProfit?: number; openedAt: number; orderType?: string; label?: string;
  /** the broker is moving the stop along behind the price */ trailing?: boolean;
  /** the first stop Boobook saw on this trade: what was risked, whatever the stop has been moved to since */ firstStop?: number;
  /** what 1.0 of price on one unit is worth in the account's currency */ rate?: number;
}
/** One executed deal (a fill). `closing` deals carry the entry price of the position they closed. */
export interface BotDeal { id: string; positionId: string; symbol: string; side: 'buy' | 'sell'; volume: number; price: number; time: number; closing: boolean; entryPrice?: number; /** what the broker says was made or lost, in the account's currency, before swap and commission */ profit?: number; /** the broker's own exchange rate for this fill, market currency to account currency */ rate?: number }
export interface BotTrades { positions: BotPosition[]; deals: BotDeal[]; at: number; balance?: number; /** the account's currency, such as AUD */ currency?: string; /** profit or loss of the open trades, when the broker reports it itself */ openProfit?: number; accountKind?: 'demo' | 'live' | 'pretend'; /** the broker keeps only one trade per market on this account */ netting?: boolean; /** where these trades live, so the journal never mixes two accounts up */ account?: string; /** the list of fills could not be read, or not all of it */ dealsMissing?: boolean }

/** Depth of market: the broker's resting buy and sell quotes for one market. Sizes are in units. View only. */
export interface DepthLevel { price: number; size: number }
export interface Depth { symbol: string; bids: DepthLevel[]; asks: DepthLevel[]; bid?: number; ask?: number; at: number; note?: string }

/** Where prices come from. `own-…` is a file in the brokers folder. */
export type FeedMode = 'mock' | 'ctrader' | 'oanda' | 'crypto' | `own-${string}`;
export interface FeedStatus {
  mode: FeedMode;
  /** the name of a drop-in broker connection */ name?: string;
  state: 'connecting' | 'live' | 'reconnecting' | 'down' | 'login-expired' | 'stopped';
  detail?: string;
  lastTickAt: number; // ms epoch
  /** the broker says its prices are delayed by 15 to 20 minutes */ late?: boolean;
  marketOpen: boolean;
  openSince?: number; // ms epoch: when the watched markets last opened, so the first quiet seconds after a daily break do not count as a fault
  stale: boolean;
}

/** One of the owner's own strategies or rules, written in the Playbook screen. The AI reads these before the built-in library. */
export interface PlaybookEntry { id: string; title: string; body: string; updatedAt: number }

/** A briefing the AI wrote: the morning brief or the week in review. */
export interface Brief { id: string; kind: 'day' | 'week'; time: number; text: string }

/** One in-app notification. `time` is in milliseconds. */
export interface Notice { id: string; time: number; title: string; body: string; /** a tap opens this page */ page?: 'beforeopen'; /** stays on screen until closed */ urgent?: boolean; /** what a tap opens: a set-up with its plan */ go?: NoticeGo; /** or the chart events it is about, with what to draw for each */ see?: NoticeSee[] }
export interface NoticeSee { symbol: string; tf: Tf; title: string; marks: { type: DrawingType; points: Point[]; label?: string; color?: string; text?: string }[] }
export interface NoticeGo { /** the entry chart; left out = 15-minute */ tf?: Tf; symbol: string; side: 'long' | 'short'; entry: number; stop: number; target?: number }
/** Gives a set of charts enough panels for its layout. New ones show the same market on timeframes that are not up yet. */
export function fitPanels(w: { layout: Layout; panels: PanelState[] }): void {
  const symbol = w.panels[0]?.symbol ?? 'AUS200';
  for (const tf of ['4h', '30m', '5m', '1m', '2h', 'M'] as Tf[]) { if (w.panels.length >= w.layout) return; if (!w.panels.some((p) => p.tf === tf)) w.panels.push({ symbol, tf }); }
  while (w.panels.length < w.layout) w.panels.push({ symbol, tf: '15m' });
}
