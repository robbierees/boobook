#!/usr/bin/env bash
# Double-click to start Boobook and open it in your browser.
cd "$(dirname "$0")"
[ -x runtime/bin/node ] && export PATH="$PWD/runtime/bin:$PATH"
command -v node >/dev/null 2>&1 || { echo "Boobook is not set up yet. Double-click Mac - Install Boobook first."; read -r _; exit 1; }
exec node start.mjs
