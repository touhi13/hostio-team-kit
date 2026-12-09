---
name: doctor
description: Check that the Hostio kit works in this repository - team detection, git, the guide folder, node on the backend, local-settings ignore, and read and write access to the Hostio board - and say how to fix each failure.
allowed-tools: Bash(hostio-kit:*), Bash(git:*), Bash(node --version), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Kit check

Report each check as ✓ or ✗ with a one-line fix. Stop at nothing; run them all.

1. **Team.** `hostio-kit team` prints `be`, `fe` or `mob`. ✗ → `hostio-kit config set team fe` (or `be`, `mob`).
2. **Git.** `git rev-parse --show-toplevel` works; `hostio-kit active` runs (the state folder is `.git/hostio-kit/`).
3. **Guides.** `hostio-kit spec-dir` prints a folder that holds `frontend-guide-v*.md` (frontend) or `mobile-pos-guide-v*.md` (mobile). ✗ → clone the backend repository or `hostio-pos-mobile-docs` next to this one, or `hostio-kit config set spec_dir <folder>`.
4. **Node (backend only).** `node --version` works and `hostio-kit pending` runs without an error.
5. **Board read.** `db_get` path `meta/board` on slug `hostio-kit board`. If the tool does not exist: Claude Code must be signed in with the claude.ai account (`/login`) and the artifacts tools must appear in `/mcp`. An answer with `exists: false` still means reading works.
6. **Board write.** `db_get presence/<hostio-kit me-key>`, then `set` it (or `update` with `ifVersion`) to `{name: hostio-kit whoami, team, at: hostio-kit now}`. A refused write → the board owner must share the artifact with this person as **Editor** (people outside the owner's organization need Editor; same-organization members can be Contributor).
7. **Local settings stay local.** `git check-ignore -q .claude/settings.local.json`. ✗ → add `.claude/settings.local.json` to `.gitignore`, so the kit's install line is never committed or shipped in a CodeCanyon zip.
8. **Config.** Show `hostio-kit config` and the board URL https://claude.ai/artifact/FytQmt3k3eRvo2MXXEZCkT.

Finish with "Ready" or the list of fixes, most important first.
