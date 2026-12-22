---
name: sync
description: Lead team only. Accept the work other teams handed in on the project board, send work back with a note, and write every board status back into the task list. Also lists open requests for the lead team. Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
argument-hint: "[accept-all | ask]"
allowed-tools: Bash(teamkit:*), Bash(git:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_query, mcp__claude-artifacts__db_write
---

# Sync the board and the docs

Load the `teamkit:board` skill first and follow its writing rules.

1. `teamkit team` must equal `teamkit lead`; otherwise stop.
2. `db_query` collection `orders`, `where: [{field: "team", op: "in", value: [<every other team key in `teamkit project`>]}]`, `limit: 1000`.
3. **Review queue** (status `review`). For each order show: ID, title, assignee, `proof.commit`, branch, PR, `pushed`, the check lines and the acceptance evidence. Verify the commit when that team's repository is on this machine:
   - repository: `teamkit repo <team>` (skip the check and say so when that folder does not exist);
   - `git -C <repo> fetch --quiet` and `git -C <repo> cat-file -e <commit>^{commit}`; a missing commit or failed checks is a reason to send it back.
   Unless `$ARGUMENTS` is `accept-all`, or automatic mode is on in this session with `accept: true` (then its own acceptance checks decide), ask the user in plain text which to accept and which to send back (with a one-line note each). Accepted → `update` status `done` with history `{action: "accepted"}`; for an accepted request, also set every order in its `unblocks` that is still `blocked` back to `open` (history `{action: "unblocked", note: <request ID>}`). Sent back → status `in_progress`, history `{action: "changes-requested", note}`.
   An order with `needsRecheck: true` is never accepted silently: say that the spec changed after it was handed in (for an audit order: that the audit still found the rule after the fix commit).
   When `teamkit cc enabled` prints `on`: every proof needs a `codecanyon check → pass` line. A missing, failed or `not run` line is a reason to send it back unless the user accepts it. Accepting an audit order (`kind: "audit"`) is provisional: the next `/teamkit:audit` reopens it if the rule is still found once the fix commit is in this checkout.
4. **Docs.** Audit orders (`CC-...`) have no task-list row: skip them here. Run `teamkit extract --all-status --format lines` for the status each row has in the task list. For every order whose board status differs, map it (open 🔲, in_progress 🟡, review 🔍, done ✅, blocked ⛔) and run one `teamkit apply-status --set ID=status --set ...`. Skip `cancelled` and say so.
5. For rows that became ✅, follow the format the task list already uses for finished epics: the epic's status, the team commit, the guide's status line. Change nothing else in a guide.
6. **Work for the lead team**: `db_query` `orders` with `team == <lead>` and status `open`, `in_progress` or `blocked`. List requests (ID, from, title, linked order) and the lead team's own audit orders (`CC-...`) apart.
7. Update `meta/board.lastSync` = `{at, by}`.
8. Finish with: rows changed, orders accepted or sent back, open requests. Then `teamkit signal` every team whose orders changed. Commit the doc changes with `teamkit ship-docs` when automatic mode is on in this session, otherwise remind the user to; follow this repository's own rules for the task list.
