---
name: init
description: Set teamkit up for a project from start to end - create its board artifact, write the project config with the board link, push it to every repository, and prepare automatic mode. Use it when the user wants work-order handover between teams in a project that does not have it yet. Never for the Hostio repositories; they use the hostio plugin.
argument-hint: "[project name | config file]"
disable-model-invocation: true
allowed-tools: Bash(teamkit:*), Bash(git status:*), Bash(git rev-parse:*), Bash(git remote:*), Bash(git ls-remote:*), Read, Glob, Grep, Write, mcp__claude-artifacts__guide, mcp__claude-artifacts__publish_files, mcp__claude-artifacts__declare_capabilities, mcp__claude-artifacts__db_get, mcp__claude-artifacts__db_write
---

# Set up a project

If this repository has a `.git/hostio-kit` folder or the hostio plugin is enabled in it, stop: it already has its own kit and board. Run this in the lead repository (usually the API), on the machine of the person who will own the board.

1. **Already set up?** `teamkit project`. If it prints a config, show it and ask what to change; never create a second board for the same project.
2. **Learn, then ask once.** Read this repository and look at its sibling folders. Work out the teams, each team's repository folder, the lead, the task list, the guides, the lint and test commands, and the API paths. Then ask the user everything open in one message, with your proposal for each: which folders belong; sold on CodeCanyon or not; and the three automatic rules in plain words:
   - `push` (proposal: yes): commits of docs and work-order branches are pushed without asking, and guides and config go straight to each repository's main branch;
   - `accept` (proposal: yes): the lead's Claude accepts work after it checked commit, tests and diff;
   - `merge` (proposal: no): accepted work is merged into the main branch without a person looking.
   Their answer is the go-ahead for steps 3 to 5; say there that it includes creating the board and pushing the config.
3. **Board first.** With the claude-artifacts tools: read `guide` topic `pages`; copy `${CLAUDE_PLUGIN_ROOT}/templates/board.html` to a temporary file outside the repository with `PROJECT_NAME` replaced by the HTML-escaped project name; `publish_files` it as `index.html`, title "<Project> board", icon `kanban`; `declare_capabilities` with `{"db": {}}` on the returned slug and version. Then `db_write` `set` `meta/board` = `{schema: 1, kit: "teamkit"}` and read it back. If any of this fails, stop and say what failed; do not go on without a working board.
4. **Config.** Read `${CLAUDE_PLUGIN_ROOT}/templates/project.json` and write the adapted config to a temporary file, with the new slug in `board` and its link in `boardUrl`.
   - `teams.<key>`: `name`, `repo` (folder name), `lead: true` on exactly one, `prefix` for every team that receives task rows (`FE` → `FE-12`). Optional: `guide` (base name, `frontend-guide` → `frontend-guide-v3.md`), `specDirs` (folders in that repository for the guide copies, first one is where they are delivered), `checks` (commands that prove its work), `branch` (main branch, when it is not the remote's default).
   - `docs`, `taskList`, `openapi`: paths in the lead repository.
   - `auto`: the three rules, and `apiPaths` (folders whose changes can matter to other teams). `false` turns automatic mode off for the project.
   - `codecanyon`: `false`, or `{product, version, marketplace, brand, waivers}` as in a codecanyon.json; then a team may have `component` and `codecanyon` (extra component fields).
   If the lead repository has no task list, create it with a title only. Epics are `## <letters><number>. <heading>`, rows `| FE-1 | 🔲 Show the order list | v1 §2 |` under `| ID | Task | Guide |`; a row without a status emoji is history and is not published.
5. **Save and share.** `teamkit init <file>`, then `teamkit share`: it commits `.claude/teamkit.json` to the main branch of every repository cloned here and pushes it, so colleagues get the board link by pulling. A ✗ line names a repository that still needs it. For a product sold as source, make sure `.claude` is left out of the release zip (`.gitattributes`: `.claude export-ignore`).
6. Run `/teamkit:doctor`.
7. Finish with the board link and exactly what only the user can do: open the board, **Share**, add each colleague's email as **Editor** (no tool can do this). Then give one message to forward to the colleagues:
   - `claude plugin marketplace add touhi13/hostio-team-kit` and `claude plugin install teamkit@hostio-team`;
   - `git pull` in the project's repository, start Claude Code there, `/login` with the account the board is shared with;
   - `/teamkit:doctor`, then `/teamkit:auto` and leave the session open.
