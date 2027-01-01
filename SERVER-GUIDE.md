# Boobook on your own rented server

This puts Boobook on a small server you rent, so you can open it from any computer or phone, and it keeps watching the markets when your PC is off. Allow about 30 minutes. You do not need to know how to code: you copy and paste a handful of commands.

If you only want Boobook on one Windows PC or Mac, you do not need any of this. Use the PC or Mac install in README.md instead.

**On a Mac?** Every command below works the same. Where it says PowerShell, open **Terminal** instead (Cmd+Space, type `Terminal`).

## What you need

- **A rented server** (often called a VPS or a "droplet"). About US$5 to US$12 a month from DigitalOcean, Vultr, Hetzner, Linode, AWS Lightsail or Google Cloud.
- **The Boobook zip file** on your PC. From GitHub: open https://github.com/robbierees/boobook , press the green **Code** button, then **Download ZIP** (no account needed). That file is called `boobook-main.zip`. If you were sent a zip directly, it is called `Boobook.zip`.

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

### Examples: where to click at four popular providers

Providers move their menus around, so a button may sit in a slightly different place. The choices that matter are always the same: **Ubuntu 24.04, 2 GB memory, 20 GB disk, web traffic allowed**. Check each provider's own price page for the current cost; several give new accounts free credit.

**Google Cloud (Compute Engine)**

1. Go to https://console.cloud.google.com , sign in, and create a project if asked (any name). Google asks for a card to open an account.
2. Menu, **Compute Engine**, **VM instances**, **Create instance**. If it asks to enable the Compute Engine API, press Enable and wait a minute.
3. **Machine type:** `e2-small` (2 GB memory). **Region:** one near you.
4. **Boot disk**, **Change**: operating system **Ubuntu**, version **Ubuntu 24.04 LTS**, size **20 GB**.
5. **Firewall:** tick **Allow HTTP traffic** and **Allow HTTPS traffic**. (This is Step 2 done.)
6. Press **Create**. After a minute the list shows the **External IP**. That is `YOUR_IP`.
7. **Keep the address from changing:** menu, **VPC network**, **IP addresses**, find the instance's external address and choose **Promote to static IP address** (or "Reserve"). Without this the address can change when the server restarts, and your Boobook web address would change with it.
8. **Easiest way in:** press the **SSH** button next to the instance. A terminal opens in your browser, already signed in. Use its **Upload file** button to send `boobook-main.zip`, then skip to the three commands in Step 4. You do not need `scp` or a password.

**DigitalOcean**

1. https://www.digitalocean.com , **Create**, **Droplets**.
2. Image **Ubuntu 24.04 (LTS)**. Size: **Basic**, **Regular**, the **2 GB / 1 CPU** plan.
3. Authentication: **Password** (choose a long one).
4. **Create Droplet**. The IP address is shown on the droplet. Sign in as `root`. Web ports are open unless you add a firewall yourself.

**AWS Lightsail**

1. https://lightsail.aws.amazon.com , **Create instance**.
2. Platform **Linux/Unix**, blueprint **OS Only**, **Ubuntu 24.04 LTS**. Plan: **2 GB memory**.
3. After it starts: **Networking** tab, **Attach static IP** (free while attached), and under **IPv4 Firewall** add **HTTPS (443)**. HTTP (80) and SSH (22) are already there.
4. Sign in with the **Connect using SSH** button in the browser, or as `ubuntu@YOUR_IP` with the key Lightsail gives you.

**Hetzner Cloud**

1. https://console.hetzner.cloud , new project, **Add Server**.
2. Image **Ubuntu 24.04**. Type: a shared-CPU server with **2 GB memory or more**.
3. **Create**. Hetzner emails the `root` password (or use an SSH key). Web ports are open unless you add a firewall.

Vultr, Linode, Oracle Cloud and Azure work the same way: pick Ubuntu 24.04 with 2 GB of memory and allow ports 22, 80 and 443.

## Step 2. Open the firewall

In the provider's control panel, find **Firewall** (sometimes "Networking" or "Security group") and allow incoming:

