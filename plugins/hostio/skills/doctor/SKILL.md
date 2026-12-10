---
name: doctor
description: Check that the Hostio kit works in this repository - team detection, git, the guide folder, node, the CodeCanyon kit and its product config, local-settings ignore, and read and write access to the Hostio board - and say how to fix each failure.
allowed-tools: Bash(hostio-kit:*), Bash(git:*), Bash(node --version), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Kit check

Report each check as ✓ or ✗ with a one-line fix. Stop at nothing; run them all.

1. **Team.** `hostio-kit team` prints `be`, `fe` or `mob`. ✗ → `hostio-kit config set team fe` (or `be`, `mob`).
2. **Git.** `git rev-parse --show-toplevel` works; `hostio-kit active` runs (the state folder is `.git/hostio-kit/`).
3. **Guides.** `hostio-kit spec-dir` prints a folder that holds `frontend-guide-v*.md` (frontend) or `mobile-pos-guide-v*.md` (mobile). ✗ → frontend: pull this repository (the backend copies every guide into its `docs/`); mobile: clone `hostio-pos-mobile-docs` next to this one; or `hostio-kit config set spec_dir <folder>`.
4. **Node.** `node --version` is 20 or later (the CodeCanyon kit and the bridge run on it). Backend: `hostio-kit pending` runs without an error.
5. **CodeCanyon kit.** `hostio-kit cc locate` prints the codecanyon CLI, its version and audit interface 1. ✗ → in a terminal: `claude plugin marketplace add touhi13/codecanyon-kit`, then `claude plugin install codecanyon@codecanyon-kit --scope local` in this folder (installing the hostio plugin again also pulls it), then `/reload-plugins`. "Too old" → `claude plugin update codecanyon@codecanyon-kit`.
6. **Product config.** `hostio-kit cc where` names a `codecanyon.json` and this repository as one of its components. ✗ on a developer's machine → `hostio-kit cc setup`: it writes `../hostio-submission/codecanyon.json` with role developer (outside every repository) and registers it, so the CodeCanyon kit checks each edited file here. Missing sibling clones are listed as missing; `hostio-kit config set fe_repo <folder>` (or `be_repo`, `mob_repo`) points to a clone with another name. Never run setup on the owner's machine: the owner's config already covers it.
7. **Board read.** `db_get` path `meta/board` on slug `hostio-kit board`. If the tool does not exist: Claude Code must be signed in with the claude.ai account (`/login`) and the artifacts tools must appear in `/mcp`. An answer with `exists: false` still means reading works.
8. **Board write.** `db_get presence/<hostio-kit me-key>`, then `set` it (or `update` with `ifVersion`) to `{name: hostio-kit whoami, team, at: hostio-kit now}`. A refused write → the board owner must share the artifact with this person as **Editor** (people outside the owner's organization need Editor; same-organization members can be Contributor).
9. **Local settings stay local.** `git check-ignore -q .claude/settings.local.json`. ✗ → add `.claude/settings.local.json` to `.gitignore`, so the kit's install line is never committed or shipped in a CodeCanyon zip.
10. **Config.** Show `hostio-kit config` and the board URL https://claude.ai/artifact/FytQmt3k3eRvo2MXXEZCkT.

Finish with "Ready" or the list of fixes, most important first.
