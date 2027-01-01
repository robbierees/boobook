# Build on Boobook

Boobook is a base for your own trading desk. Your copy is yours to change for your own use (see LICENSE.md). This guide shows where everything lives and how to extend it, by hand or by handing the job to your own AI coding assistant.

You do not need to be a programmer for most of this. The usual way is: tell your AI assistant what you want, point it at this file, and let it make the change and run the checks.

## The quick loop

From the Boobook folder:

```bash
npm run typecheck   # checks the code makes sense
npm test            # runs every automated test (they should all pass)
npm run build       # rebuilds the screen
```

Then restart Boobook (stop it and start it again) and reload the browser page. On a rented server, run the installer again from your changed folder: it rebuilds and restarts, and keeps your data.

Work on **fake prices** while you build (Settings, **Use fake prices**; a new copy starts on real crypto prices). Everything works there, including a pretend account for orders, so nothing you break can touch a real account.

## Map of the code

| Folder / file | What it is |
|---|---|
| `shared/indicators/plugins/` | **One file per indicator.** Drop a new file here and it appears in the app. |
| `shared/indicators/api.ts` | The shape an indicator file must have (lines, levels, boxes, segments, marks). |
| `shared/indicators/math.ts` | Ready-made maths: averages, ATR, RSI and so on. |
| `shared/strategies/plugins/` | **One file per strategy.** Drop a new file here and it appears in the Back-test window and in the library the AI reads. |
| `shared/strategies/api.ts` | The shape a strategy file must have (when to get in, where the stop goes). |
| `shared/catalogue.ts`, `shared/indicators/info.ts` | The catalogue of every indicator and strategy that the AI reads, and the one-line descriptions of the older indicators. |
| `shared/engine/` | The measuring engine (swings, zones, trend lines, patterns), the back-tester, the outlook and the scanner. Plain code, no AI. |
| `shared/knowledge.ts` | The strategy library the AI reads. |
| `shared/plan.ts`, `shared/orders.ts` | Trading-plan checks and order safety checks. |
| `shared/drawtools.ts`, `shared/shapes.ts` | The drawing tools: the list, and the shape of each one as plain lines. |
| `shared/charttypes.ts`, `web/src/skins.ts` | The chart types: the sums for Renko, Kagi, line break, range bars and point and figure, and how the special ones are painted. |
| `shared/types.ts` | Settings, workspace and drawing shapes, and every default value. |
| `web/src/` | The screen. `App.tsx` (top bar and layout), `ChartPane.tsx` (one chart), `panels.tsx` (side panel and settings), `Desk.tsx` (workspaces and their add-ons), `Dashboard.tsx`, `theme.ts` (colour themes), `styles.css`. |
| `server/index.ts` | The small web server: every address the screen calls is listed here in one place. |
| `server/app.ts` | The app's brain: candles, replay, scanning, orders, saved state. |
| `server/feed/` | Where prices come from. `mock.ts` is fake prices, `ctrader.ts` is cTrader, `types.ts` is the contract a new broker must follow, `allowlist.ts` is the list of messages that may ever be sent to the broker. |
| `shared/insights.ts` | The maths behind Market read-outs: currency strength, seasons, mood, rotation and the economy gauges. Plain functions on finished candles, tested in `tests/insights.test.ts`. The server side is in `server/app.ts` (`strength`, `seasonsFor`, `mood`) and `server/economy.ts` (the economy's sources work like the news feeds: to add your own country's central bank, add one address builder, one parser and one branch there, with a test); share and fund lists for the screener and mood are in `shared/sharelists.ts` (add a list there and it appears in both menus) and their prices come from `server/shares.ts`; the add-on library's pack rules and built-in packs are in `shared/packs.ts` (to let packs carry a new kind of setting, add it to `PackParts`, `cleanPack` and `installPack` in `web/src/Library.tsx`, with a test), and the shared shelf is `library/community.json`; the screens are in `web/src/Insights.tsx`. To add a read-out: one function here, one method and address on the server, one panel and one line in `TABS`. |
| `shared/sharelists.ts`, `server/shares.ts` | Share lists and share charts. A share is a market named `$TICKER`; its daily candles come from the free share-price source, never the broker. |
| `shared/scans.ts`, `server/scans.ts`, `server/bigscan.ts` | Scheduled scans (a saved screener set-up on a timer, with phone alerts) and the whole-market share scan (exchange lists read in the background and kept on disk). |
| `shared/holdings.ts`, `shared/compare.ts`, `web/src/Extras.tsx` | The Holdings notebook, Compare markets, and the Set-up check and backup window. |
| `server/checkup.ts`, `shared/backup.ts` | What "Check my set-up" tests, and what goes into (and is kept out of) a backup file. Add a line to the check when you add a new connection. |
| `shared/sharedetails.ts`, `server/sharedetails.ts`, `web/src/ShareBits.tsx` | Share details (sources and field names are listed at the top of the first file) and the tag on a share chart. |
| `shared/holdings.ts` (`EXIT_RULES`, `exitFor`) | Exit rules for holdings. Add a rule to the list and a branch in `exitFor`; it appears in the Holdings window and the AI's tool. |
| `shared/growth.ts`, `shared/digest.ts`, `shared/watchlists.ts` | Account growth sums, the wording of the weekly digest, and named watchlists. The server parts (balance log, Saturday timer) are in `server/index.ts`. |
| `shared/sizing.ts`, `shared/dividends.ts`, `shared/csv.ts` | Position size sums, dividends for holdings (and their phone reminders), and the spreadsheet export. Their screens are in `web/src/Help.tsx` and `web/src/Extras.tsx`. |
| `web/src/notes.ts`, `web/src/Help.tsx` | Notes on a market (kept on the server under `marketNotes`), the shortcut sheet and the quick tour. |
| `server/watch.ts` (`push`, `deliver`, `retryWaiting`, `backupRequest`) | Phone messages: the retry queue and the backup channel. To add another channel (Telegram, email, Pushover), add a branch to `backupRequest`. |
| `shared/analytics.ts`, `web/src/Analytics.tsx` | The Analytics page: the sums (plain functions, finished candles only, tested on made-up markets in `tests/analytics.test.ts`) and the drawings. To add a question, add a function to the first, call it in `analytics()` in `server/app.ts`, and a `Section` to the second. Keep the rule that nothing under 30 cases is shown as a percentage. |
| `shared/profile.ts`, `server/marketbook.ts`, `web/src/AnalyticsMore.tsx` | Every market side by side: one row for each market the broker lists. The background scan (`server/gradescan.ts`) hands over the candles it has already read. To add a ranking, add its name to `RANKS` and its rule to `ranked()`. Tests in `tests/profile.test.ts` and `tests/before.test.ts`. |
| `shared/before.ts`, `web/src/BeforeTrade.tsx` | Before a trade: stop or target first, cost, effect on the account, and a bad day on today's trades. |
| `server/alerts.ts` | The alert checker: when each kind of alert goes off, tested in `tests/alerts-fixed.test.ts`. |
| `shared/course.ts`, `web/src/Learn.tsx` | The beginners' course. All the words, questions and sums are in the first file, so lessons can be changed or translated without touching the screen. Each hands-on exercise is one small component in the second. The pictures are in `web/src/LearnFigures.tsx`, the dated stretch of prices behind each one in `shared/coursescenes.ts`, and the real prices in `shared/coursedata.json` (made by `scripts/course-data.mjs`). The Beginner's chart is `web/src/LearnChart.tsx` and `shared/coursechart.ts`. Tests in `tests/course.test.ts` and `tests/coursechart.test.ts`. |
| `shared/screener.ts` | The screener's rules. Each rule is one line in `SCREEN_RULES` and one `hit(...)` line in `screenOne`; add both and it appears on the screen and in the AI's tool. Tests in `tests/screener.test.ts`. |
| `server/agent.ts` | The AI: the tools it may use, its instructions, and how it is started. |
| `server/watch.ts` | The watcher, alerts and phone notifications. |
| `tests/` | The automated tests. Add one whenever you add something. |
| `data/` | **Your** keys, drawings, settings and logs. Never share it, never put it in git. |