- **22** (so you can sign in to the server)
- **80** and **443** (so your browser can reach Boobook over https)

Some providers leave everything open by default. If so, there is nothing to do here.

## Step 3. Copy Boobook to the server

On your Windows PC, open **PowerShell** (Start menu, type "PowerShell", press Enter). On a Mac, open **Terminal**. (On Google Cloud or Lightsail you can use the browser's SSH window and its Upload button instead, and skip this step.) Go to the folder that holds the zip, for example:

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

Open the link in your browser. Boobook opens on **real, live crypto prices** (view only), signed in for 30 days on that browser. Open the same link on your phone to sign in there, then use "Add to Home Screen" to get it as an app.

## Step 6. Connect your broker and AI

In Boobook, open **Settings**:

- **Connections:** paste your cTrader Client ID, Client Secret, access token and account number, choose Demo or Live, and press Save. (README.md section 2 shows where to get them.)
- Press **Connect to cTrader (real prices)**.
- **AI (optional):** paste an Anthropic API key into "AI key" in Connections. On a server the AI needs an API key; the "sign in to Claude Code" method is for PCs only.

Your keys are saved in `/var/lib/boobook/keys.env` on your server, readable only by Boobook.

## Moving from your PC or Mac to the server

Already using Boobook at home? You do not start again. One file carries your set-up across, and you do not need an AI to do it.

**Interactive Brokers?** Stay on your own PC or Mac. That connection does not suit a rented server.

**1. On your PC or Mac,** open Boobook, then **Tools, Set-up check and backup**, and press **Download a backup file**. It holds no keys, but it does hold your journal and holdings, so keep it private.

**2. Install Boobook on the server** with Steps 1 to 5 above, and open your new private link in the browser on that same PC or Mac.

**3. In the new Boobook,** open **Tools, Set-up check and backup**, press **Bring in a backup file**, choose the file, and press **Bring in the ticked parts**. The page reloads with your set-up. If anything could not be brought in, it says so.

**4. Connect your broker and AI again** (Step 6). Switch phone alerts on again in Settings, Phone notifications. Trading stays off until you switch it on in Settings, Trading.

**5. Check it.** Look at a chart you drew on, your alerts and your holdings. When you are happy, **stop the old copy** so you do not get alerts twice. Keep its folder until you are sure.

| Comes across in the file | Does not, so set it up again |
|---|---|
| Settings, theme, markets you starred | Broker login and AI key |
| Workspaces, drawings, alerts, templates | Phone alerts |
| Trading plan, playbook, notes | The Trading switch |
| Journal, holdings, paper trades, scheduled scans | Chart pictures in the journal, PDFs you uploaded, and your Compare markets list |
| What the AI remembers, and its own journal | Price history, which fills itself in again |

**Only if you, or your AI, added a broker file.** It is in the `data` folder, inside `brokers`, in your Boobook folder. In PowerShell or Terminal, go to your Boobook folder and copy it up, using your file's name:

```powershell
scp data/brokers/NAME.ts root@YOUR_IP:
```

Then, signed in to the server:

```bash
sudo install -D -o boobook -g boobook -m 600 NAME.ts /var/lib/boobook/brokers/NAME.ts && sudo chown boobook:boobook /var/lib/boobook/brokers && sudo systemctl restart boobook
```

It appears in Settings, Connections. Type its keys in again there.

**Only if you, or your AI, changed Boobook's own code.** Send your own folder instead of the GitHub zip. In your Boobook folder on the PC or Mac:

```powershell
tar -czf my-boobook.tgz --exclude=./node_modules --exclude=./data --exclude=./dist --exclude=./runtime --exclude=./my-boobook.tgz .
```

```powershell
scp my-boobook.tgz root@YOUR_IP:
```

Then on the server, in place of the three commands in Step 4:

```bash
mkdir -p my-boobook && tar -xzf my-boobook.tgz -C my-boobook && sudo bash my-boobook/install-server.sh
```

Your keys are in the `data` folder, which those commands leave out.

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
