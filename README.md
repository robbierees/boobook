# Boobook: your own copy

Boobook is a private charting desk you own: live broker prices, 18 chart types, 85 drawing tools, 150+ indicators, a trading plan, an order ticket and an AI that reads the chart with you. It runs on your own **Windows PC**, **Mac** or **rented cloud server**, and it is built to be changed: add your own indicators, screens and AI behaviour (see **BUILD-ON-IT.md**). Your copy is yours alone: your broker login, your AI key and everything you draw stay on your computer. Nothing is shared with whoever gave you this.

**Before you start:** Boobook is free for your own personal use, not for resale or re-publishing (see **LICENSE.md**), and it gives information only, not financial advice (see **DISCLAIMER.md**). Using it means you accept both.

There are three ways to run it. **A rented cloud server is highly recommended:** it never sleeps, so the AI watcher and your alerts keep working day and night, you can open Boobook from your phone or any computer, and its connection to your broker is steadier than home internet. A PC or Mac is fine for trying it out. **The exception is Interactive Brokers: use your own PC or Mac, because that connection does not suit a rented server.** Starting at home and moving to a server later is fine: one backup file carries your set-up across (**SERVER-GUIDE.md**, "Moving from your PC or Mac to the server"). Either way, let your own AI assistant help: give it **GIVE-THIS-TO-YOUR-AI.txt** and it walks you through every step.

| Where | Good for | Steps |
|---|---|---|
| **Windows PC** | The quickest start. Runs while the PC is on. | Section 1 below |
| **Mac** | The same, on a Mac. | Section 1b below |
| **Rented cloud server (recommended)** (Google Cloud, DigitalOcean, AWS Lightsail, Hetzner and others) | Best performance. Works from any computer or phone, and keeps watching while your own computer is off. | **SERVER-GUIDE.md** |

**Prefer to let your AI assistant do it?** Open **GIVE-THIS-TO-YOUR-AI.txt**, copy the message inside and paste it to ChatGPT, Gemini, Claude or whichever you use.

**It is your AI, not ours.** Boobook comes with no AI of its own. You connect yours with your own account, you give it your rules, and you can change or switch off any of it. The set-up checklist starts empty on purpose: nothing is graded, and the AI watcher does not run, until you tick your own conditions in **Settings, Set-up checklist**.

**New to trading?** Open **Learn** first. It has 30 short lessons on real, dated charts with pretend money, covering candles, indicators, risk, trend following and investing, a check on what kind of trader you might be, and a simple chart that adds one idea at a time.

## 1. Install on a Windows PC (about 5 minutes)

1. Nothing to install first. (Boobook needs a program called Node.js. If your PC does not have it, the installer fetches the official one from nodejs.org into the Boobook folder, checks it, and uses that. It does not change anything else on your PC.)
2. Get the Boobook folder onto your PC, somewhere you will keep it (for example `C:\Boobook`):
   - **From GitHub:** open https://github.com/robbierees/boobook , press the green **Code** button, then **Download ZIP**, and unzip it: open your Downloads folder, click the zip once, press **Extract all**, then **Extract**. Open the `boobook-main` folder, and the `boobook-main` folder inside it. You do not need a GitHub account.
   - **From a zip you were sent:** unzip it. The folder is called `Boobook`.
3. Double-click **Install Boobook** (not the one that starts with "Mac"). Windows warns about any program from the internet that has no paid-for certificate, and Boobook has none:
   - if the box says **"The publisher could not be verified"**, press **Run**;
   - if it is blue and says **"Windows protected your PC"**, press **More info**, then **Run anyway**.

   Only do this for a copy you got from the address above. It downloads what the app needs, builds it, and **opens Boobook in your browser** on **real, live crypto prices** from Binance's public data. No login and no key, and nothing can be traded on them. That is the whole install.

**Opening it again later** (pick whichever suits you):

- **Easiest:** say **y** when the installer asks whether Boobook should start by itself when you sign in. Then it is always ready: just open `http://127.0.0.1:4780` (bookmark it).
- **As its own app:** with Boobook open in Chrome or Edge, press the **Install** button at the right of the address bar. Boobook gets its own window and its own icon in the Start menu and taskbar, like any other app.
- **By hand:** double-click **Start Boobook** in the Boobook folder.

