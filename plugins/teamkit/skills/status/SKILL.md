---
name: status
description: Show the project board at a glance without changing anything - this team's open, in-progress, blocked and in-review work orders, the active one in this clone, and for the lead team what still waits for handover or acceptance. Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
allowed-tools: Bash(teamkit:*), mcp__claude-artifacts__db_query
---

# Board status

Load the `teamkit:board` skill first. This command only reads.

1. Run `teamkit team` and `teamkit active`. In the lead repository also `teamkit pending` (rows not yet published).
2. `db_query` collection `orders`, `limit: 1000`.
3. Show one small table of counts, team × status (open, in_progress, review, blocked, done). If there are any, count CodeCanyon audit orders (`kind: "audit"`) in a second row per team, so feature work and CodeCanyon fixes stay apart.
4. Then, for this team: the person's own `in_progress`, the next five `open` (oldest epic first), every `blocked` with its reason, and orders flagged `needsRecheck`.
   For the lead team also: everything in `review` (waiting for `/teamkit:sync`), open requests to it, and the number of unpublished rows.
5. End with the one command that moves things forward (e.g. "`/teamkit:next FE-12`" or "`/teamkit:sync` — 3 orders wait for acceptance").
