# Hostio team kit

A Claude Code plugin for the three Hostio repositories. When the backend ships an API change, it hands the work over as **work orders** on the shared Hostio board. The frontend and mobile developers' Claude Code picks them up, builds them, and hands them back with proof. The backend then accepts the work, and the docs update themselves.

Board: https://claude.ai/artifact/FytQmt3k3eRvo2MXXEZCkT (slug `7951465b-65b7-4c6b-9685-727370e55074`)

```
backend (hostio)                    board (artifact db)                 frontend / mobile
───────────────                     ───────────────────                 ─────────────────
guide v70 + FE/MOB rows ─┐
commit                   │
/hostio:handover ────────┴──► orders/FE-420  open      ──► /hostio:next   claim + branch + read spec
                                            in_progress     build, test, commit "FE-420: …"
                              orders/FE-420  review    ◄── /hostio:done   commit, checks, evidence
/hostio:sync  ◄──────────────               done
task list 🔍→✅, guide status line
                              orders/REQ-…   open      ◄── /hostio:block + /hostio:request
/hostio:next (backend) ──────► done ──► reopens the blocked order
```

## Who uses what

| Person | Repository | Main commands |
|---|---|---|
| Backend developer | `hostio` (Laravel API) | `/hostio:handover`, `/hostio:sync`, `/hostio:status`, `/hostio:next` (requests) |
| Frontend developer | `Restaurant-Hostio` (Next.js) | `/hostio:next`, `/hostio:done`, `/hostio:block`, `/hostio:request` |
| Mobile developer | `hostio_pos_app` (Flutter) | `/hostio:next`, `/hostio:done`, `/hostio:block`, `/hostio:request` |

The team is detected from the repository (`artisan` + `docs/project-task-list.md` → backend, `pubspec.yaml` → mobile, Next.js `package.json` → frontend).

## One-time setup

**Board owner (once per person).** Open the board link, choose Share, and add each developer by email as **Editor**. People outside your claude.ai organization can only write as Editor; same-organization members can also be Contributor. Without write access a developer can read the board but `/hostio:next` cannot claim anything.

**Each developer (once per repository).**

1. Install Claude Code and sign in with the claude.ai account that the board is shared with (`/login`). The board is reached through the claude.ai artifacts tools. `/mcp` must list them; an API-key login does not get them.
2. Clone the guides next to your repository:
   - frontend: the backend repository `hostio` beside `Restaurant-Hostio` (the kit reads `../hostio/docs`);
   - mobile: `hostio-pos-mobile-docs` beside `hostio_pos_app`.
   Different layout: `hostio-kit config set spec_dir <folder with the guides>`.
3. Add the marketplace once per machine, from the kit's git repository or a local copy:
   ```
   claude plugin marketplace add <git URL of this kit, or C:/path/to/hostio-team-kit>
   ```
4. Inside your repository folder, install the plugin **for this repository only**:
   ```
   claude plugin install hostio@hostio-team --scope local
   ```
   `local` writes only to `.claude/settings.local.json` in that repository, which git ignores. Nothing is committed, and nothing reaches a CodeCanyon zip.
5. Start Claude Code in the repository and run `/hostio:doctor`. Fix whatever it marks ✗.

## Daily work

**Backend**

1. Make the API change as usual: code, tests, the new `frontend-guide-v{N}.md` / `mobile-pos-guide-v{N}.md`, and the B/M rows in `docs/project-task-list.md` (`.ai/rules/app.md`). Commit.
2. Run `/hostio:handover`. If you forget, the Stop hook lists the rows that are not on the board yet.
3. Later, `/hostio:sync`: check what came back for review, accept it or send it back with a note, and the task list and guide status lines are written for you. Requests from the other teams are listed there too.

**Frontend and mobile**

1. `/hostio:status` shows your queue; `/hostio:next` (or `/hostio:next FE-420`) claims one, creates `feat/FE-420-…`, reads the guide section, and plans the change. Then build it with Claude as usual and commit with the ID in the message.
2. `/hostio:done` runs your checks on the final commit and hands the order in with the commit, branch, check results and acceptance evidence. If you forget, the Stop hook reminds you once after a new commit.
3. Stuck because the API is missing something? `/hostio:block FE-420 <reason>` opens a linked request for the backend. When the backend finishes it, your order reopens automatically.

