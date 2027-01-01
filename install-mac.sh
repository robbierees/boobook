#!/usr/bin/env bash
# Sets up this copy of Boobook on a Mac (or a Linux desktop), then starts it and opens it in your browser.
# Run it from Terminal:  bash install-mac.sh
set -euo pipefail
cd "$(dirname "$0")"
echo "Boobook set-up"

# Node.js runs Boobook. If this computer has no recent copy, fetch the official one into this folder (no password,
# nothing installed system-wide; deleting the Boobook folder removes it). Set BOOBOOK_OWN_NODE=1 to always do that.
have_node() { command -v node >/dev/null 2>&1 && [ "$(node -v | sed -E 's/^v([0-9]+).*/\1/')" -ge 20 ]; }
if [ -x runtime/bin/node ]; then export PATH="$PWD/runtime/bin:$PATH"
elif [ "${BOOBOOK_OWN_NODE:-}" = "1" ] || ! have_node; then
  echo "Fetching Node.js (the engine Boobook runs on) from nodejs.org, about 30 MB..."
  fetch_node() {
    local os arch base line want name
    case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) return 1 ;; esac
    case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; x86_64|amd64) arch=x64 ;; *) return 1 ;; esac
    base="https://nodejs.org/dist/latest-v22.x"
    line="$(curl -fsSL "$base/SHASUMS256.txt" | grep -E "node-v[0-9.]+-$os-$arch\.tar\.gz\$" | head -1)" || return 1
    [ -n "$line" ] || return 1
    want="${line%% *}"; name="${line##* }"
    curl -fsSL "$base/$name" -o "runtime-download.tar.gz" || return 1
    if command -v shasum >/dev/null 2>&1; then got="$(shasum -a 256 runtime-download.tar.gz | cut -d' ' -f1)"; else got="$(sha256sum runtime-download.tar.gz | cut -d' ' -f1)"; fi
    [ "$got" = "$want" ] || { echo "The download did not match its published checksum."; rm -f runtime-download.tar.gz; return 1; }
    rm -rf runtime && mkdir runtime && tar -xzf runtime-download.tar.gz -C runtime --strip-components=1 && rm -f runtime-download.tar.gz
  }
  if fetch_node; then export PATH="$PWD/runtime/bin:$PATH"
  else
    rm -f runtime-download.tar.gz
    echo "Could not fetch Node.js by itself. Install the LTS version from https://nodejs.org , then run this again."
    command -v open >/dev/null 2>&1 && open "https://nodejs.org" || true
    exit 1
  fi
fi

echo "Downloading what the app needs (a few minutes the first time)..."
npm install --no-fund --no-audit || { echo "The download failed. Check your internet connection and run this again."; exit 1; }
echo "Building the app..."
npm run build || { echo "The build failed."; exit 1; }

if ! command -v claude >/dev/null 2>&1; then
  printf "Add Claude Code so the AI panel works? (y/n) "
  read -r a || a=n
  if [ "$a" = "y" ]; then npm install -g @anthropic-ai/claude-code || echo "Claude Code did not install (try: sudo npm install -g @anthropic-ai/claude-code). The charts still work without it."; fi
fi

printf "Start Boobook by itself whenever you sign in to this computer, so it is always ready? (y/n) "
read -r a || a=n
if [ "$a" = "y" ]; then node start.mjs --autostart; fi

chmod +x "Mac - Start Boobook.command" 2>/dev/null || true
echo ""
echo "Done. Opening Boobook now, on real crypto prices. The README shows how to connect your broker."
echo "Next time: open http://127.0.0.1:4780 in your browser, or double-click \"Mac - Start Boobook\" in this folder."
echo "Tip: in Chrome or Edge, press the Install button at the right of the address bar to get Boobook as its own app with its own icon."
node start.mjs
