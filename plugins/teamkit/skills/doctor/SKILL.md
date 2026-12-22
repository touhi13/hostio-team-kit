---
name: doctor
description: Check that teamkit works in this repository - project config, team detection, guides, checks, and read and write access to the project board - and say how to fix each failure. Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
allowed-tools: Bash(teamkit:*), Bash(git:*), Bash(node --version), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Kit check

Report each check as ✓ or ✗ with a one-line fix. Run them all, unless check 1 fails.

1. **Project.** `teamkit project` prints the config. ✗ → `/teamkit:init`, and stop here: nothing else can work.
2. **Team.** `teamkit team` prints a team key. ✗ → `teamkit config set team <key>`.
3. **Node and git.** `node --version` is 20 or later; `teamkit state` prints a folder under `.git`.
4. **Specification.** Lead: `teamkit pending` runs without an error (it reads `taskList`). Others, when their team has a `guide`: `teamkit spec-dir` prints a folder that holds it. ✗ → pull the repository with the guides, or `teamkit config set spec_dir <folder>`.
5. **CodeCanyon**, only when `teamkit cc enabled` prints `on`: `teamkit cc locate` finds the CLI, and `teamkit cc where` names a `codecanyon.json` with this repository as a component. ✗ on a developer's machine → `teamkit cc setup`. Never run setup on the owner's machine.
6. **Board read.** `db_get` path `meta/board` on slug `teamkit board`. No such tool: sign in with the claude.ai account (`/login`) and check `/mcp`. `exists: false` still means reading works. "Declares no database": finish step 4 of `/teamkit:init`.
7. **Board write.** `db_get presence/<teamkit me-key>`, then `set` it (or `update` with `ifVersion`) to `{name: teamkit whoami, team, at: teamkit now}`. Refused → the board owner must share the artifact with this person as **Editor**.
8. **Automatic mode**, when `teamkit auto` works (it is allowed for the project): `git ls-remote origin HEAD` answers without asking for a password, and `git push --dry-run origin HEAD` is accepted. Lead: `teamkit repo <team>` is a clone of each other team's repository, with push access to its main branch; ✗ → clone it next to this one, or `teamkit config set <team>_repo <folder>`. A main branch that refuses direct pushes (protected) also refuses the guides: allow this person there, or set `teams.<key>.branch` to a branch that takes them.
9. **Config.** Show the team names, `teamkit config` and `boardUrl`.

Finish with "Ready" or the list of fixes, most important first.
