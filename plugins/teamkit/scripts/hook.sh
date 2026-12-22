#!/usr/bin/env bash
# Hooks run in every project, so without Node or a project config they stay silent.
command -v node >/dev/null 2>&1 || exit 0
exec node "$(dirname -- "${BASH_SOURCE:-$0}")/kit.mjs" hook "$1"