## Recipe 1: add your own indicator

Create a new file in `shared/indicators/plugins/`, for example `my-average.ts`:

```ts
import type { IndicatorPlugin } from '../api';
import { sma, toPoints } from '../math';

const plugin: IndicatorPlugin = {
  id: 'my-average',                       // unique, same as the file name
  name: 'My average',                     // what the Indicators window shows
  group: 'Trend',                         // heading: Structure, Levels, Volume, Trend, Momentum or Volatility
  about: 'The plain average of the last N closes. Price above it means the trend is up.', // one or two plain lines
  params: [                               // each one becomes a setting in the app, no extra code
    { key: 'period', label: 'Length', type: 'number', default: 30, min: 2, max: 500 },
    { key: 'color', label: 'Colour', type: 'color', default: '#ffd54f' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(2, Math.round(Number(params.period) || 30));
    const values = sma(candles.map((c) => c.close), n);
    return { lines: [{ name: `My average ${n}`, color: String(params.color), pane: 'main', points: toPoints(candles, values) }] };
  },
};
export default plugin;
```

Run the quick loop. The indicator is now in the Indicators window with its settings. Nothing else needs editing.

**The AI gets it too, with no extra work.** The AI inside Boobook has two tools that read this folder: `list_library` (every indicator and strategy, with its `about` line and settings) and `read_indicator` (works your indicator out on any market and timeframe and reads back its numbers, whether or not it is on the chart). So write `about` for a reader who has never seen the indicator: what it measures and how to read it. That line is what the AI goes on.

