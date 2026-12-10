---
name: handover
description: Backend only. Publish new or changed frontend (FE-xxx) and mobile (MOB-xxxx) task rows from docs/project-task-list.md to the Hostio board as work orders. Use it after writing a new frontend-guide or mobile-pos-guide version and its B/M task rows, or when the Stop hook says rows are missing from the board.
argument-hint: "[FE-420,MOB-2901 | B81 | M33]"
allowed-tools: Bash(hostio-kit:*), Bash(git status:*), Bash(git log:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_query, mcp__claude-artifacts__db_write
---

# Publish work orders

Load the `hostio:board` skill first and follow its writing rules.

1. Run `hostio-kit team`. Anything other than `be` → stop: "handover runs in the backend repository".
2. Run `git status --porcelain docs/`. If the task list or a guide has uncommitted changes, ask the user to commit them first: every order records the backend commit (`api.commit`) the frontend and mobile developers read the guide at.
3. Run `hostio-kit pending`. Each line is `ID SPECSHA STATUS`: the row is not on the board yet, or its spec changed since this clone last published. If `$ARGUMENTS` names IDs or an epic, keep only those (an epic: `hostio-kit extract --format lines --epic B81`). Nothing left → "The board already has every open task row" and stop.
4. Run `hostio-kit extract --format board --ids <comma-separated IDs>`. It prints `apiCommit`, `openapiSha` and, per order: `id, team, title, task, epic, epicHeading, statusInDocs, guide, specMissing, specSha`. An order with a non-empty `specMissing` points at a guide section that does not exist: do not publish it; tell the user which section is missing.
5. In batches of up to 30 IDs, `db_query` collection `orders` with `where: [{field: "id", op: "in", value: [...]}]` to get what the board already has, with versions.
6. Build the ops:
   - **Not on the board** → op `set`, path `orders/<ID>`, all schema fields. `status` = `statusInDocs` (a new row is `open`). `assignee` = "" (for a migrated `review` or `blocked` row from the mobile team, use "app team"). `history` = one entry `{action: "published", to: status}`. `createdBy` = `hostio-kit whoami`.
     For an `open` row, read its spec with `hostio-kit extract --ids <ID>` (the `spec` field only) and write 2–5 `acceptance` checks: short, testable, naming the endpoint, field, state or error the client must handle. Rows already in `review` or `blocked` may keep `acceptance: []`.
   - **On the board, same `specSha`** → no write.
   - **On the board, different `specSha`** → op `update` with `ifVersion`: `title, task, guide, epic, epicHeading, api, specSha, updatedAt`, a history entry `{action: "spec-changed"}`, and `needsRecheck: true` when the status is `review` or `done`. Never change `status`, `assignee`, `proof` or `acceptance` written by another team here; add acceptance lines only for new behaviour.
7. Write with `db_write`, at most 50 ops per call, one call at a time.
8. Update `meta/board.lastHandover` = `{at, by, apiCommit, count}` (`db_get` for the version, then `update`; `set` if it does not exist).
9. Record what the board now has: `hostio-kit published-add <ID> <SPECSHA> ...` for every order written or found unchanged.
10. Report in a few lines: created, updated (spec changed), unchanged, skipped (missing spec), grouped by team. Say that the developers see them with `/hostio:next` and on the board page.

The board does not replace the rules in `.ai/rules/app.md`: a new frontend guide is still copied to the frontend repository's `docs/` and committed there, and a new mobile guide version to `hostio-pos-mobile-docs` and `docs/mobile-app-kit/`, because the developers read the specification there, not in the backend repository.