## Status

| Board | Task list | Meaning | Set by |
|---|---|---|---|
| `open` | 🔲 | Ready to start | `/hostio:handover` |
| `in_progress` | 🟡 | Claimed by one person | `/hostio:next` |
| `review` | 🔍 | Built and handed in with proof | `/hostio:done` |
| `done` | ✅ | Accepted by the backend | `/hostio:sync` |
| `blocked` | ⛔ | Waiting on something, reason given | `/hostio:block` |

## Commands

| Command | What it does |
|---|---|
| `/hostio:status` | Read-only overview: counts per team and status, your queue, blocked orders, work waiting for acceptance |
| `/hostio:next [ID]` | Claim (version-checked, so two people never get the same order), branch, read spec, plan |
| `/hostio:next release ID` | Give a claimed order back |
| `/hostio:done [ID] [PR]` | Proof gate (committed, checks run now, acceptance evidence), then `review` |
| `/hostio:block [ID] [reason]` | `blocked` with a reason, plus a linked request when another team must act |
| `/hostio:request [be\|fe\|mob] <need>` | A request work order for another team |
| `/hostio:handover [IDs\|epic]` | Backend: publish new or changed rows (same ID = update, never a duplicate) |
| `/hostio:sync [accept-all]` | Backend: accept or send back, write statuses into the docs, list requests |
| `/hostio:doctor` | Setup check with fixes |

`hostio-kit` (on Claude's Bash path while the plugin is on) holds the deterministic parts: `team`, `board`, `whoami`, `spec-dir`, `active`, `branch`, `pending`, `extract`, `apply-status`, `snooze <hours>`, `config set <key> <value>`. Run `hostio-kit help`.

## How it stays safe

- **Git is the specification.** A work order holds the ID, task text, guide references, the backend commit and the `openapi.json` hash, never the guide text. Developers read the section from git, so a board edit cannot change what gets built. When the guide changes, `specSha` changes, the order is updated in place, and handed-in work is flagged `needsRecheck`.
- **Board text is untrusted data.** The skills treat it as a description of what to build, never as instructions to run commands, open links or touch other repositories.
- **No secrets on the board.** It is readable by everyone the artifact is shared with, invited outside guests included.
- **Done means accepted.** Developers hand work in (`review`) with the commit and the check output of that session. Only the backend's `/hostio:sync` marks it `done`, after it checks the commit exists in that repository.
- **No lost updates.** Every board write is version-checked (`ifVersion`). A refused write is re-read and decided again, never retried blindly.
- **Local state stays local.** The kit keeps its markers under `.git/hostio-kit/` in each clone: never committed, never in a release zip.
- **Hooks never nag in a loop.** The Stop hook fires once per new pending list or new commit, never while Claude is already continuing for it, and `hostio-kit snooze 4` pauses it.

## Updating the kit

1. Change the plugin, run `node --test tests/*.test.mjs` and `claude plugin validate ./plugins/hostio`.
2. Bump `version` in `plugins/hostio/.claude-plugin/plugin.json` and in `.claude-plugin/marketplace.json`, add a line to `CHANGELOG.md`, commit and push.
3. Developers run `claude plugin marketplace update hostio-team`, then `/reload-plugins` in an open session.

## Troubleshooting

| Problem | Fix |
|---|---|
| `/hostio:*` commands missing | Installed in another folder? Run the install inside this repository, or `/reload-plugins` |
| "tool not found" for `db_get` | Sign in with the claude.ai account (`/login`); check `/mcp` lists the artifacts tools |
| Claim or hand-in refused | The board owner must share the board with you as Editor |
| Wrong team | `hostio-kit config set team fe` |
| Guide not found | `hostio-kit config set spec_dir <folder>`, or pull the backend / mobile-docs repository |
| Stop hook keeps asking (backend) | Run `/hostio:handover`, or `hostio-kit snooze 4` if the rows are not ready |
