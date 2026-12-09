---
name: request
description: Ask another team for a change on the Hostio board, usually the frontend or mobile team asking the backend for an API change, a missing field, or a fix. Creates a REQ work order that the target team sees in its queue.
argument-hint: "[be|fe|mob] <what is needed>"
allowed-tools: Bash(hostio-kit:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Open a request

Load the `hostio:board` skill first.

1. Target team: the first argument if it is `be`, `fe` or `mob`, otherwise `be`. From team: `hostio-kit team`.
2. Write the request so the other team can act without asking back:
   - `title`: one line;
   - `task`: what is needed, why, and the exact place (endpoint and method, field, enum value, error code, guide section). Include what the client sees today. Never paste tokens, passwords, `.env` values or customer data.
3. ID = `hostio-kit req-id`. `db_get orders/<ID>` must return `exists: false` (otherwise get a new ID).
4. `set` the document: `schema: 1, id, kind: "request", team: <target>, title, task, status: "open", assignee: "", from: {team, by: hostio-kit whoami, order: <linked ID or "">}, unblocks: [<linked IDs>], acceptance: [what "fixed" means, 1–3 lines], guide: {file: null, version: null, refs: []}, history: [{action: "requested"}], createdAt, updatedAt, createdBy`.
5. Tell the user the ID. The backend sees requests in `/hostio:sync`, `/hostio:status` and `/hostio:next`.
