---
name: handover
description: Lead team only. Publish new or changed task rows from the task list to the project board as work orders. Use it after writing a new guide version and its task rows, or when the Stop hook says rows are missing from the board. Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
argument-hint: "[FE-12,QA-3 | B12]"
allowed-tools: Bash(teamkit:*), Bash(git status:*), Bash(git log:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_query, mcp__claude-artifacts__db_write
---

# Publish work orders

Load the `teamkit:board` skill first and follow its writing rules.

1. `teamkit team` must equal `teamkit lead`. Otherwise stop: "handover runs in the lead repository". `teamkit project` shows `docs` and `taskList`.
2. **Write what is missing.** Look at the API changes since the last handover (`git log -p` on the routes, controllers, requests and resources; the `apiPaths` of `teamkit auto` when it is configured). If they change what another team builds on and the docs do not say so yet, write it now, following this repository's own rules for these files:
   - the next guide version for each affected team, `<docs>/<guide>-v<N+1>.md`, with numbered sections (`## 1. …`): what changed, each endpoint with method, path, request fields and rules, a real response, error codes, and what the client must do. Take every fact from the code and tests, never from memory. Do not edit an older version;
   - a new epic in `taskList`: `` ## B<next>. From `<guide file>` — <topic> 🔲 `` with one row per piece of work one person can finish and prove: `| FE-<next> | 🔲 <task> | v<N> §<section> |`.
   Uncommitted or failing API code is not ready to hand over: finish and commit it first, or say so and stop.
   Then get the docs to the other teams **before** the board: with `push: true` in `teamkit auto` run `teamkit ship-docs` (it commits only the docs, pushes this branch and puts the guides on each team's main branch); otherwise show the files and ask before running it. A line with ✗ → do not publish that team's orders; say what is wrong. Every order records the commit (`api.commit`) the guide was read at.
3. Run `teamkit pending`. Each line is `ID SPECSHA STATUS`: the row is not on the board yet, or its spec changed since this clone last published. If `$ARGUMENTS` names IDs or an epic, keep only those (an epic: `teamkit extract --format lines --epic B12`). Nothing left → "The board already has every open task row" and stop.
4. Run `teamkit extract --format board --ids <comma-separated IDs>`. It prints `apiCommit`, `openapiSha` and, per order: `id, team, title, task, epic, epicHeading, statusInDocs, guide, specMissing, specSha`. An order with a non-empty `specMissing` points at a guide section that does not exist: do not publish it; tell the user which section is missing.
5. In batches of up to 30 IDs, `db_query` collection `orders` with `where: [{field: "id", op: "in", value: [...]}]` to get what the board already has, with versions.
6. Build the ops:
   - **Not on the board** → op `set`, path `orders/<ID>`, all schema fields. `status` = `statusInDocs` (a new row is `open`). `assignee` = "" . `history` = one entry `{action: "published", to: status}`. `createdBy` = `teamkit whoami`.
     For an `open` row, read its spec with `teamkit extract --ids <ID>` (the `spec` field only) and write 2–5 `acceptance` checks: short, testable, naming the endpoint, field, screen, state or error to handle. Rows already in `review` or `blocked` may keep `acceptance: []`.
   - **On the board, same `specSha`** → no write.
   - **On the board, different `specSha`** → op `update` with `ifVersion`: `title, task, guide, epic, epicHeading, api, specSha, updatedAt`, a history entry `{action: "spec-changed"}`, and `needsRecheck: true` when the status is `review` or `done`. Never change `status`, `assignee`, `proof` or `acceptance` written by another team here; add acceptance lines only for new behaviour.
7. Write with `db_write`, at most 50 ops per call, one call at a time.
8. Update `meta/board.lastHandover` = `{at, by, apiCommit, count}` (`db_get` for the version, then `update`; `set` if it does not exist).
9. Record what the board now has: `teamkit published-add <ID> <SPECSHA> ...` for every order written or found unchanged, and `teamkit docs-ok`. Then `teamkit signal <team> ...` for every team that got something, so their automatic mode starts at once.
10. Report in a few lines: created, updated (spec changed), unchanged, skipped (missing spec), grouped by team. Say that the developers see them with `/teamkit:next` and on the board page.

`teamkit ship-docs` delivers the guides to the first folder in a team's `specDirs` (else `docs`). For a team whose repository is not cloned on this machine it says so: that guide must reach them another way before their orders are published.
