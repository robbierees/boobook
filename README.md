# Boobook: your own copy

Boobook is a private charting app that runs on your own Windows PC. Your copy is yours alone: your broker login, your AI key and everything you draw stay on your computer. Nothing is shared with whoever gave you this.

**Before you start:** Boobook is shared privately for your own personal use (see **LICENSE.md**), and it gives information only, not financial advice (see **DISCLAIMER.md**). Using it means you accept both.

There are two ways to run it. **On your Windows PC** (below) is the quickest. **On a rented server**, so it works from any device and keeps watching while your PC is off, is in **SERVER-GUIDE.md**.

**Prefer to let your AI assistant do it?** Open **GIVE-THIS-TO-YOUR-AI.txt**, copy the message inside and paste it to ChatGPT, Gemini, Claude or whichever you use.

## 1. Install (about 5 minutes)

1. Install **Node.js** (the LTS version) from https://nodejs.org if you do not have it. Accept the defaults.
2. Get the Boobook folder onto your PC, somewhere you will keep it (for example `C:\Boobook`):
   - **From GitHub:** you must be signed in to GitHub with the account that was invited. On the repo page press the green **Code** button, then **Download ZIP**, and unzip it. The folder is called `boobook-main`.
   - **From a zip you were sent:** unzip it. The folder is called `Boobook`.
3. Double-click **Install Boobook.cmd**. It downloads what the app needs, builds it and puts a **Boobook** shortcut on your Desktop.
4. Double-click the **Boobook** shortcut. The app opens in your browser on **fake prices**, so you can try everything safely.

To close it completely, run **stop-my-charts.ps1** (right-click, Run with PowerShell).

### Getting a newer version later

Download the ZIP again (or get the new zip you were sent), then copy your old **data** folder into the new folder before running **Install Boobook.cmd** again. Your keys, drawings and settings live in `data`, so nothing is lost. If you know git, `git clone` and `git pull` work too: run `npm install` and `npm run build` after each pull.

## 2. Connect your broker (real prices)

Boobook talks to **cTrader** accounts (Pepperstone, IC Markets, FxPro and other cTrader brokers). You need four things, all from your own cTrader login:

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

## 4. Things to know

- **Placing trades is off** until you switch it on in Settings, Trading. Every order asks you to confirm.
- **Your keys** live in `data\keys.env` inside this folder. Never send that file, or the `data` folder, to anyone. Never pass your own folder on to anyone: point them to where you got Boobook instead.
- **Backups:** everything you make is in the `data` folder. Copy that folder to keep a backup.
- **Phone alerts:** Settings, Phone notifications, using the free ntfy app.
- **Not financial advice.** Boobook and its AI give information only. Trading can lose money. You are responsible for your own trades.
- Chart drawing uses TradingView Lightweight Charts (credit and link are at the bottom of Settings).
