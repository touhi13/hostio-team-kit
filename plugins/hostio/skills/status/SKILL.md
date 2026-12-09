---
name: status
description: Show the Hostio board at a glance without changing anything - this team's open, in-progress, blocked and in-review work orders, the active one in this clone, and for the backend what still waits for handover or acceptance.
allowed-tools: Bash(hostio-kit:*), mcp__claude-artifacts__db_query
---

# Board status

Load the `hostio:board` skill first. This command only reads.

1. Run `hostio-kit team` and `hostio-kit active`. On the backend also `hostio-kit pending` (rows not yet published).
2. `db_query` collection `orders`, `limit: 1000`.
3. Show one small table of counts, team × status (open, in_progress, review, blocked, done). Count CodeCanyon audit orders (`kind: "audit"`) in a second row per team, so feature work and CodeCanyon fixes stay apart.
4. Then, for this team: the person's own `in_progress`, the next five `open` (oldest epic first), every `blocked` with its reason, and orders flagged `needsRecheck`.
   On the backend also: everything in `review` (waiting for `/hostio:sync`), open requests (`team: be`), and the number of unpublished rows.
5. End with the one command that moves things forward (e.g. "`/hostio:next FE-420`" or "`/hostio:sync` — 3 orders wait for acceptance").
