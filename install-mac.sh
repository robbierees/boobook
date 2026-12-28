#!/usr/bin/env bash
# Sets up this copy of Boobook on a Mac (or a Linux desktop), then starts it and opens it in your browser.
# Run it from Terminal:  bash install-mac.sh
set -euo pipefail
cd "$(dirname "$0")"
echo "Boobook set-up"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org , then run this again."
  command -v open >/dev/null 2>&1 && open "https://nodejs.org" || true
  exit 1
fi
major="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
if [ "$major" -lt 20 ]; then echo "Node.js $major is too old. Install the current LTS version from https://nodejs.org , then run this again."; exit 1; fi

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

chmod +x "Start Boobook.command" 2>/dev/null || true
echo ""
echo "Done. Opening Boobook now, on fake prices. The README shows how to connect your broker."
echo "Next time: open http://127.0.0.1:4780 in your browser, or double-click \"Start Boobook\" in this folder."
echo "Tip: in Chrome or Edge, press the Install button at the right of the address bar to get Boobook as its own app with its own icon."
node start.mjs
