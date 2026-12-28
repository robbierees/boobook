#!/bin/bash
# Installs Boobook on a rented Linux server (Ubuntu 22.04 or 24.04) so you can open it from any device.
#   sudo bash install-server.sh                 uses a free web address made from the server's IP (…sslip.io)
#   sudo bash install-server.sh charts.you.com  uses your own domain (point its DNS "A record" at this server first)
#   sudo bash install-server.sh --new-key       makes a new private sign-in link (the old one stops working)
# Safe to run again: it updates the app and keeps your data, keys and sign-in link.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run this with sudo:  sudo bash install-server.sh"; exit 1; }
SRC="$(cd "$(dirname "$0")" && pwd)"
[ -f "$SRC/package.json" ] || { echo "Run this from the unzipped Boobook folder, for example:  sudo bash boobook-main/install-server.sh"; exit 1; }
NODE_V=v24.12.0
APP=/opt/boobook; DATA=/var/lib/boobook; ENVF=/etc/boobook.env
NEWKEY=0; DOMAIN=""
for a in "$@"; do case "$a" in --new-key) NEWKEY=1 ;; -*) echo "Unknown option $a"; exit 1 ;; *) DOMAIN="$a" ;; esac; done
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 NEEDRESTART_MODE=l

echo "== 1 of 7. Tools"
apt-get update -qq
apt-get install -y -qq --no-install-recommends curl ca-certificates xz-utils openssl caddy >/dev/null

echo "== 2 of 7. Web address"
if [ -z "$DOMAIN" ] && [ -f "$ENVF" ]; then DOMAIN="$(grep -oP '^MYCHARTS_PUBLIC_HOST=\K.*' "$ENVF" || true)"; fi
if [ -z "$DOMAIN" ]; then
  IP="$(curl -fsS4 --max-time 10 https://api.ipify.org || true)"
  echo "$IP" | grep -Eq '^[0-9]+(\.[0-9]+){3}$' || { echo "Could not find this server's public IP. Run again with your domain: sudo bash install-server.sh charts.example.com"; exit 1; }
  DOMAIN="${IP//./-}.sslip.io"
fi
DOMAIN="$(echo "$DOMAIN" | tr 'A-Z' 'a-z')"
echo "$DOMAIN" | grep -Eq '^[a-z0-9.-]+$' || { echo "That web address has characters that are not allowed."; exit 1; }
echo "   https://$DOMAIN"

echo "== 3 of 7. Node (its own copy, checked against the publisher's fingerprint)"
ARCH="$(uname -m)"; case "$ARCH" in x86_64) NA=x64 ;; aarch64) NA=arm64 ;; *) echo "Unsupported server type: $ARCH"; exit 1 ;; esac
mkdir -p "$APP/node" "$APP/app" "$APP/claude"
if [ "$("$APP/node/bin/node" -v 2>/dev/null || true)" != "$NODE_V" ]; then
  W="$(mktemp -d)"; cd "$W"
  curl -fsSLO "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-$NA.tar.xz"
  curl -fsSLO "https://nodejs.org/dist/$NODE_V/SHASUMS256.txt"
  grep " node-$NODE_V-linux-$NA.tar.xz\$" SHASUMS256.txt | sha256sum -c - >/dev/null
  tar -xJf "node-$NODE_V-linux-$NA.tar.xz" -C "$APP/node" --strip-components=1
  cd /; rm -rf "$W"
fi
export PATH="$APP/node/bin:$PATH"

echo "== 4 of 7. A locked-down user and a private data folder"
id boobook >/dev/null 2>&1 || useradd --system --home-dir "$DATA/home" --shell /usr/sbin/nologin boobook
mkdir -p "$DATA/home"; chown -R boobook:boobook "$DATA"; chmod 700 "$DATA"

echo "== 5 of 7. The app (a few minutes the first time)"
find "$APP/app" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
cp -a "$SRC/." "$APP/app/"
rm -rf "$APP/app/data"
cd "$APP/app"
npm ci --no-audit --no-fund >/dev/null 2>&1 || npm install --no-audit --no-fund >/dev/null
npm run build >/dev/null
test -f dist/index.html
[ -x "$APP/claude/node_modules/.bin/claude" ] || npm install --no-audit --no-fund --prefix "$APP/claude" @anthropic-ai/claude-code >/dev/null 2>&1 || echo "   The AI program did not install. Charts still work; run this again later to retry."
chown -R root:root "$APP"; chmod -R go-w "$APP"

echo "== 6 of 7. Your private sign-in key"
KEY=""
OLDHASH="$( [ -f "$ENVF" ] && grep -oP '^MYCHARTS_ACCESS_KEY_HASH=\K[0-9a-f]{64}' "$ENVF" || true)"
if [ -z "$OLDHASH" ] || [ "$NEWKEY" = 1 ]; then KEY="$(openssl rand -hex 32)"; HASH="$(printf '%s' "$KEY" | sha256sum | cut -d' ' -f1)"; else HASH="$OLDHASH"; fi
umask 027
cat > "$ENVF" <<EOT
MYCHARTS_PUBLIC_HOST=$DOMAIN
MYCHARTS_ACCESS_KEY_HASH=$HASH
MYCHARTS_DATA=$DATA
MYCHARTS_REMEMBER_FEED=1
MYCHARTS_CLAUDE_BIN=$APP/claude/node_modules/.bin/claude
EOT
chown root:boobook "$ENVF"; chmod 640 "$ENVF"

echo "== 7 of 7. Start it and switch on https"
cat > /etc/systemd/system/boobook.service <<EOT
[Unit]
Description=Boobook charting app
After=network-online.target
Wants=network-online.target

[Service]
User=boobook
Group=boobook
WorkingDirectory=$APP/app
EnvironmentFile=$ENVF
Environment=NODE_ENV=production HOME=$DATA/home PATH=$APP/node/bin:/usr/bin:/bin
ExecStart=$APP/node/bin/node node_modules/tsx/dist/cli.mjs server/index.ts
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DATA
ProtectHome=tmpfs
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true

[Install]
WantedBy=multi-user.target
EOT
systemctl daemon-reload
systemctl enable boobook.service >/dev/null 2>&1
systemctl restart boobook.service
if ! grep -q "^$DOMAIN {" /etc/caddy/Caddyfile 2>/dev/null; then
  [ -f /etc/caddy/Caddyfile ] && cp -n /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-boobook
  printf '%s {\n\tencode gzip\n\treverse_proxy 127.0.0.1:4780\n}\n' "$DOMAIN" > /etc/caddy/Caddyfile
fi
systemctl enable caddy >/dev/null 2>&1
systemctl reload caddy 2>/dev/null || systemctl restart caddy
command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active" && { ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; }

sleep 8
echo
if [ "$(systemctl is-active boobook)" = active ] && [ "$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $DOMAIN" http://127.0.0.1:4780/login)" = 200 ]; then
  echo "Boobook is running."
else
  echo "Boobook did not start. See why with:  sudo journalctl -u boobook -n 40 --no-pager"; exit 1
fi
if [ -n "$KEY" ]; then
  echo
  echo "YOUR PRIVATE SIGN-IN LINK (shown only this once - save it somewhere safe, like a password manager):"
  echo
  echo "   https://$DOMAIN/k/$KEY"
  echo
  echo "Anyone with this link can open your charts. Lost it? Run:  sudo bash install-server.sh --new-key"
else
  echo "Your sign-in link is unchanged:  https://$DOMAIN  (use the link you saved)"
fi
echo "It can take a minute for https to switch on the first time. Ports 80 and 443 must be open in your provider's firewall."