To close it completely, open a terminal in the Boobook folder and run `npm stop`.

## 1b. Install on a Mac (about 5 minutes)

1. Nothing to install first: if your Mac has no Node.js, the installer fetches the official one into the Boobook folder.
2. Get the Boobook folder (GitHub: green **Code** button, **Download ZIP**, then double-click the zip to unzip it). Move the folder somewhere you will keep it, for example Documents.
3. **Easiest:** double-click **Mac - Install Boobook** in the folder. (If the Mac says it cannot be opened, right-click it and choose **Open**. On newer Macs: **System Settings**, **Privacy & Security**, scroll down, **Open Anyway**.) Then skip to "Opening it again later". Or do it by hand: open **Terminal** (press Cmd+Space, type `Terminal`, press Return).
4. Type `cd ` (the letters c and d, then a space), **drag the Boobook folder onto the Terminal window**, and press Return.
5. Type this and press Return:

   ```bash
   bash install-mac.sh
   ```

   It downloads what the app needs, builds it, and **opens Boobook in your browser** on **real, live crypto prices** from Binance's public data. No login and no key, and nothing can be traded on them. That is the whole install.

**Opening it again later:** say **y** when the installer asks whether Boobook should start by itself when you sign in, and it is always ready at `http://127.0.0.1:4780`. In Chrome, use the menu, **Cast, save and share**, **Install page as app** to give it its own window and Dock icon. Or double-click **Start Boobook** in the Boobook folder (the first time, right-click it and choose Open).

## Starting and stopping by command (Windows, Mac and Linux)

From the Boobook folder, in PowerShell or Terminal:

| Command | What it does |
|---|---|
| `npm start` | Starts Boobook if it is not running and opens it |
| `npm stop` | Stops it |
| `npm run autostart` | Starts it by itself every time you sign in |
| `npm run autostart-off` | Stops doing that |

Everything below (broker, AI, things to know) is the same on Windows and Mac. On a Mac your keys live in `data/keys.env` inside the Boobook folder.

### Getting a newer version later

**The easy way: ask your AI.** Open **UPDATE-WITH-YOUR-AI.txt** in this folder, copy the text under the line and paste it to your AI assistant. It backs up your data, brings in the new version, keeps any changes you have made, runs the tests and starts Boobook again. There is no update button on purpose: an AI can merge your own changes, a button cannot.

By hand: download the ZIP again (or get the new zip you were sent), then copy your old **data** folder into the new folder before running **Install Boobook.cmd** again. Your keys, drawings and settings live in `data`, so nothing is lost. If you know git, `git clone` and `git pull` work too: run `npm install` and `npm run build` after each pull.

## 2. Connect your broker (real prices)

**No broker yet? Stay on the free crypto prices.** Boobook starts on them. (To come back to them later, open **Settings** and press **Free crypto prices (no broker)**. To try the order ticket with a pretend account, press **Use fake prices**.) They are real, live Bitcoin, Ethereum and several hundred other crypto markets from Binance's public price data. No account, no key, nothing to sign up for. It is view only: there is no account behind it, so there is nothing to trade. (Binance's public data is not reachable from every country. If Boobook says it is not available from your region, use a broker instead.)

Out of the box Boobook talks to **cTrader** accounts (Pepperstone, IC Markets, FxPro and other cTrader brokers) and to **OANDA** (section 2b). **Capital.com, IG, Interactive Brokers and MetaTrader 5** (Vantage, Pepperstone, IC Markets and others) have ready-made connections in **Settings, Connections**. They are written from each company's own published pages but not yet proven on a real account, so start with a demo account and press **Check this connection**. What each one needs is in **brokers/README.md**. **Using a different broker?** Any broker with an API can be added with **one file**, which your AI can write: see **BUILD-ON-IT.md**, Recipe 6, for the message to give it. Drop the file into `data/brokers` and the broker appears in Settings by itself. **Check this connection** then tests it and gives a plain pass or fail, and a separate test on a demo account has to pass before it can place any order. Until then Boobook runs on fake prices. **Interactive Brokers only works when Boobook runs on your own PC or Mac, not on a rented server.**

