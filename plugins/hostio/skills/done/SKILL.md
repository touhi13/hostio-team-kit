---
name: done
description: Hand a finished work order back on the Hostio board with proof (commit, branch, PR, the checks that ran now and their results including the CodeCanyon check, acceptance evidence). Moves it to review; the backend accepts it with /hostio:sync. Backend requests are marked done directly.
argument-hint: "[ID] [PR url]"
allowed-tools: Bash(hostio-kit:*), Bash(git:*), mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Hand in a work order

Load the `hostio:board` skill first and follow its writing rules.

1. ID = the argument, or the one in `hostio-kit active`. `db_get orders/<ID>`; it must be `in_progress` (or `blocked` being finished) and belong to this team.
2. **Proof gate.** Every item must hold; otherwise do not hand in and say what is missing.
   - **Committed.** `git status --porcelain` shows no uncommitted change that belongs to this work. Record `git rev-parse --short=10 HEAD` and the branch name.
   - **Pushed.** Check `git status -sb`. Ask the user before pushing; record `pushed: true|false`.
   - **Checks ran now, on this commit.** Use this repository's own commands from AGENTS.md / CLAUDE.md. Defaults:
     - frontend: `pnpm lint`, `pnpm typecheck`, `pnpm test` (at least the related test files);
     - mobile: `flutter analyze`, `flutter test` for the related files, and the full suite before a release; update goldens only for an intended UI change;
     - backend (requests): the affected `php artisan test --compact` files and `vendor/bin/pint --dirty --format agent`.
     Write each as one line, `<command> → pass (12 tests)` or `→ fail`. Any failure → fix it or stop. Never edit, skip or delete a test to make it pass.
   - **CodeCanyon check.** Run `hostio-kit cc check`; for a `kind: "audit"` order, `hostio-kit cc check --rule <audit.rule>`. Exit 1 → do not hand in: fix the new blocker or high findings it lists (for an audit order, the places left). Exit 2 means the CodeCanyon kit is missing or broken: tell the user, hand in only if they agree, and record `codecanyon check → not run (<reason>)`. Copy the `Proof line` it prints into `checks` as it is; never copy finding messages to the board.
   - **Acceptance.** Go through every `acceptance` line and the guide section. One line of evidence each: a test name, a screen, or a file and function.
3. **Write.** `update` with `ifVersion`:
   - `proof: {commit, branch, pr, pushed, checks, acceptance, at}`, `updatedAt`, history `{action: "handed-in"}`, `needsRecheck: false`;
   - `status: "review"` for frontend and mobile orders;
   - for a backend request (`kind: "request"`), `status: "done"`, then set every order in its `unblocks` that is still `blocked` back to `open` (history `{action: "unblocked", note: <request ID>}`).
4. Run `hostio-kit deactivate`.
5. Tell the user: "<ID> is handed in for review; the backend accepts it with /hostio:sync." Do not call it accepted or done.
