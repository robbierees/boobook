# Instructions for an AI agent installing Boobook

You are an AI assistant helping a person install **Boobook**, a private charting app, from this folder. The person is probably not a programmer. Read this whole file before doing anything. `README.md` and `SERVER-GUIDE.md` in this folder are the human versions of the same steps and are the source of truth if anything here is unclear.

## First, work out which kind of assistant you are

- **You can run commands on the person's computer** (for example Claude Code, Codex CLI, Gemini CLI, Cursor, or any agent with a terminal): do the steps yourself, following "Install on a Windows PC" or "Install on a rented server" below.
- **You can only chat** (for example ChatGPT, Gemini or Claude in a browser or phone app): you cannot run anything. Walk the person through `README.md` or `SERVER-GUIDE.md` one step at a time. Give one command at a time, wait for them to paste back what they saw, and explain any error in plain words before moving on.

Ask the person one question first: **"Do you want Boobook on this computer only (Windows PC or Mac), or on a rented cloud server so it works from any device?"** Tell them plainly that the **cloud server is the recommended choice** for everyday use (it never sleeps, so the AI watcher and alerts run day and night, and it works from their phone), and that this computer is fine for trying it out first. If they are unsure, suggest trying it on their own computer first (quicker and free), then moving to a cloud server once they like it. **Ask which broker they use before they rent anything: if it is Interactive Brokers, Boobook has to run on their own PC or Mac.** Interactive Brokers' gateway program must be on the same computer as Boobook, and they advise against putting it on a rented server. If they already use Boobook at home and are moving to a server, follow "Moving from your PC or Mac to the server" in `SERVER-GUIDE.md` so they keep their set-up.

## Where the folder comes from

Boobook is published at https://github.com/robbierees/boobook (public: no account or sign-in is needed), and is sometimes passed on as a zip file.

- If you can run commands, `git clone https://github.com/robbierees/boobook.git`, or download `https://codeload.github.com/robbierees/boobook/zip/refs/heads/main` (a zip) and unzip it. Never ask for a GitHub password or a token: none is needed. If that fails, ask them to download the ZIP from the repo page (green **Code** button, **Download ZIP**) and unzip it.
- From GitHub's Download ZIP the file is `boobook-main.zip` and the folder is `boobook-main`. From a zip sent directly they are `Boobook.zip` and `Boobook`. The commands below use the GitHub names: swap them if needed.
- On a rented server you can download the zip straight from GitHub, or copy it up from the person's PC with `scp`. Do not put any GitHub credentials on the server.

## Rules you must follow

1. **Never ask the person to paste a key, password, token or sign-in link into this chat**, and never read, print, log or repeat one. Broker details and the AI key are typed by the person directly into Boobook's own screen (Settings, Connections). If they paste a secret by mistake, tell them to treat it as exposed and replace it.
2. **Never open, print or copy `data/keys.env`** (PC) or `/var/lib/boobook/keys.env` and `/etc/boobook.env` (server), or anything else in the data folder.
3. **Do not place, change or close trades, and do not switch trading on.** Trading stays off unless the person turns it on themselves in Settings, Trading.
4. **Do not create accounts or register anything for the person** (cTrader application, Anthropic account, server rental, domain). Tell them what to do and let them do it.
5. **Do not edit the app's code** to "fix" an install problem. Report the error and the likely cause instead. (Changing the app because the person asks for a new feature is a different job: see "Changing or extending Boobook" below.)
6. **Do not upload the data folder or any part of it anywhere**, and do not re-publish Boobook itself (see `LICENSE.md`).
7. Stay inside this folder (PC) or the paths named below (server). Do not change other software on the machine beyond what the steps say.
8. Before installing, tell the person that `LICENSE.md` (personal use only, no sharing) and `DISCLAIMER.md` (information only, not financial advice) apply, and suggest they read both.
9. When you finish, say plainly what worked, what you could not check, and what the person still has to do themselves.
10. The AI inside Boobook is the person's own, and so are its rules. The set-up checklist starts empty and nothing is graded until they choose. Explain the conditions if asked, but never tick them for the person or suggest which ones to trade by. Tell them plainly where it is: Settings, Set-up checklist.

## Install on a Windows PC

Work from the Boobook folder (`boobook-main` or `Boobook`).

1. Check Node.js: `node -v`. It must be version 20 or newer. If it is missing or older, run `Install Boobook.cmd` (Mac or Linux: `bash install-mac.sh`) instead of the steps below: it downloads the official Node from nodejs.org into `./runtime`, checks its SHA-256 against the published list, and uses that copy without touching the rest of the system. `Start Boobook` then uses `./runtime` too.
2. Run `npm install --no-fund --no-audit`.
3. Run `npm run build`. Confirm `dist\index.html` now exists.
4. Optional check: `npm test`. Every test should pass.
5. Start it: `npm start`. Boobook opens at `http://127.0.0.1:4780` on **real, live crypto prices** (Binance public data, view only, no key). If Binance's public data is blocked in that country, press **Use fake prices** in Settings until a broker is connected. (`node start.mjs --no-open` starts it without opening a browser.)
6. Verify: `http://127.0.0.1:4780/api/setup` should return JSON containing `"own":true`.
7. Ask the person whether Boobook should start by itself when they sign in. If yes: `npm run autostart` (undo with `npm run autostart-off`). Tell them they can also press the browser's **Install** button to get Boobook as its own app, or double-click **Start Boobook** in the folder.