For cTrader: You need four things, all from your own cTrader login:

1. Go to https://openapi.ctrader.com and sign in with your cTrader ID.
2. Open **Applications** and press **Add new app**. Describe it honestly (for example "personal charting on my own account") and press **Save**. cTrader reviews new apps and emails you when it is approved.
3. On the Applications page press **View** under Credentials. Copy the **Client ID** and **Client Secret**.
4. Press **Playground** next to your app, choose the scope (choose "trading" only if you want to place orders from Boobook, otherwise "accounts"), and press **Get token**. Copy the **access token**.
5. In Boobook open **Settings**. In **Connections** paste the Client ID, Client Secret and access token, type your **account number** (the number shown in cTrader), choose Demo or Live, and press **Save**.
6. Just below, press **Connect to cTrader (real prices)**.

The access token lasts about 30 days. When Boobook shows **LOGIN EXPIRED**, repeat step 4 and paste the new token in Connections.

Start with a **demo** account.

## 3. Switch on the AI (optional)

The AI panel, Analyse button and the Watcher need two things:

1. **Claude Code**, the program that runs the AI. The installer offers to add it for you.
2. **Your own AI key.** Either sign in to Claude Code once (open a terminal, type `claude`, then `/login`), or get an API key from https://console.anthropic.com and paste it into **Settings, Connections, AI key**. API keys are pay-as-you-go: every AI run costs a little.

The AI can read charts, draw, set its own alerts and report set-ups. It can never place or change a trade.

**Then give it your rules.** It is your AI, so you decide what it looks for:

- **Settings, Set-up checklist:** tick the conditions that matter to you. It starts empty, and nothing is graded or sent to your phone until you choose. Grades only count your own ticks. They are not tips, and they do not say a trade will win.
- **Playbook:** write your own rules in plain words. The AI puts these first.
- **Settings, AI agent:** how often it looks, when, and how many runs a day. Everything automatic is off until you switch it on.
- **BUILD-ON-IT.md:** how to change how the AI itself behaves, with your own AI assistant doing the work.

### Let your own AI program read Boobook (MCP)

MCP is a standard plug that lets an AI program look things up in another program. With it on, you can ask Claude on your computer "what level is gold near?" or "show me the daily chart of AUDUSD" and it looks at your Boobook instead of guessing.

1. In Boobook open **Settings, Connections** and press **Switch it on** under **Let your own AI read Boobook**.
2. Copy the text it shows into your AI program. The steps are beside it.

It can only read. It cannot trade, set alerts, draw or change a setting. Your balance, trades and journal stay hidden unless you press **Also share my account**. It works for a copy of Boobook on the same computer as your AI program, not for one on a rented server.

### Using a different AI (ChatGPT, Gemini, a local model)

Boobook's AI panel is not tied to Claude. Any AI service that speaks the common "OpenAI-compatible" format works, and you do not need Claude Code for it:

1. Get an API key from the AI service you use.
2. In Boobook: **Settings**, **Connections**, the **Another AI** card. Paste the key and press **Save AI key**. (A model running on your own computer with Ollama needs no key.)
3. In **Settings**, under **AI agent**, set **AI provider** to `other`, then fill in **Other AI: address** and **Other AI: model name**:

| Service | Address | Example model name |
|---|---|---|
| OpenAI (ChatGPT models) | `https://api.openai.com/v1` | `gpt-4o` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-pro` |
| OpenRouter (many models, one key) | `https://openrouter.ai/api/v1` | `openai/gpt-4o` |
| Ollama on your own computer | `http://127.0.0.1:11434/v1` | `llama3.1` |

Model names change often: use whichever current model your service lists, and pick one that supports "tool calling" (most large ones do). The other AI gets exactly the same chart tools as Claude and the same daily run limit, and it also can never place a trade. Two honest limits: web search is a Claude-only extra, and small local models are noticeably worse at reading charts than the large paid ones. To go back, set **AI provider** to `claude`.

## 2b. OANDA instead

