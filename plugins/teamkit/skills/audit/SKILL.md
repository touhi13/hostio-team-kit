---
name: audit
description: Lead team only, and only for projects sold on CodeCanyon (teamkit cc enabled prints on). Run the CodeCanyon kit's audit over every part of the product and turn its blocker and high findings into work orders for the team that owns each; closes clean ones and reopens ones that came back. Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
argument-hint: "[--min medium] [yes]"
allowed-tools: Bash(teamkit:*), Bash(git:*), Write, mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_query, mcp__claude-artifacts__db_write
---

# CodeCanyon audit to work orders

Load the `teamkit:board` skill first and follow its writing and trust rules. The CodeCanyon kit decides what is a finding; this command only shares the result.

1. **Owner's machine.** `teamkit cc enabled` must print `on`, `teamkit team` must equal `teamkit lead`, and `teamkit cc where` must name a `codecanyon.json` with role `owner`. Otherwise stop: developers check their own changes with `teamkit cc check`.
2. **Checkouts.** The audit reads the clones on this machine as they are. For each component path in that config, `git -C <path> fetch --quiet` and `git -C <path> status -sb`; say which one is behind its remote, on a branch other than its main line, or has uncommitted changes. Ask the user whether to go on; do not pull for them.
3. **Audit.** `teamkit cc audit`. It prints the verdict, each part's blocker and high counts and the report file, and keeps the data in the clone's kit folder.
4. **Board state.** `db_query` collection `orders`, `where: [{field: "kind", op: "==", value: "audit"}]`, `limit: 1000`. Write the result exactly as returned (documents with their versions) to `$(teamkit state)/cc-board.json` with the Write tool.
5. **Plan.** `teamkit cc orders --board "$(teamkit state)/cc-board.json"` (add `--min medium` when the argument asks). It prints JSON: `summary`, `ops`, `skipped`, `waiting`. Show the user:
   - new orders per team, and the orders to refresh, close or reopen;
   - `skipped`: findings that are a decision, not a code fix (gates and owner questions). They stay with the user; list each rule with its question;
   - `waiting`: accepted fixes not yet in the audited checkout.
   Unless the argument says `yes`, ask once in plain text before writing.
6. **Write.** Follow the plan exactly; never add fields to it.
   - `op: "create"`: `set` `orders/<id>` with `doc`. If the write fails because the document exists, `db_get` it and treat it as an update.
   - `op: "update"`: `update` `orders/<id>` with `fields` and `ifVersion`. If the version moved, `db_get`, run steps 4 and 5 again for that order, and decide again.
   - At most 50 ops per `db_write`.
7. `update` `meta/board` (with its version) `lastAudit` = `{at: teamkit now, by: teamkit whoami, verdict, counts, commits: {<component>: <commit>}}`.
8. Finish with the verdict, orders created per team (with two or three IDs as examples), closed, reopened, the decisions left to the user, and the report file. Package-area findings in each repository (export-ignore, internal documents, AI tooling) are that team's orders too; the release zip itself is still built and checked by the owner with `codecanyon:package`.
