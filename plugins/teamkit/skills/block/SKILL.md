---
name: block
description: Mark a work order blocked with a clear reason. When the blocker is a change another team must make, also opens a linked request so it reopens automatically when that is done. Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
argument-hint: "[ID] [reason]"
allowed-tools: Bash(teamkit:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Block a work order

Load the `teamkit:board` skill first.

1. ID = the argument, or the one in `teamkit active`. Get a one-sentence reason from the user if none was given: what is missing, where (endpoint, field, screen, guide section), and what was tried.
2. If another team must change something, create the request first with the `teamkit:request` procedure, `unblocks: [<ID>]`.
3. `db_get orders/<ID>`, then `update` with `ifVersion`: `status: "blocked"`, `blocked: {reason, requestId, at}`, `updatedAt`, history `{action: "blocked", note: reason}`.
4. Run `teamkit deactivate` if this was the active order.
5. If a request was opened, run `teamkit signal <team>` for that team. Tell the user the order is blocked, and the request ID if one was opened.