Boobook can read prices, candles, your balance and your open trades from an OANDA account, and place orders there once you switch Trading on.

1. Open a free **practice** account at oanda.com (or use your live one later).
2. Sign in to your OANDA account on the web, open **My Services**, then **Manage API Access**, accept the API agreement and press **Generate** to make a personal access token. Copy it straight away: OANDA shows it only once.
3. Note your **account number**. It looks like `101-011-1234567-001` (v20 accounts only).
4. In Boobook: **Settings**, the **OANDA** card. Paste the token and the account number, choose Practice or Live, and press **Save OANDA details**.
5. Press **Connect to OANDA (real prices)**.

Orders work the same way as with cTrader: off until you switch **Trading** on in Settings, and Boobook only changes or closes trades it placed itself (it tags them "Boobook") unless you also tick the box in Settings that lets you close or change trades placed elsewhere. The OANDA connection is built from OANDA's own documentation and tested against recorded sample answers, but **not yet proven on a real OANDA account**. Use a **practice account** first and check one small order end to end before trusting it. If your OANDA account is linked to MetaTrader 4, do not switch Trading on: OANDA says tags must not be used on MT4 accounts.

OANDA uses its own market names, such as `EUR_USD` and `AU200_AUD`. Boobook's usual names (AUDUSD, AUS200, US500 and so on) still work where OANDA has the same market. Only one broker is connected at a time: switch between them in Settings, Price feed.

Treat the token like a password. To cancel it, press **Revoke** on the same OANDA page.

## 3a. Our own indicators

Five of our own sit at the top of the Indicators window. They show you what price has done; you make the call. We tested following the last three blindly against picking at random, on years of past candles, and none did better, so treat them as things to read and not as signals.

- **Push:** bars under the chart. Above the middle buyers are pushing price, below it sellers are, and taller is stronger. A bright bar is a candle that is big for that time of day. Press **Watch how Push works** to see it played on your own chart's candles.
- **Breaks and retests:** what price did after closing through each recent high and low: came back, retest held, or kept going.
- **Trend agreement:** one line, green when this chart and the slower ones all point up, red when they all point down, white when they disagree.
- **Held levels:** support and resistance zones with their record, such as "held 5 of 6", counted on where candles closed and not on touches.
- **Day stretch:** how far today has gone from its open beside what was normal by the same hour over the last 60 days.

## 3b. Trend-following tools

For people who trade trends on daily and weekly charts (the Australian chartist style: get in when a trend proves itself, stay in until it actually ends), the **Indicators** button has a trend-following set under **Trend**:

- **Trend filter (long average):** one long average, green above and red below. The usual rule: only buy while price is above it.
- **Band breakout (trend start and end):** marks where a long trend starts (a close through a wide band) and where it ends (a close back through a closer band).
- **Percentage trailing stop:** a stop that trails the highest close by a set percentage and never moves back.
- **Moving-average ribbon:** a quick group and a slow group of averages. Fanned out and apart means a strong trend.
- **Straight-line trend:** the best-fit line through recent closes, green while rising and red while falling.
- **Trend score (0 to 100):** five plain checks rolled into one number. 80 or more is a strong up-trend.

These sit beside the ones already there: Supertrend, Donchian channel, Chandelier exit, Parabolic SAR, Ichimoku, ADX, Aroon and the moving averages. They show what the rules say. They are not advice, and trend-following rules lose money in sideways markets.

## 3b-2. Charts, alerts, trades and the journal in short

- **Charts:** ten timeframes from 1 minute to monthly. The chart type button on the top bar has 18 types, from candles and Heikin Ashi to Renko, Kagi, line break, range bars and point and figure (with their brick size). The **View** menu has a log price scale.
- **Drawing tools:** the bar beside the chart has the ten most used. **All tools** (key D) opens all 85: lines, channels, pitchforks, fibonacci, Gann, chart and Elliott patterns, cycles, forecasts, volume profiles, anchored VWAP, shapes, arrows and notes, plus an eraser and a zoom. The star puts any tool on the bar. Click a drawing to change its colour, thickness, dashes and levels, lock it, or make its look the usual one.
- **Alerts tab:** a price, a line you drew, a per cent move, or almost any of the indicators (price against its line or level, a value, two lines crossing, a new signal or zone). Indicator alerts use finished candles and are checked by the server once a minute.
- **Trades panel (Trading switched on):** **+ New order** opens a ticket where you type the prices or fill at the market. Each open trade has Break-even, Close half, Trail stop, Change and Close, and each asks you to confirm. Trailing is done by the broker (cTrader and OANDA). These buttons were tested on the pretend account and against stand-in brokers, not on a real account, so **try each one on a demo account first**.
- **Journal (Tools):** your trades are written in when they open and finished off when they close. You add the why. Switch it off at the top of the journal.

