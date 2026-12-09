# Shared helpers for the hostio kit's hooks and the hostio-kit command.
# POSIX sh + git (works in Git Bash on Windows). Node 20+ runs the CodeCanyon bridge and the backend scripts.

HOSTIO_DEFAULT_BOARD="7951465b-65b7-4c6b-9685-727370e55074"

kit_root() {
  # scripts/lib.sh -> plugin root
  CDPATH= cd -- "$(dirname -- "${BASH_SOURCE:-$0}")/.." 2>/dev/null && pwd
}

project_root() {
  if [ -n "${CLAUDE_PROJECT_DIR:-}" ]; then printf '%s\n' "$CLAUDE_PROJECT_DIR"; return; fi
  git rev-parse --show-toplevel 2>/dev/null || pwd
}

# Per-clone state lives inside .git, so it is never committed and never shipped in a release zip.
state_dir() {
  gd=$(git -C "$1" rev-parse --absolute-git-dir 2>/dev/null) || return 1
  mkdir -p "$gd/hostio-kit" 2>/dev/null || return 1
  printf '%s\n' "$gd/hostio-kit"
}

config_get() { # root key
  sd=$(state_dir "$1") || return 0
  [ -f "$sd/config" ] && sed -n "s/^$2=//p" "$sd/config" | tail -n 1
}

config_set() { # root key value
  sd=$(state_dir "$1") || return 1
  touch "$sd/config"
  grep -v "^$2=" "$sd/config" > "$sd/config.tmp" 2>/dev/null
  printf '%s=%s\n' "$2" "$3" >> "$sd/config.tmp"
  mv "$sd/config.tmp" "$sd/config"
}

detect_team() { # root
  t=$(config_get "$1" team)
  case "${HOSTIO_TEAM:-$t}" in be|fe|mob) printf '%s\n' "${HOSTIO_TEAM:-$t}"; return;; esac
  if [ -f "$1/artisan" ] && [ -f "$1/docs/project-task-list.md" ]; then echo be
  elif [ -f "$1/pubspec.yaml" ]; then echo mob
  elif [ -f "$1/package.json" ] && grep -q '"next"' "$1/package.json"; then echo fe
  else echo unknown
  fi
}

team_name() {
  case "$1" in be) echo "backend (Laravel API)";; fe) echo "frontend (Next.js)";; mob) echo "mobile (Flutter)";; *) echo "unknown";; esac
}

board_slug() { # root
  b=$(config_get "$1" board)
  printf '%s\n' "${HOSTIO_BOARD:-${b:-$HOSTIO_DEFAULT_BOARD}}"
}

json_escape() {
  printf '%s' "$1" | tr -d '\r' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/	/\\t/g' | awk 'BEGIN{ORS=""} NR>1{print "\\n"} {print}'
}

emit_context() { # event text
  printf '{"hookSpecificOutput":{"hookEventName":"%s","additionalContext":"%s"}}\n' "$1" "$(json_escape "$2")"
}

emit_block() { # reason
  printf '{"decision":"block","reason":"%s"}\n' "$(json_escape "$1")"
}

# Backend only: task rows that are not on the board yet, or whose spec changed since the last publish.
# Prints "ID SPECSHA STATUS" lines. Needs node; prints nothing without it.
pending_rows() { # root
  command -v node >/dev/null 2>&1 || return 0
  sd=$(state_dir "$1") || return 0
  node "$(kit_root)/scripts/extract-handover.mjs" --repo "$1" --format lines 2>/dev/null |
    while read -r id sha st; do
      [ -n "$id" ] || continue
      grep -qx "$id $sha" "$sd/published" 2>/dev/null || printf '%s %s %s\n' "$id" "$sha" "$st"
    done
}

snoozed() { # root
  sd=$(state_dir "$1") || return 1
  [ -f "$sd/snooze" ] || return 1
  until=$(cat "$sd/snooze" 2>/dev/null)
  now=$(date +%s)
  [ -n "$until" ] && [ "$now" -lt "$until" ]
}
