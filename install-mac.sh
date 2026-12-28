#!/usr/bin/env bash
# Sets up this copy of Boobook on a Mac (or a Linux desktop) and puts a "Boobook" starter on the Desktop.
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

chmod +x start-boobook.sh stop-boobook.sh 2>/dev/null || true
here="$(pwd)"
if [ -d "$HOME/Desktop" ]; then
  starter="$HOME/Desktop/Boobook.command"
  printf '#!/usr/bin/env bash\nexec bash "%s/start-boobook.sh"\n' "$here" > "$starter"
  chmod +x "$starter"
  echo "A starter called \"Boobook\" is on your Desktop."
fi

echo ""
echo "Done. Double-click \"Boobook\" on your Desktop, or run:  bash start-boobook.sh"
echo "It starts on fake prices; the README shows how to connect your broker."