What `compute` may return (any mix): `lines` (on the chart with `pane: 'main'`, or in a panel under it with `pane: 'sub'`), `levels` (horizontal prices), `boxes` (shaded zones), `segments` (straight lines between two points), `marks` (small arrows on candles) and `guides` (fixed lines in the sub panel, such as 30 and 70).

Two rules that keep an indicator honest:

- **Never repaint.** The last candle may still be forming. Work from closed candles (`candles.slice(0, -1)`) for anything that draws a signal.
- **Need another timeframe?** Add `needs: () => ['D']` and read it with `other('D')`. Look at `prev-levels.ts` or `trendlines.ts` for examples.

Good files to copy from: `sma.ts` (simplest), `rsi.ts` (sub panel), `pivots.ts` (levels), `smc.ts` (boxes), `candle-patterns.ts` (marks).

**Your own drawing tool** takes three small steps. (1) Add its id to `DrawingType` in `shared/types.ts`. (2) Add one line to `shared/drawtools.ts`: name, group, what it does and how many clicks it needs. (3) Add a `case` to `shapeOf` in `shared/shapes.ts` that turns the clicked points into lines and labels. The tools window, its picture, picking it up with the mouse, saving, undo, colours and the phone all follow by themselves, and `tests/shapes.test.ts` tries every tool on the list, yours too.

If the lines your indicator draws for today come from **yesterday's** day or week candle (a yesterday's-high line, for example), set `wantsToday: true` on it, so alerts on those lines know that a new day has begun. Do not read the running day's own high, low or close.

## Recipe 2: add a workspace widget

Workspaces are screens made of widgets you drag, resize and fold (charts, depth, news, key levels, positioning, earnings and so on).

1. add your type name to `AddOnType` in `shared/types.ts` and to `ADDON_TYPES` in `shared/packs.ts`;
2. add it to the `ADDONS` list in `web/src/Desk.tsx` (name, a one-line description, default size);
3. write the widget in `web/src/Widgets.tsx` and add a `case` for it in `widgetBody` at the bottom. Copy a small one such as `CostsWidget` to start. It is handed `face` (`small`, `medium` or `large`) so it can show a headline when shrunk and the detail when big, and `symbol` if it follows the chart (add its type to `FOLLOWS_MARKET` for that);
4. the layout rules (12 columns, no overlaps) are in `shared/widgets.ts` and need no change.

If it needs data the screen does not have yet, add one address in `server/index.ts` that returns it and read it in the widget with `usePoll('/api/your-thing', seconds)`.

### Widgets that use an outside source

