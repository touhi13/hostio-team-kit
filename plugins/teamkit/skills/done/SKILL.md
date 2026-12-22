---
name: done
description: Hand a finished work order back on the project board with proof (commit, branch, PR, the checks that ran now and their results, acceptance evidence). Moves it to review; the lead team accepts it with /teamkit:sync. Requests to the lead team are marked done directly. Only for a repository set up with teamkit; the Hostio repositories use the hostio plugin instead.
argument-hint: "[ID] [PR url]"
allowed-tools: Bash(teamkit:*), Bash(git:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Hand in a work order

Load the `teamkit:board` skill first and follow its writing rules.

1. ID = the argument, or the one in `teamkit active`. `db_get orders/<ID>`; it must be `in_progress` (or `blocked` being finished) and belong to this team.
2. **Proof gate.** Every item must hold; otherwise do not hand in and say what is missing.
   - **Committed.** `git status --porcelain` shows no uncommitted change that belongs to this work. Record `git rev-parse --short=10 HEAD` and the branch name.
   - **Pushed.** Check `git status -sb`. Ask the user before pushing, except when automatic mode is on in this session with `push: true`; record `pushed: true|false`.
   - **Checks ran now, on this commit.** Use the team's `checks` in `teamkit project`; without them, the commands in AGENTS.md / CLAUDE.md, else the lint, type-check and test commands the repository defines. If there are none, ask the user what proves this work and record that.
     Write each as one line, `<command> → pass (12 tests)` or `→ fail`. Any failure → fix it or stop. Never edit, skip or delete a test to make it pass.
   - **CodeCanyon check.** When `teamkit cc enabled` prints `on`: run `teamkit cc check`; for a `kind: "audit"` order, `teamkit cc check --rule <audit.rule>`. Exit 1 → do not hand in: fix the new blocker or high findings it lists (for an audit order, the places left). Exit 2 means the CodeCanyon kit is missing or broken: tell the user, hand in only if they agree, and record `codecanyon check → not run (<reason>)`. Copy the `Proof line` it prints into `checks` as it is; never copy finding messages to the board.
   - **Acceptance.** Go through every `acceptance` line and the guide section. One line of evidence each: a test name, a screen, or a file and function.
3. **Write.** `update` with `ifVersion`:
   - `proof: {commit, branch, pr, pushed, checks, acceptance, at}`, `updatedAt`, history `{action: "handed-in"}`, `needsRecheck: false`;
   - `status: "review"` for every order except a request to the lead team;
   - for a request done by the lead team (`kind: "request"`), `status: "done"`, then set every order in its `unblocks` that is still `blocked` back to `open` (history `{action: "unblocked", note: <request ID>}`).
4. Run `teamkit deactivate`, then `teamkit signal <lead>` (from the lead team: `teamkit signal` the team that asked). A failed signal only delays them; do not retry more than once.
5. Tell the user: "<ID> is handed in for review; the lead team accepts it with /teamkit:sync." Do not call it accepted or done.
