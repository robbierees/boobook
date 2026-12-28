# Boobook: your own copy

Boobook is a private charting desk you own: live broker prices, drawing tools, 50+ indicators, a trading plan, an order ticket and an AI that reads the chart with you. It runs on your own **Windows PC**, **Mac** or **rented cloud server**, and it is built to be changed: add your own indicators, screens and AI behaviour (see **BUILD-ON-IT.md**). Your copy is yours alone: your broker login, your AI key and everything you draw stay on your computer. Nothing is shared with whoever gave you this.

**Before you start:** Boobook is free for your own personal use, not for resale or re-publishing (see **LICENSE.md**), and it gives information only, not financial advice (see **DISCLAIMER.md**). Using it means you accept both.

There are three ways to run it. **A rented cloud server is highly recommended:** it never sleeps, so the AI watcher and your alerts keep working day and night, you can open Boobook from your phone or any computer, and its connection to your broker is steadier than home internet. A PC or Mac is fine for trying it out. Either way, let your own AI assistant help: give it **GIVE-THIS-TO-YOUR-AI.txt** and it walks you through every step.

| Where | Good for | Steps |
|---|---|---|
| **Windows PC** | The quickest start. Runs while the PC is on. | Section 1 below |
| **Mac** | The same, on a Mac. | Section 1b below |
| **Rented cloud server (recommended)** (Google Cloud, DigitalOcean, AWS Lightsail, Hetzner and others) | Best performance. Works from any computer or phone, and keeps watching while your own computer is off. | **SERVER-GUIDE.md** |

**Prefer to let your AI assistant do it?** Open **GIVE-THIS-TO-YOUR-AI.txt**, copy the message inside and paste it to ChatGPT, Gemini, Claude or whichever you use.

## 1. Install on a Windows PC (about 5 minutes)

1. Install **Node.js** (the LTS version) from https://nodejs.org if you do not have it. Accept the defaults.
2. Get the Boobook folder onto your PC, somewhere you will keep it (for example `C:\Boobook`):
   - **From GitHub:** open https://github.com/robbierees/boobook , press the green **Code** button, then **Download ZIP**, and unzip it. The folder is called `boobook-main`. You do not need a GitHub account.
   - **From a zip you were sent:** unzip it. The folder is called `Boobook`.
3. Double-click **Install Boobook.cmd**. It downloads what the app needs, builds it, and **opens Boobook in your browser** on **fake prices**, so you can try everything safely. That is the whole install.

**Opening it again later** (pick whichever suits you):

- **Easiest:** say **y** when the installer asks whether Boobook should start by itself when you sign in. Then it is always ready: just open `http://127.0.0.1:4780` (bookmark it).
- **As its own app:** with Boobook open in Chrome or Edge, press the **Install** button at the right of the address bar. Boobook gets its own window and its own icon in the Start menu and taskbar, like any other app.
- **By hand:** double-click **Start Boobook** in the Boobook folder.

To close it completely, run **stop-my-charts.ps1** (right-click, Run with PowerShell).

## 1b. Install on a Mac (about 5 minutes)

1. Install **Node.js** (the LTS version) from https://nodejs.org . Choose the macOS installer and accept the defaults.
2. Get the Boobook folder (GitHub: green **Code** button, **Download ZIP**, then double-click the zip to unzip it). Move the folder somewhere you will keep it, for example Documents.
3. Open **Terminal** (press Cmd+Space, type `Terminal`, press Return).
4. Type `cd ` (the letters c and d, then a space), **drag the Boobook folder onto the Terminal window**, and press Return.
5. Type this and press Return:

   ```bash
   bash install-mac.sh
   ```

   It downloads what the app needs, builds it, and **opens Boobook in your browser** on **fake prices**. That is the whole install.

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

Download the ZIP again (or get the new zip you were sent), then copy your old **data** folder into the new folder before running **Install Boobook.cmd** again. Your keys, drawings and settings live in `data`, so nothing is lost. If you know git, `git clone` and `git pull` work too: run `npm install` and `npm run build` after each pull.

## 2. Connect your broker (real prices)

Out of the box Boobook talks to **cTrader** accounts (Pepperstone, IC Markets, FxPro and other cTrader brokers) and to **OANDA** (section 2b). **Using a different broker?** Boobook is built so a new broker is one adapter file: see **BUILD-ON-IT.md**, Recipe 6, which includes a message to give your AI assistant. Until then it runs on fake prices.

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

## 2b. OANDA instead

Boobook can read prices, candles, your balance and your open trades from an OANDA account. It cannot place or change orders there.

1. Open a free **practice** account at oanda.com (or use your live one later).
2. Sign in to your OANDA account on the web, open **My Services**, then **Manage API Access**, accept the API agreement and press **Generate** to make a personal access token. Copy it straight away: OANDA shows it only once.
3. Note your **account number**. It looks like `101-011-1234567-001` (v20 accounts only).
4. In Boobook: **Settings**, the **OANDA** card. Paste the token and the account number, choose Practice or Live, and press **Save OANDA details**.
5. Press **Connect to OANDA (real prices)**.

Orders work the same way as with cTrader: off until you switch **Trading** on in Settings, and Boobook only changes or closes trades it placed itself (it tags them "Boobook"). The OANDA connection is built from OANDA's own documentation and tested against recorded sample answers, but **not yet proven on a real OANDA account**. Use a **practice account** first and check one small order end to end before trusting it. If your OANDA account is linked to MetaTrader 4, do not switch Trading on: OANDA says tags must not be used on MT4 accounts.

OANDA uses its own market names, such as `EUR_USD` and `AU200_AUD`. Boobook's usual names (AUDUSD, AUS200, US500 and so on) still work where OANDA has the same market. Only one broker is connected at a time: switch between them in Settings, Price feed.

Treat the token like a password. To cancel it, press **Revoke** on the same OANDA page.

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