Positioning (the US regulator's weekly report), the fear index and the earnings calendar fetch from public sources in `server/outside.ts`. Each one is two small pieces: a function that reads the source's answer (`shared/positioning.ts`, `shared/earnings.ts`, with tests that use real answers) and a fetch with a kept copy so the source is not asked too often. To use a different provider, or add your own country's share market, write those two pieces for it. The ready-made share lists (ASX 50, US 50) are in `shared/sharelists.ts`: add your own market's list there and it becomes a choice. **Change how paper trades are scored.** The stop, target, time limit and caps are one line of numbers, `PAPER_RULES` in `shared/paper.ts`, and the scoring is `settlePaper` in the same file. Change them before you start collecting: results scored under different rules should not be mixed, so clear `data/paper.json` if you change them later. `tests/paper.test.ts` works each rule out by hand.

**Your own workspace template.** The ready-made workspaces for each market are plain data in `shared/desktemplates.ts`: a name, an optional market section, and a list of boxes `[widget, left column, top row, width, height]` on a grid 12 columns wide and 12 rows to a screen. Copy an entry, change the boxes, and it appears under "+ New workspace". `tests/desktemplates.test.ts` checks every template fills its first screen with no overlaps or holes, so run the tests after editing.

**Rates, yields and results.** `server/macro.ts` reads them from official sources and keeps the last answer. To add a country's yields, write a parser in `shared/yields.ts` and a line in `read`. To add a release, add one line to `MEASURES` in `shared/results.ts`: its calendar title, the official series and which month it is about. **Every December, add next year's dates** to `shared/banks.ts` (bank meetings) and `shared/specialdays.ts` (holidays), from the official pages named there.

**The ASX switch.** Everything that reads the ASX's website asks `asxOn()` first, which is the `asxAuto` setting and is off by default. Keep it that way in anything you add: `tests/asx-switch.test.ts` fails if a request slips through.

**Announcements from another exchange.** The ASX announcements widget and the results tracker are split so the exchange is one small part:
- `shared/announcements.ts` reads the ASX's list page into rows (`parseAnns`) and holds the headline match for drill results (`isDrill`). For another exchange (TSX-V, AIM, JSE), write a second reader that returns the same `Ann` rows, and add its address beside `ANN_LISTS`.
- `server/outside.ts` `announcements()` fetches and caches the lists; `/api/announcements` in `server/index.ts` serves them.
- `shared/drilltrack.ts` `followUp()` works out the price change after an announcement. It assumes Sydney time and a 4:10 pm close, and the route asks for prices as `CODE.AX`. Change those three things for another market.
- Before you trust a new reader, do what was done for the ASX one: compare its rows with the exchange's page, and compare a few price figures with a second price source.

**Check an outside source before you show it.** Two things are built but switched off because they have not passed a check:
- *Earnings calendar* (`EARNINGS_VERIFIED` in `web/src/Widgets.tsx`, and its line in the `ADDONS` list in `Desk.tsx`). The free date source was compared with five companies' own calendars and one was a day out. Turn it on only with a source you have checked against company announcements.
- *Overnight charges* in the Spread widget (`SWAP_VERIFIED`). The figures come from the broker, but units differ between brokers, so match a few against your broker's own symbol screen first.

If a source needs a key, store it the way the earnings key is stored in `server/setup.ts`: in the private keys file, never sent to the browser, never logged.

## Recipe 3: add a colour theme

Add an entry to `THEMES` in `web/src/theme.ts`. Keep text bright: Boobook is built so every label stays easy to read. Candle colours are separate, under Settings, Colours.

## Recipe 4: add your own strategy

A strategy is one file in `shared/strategies/plugins/`. It only says **when to get in and where the stop goes**. The back-tester does the rest the same way for every strategy: target as a multiple of the risk, time limit, cost per trade, one trade at a time, and the comparison with random entries.

For example `my-breakout.ts`:

```ts
import type { StrategyPlugin, StrategySignal } from '../api';

const plugin: StrategyPlugin = {
  id: 'my-breakout',                      // unique, same as the file name
  name: 'My 10-candle breakout',
  group: 'Breakout',                      // heading: Trend following, Breakout, Reversal, Mean reversion ...
  rule: 'A candle closes above the highest high of the 10 candles before it: buy at that close with the stop 2 ATR below. A close below the lowest low of the 10 candles before it: sell with the stop 2 ATR above.',
  about: 'A short-term breakout. Works in trends, loses in sideways markets.',
  signals: ({ candles: c, atr }) => {
    const out: StrategySignal[] = [];
    for (let i = 10; i < c.length; i++) {
      const before = c.slice(i - 10, i);
      if (c[i].close > Math.max(...before.map((k) => k.high))) out.push({ index: i, long: true, entry: c[i].close, stop: c[i].close - 2 * atr[i] });
      else if (c[i].close < Math.min(...before.map((k) => k.low))) out.push({ index: i, long: false, entry: c[i].close, stop: c[i].close + 2 * atr[i] });
    }
    return out;
  },
};
export default plugin;
```

Run the quick loop. The strategy is now in Tools, Back-test a strategy, under its heading, and the AI can find it with `list_library` and test it with `run_backtest`.

Rules that keep a strategy honest:

- **Never look ahead.** A signal at candle `i` may use candles `0..i` only. `tests/strategy-addons.test.ts` checks this for every file: the signals on the first 70% of the history must be the same ones the full history gives.
- **Write the rule out exactly** in `rule`: what must be true, where the entry is, where the stop is. The app shows that text to the user and the AI repeats it, so it must match the code.
- **Check it against its own rule.** In `tests/strategy-addons.test.ts`, add your rule to `RULES`, written again in the plainest way you can (no shared helpers). The test compares it with your file candle by candle. The test fails until you do, on purpose.
- **Check it against someone else's chart.** Matching your own rule is not enough: the rule itself can be wrong. Find a published page that shows the set-up on a named market and date, run yours on the same candles, and see whether it fires on the same day and side. Then add an entry to `STRATEGY_REFS` in `shared/references.ts` with the link, what you compared and where yours differs. It shows under the strategy in the Back-test window and the AI reads it. `tests/references.test.ts` fails until the entry is there, on purpose. If the page has no dated example, use `match: 'rule'` and say so.
- Set `ownTrend: true` if the rule has its own trend test or trades against the last move; the "only trade with the trend" switch is then ignored for it.
- A resting order (wait for price to come back to a level) is `resting: true` with `expires` (the last candle it may fill on). `shared/engine/backtest.ts` shows how the built-in order-block rule uses it.

Good files to copy from: `inside-bar.ts` (simplest), `golden-cross.ts` (uses an average), `prev-day-breakout.ts` (one trade a day), `turtle-soup.ts` (a reversal).

### Turning a TradingView (Pine) script into a Boobook file

You may only convert a script you wrote yourself or one whose licence allows it. Many public Pine scripts are "ideas only": you may read how they work and write your own version, but not copy the code.

1. Decide what it is. A script that **draws** (`plot`, `line.new`, `box.new`, `label.new`) becomes an indicator file (Recipe 1). A script that **trades** (`strategy.entry`, `strategy.exit`) becomes a strategy file (this recipe). Some are both: make two files that share the maths.
2. Carry the maths over. Pine runs once per candle with history behind it (`close[1]` is the candle before); here you loop over `candles` and use `c[i - 1]`. `ta.sma`, `ta.ema`, `ta.rsi`, `ta.atr`, `ta.highest`, `ta.lowest` are `sma`, `ema`, `rsi`, `atr`, `highest`, `lowest` in `shared/indicators/math.ts`; more are in `shared/indicators/extra.ts`. These follow TradingView's way of starting each average.
3. `input.int`, `input.float`, `input.bool` become entries in `params`. `request.security` (another timeframe) becomes `needs` and `other('D')`.
4. Pine's `strategy.exit` with a stop becomes the `stop` of the signal. Targets, time limits and costs are the back-tester's settings, not the file's.
5. **Prove it matches.** Put the same indicator on the same market and timeframe in TradingView and compare the last few values with Boobook's (the AI's `read_indicator` gives the numbers). For a strategy, compare the entry candles. `tests/zone-pine.test.ts` shows the strongest form of this: the original script carried over statement by statement and run beside the Boobook version on the same candles.