## 3c. The screener

**Screener** has its own page along the top. Choose a list of markets, press a ready-made screen or set your own number filters (price, gains over a week to a year, RSI, dollars traded a day, company value, price to earnings, dividend), and save the ones you like. **Every ASX share** and **Every US share** cover the whole market, penny shares included. Prices and company figures for shares come from Yahoo Finance, which is switched off in a new copy: the page shows what that means and lets you decide. Tick **AI Watcher uses this screen** and the Watcher starts its looks from those matches too.


**Tools**, then **Screener: find set-ups**. Pick a list of markets (your favourites, one section such as Forex or Indices, or every market), a timeframe, and one or more plain rules: above the 200 average, new 20 or 100-candle high or low, strong trend, averages crossing, Supertrend flipping, band breakout just started, RSI oversold or overbought, a big candle, or a market gone quiet (a squeeze). There are ready-made combinations such as "Up-trends breaking out" and "Dips in an up-trend". The table shows every market that matches; click a row to open its chart, click a heading to sort.

It reads finished candles only, so results do not flicker. A broker only hands out a couple of candle requests a second, so 60 markets takes about half a minute the first time (free crypto prices are quicker). The screener is also a workspace add-on, and the AI can use it when you ask it to find set-ups. A match is something to look at, not advice to trade.

## 3d. Market read-outs and briefings

**Tools, Market read-outs** opens five screens. Each is also an add-on you can put on your own workspace.