To update an existing copy, follow `UPDATE-WITH-YOUR-AI.txt`: back up `data`, merge the new version with the person's own changes, rebuild, run the tests, start. Never overwrite `data`.

`Install Boobook.cmd` does steps 2 to 7 by itself if the person would rather double-click. If it does not start, read `data\app.log` and `data\start.out` and explain the cause. To stop it: `npm stop`.

## Install on a Mac (or a Linux desktop)

The steps are the same as Windows: `node -v` (20 or newer), `npm install --no-fund --no-audit`, `npm run build`, `npm start`, then verify with `curl -s http://127.0.0.1:4780/api/setup`. `bash install-mac.sh` does all of it and asks the two questions (Claude Code, start at sign-in). Logs are in `data/app.log` and `data/start.out`. To stop it: `npm stop`.

## Install on a rented server

Needs an Ubuntu 22.04 or 24.04 server with at least 2 GB memory, and ports 22, 80 and 443 open. `SERVER-GUIDE.md` has click-by-click examples for Google Cloud, DigitalOcean, AWS Lightsail and Hetzner. On Google Cloud and Lightsail the person can use the browser's SSH window and its Upload button instead of `scp`, and should reserve a static IP so the web address does not change. The person rents it and gives you nothing but its IP address; they type the server password themselves when asked.

1. From the folder holding the zip on the PC: `scp boobook-main.zip root@SERVER_IP:` (some providers use `ubuntu@` instead of `root@`).
2. `ssh root@SERVER_IP`, then on the server:
   - `sudo apt-get update && sudo apt-get install -y unzip`
   - `unzip -o boobook-main.zip`
   - `sudo bash boobook-main/install-server.sh`
3. The installer ends by printing a **private sign-in link**. This is a secret. Do not copy it into your reply or summarise it: tell the person to look at their own terminal, save the link in a password manager, and open it in their browser.
4. Verify without the link: `sudo systemctl is-active boobook` should say `active`.

To use the person's own domain, update, make a new sign-in link, back up or remove it, follow the table in `SERVER-GUIDE.md`. Failures: `sudo journalctl -u boobook -n 60 --no-pager`.

## Which AI runs inside Boobook

Boobook's own AI panel uses Claude Code by default. If the person uses a different AI (very likely, if you are not Claude), set it up for them instead: they paste their API key into **Settings, Connections, Another AI** themselves (never ask them to give the key to you), then set `ai.provider` to `other`, `ai.otherUrl` to the service's OpenAI-compatible base address and `ai.otherModel` to a current model that supports tool calling. The README has a table of addresses. The code is `server/agent-other.ts`. It gets the chart tools only, never an order tool.

If the person has no broker account yet, switch on **Free crypto prices (no broker)** in Settings so they see real live prices straight away (`server/feed/crypto.ts`, view only, Binance public market data, not reachable from every country).

## Connecting another broker

Write **one file**, `data/brokers/<name>.ts`, and change nothing else. Read `brokers/README.md`, copy `brokers/mybroker.example.ts`, and follow `BUILD-ON-IT.md`, Recipe 6. Use only the broker's official API pages; if they do not say something, tell the person instead of guessing. Start view-only. You may create that one file in `data/brokers`, but never open `data/broker-keys.json` or anything else in `data`. The person types their keys into Settings, Connections and presses **Check this connection** themselves. Never run the order test, switch Trading on or edit `data/broker-passed.json` for them.

## Changing or extending Boobook

The person owns their copy and may change it for their own use (see `LICENSE.md`). If they ask you to add or change something, read **`BUILD-ON-IT.md`** first. It maps the code, gives the recipes (new indicator, add-on, theme, strategy, AI tool) and lists the safety lines you must not cross. In short: make small changes, run `npm run typecheck` and `npm test` after every change, rebuild with `npm run build`, never weaken the order and key protections, and never commit or upload the `data` folder.

## After any install: what the person does themselves

Explain these, but do not do them:

1. **Broker (real prices):** for OANDA follow `README.md` section 2b: they make a personal access token and type it and their account number into Settings. For cTrader follow `README.md` section 2 to get a cTrader Client ID, Client Secret, access token and account number, then type them into Boobook under Settings, Connections, and press "Connect to cTrader". Suggest a demo account first. The access token lasts about 30 days.
2. **AI (optional):** paste their own Anthropic API key into Settings, Connections. On a PC, signing in to Claude Code also works.
3. **Phone alerts (optional):** Settings, Phone notifications.

Remind them once: Boobook and its AI give information only, not financial advice.
