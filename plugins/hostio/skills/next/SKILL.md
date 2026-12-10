---
name: next
description: Pick up work from the Hostio board. Shows this team's queue, claims a work order safely, creates its branch, reads its specification from the guide (or, for a CodeCanyon audit order, the rule), and starts building it under the CodeCanyon standards. Use it when the developer asks what to do next or names a work order (FE-420, MOB-2901, CC-FE-NXT-IMAGES, REQ-...).
argument-hint: "[ID | release ID]"
allowed-tools: Bash(hostio-kit:*), Bash(git status:*), Bash(git switch:*), Bash(git log:*), Bash(git cat-file:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_query, mcp__claude-artifacts__db_write
---

# Start the next work order

Load the `hostio:board` skill first and follow its writing and trust rules.

1. Run `hostio-kit team`, `hostio-kit whoami` and `hostio-kit active`. If a work order is active and no ID was given, continue that one: re-read it and go to step 6.
   `release <ID>`: set it back to `open` with `assignee: ""` (history `released`), run `hostio-kit deactivate`, and stop.
2. **Queue.** `db_query` collection `orders`, `where: [{field: "team", op: "==", value: <team>}, {field: "status", op: "in", value: ["open", "in_progress", "blocked"]}]`. Show at most 15 rows, sorted by epic then ID: first the person's own `in_progress`, then `open`, then `blocked` with its reason. Mention orders flagged `needsRecheck`.
3. **Choose.** Use the given ID. Otherwise propose the first `open` order of the oldest epic and ask the user in plain text.
4. **Claim.** `db_get orders/<ID>`. If it is `open`, or `in_progress` with this person as assignee, `update` with `ifVersion`: `status: "in_progress"`, `assignee`, `updatedAt`, history `{action: "claimed"}`. If another person holds it, or the write is refused because someone claimed it first, say so and offer the next one.
5. **Local.** Run `hostio-kit activate <ID>`. If the working tree is clean, create the branch from the repository's main line: `git switch -c "$(hostio-kit branch <ID> <title words>)"`. If this repository's AGENTS.md or CLAUDE.md names branches differently, follow it.
6. **Specification.** For `kind: "audit"` orders the rule is the specification: run `hostio-kit cc rule <audit.rule>` (why, fix, source) and `hostio-kit cc check --rule <audit.rule>` (every place left in this checkout; the board's `audit.files` can be older). Fix every place, including ones the board does not list, and skip the guide steps below.
   For other orders, `hostio-kit spec-dir` is the folder with the guides. For each entry in `guide.refs` (`<file> §<n>`), find the heading `## <n>.` or `### <n>` in that file and read that section. In the frontend repository the guides are the copies in its own `docs/` (the backend copies each new guide there; the frontend team never needs the backend repository), so `api.commit` is for reference only. If the guide file or section is not there, ask the user to pull the frontend repository; if it is still missing, run `/hostio:block <ID>`. Only when spec-dir is a backend checkout (`<spec-dir>/../artisan` exists), check it has the order's commit with `git -C <spec-dir>/.. cat-file -e <api.commit>^{commit}` and ask the user to pull it if not. If the section is missing or contradicts the board, run `/hostio:block <ID>` with a request instead of guessing.
7. **CodeCanyon.** This code is sold on CodeCanyon. Load the `codecanyon:standards` skill before writing code and follow it; the CodeCanyon kit checks each edited file and says what a reviewer would object to. If `hostio-kit cc locate` fails, tell the user and point to `/hostio:doctor`; do not stop the work for it.
8. **Plan, then build.** List the acceptance checks (the board's `acceptance` plus what the section requires), the files likely touched, and the tests to write first. Follow this repository's AGENTS.md and CLAUDE.md. Commit in small steps with the ID in the message, e.g. `FE-420: transfer button on the table sheet`.

When the work is finished, use `/hostio:done <ID>`. When it is stuck, use `/hostio:block <ID>`.
