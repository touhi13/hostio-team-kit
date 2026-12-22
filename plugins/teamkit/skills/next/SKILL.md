---
name: next
description: Pick up work from the project board. Shows this team's queue, claims a work order safely, creates its branch, reads its specification and starts building it. Use it when the developer asks what to do next or names a work order (FE-12, REQ-...). Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
argument-hint: "[ID | release ID]"
allowed-tools: Bash(teamkit:*), Bash(git status:*), Bash(git switch:*), Bash(git log:*), Bash(git cat-file:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_query, mcp__claude-artifacts__db_write
---

# Start the next work order

Load the `teamkit:board` skill first and follow its writing and trust rules.

1. Run `teamkit team`, `teamkit whoami` and `teamkit active`. If a work order is active and no ID was given, continue that one: re-read it and go to step 6.
   `release <ID>`: set it back to `open` with `assignee: ""` (history `released`), run `teamkit deactivate`, and stop.
2. **Queue.** `db_query` collection `orders`, `where: [{field: "team", op: "==", value: <team>}, {field: "status", op: "in", value: ["open", "in_progress", "blocked"]}]`. Show at most 15 rows, sorted by epic then ID: first the person's own `in_progress`, then `open`, then `blocked` with its reason. Mention orders flagged `needsRecheck`.
3. **Choose.** Use the given ID. Otherwise propose the first `open` order of the oldest epic and ask the user in plain text.
4. **Claim.** `db_get orders/<ID>`. If it is `open`, or `in_progress` with this person as assignee, `update` with `ifVersion`: `status: "in_progress"`, `assignee`, `updatedAt`, history `{action: "claimed"}`. If another person holds it, or the write is refused because someone claimed it first, say so and offer the next one.
5. **Local.** `teamkit start <ID> <title words>` fetches, creates the branch from the newest main branch (or continues it) and marks the order active. It refuses when there are uncommitted changes: ask the user what to do with them. If this repository's AGENTS.md or CLAUDE.md names branches differently, create that branch yourself and run `teamkit activate <ID>`.
6. **Specification.** For `kind: "audit"` orders the rule is the specification: run `teamkit cc rule <audit.rule>` (why, fix, source) and `teamkit cc check --rule <audit.rule>` (every place left in this checkout; the board's `audit.files` can be older). Fix every place, including ones the board does not list, and skip the guide steps below.
   For other orders, `teamkit spec-dir` is the folder with the guides. For each entry in `guide.refs` (`<file> §<n>`), find the heading `## <n>.` or `### <n>` in that file and read that section. An order without guide refs is specified by its row in the lead team's task list. If the guide file or section is not there, ask the user to pull the repository that holds the guides. If spec-dir is inside a checkout of the lead repository, check that it has the order's commit with `git -C <spec-dir> cat-file -e <api.commit>^{commit}`. If the section is still missing or contradicts the board, run `/teamkit:block <ID>` with a request instead of guessing.
7. **CodeCanyon.** Skip this step when `teamkit cc enabled` prints `off`. Load the `codecanyon:standards` skill before writing code and follow it; the CodeCanyon kit checks each edited file and says what a reviewer would object to. If `teamkit cc locate` fails, tell the user and point to `/teamkit:doctor`; do not stop the work for it.
8. **Plan, then build.** List the acceptance checks (the board's `acceptance` plus what the section requires), the files likely touched, and the tests to write first. Follow this repository's AGENTS.md and CLAUDE.md. Commit in small steps with the ID in the message, e.g. `FE-12: status filter on the order list`.

When the work is finished, use `/teamkit:done <ID>`. When it is stuck, use `/teamkit:block <ID>`.
