# Broker connections

One file per broker. Boobook finds them by itself and shows them in **Settings, Connections**.

- **`data/brokers/`** is for your own. Updates never touch it, and it is never uploaded or shared. Make the folder if it is not there.
- **`brokers/`** (this folder) holds the ones that come with Boobook: the ready-made connections below, and `mybroker.example.ts` (a complete example with orders, to copy).

## Ready-made connections

| File | For | What it does | What you need |
|---|---|---|---|
| `bitstamp.ts` | Real crypto prices | Prices and charts | Nothing |
| `capital.ts` | Capital.com | Prices, charts, account, orders | Your login, an API key and its password, from Capital.com's Settings, API integrations (they ask for two-step sign-in first) |
| `ig.ts` | IG | Prices, charts, account. **Viewing only** | Your login and an API key, from IG: My account, Settings, API keys. The demo account has its own login and key |
| `ibkr.ts` | Interactive Brokers: ASX and US shares and ETFs | Prices, charts, account. **Viewing only** | Their free gateway program, running on the same computer as Boobook, so your own PC or Mac, **not a rented server** (steps below) |
| `mt5.ts` with `mt5-bridge.py` | Any broker on MetaTrader 5, such as Vantage, Pepperstone or IC Markets | Prices, charts, account, orders | A Windows PC with MetaTrader 5 open, and Python |

Each was written from that company's own published pages and passes every check here against a pretend broker that answers the way those pages show. **None has been proven on a real account yet.** Use a demo account, press **Check this connection**, and tell your AI about anything that fails.

- **IG** limits how much price history an account may read each week. Boobook keeps every candle it has read, never asks twice, and reads only the charts you open, so scans of the whole market list stay empty. IG's pages do not say plainly what one contract of every market is worth, so orders were left out rather than guessed.
- **Interactive Brokers** works through a small program of theirs that runs on your own computer, so Boobook never sees your password:
  1. You need an Interactive Brokers account that is fully open, and Java on your computer.
  2. Download the **Client Portal API Gateway** from [their quickstart page](https://interactivebrokers.github.io/cpwebapi/quickstart), unzip it, and start it in that folder: `bin\run.bat root\conf.yaml` on Windows, `bin/run.sh root/conf.yaml` on a Mac.
  3. Open `https://localhost:5000` in your browser and sign in. Your browser will warn about the certificate: that is expected, because the program is on your own computer.
  4. In Boobook: Settings, Connections, Interactive Brokers. List the shares you want (`BHP, CBA, VAS` for the ASX, `AAPL.US` for America) and press Connect.

  Good to know: you sign in again every day. They allow one sign-in at a time, so opening their own app can end this one. Live ASX prices need their paid market data subscription. Without it prices are 15 to 20 minutes late, and Boobook says so at the top of the screen. Each timeframe goes back at most 1,000 candles. They advise against running the gateway on a rented server, so this one is for Boobook on your own PC or Mac. Their newer documentation refuses automatic reading, so this was written from their older public pages, which they no longer update: ask your AI to compare the two with you if something does not work.
- **MetaTrader 5** has no web address of its own, so `mt5-bridge.py` runs beside it and passes things on. The steps are at the top of that file. It answers this computer only, and reads only unless you start it with `--orders`.

## Adding your broker

1. Ask your AI, using the message in **BUILD-ON-IT.md, Recipe 6**. It writes `data/brokers/<name>.ts`.
2. Open **Settings, Connections**. Your broker is in the list. Type your **demo** account's details there, never into a chat.
3. Press **Check this connection**. It says pass or fail, and what to fix.
4. Press **Connect**.
5. Only if you want orders: switch **Trading** on and press **Test orders on my demo account**. It places, changes and closes two of the smallest possible trades. Orders stay locked until that passes, and lock again if the file is changed.

## Before using a file somebody else wrote

A broker file is a small program that is given your broker's keys. Boobook refuses files that reach outside its own checked list of requests, and never lets one move money, but no check can promise a stranger's file is honest. Read it, or have your AI read it, before you type any keys. Start with a demo account.
