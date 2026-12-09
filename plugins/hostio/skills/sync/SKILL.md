---
name: sync
description: Backend only. Accept the work frontend and mobile developers handed in on the Hostio board, send work back with a note, and write every board status back into docs/project-task-list.md and the guide status lines. Also lists open requests for the backend.
argument-hint: "[accept-all | ask]"
allowed-tools: Bash(hostio-kit:*), Bash(git:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_query, mcp__claude-artifacts__db_write
---

# Sync the board and the docs

Load the `hostio:board` skill first and follow its writing rules.

1. Run `hostio-kit team`; anything other than `be` → stop.
2. `db_query` collection `orders`, `where: [{field: "team", op: "in", value: ["fe", "mob"]}]`, `limit: 1000`.
3. **Review queue** (status `review`). For each order show: ID, title, assignee, `proof.commit`, branch, PR, `pushed`, the check lines and the acceptance evidence. Verify the commit when that team's repository is on this machine:
   - repository: `hostio-kit config get fe_repo` / `mob_repo`, default `../Restaurant-Hostio` and `../hostio_pos_app`;
   - `git -C <repo> fetch --quiet` and `git -C <repo> cat-file -e <commit>^{commit}`; a missing commit or failed checks is a reason to send it back.
   Unless `$ARGUMENTS` is `accept-all`, ask the user in plain text which to accept and which to send back (with a one-line note each). Accepted → `update` status `done` with history `{action: "accepted"}`. Sent back → status `in_progress`, history `{action: "changes-requested", note}`.
   An order with `needsRecheck: true` is never accepted silently: say that the spec changed after it was handed in (for an audit order: that the audit still found the rule after the fix commit).
   Every proof needs a `codecanyon check → pass` line. A missing, failed or `not run` line is a reason to send it back unless the user accepts it. Accepting an audit order (`kind: "audit"`) is provisional: the next `/hostio:audit` reopens it if the rule is still found once the fix commit is in this checkout.
4. **Docs.** Audit orders (`CC-...`) have no task-list row: skip them here. Run `hostio-kit extract --all-status --format lines` for the status each row has in the task list. For every order whose board status differs, map it (open 🔲, in_progress 🟡, review 🔍, done ✅, blocked ⛔) and run one `hostio-kit apply-status --set ID=status --set ...`. Skip `cancelled` and say so.
5. For rows that became ✅, follow the existing format of their B/M epic: note the team commit in the epic's `>` line (as earlier epics do, e.g. "Restaurant-Hostio `abc1234`"). When every row of an epic is ✅, flip the epic heading status, and flip the guide's "This file (vN)" status row to ✅ with that commit. Flipping that status row is the only edit allowed in an older guide (`.ai/rules/app.md`).
6. **Work for the backend**: `db_query` `orders` with `team == "be"` and status `open`, `in_progress` or `blocked`. List requests (ID, from, title, linked order) and the backend's own CodeCanyon audit orders (`CC-BE-...`) apart.
7. Update `meta/board.lastSync` = `{at, by}`.
8. Finish with: rows changed, orders accepted or sent back, open requests. Remind the user to commit the doc changes and to update the task-list counts and bottom line, as `.ai/rules/app.md` asks.
