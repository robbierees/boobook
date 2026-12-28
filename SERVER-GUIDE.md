# Boobook on your own rented server

This puts Boobook on a small server you rent, so you can open it from any computer or phone, and it keeps watching the markets when your PC is off. Allow about 30 minutes. You do not need to know how to code: you copy and paste a handful of commands.

If you only want Boobook on one Windows PC, you do not need any of this. Use **Install Boobook.cmd** instead (see README.md).

## What you need

- **A rented server** (often called a VPS or a "droplet"). About US$5 to US$12 a month from DigitalOcean, Vultr, Hetzner, Linode, AWS Lightsail or Google Cloud.
- **The Boobook zip file** on your PC. From GitHub: sign in, open the repo page, press the green **Code** button, then **Download ZIP**. That file is called `boobook-main.zip`. If you were sent a zip directly, it is called `Boobook.zip`.

**The commands below use the GitHub names** (`boobook-main.zip` and `boobook-main`). If your file is `Boobook.zip`, type `Boobook.zip` and `Boobook` in their place.
- **Your cTrader details** (see README.md, section 2). You can add these after the install.

## Step 1. Rent the server

Sign up with a provider and create a server with these choices:

| Setting | Choose |
|---|---|
| Operating system | **Ubuntu 24.04 LTS** (22.04 also works) |
| Size | At least **2 GB memory**, 1 CPU, 20 GB disk |
| Location | Any. Closer to you feels a little faster |
| Sign-in method | A **password** is simplest. Choose a long one and save it |

When it is ready, the provider shows the server's **IP address**: four numbers such as `203.0.113.25`. Write it down. You will use it in place of `YOUR_IP` below.

## Step 2. Open the firewall

In the provider's control panel, find **Firewall** (sometimes "Networking" or "Security group") and allow incoming:

- **22** (so you can sign in to the server)
- **80** and **443** (so your browser can reach Boobook over https)

Some providers leave everything open by default. If so, there is nothing to do here.

## Step 3. Copy Boobook to the server

On your Windows PC, open **PowerShell** (Start menu, type "PowerShell", press Enter). Go to the folder that holds the zip, for example:

```powershell
cd $HOME\Downloads
```

Copy the zip to the server (replace `YOUR_IP`). Type `yes` if it asks whether to trust the server, then your server password:

```powershell
scp boobook-main.zip root@YOUR_IP:
```

Some providers (AWS Lightsail, Google Cloud) give you the user name `ubuntu` instead of `root`. If so, use `ubuntu@YOUR_IP` here and in the next step.

## Step 4. Install

Sign in to the server:

```powershell
ssh root@YOUR_IP
```

You are now typing on the server. Paste these three commands, one at a time:

```bash
sudo apt-get update && sudo apt-get install -y unzip
```

```bash
unzip -o boobook-main.zip
```

```bash
sudo bash boobook-main/install-server.sh
```

The installer takes a few minutes. It:

1. installs what Boobook needs, in its own folder (`/opt/boobook`);
2. creates a locked-down user that can only write to Boobook's data folder (`/var/lib/boobook`);
3. gives your server a free web address made from its IP, such as `https://203-0-113-25.sslip.io`, with https switched on automatically;
4. starts Boobook and sets it to start again whenever the server restarts;
5. prints **your private sign-in link**.

## Step 5. Save your sign-in link

At the end you will see:

```
YOUR PRIVATE SIGN-IN LINK (shown only this once ...)

   https://203-0-113-25.sslip.io/k/3f9c...
```

**Copy that whole link and save it somewhere safe** (a password manager is ideal). It is the key to your charts: anyone who has it can open them. It is shown only once.

Open the link in your browser. Boobook opens on **fake prices**, signed in for 30 days on that browser. Open the same link on your phone to sign in there, then use "Add to Home Screen" to get it as an app.

## Step 6. Connect your broker and AI

In Boobook, open **Settings**:

- **Connections:** paste your cTrader Client ID, Client Secret, access token and account number, choose Demo or Live, and press Save. (README.md section 2 shows where to get them.)
- Press **Connect to cTrader (real prices)**.
- **AI (optional):** paste an Anthropic API key into "AI key" in Connections. On a server the AI needs an API key; the "sign in to Claude Code" method is for PCs only.

Your keys are saved in `/var/lib/boobook/keys.env` on your server, readable only by Boobook.

## Looking after it

All of these are typed on the server, after `ssh root@YOUR_IP`.

| You want to | Do this |
|---|---|
| **Update to a newer Boobook** | Download the newest zip and copy it up (Step 3), then `unzip -o boobook-main.zip` and `sudo bash boobook-main/install-server.sh`. Your data, keys and sign-in link are kept. |
| **Get a new sign-in link** (lost it, or someone else has it) | `sudo bash boobook-main/install-server.sh --new-key` The old link stops working for new sign-ins. |
| **Use your own domain** (for example charts.yourname.com) | At your domain company, add an **A record** pointing that name at `YOUR_IP`. Wait a few minutes, then `sudo bash boobook-main/install-server.sh charts.yourname.com --new-key` |
| **See if it is running** | `sudo systemctl status boobook` |
| **See why something failed** | `sudo journalctl -u boobook -n 60 --no-pager` |
| **Restart it** | `sudo systemctl restart boobook` |
| **Back up your work** | `sudo tar czf boobook-backup.tgz -C /var/lib boobook` then copy that file to your PC with `scp root@YOUR_IP:boobook-backup.tgz .` Keep it private: it contains your keys. |
| **Remove Boobook** | `sudo systemctl disable --now boobook && sudo rm -rf /opt/boobook /etc/boobook.env /etc/systemd/system/boobook.service` Add `/var/lib/boobook` to delete your data and keys too. |

## If something goes wrong

- **The browser says the site cannot be reached.** Ports 80 and 443 are not open (Step 2), or https is still switching on. Wait two minutes and try again.
- **"That did not work" on the sign-in page.** The link was cut short when you copied it. Use the full link, or make a new one with `--new-key`.
- **LOGIN EXPIRED in Boobook.** Your cTrader access token ran out (they last about 30 days). Get a new one from the cTrader Playground and paste it into Settings, Connections.
- **The AI says it could not sign in.** Add an Anthropic API key in Settings, Connections.
- **The server already runs another website with Caddy.** The installer replaces Caddy's settings file and keeps the old one as `/etc/caddy/Caddyfile.before-boobook`. Use a fresh server for Boobook if you can.

## Keeping it safe

- Treat the sign-in link like a password. Never post it or share your screen with it showing.
- Keep the server updated now and then: `sudo apt-get update && sudo apt-get upgrade -y`
- Placing trades is **off** until you switch it on in Settings, Trading. Start on a demo account.
- Boobook and its AI give information only. It is not financial advice, and you are responsible for your own trades.
