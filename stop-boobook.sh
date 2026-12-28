#!/usr/bin/env bash
# Stops the Boobook that was started from this folder on a Mac or Linux desktop. Nothing else is touched.
cd "$(dirname "$0")"
pid="$(cat data/boobook.pid 2>/dev/null || true)"
if [ -n "$pid" ] && ps -p "$pid" -o command= 2>/dev/null | grep -q "server/index.ts"; then
  kill "$pid" && echo "Boobook stopped."
  rm -f data/boobook.pid
else
  echo "Boobook is not running (or was not started from this folder)."
fi
