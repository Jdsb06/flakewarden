#!/usr/bin/env bash
# One night of Flakewarden: deploy/night.sh [target] [hours]
# The night id is the date 12 hours ago, so a restart after midnight (or after a
# reboot next morning) resumes the same night instead of starting a new one.
set -eo pipefail
cd "$(dirname "$0")/.."
set -a
. ./.env
set +a
night_id="night-$(date -d '-12 hours' +%Y%m%d)"
exec systemd-inhibit --what=sleep:idle --who=flakewarden --why="Flakewarden night" \
  node src/cli.ts night --target "${1:-knack}" --night-id "$night_id" --hours "${2:-6}"
