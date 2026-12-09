#!/usr/bin/env bash
# Stop: keep the board in step with the work, without nagging.
#  - backend: task rows exist that the board does not have yet  -> ask for /hostio:handover
#  - fe/mob : commits were made on an active work order        -> ask for /hostio:done or /hostio:block
# Each reminder fires once per change (same pending list / same HEAD never blocks twice),
# never while stop_hook_active is set, and never while snoozed (hostio-kit snooze <hours>).
set -u
. "$(dirname -- "${BASH_SOURCE:-$0}")/lib.sh"
INPUT=$(cat 2>/dev/null || true)
case "$INPUT" in *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0;; esac
[ -n "${HOSTIO_KIT_NO_STOP:-}" ] && exit 0
ROOT=$(project_root)
TEAM=$(detect_team "$ROOT")
[ "$TEAM" = unknown ] && exit 0
snoozed "$ROOT" && exit 0
SD=$(state_dir "$ROOT") || exit 0

if [ "$TEAM" = be ]; then
  P=$(pending_rows "$ROOT")
  [ -z "$P" ] && { rm -f "$SD/stop-pending"; exit 0; }
  key=$(printf '%s\n' "$P" | awk '{print $1":"$2}' | sort | paste -sd ',' -)
  [ -f "$SD/stop-pending" ] && [ "$(cat "$SD/stop-pending")" = "$key" ] && exit 0
  printf '%s' "$key" > "$SD/stop-pending"
  n=$(printf '%s\n' "$P" | grep -c .)
  ids=$(printf '%s\n' "$P" | awk '{print $1}' | head -n 10 | paste -sd ' ' -)
  emit_block "docs/project-task-list.md has $n frontend/mobile task row(s) that are not on the Hostio board yet or changed since the last publish: $ids. Run /hostio:handover now so the frontend and mobile developers get them. If they are not ready to hand over, say so in one line and stop (the user can pause this check with: hostio-kit snooze 4)."
  exit 0
fi

[ -f "$SD/active" ] || exit 0
read -r aid ahead aat < "$SD/active"
head=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo none)
[ "$head" = "$ahead" ] && exit 0
[ -f "$SD/reminded" ] && [ "$(cat "$SD/reminded")" = "$head" ] && exit 0
printf '%s' "$head" > "$SD/reminded"
emit_block "New commits exist on active work order $aid. If $aid is finished, run /hostio:done $aid so the board gets the commit and the check results. If it is stuck, run /hostio:block $aid. If it is simply still in progress, say so in one line and stop."
