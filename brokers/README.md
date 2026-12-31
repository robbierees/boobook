# Broker connections

One file per broker. Boobook finds them by itself and shows them in **Settings, Connections**.

- **`data/brokers/`** is for your own. Updates never touch it, and it is never uploaded or shared. Make the folder if it is not there.
- **`brokers/`** (this folder) holds the ones that come with Boobook: `bitstamp.ts` (real crypto prices, no account) and `mybroker.example.ts` (a complete example with orders, to copy).

## Adding your broker

1. Ask your AI, using the message in **BUILD-ON-IT.md, Recipe 6**. It writes `data/brokers/<name>.ts`.
2. Open **Settings, Connections**. Your broker is in the list. Type your **demo** account's details there, never into a chat.
3. Press **Check this connection**. It says pass or fail, and what to fix.
4. Press **Connect**.
5. Only if you want orders: switch **Trading** on and press **Test orders on my demo account**. It places, changes and closes two of the smallest possible trades. Orders stay locked until that passes, and lock again if the file is changed.

## Before using a file somebody else wrote

A broker file is a small program that is given your broker's keys. Boobook refuses files that reach outside its own checked list of requests, and never lets one move money, but no check can promise a stranger's file is honest. Read it, or have your AI read it, before you type any keys. Start with a demo account.
