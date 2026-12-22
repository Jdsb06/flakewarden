#!/usr/bin/env bash
# Real kill -9 of a running night, then the same command again. Writes what it did.
set -eo pipefail
cd "$(dirname "$0")"
set -a; . ../../.env; set +a
id=pdir2-plug
cmd=(node src/cli.ts night --target pdir2 --night-id "$id" --hours 0.4 --max-rounds 30 --max-fixes 3)
rec="runs/$id-pull-the-plug.txt"
say() { echo "$(date -Is) $*" | tee -a "$rec"; }
say "start: ${cmd[*]}  (code at $(git -C ../.. rev-parse --short HEAD))"
"${cmd[@]}" > "state/$id-1.stdout" 2>&1 &
# pull the plug while the second fix is being written
for _ in $(seq 1 600); do
  [[ -f "runs/$id.log" ]] && awk '/accepted fix/{a=1} a && /attempt 1\/2/{found=1} END{exit !found}' "runs/$id.log" && break
  sleep 2
done
sleep 20
say "log before the kill:"
grep -v ' round [0-9]* \[' "runs/$id.log" | grep -v 'NEW FLAKE\|diagnosed' | tail -6 | cut -c1-200 >> "$rec"
say "scripts/pull-the-plug.sh $id"
scripts/pull-the-plug.sh "$id" >> "$rec" 2>&1
sleep 3
say "processes left for this night: $(pgrep -fc -- "cli.ts night .*--night-id $id" || true)"
say "restart, same command"
"${cmd[@]}" > "state/$id-2.stdout" 2>&1 || true
say "finished: $(grep 'night finished' "state/$id-2.stdout" || echo 'no finish line')"
say "log lines after the restart:"
sed -n '/processing [0-9]* flake(s)/h;//!H;${x;p}' "runs/$id.log" | grep -v ' round [0-9]* \[' | grep -v 'diagnosed' | head -14 | cut -c1-200 >> "$rec"