| Screen | What it shows | Where the numbers come from |
|---|---|---|
| Currency strength | Which of the eight major currencies are strongest and weakest over the last 1, 5 and 20 candles | Every major pair at your broker |
| Seasons | How the market on your chart has done in each month of the year, and how often each month finished higher | Your broker's daily history (about 12 years where it has it) |
| Mood and rotation | The share of markets above their 50-day and 200-day averages, new highs against new lows, a 0 to 100 fear and greed style score with last week's beside it, and who is leading, weakening, lagging or improving | Daily candles for the list you pick (up to 60 markets) |
| The economy | Growth, inflation, unemployment and the interest rate for the countries you choose in Settings, each against its own last 20 years | Free official sources, no key needed: the Reserve Bank of Australia's tables (Australia), the US Federal Reserve's FRED service (United States, plus unemployment and a short-term rate for many other countries) and the World Bank (yearly figures for everything else) |
| Rates and dates | Analytics, Rates and dates, and five widgets: eight central banks with the next decision, government bond yields and the gap behind a currency pair, economic results against the forecast saved beforehand, holidays and expiries for six share indices, and what the US night meant for AUS200, JPN225 and HK50 | Official sources, no key needed: the central banks, the BIS, government treasuries and statistics offices, and your own candles |
| Share lists | In the Screener and the Mood and rotation read-out, pick a ready-made list that is not on your broker: US sector funds (true sector rotation), world and asset funds, the 50 largest ASX shares, the 50 largest US shares, or your own tickers from Settings. The two Trend scan buttons run on these too | Yahoo Finance: free, no key, daily and weekly prices only, and **off** until you read what it means and switch it on (3d-2). It is not an official service, so it can be slow or busy at times; the screen says so when it is. These rows have no chart to open |
| Add-on library | Tools, Add-on library. Ready-made packs that install with one click: workspaces, indicator sets, themes, share lists, screener set-ups and playbook notes. "Share yours" turns your own set-up into a small file to send to a friend, and "Import a pack file" installs one you were sent | Packs are settings only, never code, and every pack is checked before it is shown. 15 come built in. A shared shelf (`library/community.json` in the GitHub repository) adds packs other people have shared; see `library/README.md` for how to add yours |
| Share charts | Type a company name or `$` and a ticker in the market search (`$BHP.AX`, `$AAPL`) to open any ASX or US share as a chart, with indicators, drawings, replay and the AI. Free daily prices, so the D and W timeframes only, and you cannot trade it from the chart. Rows in a share list open as charts when clicked. |
| Scheduled scans | In the Screener, open "Scheduled scans" and save the set-up on screen to run every weekday or every Saturday at a time you pick. New matches are sent to your phone (if phone alerts are on) and listed on the screen. Up to 12. |
| Whole-market share scan | In the Screener's list menu, "Every US share" (about 5,800), or "Every ASX share" (about 2,000, needs the ASX switch: see 3d-2). Press "Scan the whole market now": it reads them in the background (about 5 and 15 minutes) and keeps the ones that trade enough to matter. A scheduled scan refreshes it by itself. |
| Holdings | Tools, Holdings. Type in the shares you own and what you paid: value, gain or loss, the last day's move and each one's trend state, with totals per currency. Nothing connects to a broker. |
| Compare markets | Tools, Compare markets. Up to four markets on one chart as per cent change from the same day, or one divided by another. Shares work too (`$BHP.AX`). |
| What history says | Side panel, Analysis, History. Says what price is doing at support and resistance now (rejected, false break, closed through, break and retest) and how each has gone on this market, against made-up lines. Also on the order ticket, and read by the AI. |
| What happened after | Side panel, Analysis, After. Pick a gap, a big day, a run of days, a news release or a big day in another market: every past time it happened, where price went next, how far it went against you first, and what is usual. Built on your broker's own prices back to 2015, checked day by day. Also read by the AI. |
| Set-up check | Tools, Set-up check and backup. One button tests the price feed, market list, chart history, AI settings, news, phone alerts, share prices, economy sources, exchange lists, add-on shelf, saving and the order switch, and says in plain words what is wrong and what to do. It only reads. |
| Backup | Same window. Download one file with your settings, workspaces, drawings, alerts, templates, plan, playbook, journal, scheduled scans and holdings, and bring it in on another computer. It never holds keys, the broker login or the phone channel, and order placing always arrives switched off. |
| Share details | Click the tag in a share chart's header. ASX shares: sector, company value, price to earnings, dividend yield, the last dividend with its dates and franking, from the ASX's own company page if you switch that on (see 3d-2). Otherwise, and for other shares: exchange, 52-week range and the last year's dividends as a yield. |
| Alerts on shares | The Alerts panel works on a share chart: price, line and indicator alerts (daily or weekly). The server checks them against the latest daily close and sends them to your phone. |
| Industry and size filters | In a whole-market scan: one industry, the largest 50 to 500 companies, or a minimum traded each day. A scheduled scan remembers them ("ASX miners at a new high"). |
| Exit rules for holdings | Give a holding a rule (trailing stop, chandelier stop, moving average, lowest close). Boobook shows its exit price each day and messages your phone the first day it closes below. Nothing is sold for you. |
| Account growth | Tools, Account growth. Your balance over time as the broker reports it, the worst dip, month by month, and your own journal's results in R. |
| Named watchlists | Markets panel. Keep several lists ("ASX miners", "Forex majors", "Ideas") and switch between them. Shares can go in a list. |
| Weekly digest | One phone message each Saturday: your markets' week, holdings, scheduled-scan matches and next week's high-impact news. No AI run. Settings, Phone notifications. |
| Position size | Tools, Position size. Type your risk (say 1% of the account), the entry and the stop: it tells you how many to buy or sell. Nothing is ordered. |
| Dividends on holdings | Tools, Holdings. The ex-date, pay date, franking and what your holding should receive (ASX shares show the next one once announced). A phone message the day before the ex-date. |
| Holdings value over time | Tools, Holdings. A line of your shares' growth against the ASX 200 (or the S&P 500 for US shares), or their total value. |
| Scan history | Screener, Scheduled scans, History. What each past run matched, at what price, and how those matches have gone since. |
| Save as a spreadsheet | A button on the screener, holdings, trade journal, account growth and scan history saves the table as a file Excel and Google Sheets open. |
| Notes on a market | The pencil in a chart's header. A short note of your own that shows whenever you open that market. Your AI can read it. |
| Company announcements | Links to the ASX's own announcement pages. With the ASX switch on (see 3d-2) they are listed inside Boobook, price-sensitive ones flagged. |
| Shortcut sheet and quick tour | Press ? for every keyboard shortcut. Tools, Quick tour walks through the screen; a brand-new copy opens it once. |
| Messages that get through | If the free phone-message service is busy, a message waits and is tried again for up to three hours. Optional backup channel: a Discord or Slack webhook address in Settings. |
| AI and your shares | The AI can read your holdings, share details and whole-market scans, compare markets and open share charts ("which of my holdings are losing their trend?"). It still cannot trade. |
| Briefings | A morning brief and a week in review written by your AI | Your AI, using the chart tools. Each one uses one AI run |

