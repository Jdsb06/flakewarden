#!/usr/bin/env bash
# The agents part of the demo video, in one command: a real night on pdir2,
# kill -9 while Tirion is writing a fix, then the same command again.
# Nothing here is prepared or replayed; every line comes from the live run.
set -eo pipefail
cd "$(dirname "$0")/.."
if [[ -f .env ]]; then set -a; . ./.env; set +a; fi
# Two nights writing one state database is asking for trouble.
for pid in $(pgrep -f -- 'node src/cli.ts night ' || true); do
  if [[ "$(readlink "/proc/$pid/cwd" || true)" == "$PWD" ]]; then
    echo "A night is still running from this folder (process $pid). Record after it ends." >&2
    exit 1
  fi
done

mkdir -p state runs   # not there yet in a fresh clone
id="demo-$(date +%H%M%S)"
cmd=(node src/cli.ts night --target pdir2 --night-id "$id" --hours 0.2 --max-fixes 2)
log="runs/$id.log"
say() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
# the Scout's per-round lines are too much for a video
watch_log() { tail -n +"$1" -F "$log" 2>/dev/null | grep --line-buffered -v ' round [0-9]* \[\|NEW FLAKE' | stdbuf -oL cut -c1-150; }
# wait until the log has at least $1 lines matching "attempt 1/2"
await_fix() { until [[ "$(grep -c 'attempt 1/2' "$log" 2>/dev/null || true)" -ge "$1" ]]; do sleep 2; done; }
stop_watching() { kill "$watcher" 2>/dev/null || true; pkill -f -- "tail -n +.* -F $log" 2>/dev/null || true; }

say "Start a night:  ${cmd[*]}"
"${cmd[@]}" > "state/$id.out" 2>&1 &
watch_log 1 &
watcher=$!
await_fix 1
sleep 25

say "Pull the plug: kill -9 the night and Tirion, mid-fix"
stop_watching
scripts/pull-the-plug.sh "$id"
lines=$(wc -l < "$log")
sleep 3

say "Same command again"
"${cmd[@]}" >> "state/$id.out" 2>&1 &
watch_log $((lines + 1)) &
watcher=$!
await_fix 2
sleep 8

say "It resumed: the Scout did not run again and the investigation was reused. Stopping here."
stop_watching
scripts/pull-the-plug.sh "$id" > /dev/null
rm -f "state/$id.out"
echo "Full log: $log"
