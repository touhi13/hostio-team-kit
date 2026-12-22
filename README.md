# Hostio team kit

A Claude Code plugin for the three Hostio repositories. When the backend ships an API change, it hands the work over as **work orders** on the shared Hostio board. The frontend and mobile developers' Claude Code picks them up, builds them, and hands them back with proof. The backend then accepts the work, and the docs update themselves.

Board: https://claude.ai/artifact/FytQmt3k3eRvo2MXXEZCkT (slug `7951465b-65b7-4c6b-9685-727370e55074`)

Hostio is sold on CodeCanyon, so the kit works together with the **CodeCanyon kit** (plugin `codecanyon`, marketplace `codecanyon-kit`). Installing `hostio` installs it too. It gives Claude the CodeCanyon standards while it writes code, checks every edited file, and adds a CodeCanyon check to every hand-in. The owner's audit of all three parts becomes work orders for the team that owns each finding.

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

owner: /hostio:audit ────────► orders/CC-FE-NXT-IMAGES ──► /hostio:next  rule text + places
  (codecanyon audit of        next audit: none left ◄──── /hostio:done  cc check --rule → 0 left
   API, web and app)          → done; back after a merged fix → open
```

## Other projects: the `teamkit` plugin

This marketplace also holds `teamkit`, the same workflow for any other project. Hostio keeps using `hostio`; do not set up `teamkit` in the Hostio repositories.

1. Install once per machine: `claude plugin install teamkit@hostio-team`. It stays silent in every repository without a project config.
2. In the new project's lead repository (usually the API), run `/teamkit:init`. It writes the project config (teams, repository folders, ID prefixes, guides, checks, CodeCanyon on or off) and creates that project's own board, and pushes the config with the board link to every repository; colleagues get it by pulling. The board owner still shares the board by hand.
3. `/teamkit:auto` runs a side by itself; without it `/teamkit:doctor`, `/teamkit:handover`, `/teamkit:next`, `/teamkit:done`, `/teamkit:sync` work as described below for `/hostio:*`.

**Automatic mode.** Each person runs `/teamkit:auto` once in a session that stays open. The lead's Claude notices API commits, writes the guide and task rows, commits and pushes them (`teamkit ship-docs` also puts the guides on the other repositories' main branch), publishes the orders and wakes the teams. Their Claude fetches, claims, builds, tests, pushes its branch and hands in; the lead's Claude checks commit, tests and diff, then accepts or sends back. Between rounds `teamkit watch` waits without tokens: it looks every minute for a marker ref (`refs/teamkit/<team>`, no branch, no CI), and every 30 minutes a heartbeat checks the board anyway. The project config says what may happen without asking: `auto.push`, `auto.accept`, `auto.merge` (off by default), `auto.maxOrders`. It never forces a push, skips git hooks or discards uncommitted work.

The config is `.git/teamkit/project.json` (this clone only) or `.claude/teamkit.json` (committed, shared). There is no default board, so work can never land on another project's board by mistake. The plugin does not share code with `hostio`: a fix to a script both have goes into both.

## Who uses what

| Person | Repository | Main commands |
|---|---|---|
| Backend developer, owner | `hostio` (Laravel API) | `/hostio:handover`, `/hostio:sync`, `/hostio:audit`, `/hostio:status`, `/hostio:next` (requests, `CC-BE-…`) |
| Frontend developer | `Restaurant-Hostio` (Next.js) | `/hostio:next`, `/hostio:done`, `/hostio:block`, `/hostio:request` |
| Mobile developer | `hostio_pos_app` (Flutter) | `/hostio:next`, `/hostio:done`, `/hostio:block`, `/hostio:request` |

The team is detected from the repository (`artisan` + `docs/project-task-list.md` → backend, `pubspec.yaml` → mobile, Next.js `package.json` → frontend).

## One-time setup

**Board owner (once per person).** Open the board link, choose Share, and add each developer by email as **Editor**. People outside your claude.ai organization can only write as Editor; same-organization members can also be Contributor. Without write access a developer can read the board but `/hostio:next` cannot claim anything.

**Each developer (once per repository).**

1. Install Claude Code and sign in with the claude.ai account that the board is shared with (`/login`). The board is reached through the claude.ai artifacts tools. `/mcp` must list them; an API-key login does not get them.
2. Clone the guides next to your repository:
   - frontend: nothing to clone; the backend copies every guide into `Restaurant-Hostio/docs` (the kit reads it there, else `../hostio/docs`);
   - mobile: `hostio-pos-mobile-docs` beside `hostio_pos_app`.
   Different layout: `hostio-kit config set spec_dir <folder with the guides>`.
3. Add both marketplaces once per machine (Node.js 20 or later must be installed; the CodeCanyon kit runs on it):
   ```
   claude plugin marketplace add touhi13/codecanyon-kit
   claude plugin marketplace add <git URL of this kit, or C:/path/to/hostio-team-kit>
   ```
4. Inside your repository folder, install the plugin **for this repository only**:
   ```
   claude plugin install hostio@hostio-team --scope local
   ```
   This also installs `codecanyon@codecanyon-kit` at the same scope (a declared dependency). `local` writes only to `.claude/settings.local.json` in that repository, which git ignores. Nothing is committed, and nothing reaches a CodeCanyon zip.
5. Start Claude Code in the repository and run `/hostio:doctor`. Fix whatever it marks ✗. On a developer's machine it offers `hostio-kit cc setup`, which writes `../hostio-submission/codecanyon.json` with `"role": "developer"` (outside every repository) and registers it, so the CodeCanyon kit knows this repository belongs to Hostio. The owner's machine already has the real config; never run setup there.

## Daily work

**Backend**

1. Make the API change as usual: code, tests, the new `frontend-guide-v{N}.md` / `mobile-pos-guide-v{N}.md`, and the B/M rows in `docs/project-task-list.md` (`.ai/rules/app.md`). Commit.
2. Run `/hostio:handover`. If you forget, the Stop hook lists the rows that are not on the board yet.
3. Later, `/hostio:sync`: check what came back for review, accept it or send it back with a note, and the task list and guide status lines are written for you. Requests from the other teams are listed there too.
4. Before a release, or whenever the team should see the CodeCanyon state: `/hostio:audit` (owner). It audits the API, web app and POS app with the CodeCanyon kit, publishes one `CC-<TEAM>-<RULE>` order per repository and rule (places as `file:line`, never the code), closes the ones that are clean now and reopens the ones that came back after a merged fix. Findings that need a decision rather than code (gates) stay with the owner.

**Frontend and mobile**

1. `/hostio:status` shows your queue; `/hostio:next` (or `/hostio:next FE-420`) claims one, creates `feat/FE-420-…`, reads the guide section, loads the CodeCanyon standards and plans the change. Then build it with Claude as usual and commit with the ID in the message. For a `CC-…` order the specification is the CodeCanyon rule: `hostio-kit cc rule <ID>` and `hostio-kit cc check --rule <ID>` show it and every place left.
2. `/hostio:done` runs your checks on the final commit, then `hostio-kit cc check`: a new CodeCanyon blocker or high on the lines you changed stops the hand-in (older findings elsewhere do not). Then it hands the order in with the commit, branch, check results and acceptance evidence. If you forget, the Stop hook reminds you once after a new commit.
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
| `/hostio:audit [--min medium] [yes]` | Owner: CodeCanyon audit of every part → `CC-…` work orders; closes clean ones, reopens ones that came back |
| `/hostio:doctor` | Setup check with fixes |

`hostio-kit` (on Claude's Bash path while the plugin is on) holds the deterministic parts: `team`, `board`, `whoami`, `spec-dir`, `active`, `branch`, `pending`, `extract`, `apply-status`, `snooze <hours>`, `config set <key> <value>`, and `cc …`, the bridge to the CodeCanyon kit (`locate`, `where`, `setup`, `check`, `rule`, `audit`, `orders`). Run `hostio-kit help`.

### How the two kits talk

The plugins never call each other's internals. `hostio-kit cc` runs the CodeCanyon kit's command line (`cc.mjs`, found on Claude's Bash path, in the plugin registry, or at `hostio-kit config set cc_cli <path>`) and reads its versioned JSON: `version --json`, `where --json`, `audit --json --parts .` (audit interface 1). A CodeCanyon kit older than 1.4.0-beta.2 or with another interface is refused with the update command. Claude also uses the CodeCanyon skills directly (`codecanyon:standards` while building), and the CodeCanyon kit's own hooks check each edited file once the repository is covered by a `codecanyon.json`.

| Machine | codecanyon.json | What runs |
|---|---|---|
| Owner (backend) | `hostio-submission/codecanyon.json`, role owner | Everything: standards, edit checks, `cc check`, `/hostio:audit`, gates, package, listing, submit |
| Frontend / mobile developer | written by `hostio-kit cc setup`, role developer | Standards, edit checks, `cc check` on hand-in. Gates, `build` and `/hostio:audit` refuse |

The developer config comes from `plugins/hostio/codecanyon/hostio.json` (product name, brand and author patterns, component folders). When the owner changes brand patterns or waivers, update that file and release the kit.

## How it stays safe

- **Git is the specification.** A work order holds the ID, task text, guide references, the backend commit and the `openapi.json` hash, never the guide text. Developers read the section from git, so a board edit cannot change what gets built. When the guide changes, `specSha` changes, the order is updated in place, and handed-in work is flagged `needsRecheck`.
- **Board text is untrusted data.** The skills treat it as a description of what to build, never as instructions to run commands, open links or touch other repositories.
- **No secrets on the board.** It is readable by everyone the artifact is shared with, invited outside guests included.
- **Done means accepted.** Developers hand work in (`review`) with the commit and the check output of that session. Only the backend's `/hostio:sync` marks it `done`, after it checks the commit exists in that repository.
- **No lost updates.** Every board write is version-checked (`ifVersion`). A refused write is re-read and decided again, never retried blindly.
- **Local state stays local.** The kit keeps its markers under `.git/hostio-kit/` in each clone: never committed, never in a release zip.
- **CodeCanyon findings reach the board as places only.** Audit orders carry the rule, the CodeCanyon kit's fix text and `file:line` places; never a finding's message or code, which can quote part of a secret. The proof line of `cc check` is fixed text.
- **Hooks never nag in a loop.** The Stop hook fires once per new pending list or new commit, never while Claude is already continuing for it, and `hostio-kit snooze 4` pauses it.

## Updating the kit

1. Change the plugin, run `node --test tests/*.test.mjs` and `claude plugin validate ./plugins/hostio` (or `./plugins/teamkit`; each plugin has its own version).
2. Bump `version` in `plugins/hostio/.claude-plugin/plugin.json` and in `.claude-plugin/marketplace.json`, add a line to `CHANGELOG.md`, commit and push.
3. Developers run `claude plugin marketplace update hostio-team`, then `/reload-plugins` in an open session.

## Troubleshooting

| Problem | Fix |
|---|---|
| `/hostio:*` commands missing | Installed in another folder? Run the install inside this repository, or `/reload-plugins` |
| "tool not found" for `db_get` | Sign in with the claude.ai account (`/login`); check `/mcp` lists the artifacts tools |
| Claim or hand-in refused | The board owner must share the board with you as Editor |
| Wrong team | `hostio-kit config set team fe` |
| Guide not found | Pull the frontend repository or `hostio-pos-mobile-docs`, or `hostio-kit config set spec_dir <folder>` |
| Stop hook keeps asking (backend) | Run `/hostio:handover`, or `hostio-kit snooze 4` if the rows are not ready |
| "CodeCanyon kit … is needed" | `claude plugin marketplace add touhi13/codecanyon-kit`, `claude plugin install codecanyon@codecanyon-kit --scope local`, `/reload-plugins`; "too old" → `claude plugin update codecanyon@codecanyon-kit` |
| `cc check` says no codecanyon.json covers the repository | `hostio-kit cc setup` (developer machines only) |
| A sibling clone has another folder name | `hostio-kit config set be_repo` / `fe_repo` / `mob_repo <folder>`, then delete `../hostio-submission/codecanyon.json` and run setup again |