The screener also has two **Trend scan** buttons: a weekly close at a new 20-week high after a 30% run in a market above its 200 average, and the same run within 5% of the high.

Briefings are off until you switch them on: **Settings, AI agent, Morning brief** (each weekday at the time you set) and **Week in review** (each Saturday). They go to your phone if phone notifications are on. You can also press a button on the Briefings screen to have one written now.

All of these describe what has happened. None of them is a forecast or advice.

## 3d-2. Company research

The **Company** page explains a share in plain words: sales and profit by year, cash and debt, whether it is dear or cheap against its past and similar companies, and what today's price is counting on. It also opens company reports (PDF), takes out the main figures and checks them.

Full accounts work straight away for US companies. ASX companies need one of the two switches at the bottom of the page.

**Read the ASX's website automatically** is **off** in every copy. The ASX's terms do not allow programs to read its site without its written permission, so ask the ASX first and switch it on only once you have that. Until then Boobook never contacts the ASX's site and gives you links instead. Cash flow and debt for ASX companies come from Yahoo Finance, which is **off** until you switch it on at the bottom of the page. Yahoo's terms do not allow programs to collect its data, so that is your decision. Reports you add yourself stay on your device.

## 3e. Your trade journal and voice

**Tools, My trade journal.** After a trade, or when you see an idea you did not take, open it and fill in the short form: side, result, your own name for the set-up, and a note. A picture of the chart you were looking at, with your drawings on it, is attached by itself. The journal then shows your win rate and average result overall, by set-up and by market, so you can see which of your set-ups work. Results are in **R**: a multiple of what you risked (2 means you made twice your risk, -1 means you lost it). Your AI can read the journal when you ask it how you are trading.

**Voice.** A microphone button sits beside the AI chat box and the journal note: tap it and speak instead of typing. Briefings have a **Read aloud** button. Both use what your browser has built in (Chrome, Edge, and Safari on a phone), so there is nothing to install. The button does not appear in a browser that cannot do it.

## 4. Make it yours

Boobook is meant to be a base you build on, not a locked product. **BUILD-ON-IT.md** shows where everything lives and how to:

- add your own indicator (one small file, it appears in the app by itself);
- add a workspace add-on, a colour theme or a strategy for the back-tester;
- connect a broker that is not on cTrader;
- change what the AI knows and what it is allowed to do;
- hand the job to your own AI coding assistant, with a ready-made message to paste.

## 5. Things to know

- **Placing trades is off** until you switch it on in Settings, Trading. Every order asks you to confirm.
- **Your keys** live in `data\keys.env` inside this folder. Never send that file, or the `data` folder, to anyone. Never pass your own folder on to anyone: point them to where you got Boobook instead.
- **Backups:** everything you make is in the `data` folder. Copy that folder to keep a backup.
- **Phone alerts:** Settings, Phone notifications, using the free ntfy app.
- **Not financial advice.** Boobook and its AI give information only. Trading can lose money. You are responsible for your own trades.
- Chart drawing uses TradingView Lightweight Charts (credit and link are at the bottom of Settings).
