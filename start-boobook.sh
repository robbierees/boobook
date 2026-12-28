#!/usr/bin/env bash
# Starts Boobook on a Mac or Linux desktop (if it is not already running) and opens it in your browser.
# Runs only on this computer: the app listens on 127.0.0.1 and nothing is sent to the cloud.
set -uo pipefail
cd "$(dirname "$0")"
url="http://127.0.0.1:4780/"
up() { curl -fs -m 2 "${url}api/boot" >/dev/null 2>&1; }

if ! up; then
  [ -d node_modules ] || npm install --no-fund --no-audit >/dev/null
  [ -f dist/index.html ] || npm run build >/dev/null
  mkdir -p data
  nohup node node_modules/tsx/dist/cli.mjs server/index.ts >> data/start.out 2>&1 &
  echo $! > data/boobook.pid
  for _ in $(seq 1 40); do up && break; sleep 0.5; done
fi

if up; then
  if command -v open >/dev/null 2>&1; then open "$url"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$url"; else echo "Boobook is running. Open $url in your browser."; fi
else
  echo "Boobook did not start. Look at data/app.log and data/start.out in this folder to see why."
  exit 1
fi
