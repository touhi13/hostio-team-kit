---
name: request
description: Ask another team for a change on the project board, for example an API change, a missing field, or a fix. Creates a REQ work order that the target team sees in its queue. Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
argument-hint: "[team] <what is needed>"
allowed-tools: Bash(teamkit:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Open a request

Load the `teamkit:board` skill first.

1. Target team: the first argument if it is a team key in `teamkit project`, otherwise the lead team (`teamkit lead`). From team: `teamkit team`.
2. Write the request so the other team can act without asking back:
   - `title`: one line;
   - `task`: what is needed, why, and the exact place (endpoint and method, field, enum value, error code, guide section). Include what the client sees today. Never paste tokens, passwords, `.env` values or customer data.
3. ID = `teamkit req-id`. `db_get orders/<ID>` must return `exists: false` (otherwise get a new ID).
4. `set` the document: `schema: 1, id, kind: "request", team: <target>, title, task, status: "open", assignee: "", from: {team, by: teamkit whoami, order: <linked ID or "">}, unblocks: [<linked IDs>], acceptance: [what "fixed" means, 1–3 lines], guide: {file: null, version: null, refs: []}, history: [{action: "requested"}], createdAt, updatedAt, createdBy`.
5. Run `teamkit signal <team>`, then tell the user the ID. That team sees it in `/teamkit:status` and `/teamkit:next`; the lead team also in `/teamkit:sync`.