## Recipe 5: change what the AI knows and does

All in `server/agent.ts` and `shared/knowledge.ts`:

- **What it knows:** add entries to the strategy library in `shared/knowledge.ts`, or just write your own in the app under Tools, Playbook (no code needed).
- **What it can measure and test:** every indicator file and strategy file (Recipes 1 and 4). The AI finds them with `list_library`, reads any indicator's numbers with `read_indicator` and tests any strategy with `run_backtest`. Nothing to wire up.
- **What it can do:** each ability is one entry in `TOOL_DEFS` (its name, a description the AI reads, and its inputs) plus the code that answers it in `callTool`. Add a tool by adding both. Add a test in `tests/agent-tools.test.ts`.
- **How it behaves:** its standing instructions are in the same file. Edit them to change its style, its checklist or its limits.

The AI panel can run on two kinds of AI, chosen in Settings (`ai.provider`):

- `claude`: Claude Code is started as a separate program and reaches the tools through a standard tool bridge (`server/mcp-charts.mjs`, the Model Context Protocol).
- `other`: any service that speaks the OpenAI Chat Completions format (OpenAI, Gemini's compatible address, OpenRouter, Ollama, LM Studio). That loop is `server/agent-other.ts`, about 80 lines: it sends the same instructions and the same tool list, runs each tool the model asks for, and sends the result back. It refuses any tool that is not on the list.

Both paths call the same `callTool` in `server/agent.ts`, so a tool you add there works for every AI. To support an AI service with a different format, copy `agent-other.ts` and change the request and reply shapes.

## Recipe 6: connect your own broker

**What works out of the box:**

- any broker that offers **cTrader** accounts (Pepperstone, IC Markets, FxPro, Fusion Markets and many more), with orders if you switch them on. You only need the details in README.md section 2;
- **OANDA**: prices, candles, your balance, your open trades, and orders behind the Trading switch. It is built from OANDA's own documentation and tested against recorded sample answers, but **not yet proven on a real OANDA account**. Use a **practice account** first and check one small order end to end before trusting it. Details in README.md section 2b.

- **free crypto prices** with no account at all (`server/feed/crypto.ts`, Binance's public market data, view only). It is also the smallest example of a price source: about 170 lines, one allow-list of four read-only addresses, candles over REST and live candles over a WebSocket.

- **Capital.com**, **IG** and **Interactive Brokers** (both viewing only; Interactive Brokers needs Boobook on your own PC or Mac, not a rented server) and **MetaTrader 5** (any broker that offers it): ready-made files in `brokers/`, written from each company's own pages and **not yet proven on a real account**. `brokers/README.md` says what each needs;

- **Bitstamp**: real crypto prices with no account, as a drop-in file (`brokers/bitstamp.ts`). It is the smallest complete example of a broker file.

**Any other broker** with an API (for example Interactive Brokers, Alpaca or Binance) is **one file**. You drop it into the `data/brokers` folder and it appears in Settings, Connections by itself, with boxes for its keys, a Connect button and a check. No other file is touched, and updates to Boobook never touch yours.

**What the file says:** the broker's address, the keys it needs, the exact list of requests it may send, and short functions for markets, candles, prices and (if you want them) the account and orders. `brokers/mybroker.example.ts` is a complete one to copy, orders included. `server/feed/broker.ts` describes every part. For awkward brokers it also covers: limits on weekly price history (`scarce`), limits by the minute (`speed.minute`), sizes that must be asked for market by market (`more`), and orders that get a new number when they are changed. `brokers/capital.ts` and `brokers/ig.ts` use them.

**What Boobook does for every broker, so the file does not have to:** live moving candles, timeframes the broker does not have, reconnecting, speed limits, signing in again when a session ends, turning profit and loss into your own money, and keeping orders locked.

Steps:

1. Give your AI the message below. It writes `data/brokers/<name>.ts` from the broker's own official API pages.
2. Open **Settings, Connections**. Press **Look for new files** if it is not there yet. Type your **demo** account's details into its boxes. Never paste them into a chat.
3. Press **Check this connection**. It tests the connection, the market list, every timeframe, candle times, going back in time, bid and ask, live prices, the account, sizes, reconnecting, and that orders cannot get out while they are locked. You get a plain pass or fail and what to fix. It never places an order.
4. If something fails, copy that line to your AI, let it fix the file, and check again. No restart is needed: press **Connect** again to use the new version.
5. Press **Connect**.
6. **Orders, only if you want them:** switch **Trading** on, then press **Test orders on my demo account**. It places one waiting order and one real demo trade of the smallest size, moves a stop, cancels and closes, and checks the broker shows exactly what was asked. It refuses to run on a live account. Orders stay locked until this passes, and lock again if the file is changed.

**The limits of the check.** It proves the connection behaves on the day and the market you tested. It cannot promise every market, every order type or every bad moment. Start small.

**Files from other people.** A broker file is a small program that is given your broker's keys. Boobook refuses one that reaches outside its own checked list of requests, and never lets one move money in or out, but that guards against mistakes, not against somebody determined to do harm. Read it, or have your AI read it, before typing any keys.

**Your connection is yours.** Boobook gives you the contract, worked examples and the safety pattern. A connection you or your AI build, and any orders it sends, are your responsibility: see LICENSE.md and DISCLAIMER.md.

A broker that does not use web requests at all (a special socket protocol, for example) needs the longer way: a full adapter that follows `server/feed/types.ts`, with `server/feed/oanda.ts` and `tests/oanda.test.ts` as the example.

A message for your AI coding assistant:

```
Read AGENTS.md, BUILD-ON-IT.md (Recipe 6 and the safety lines), brokers/README.md, brokers/mybroker.example.ts and the comments at the top of server/feed/broker.ts.
Connect <broker name> to Boobook by writing ONE file: data/brokers/<name>.ts. Do not change any other file.
Use only the broker's official API documentation at <link>. Do not guess an address or a field name: if the documentation does not say, tell me.
Start VIEW-ONLY: leave out everything under ORDERS. Candle times must be when a candle starts, in UTC.
Never ask me for my keys. Tell me which ones I need, where the broker gives them out, and that I type them in Boobook under Settings, Connections.
Then tell me to press "Check this connection" and read you anything that fails.
Only when that passes and I ask for it, add orders. I will run the order test on a demo account myself.
```

### Your own AI program reading Boobook (MCP)

`server/reader.ts` is the full list of what an outside AI program may read, and `server/mcp-boobook.mjs` is the small program it starts. To share one more reading tool, add its name to `ONE` (about one market) or `ANY`. Keep it reading only: `tests/reader.test.ts` fails if anything that trades, alerts, draws or changes a setting gets on the list.

### Other data services (research tools, signal services, anything with a login)

Boobook does not ship connections to paid or private data services. If you subscribe to one, your own AI can wire it in, and it is yours to build and look after:

1. Ask the service what it offers for outside programs: an API, a webhook, a file export, or a connector for AI assistants. Read its terms first; many allow personal use only and forbid automated collection.
2. If it has an API, follow the pattern of `server/economy.ts` or `server/sharedetails.ts`: one small file that fetches, tidies and caches, one route in `server/index.ts`, and one panel or add-on to show it. Put its key in the private keys file through `server/setup.ts`, never in browser code.
3. If it only has a connector for AI assistants (some research services work this way), connect it to your AI assistant directly and let the assistant read both it and Boobook's own AI tools. No Boobook code is needed.
4. If it only lets you copy levels out by hand, paste them in as horizontal lines or use the drawing tools.

## The safety lines (please keep them)

These protect your money and your keys. Change them only if you fully understand what they guard:

1. **The AI has no order tool.** It can read, draw, alert and report. Do not give it one.
2. **Orders are off by default** and every order asks for confirmation. Boobook only changes or closes trades it placed itself, unless the owner also ticks "Let me close or change trades placed outside Boobook" in Settings, Trading (`trading.others`, off by default; the check is `canManage` in `shared/orders.ts`).
3. **`server/feed/allowlist.ts`** is the full list of messages that may be sent to the broker. Order messages are allowed only while trading is switched on. `tests/safety.test.ts` proves it: keep that test passing.
4. **Keys stay on the server.** They are never sent to the browser, never logged, never put in git. `data/` is ignored by git on purpose.
5. **The server listens on this computer only** (`127.0.0.1`). On a rented server it sits behind a sign-in. Do not open it to the internet without that.
6. **Never renew or re-authorise the broker token from code.** Paste a new one in Settings when it expires.

## Message to paste to your AI coding assistant

Copy this, fill in the last line, and give it to an assistant that can edit files on your computer (Claude Code, Codex, Gemini CLI, Cursor and similar):

```
I have a private charting app called Boobook in this folder. I am not a programmer.
Read BUILD-ON-IT.md and AGENTS.md first and follow them.

Rules:
- Make the smallest change that does the job, in the style of the files around it.
- Work on fake prices only. Do not connect to my broker, place trades or switch trading on.
- Never read, print or copy anything in the data folder, and never ask me for keys or passwords.
- Keep every safety line in BUILD-ON-IT.md. Do not give the AI an order tool.
- After each change run: npm run typecheck, npm test, npm run build. Fix what fails.
- Add or update a test for what you built.
- When you finish, tell me in plain words what you changed, which files, and how to see it in the app.

What I want: <describe it here, for example "an indicator that marks every inside bar", "turn my Pine script into a strategy file" or
"a workspace add-on that lists the biggest movers in my favourites">
```

## Keeping your changes when Boobook is updated

If you know git: keep your work on your own branch and merge new versions in. If you do not: keep a note of the files you added (new files in `shared/indicators/plugins/` never clash), copy them into the new folder after downloading it, and run the quick loop. Your `data` folder carries over as described in README.md.

## Not financial advice

Anything you build shows information. It does not know your situation and it can be wrong. See DISCLAIMER.md.
