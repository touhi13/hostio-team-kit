# Changelog

## teamkit 0.2.1 — 2026-12-22

- Fix: the `teamkit` command was committed from Windows without its executable bit, so macOS and Linux answered "permission denied". A test now checks the mode of both kits' commands in git.
- The tests no longer fail on macOS, where the temporary folder has two names (`/var` and `/private/var`).

## teamkit 0.2.0 — 2026-12-22

- Automatic mode: `/teamkit:auto`, `teamkit ship-docs`, `signal`, `watch`, `start`, `auto`, `docs-ok`. The Stop hook asks for a handover after API commits and keeps an automatic session waiting for wake-ups.
- `/teamkit:init` creates the board first and `teamkit share` pushes the config with its link to every repository.
- `/teamkit:handover` writes missing guides and task rows itself and delivers them before publishing.

## teamkit 0.1.0 — 2026-12-22

- New plugin `teamkit`: the same work-order handover for any other project, with its own teams, docs and board from a project config (`/teamkit:init`). No default board: without a config the hooks are silent and every command refuses. CodeCanyon checks are optional per project.
- The `hostio` plugin is unchanged (still 0.2.2).

## 0.2.2 — 2026-12-10

- Frontend developers never pull the backend repository: they connect to the owner's API and read the guides that the backend copies into `Restaurant-Hostio/docs`. `hostio-kit spec-dir` now reads the frontend repository's own `docs/` when it holds `frontend-guide-v*.md` (else `../hostio/docs` as before), `/hostio:next` no longer asks the frontend for the backend commit, and `/hostio:doctor`, `/hostio:handover` and the README say where the guides come from. 27 tests.

## 0.2.1 — 2026-12-10

- Hooks found an old CodeCanyon kit (the install cache entry) and warned that it was missing: hooks get no plugin bin folders on PATH, so the bridge now also looks in the marketplace folder Claude Code loads the plugin from, and honours `CLAUDE_CONFIG_DIR`. 26 tests.

## 0.2.0 — 2026-12-09

Works together with the CodeCanyon kit (plugin `codecanyon` 1.4.0-beta.2 or later).

- Dependency: installing `hostio` installs `codecanyon@codecanyon-kit` at the same scope (`allowCrossMarketplaceDependenciesOn` in the marketplace).
- `hostio-kit cc`: `locate`, `where`, `setup` (developer `codecanyon.json` with role developer, outside the repositories), `check` (new blocker or high on changed lines; `--rule` for audit orders), `rule`, `audit` and `orders` (owner).
- `/hostio:audit`: the owner's CodeCanyon audit of all parts becomes `CC-<TEAM>-<RULE>` work orders; clean ones close, ones that come back after a merged fix reopen, decisions stay with the owner.
- `/hostio:next` loads `codecanyon:standards` and reads the rule for audit orders; `/hostio:done` requires `cc check`; `/hostio:sync` expects its proof line; `/hostio:doctor` checks the CodeCanyon kit and the product config; `/hostio:status` counts audit orders apart.
- SessionStart says the code is sold on CodeCanyon and warns when the CodeCanyon kit is missing.
- Board page shows audit orders with their rule, places and fix.
- Config keys `be_repo`, `cc_cli`, `base_branch`; `hostio-kit state`. 25 tests.

## 0.1.0 — 2026-12-09

- First version: work orders on the Hostio board (artifact db, collection `orders`).
- Skills: `board` (protocol), `handover`, `sync`, `next`, `done`, `block`, `request`, `status`, `doctor`.
- Hooks: SessionStart context per team; Stop reminders for unpublished task rows (backend) and unreported commits (frontend, mobile).
- `hostio-kit` helper; `extract-handover.mjs` and `apply-status.mjs` for the backend docs; 14 tests.
