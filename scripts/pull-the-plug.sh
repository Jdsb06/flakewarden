#!/usr/bin/env bash
# Kill a running night and every process under it with SIGKILL, like a power cut.
# Usage: scripts/pull-the-plug.sh <night-id>
set -euo pipefail
night="${1:?usage: pull-the-plug.sh <night-id>}"
root="$(pgrep -f -- "cli.ts night .*--night-id ${night}( |\$)" | head -1 || true)"
[[ -n "$root" ]] || { echo "no running night '${night}'" >&2; exit 1; }
tree() {
  local pid="$1" child
  echo "$pid"
  for child in $(pgrep -P "$pid" || true); do tree "$child"; done
}
pids="$(tree "$root" | tr '\n' ' ')"
echo "killing: ${pids}"
ps -o pid,args -p "$(echo ${pids} | tr ' ' ',')" | cut -c1-150
kill -9 ${pids}
