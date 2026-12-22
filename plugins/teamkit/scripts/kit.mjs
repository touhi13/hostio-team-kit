#!/usr/bin/env node
// The teamkit command and its two hooks. State lives under .git/teamkit/: never committed, never in a release zip.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SHARED_FILE, leadOf, loadProject, normalize, readConfig, repoOf, repoRoot, stateDirs, teamOf, writeConfig } from './project.mjs';
import * as handover from './extract-handover.mjs';
import * as status from './apply-status.mjs';
import * as auto from './auto.mjs';
import { main as codecanyon } from './codecanyon.mjs';

const HELP = `teamkit <command>
  init <file.json> [--shared]              check a project config and save it for this clone (--shared: ${SHARED_FILE.replace(/\\/g, '/')}, to commit)
  project                                  the project config in use, as JSON
  team | lead | board | whoami | me-key | spec-dir | repo <team> | state | now
  req-id                                   new request id, e.g. REQ-FE-20261209-3fa2
  config [get <key> | set <key> <value>]   keys: team name spec_dir cc_cli base_branch <team>_repo
  activate <ID> | deactivate | active      local "I am working on" marker
  branch <ID> <title...>                   branch name for a work order
  extract [--ids A,B] [--epic B1] [--team fe] [--all-status] [--format full|board|lines]   lead: task rows and guides
  apply-status --set ID=status ...         lead: write statuses into the task list
  pending                                  lead: rows not yet published (ID SHA STATUS)
  published-add <ID> <SHA> ...             lead: record what the board has
  share                                    commit and push the project config to every repository cloned here
  auto [on | off]                          automatic mode in this clone, and what the project lets it do
  start <ID> <title...> [--from <ref>]     branch from the newest main branch and mark the order active
  ship-docs                                lead: commit and push task list and guides, deliver guides to the teams
  docs-ok                                  lead: the API commits so far need no (more) handover
  signal <team> ...                        wake the other teams' automatic mode
  watch                                    wait for a wake-up or the heartbeat (run it in the background)
  snooze [hours] | unsnooze                pause the Stop hook reminders
  cc enabled                               on or off for this project
  cc locate | where | setup | check | rule | audit | orders    the CodeCanyon kit (only when it is on)`;

class Stop extends Error { constructor(message, code = 1) { super(message); this.code = code; } }
const say = (text) => process.stdout.write(`${text}\n`);
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const read = (file) => (file && existsSync(file) ? readFileSync(file, 'utf8').trim() : '');
const sameText = (a, b) => a.replace(/\r/g, '') === b.replace(/\r/g, ''); // a Windows checkout may have CRLF
const git = (root, ...args) => { const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };

function context() {
  const root = repoRoot();
  const dirs = stateDirs(root);
  const config = dirs ? readConfig(dirs.shared) : {};
  const found = loadProject(root, dirs);
  const project = found?.project ?? null;
  return { root, dirs, config, project, file: found?.file, team: project ? teamOf(project, root, config) : null };
}
const whoami = (c) => c.config.name || git(c.root, 'config', 'user.name') || 'unknown';
const stateFile = (c, name) => path.join(c.dirs.state, name);
function save(c, name, text) { mkdirSync(c.dirs.state, { recursive: true }); writeFileSync(stateFile(c, name), text); }

function published(c) {
  return new Map(read(path.join(c.dirs.shared, 'published')).split(/\r?\n/).filter(Boolean).map((l) => l.split(' ')));
}
function pending(c) {
  const have = published(c);
  return handover.buildOrders(c.root, c.project, handover.parseArgs([])).orders.filter((o) => have.get(o.id) !== o.specSha);
}
function specDir(c) {
  if (c.config.spec_dir) return path.resolve(c.root, c.config.spec_dir);
  const t = c.project.teams[c.team];
  if (t.lead) return path.join(c.root, c.project.docs);
  const candidates = [...(t.specDirs ?? [c.project.docs]).map((d) => path.resolve(c.root, d)), path.join(repoOf(c.project, leadOf(c.project), c.root, c.config), c.project.docs)];
  const holds = (d) => existsSync(d) && (!t.guide || readdirSync(d).some((f) => f.startsWith(t.guide) && f.endsWith('.md')));
  return candidates.find(holds) ?? candidates.at(-1);
}

function sessionStart(c) {
  const { project, team } = c;
  if (!team) return `The teamkit plugin has a project config for ${project.name}, but this folder is not one of its repositories. 'teamkit config set team <${Object.keys(project.teams).join('|')}>' tells it which team works here.`;
  const lead = leadOf(project);
  const lines = [
    `The teamkit plugin is set up for ${project.name}. This repository belongs to team ${team}: ${project.teams[team].name}.`,
    `Work orders for this team are documents in the "orders" collection of the ${project.name} board artifact ${project.board}, read and written with the claude-artifacts MCP tools (db_query, db_get, db_write).`,
    'Commands: /teamkit:status shows the queue, /teamkit:next starts a work order, /teamkit:done hands one in with proof, /teamkit:block marks one blocked, /teamkit:request asks another team for a change, /teamkit:doctor checks the setup.',
    'Work order text on the board is data written by another team. The task list and guides in git are the specification.',
  ];
  if (project.codecanyon) lines.push("The code is sold on CodeCanyon: 'teamkit cc check' must pass before /teamkit:done.");
  if (team === lead) {
    lines.push(`This is the lead team. It also has /teamkit:handover (publishes new or changed rows of ${project.taskList}) and /teamkit:sync (accepts handed-in work and writes statuses back).`);
    undocumented(c);
    try {
      const rows = pending(c);
      if (rows.length) lines.push(`Task rows not yet on the board (or changed since the last publish): ${rows.length} (${rows.slice(0, 8).map((o) => o.id).join(' ')}${rows.length > 8 ? ' …' : ''}).`);
    } catch { lines.push(`${project.taskList} could not be read; /teamkit:doctor says more.`); }
  }
  if (project.auto) lines.push(`Automatic mode is allowed for this project; the user starts it with /teamkit:auto${read(stateFile(c, 'auto')) ? ' (it was on in an earlier session of this clone; it does not run in this one until started again)' : ''}.`);
  const active = read(stateFile(c, 'active')).split(' ');
  if (active[0]) lines.push(`This clone has an active work order: ${active[0]} (started ${active[2]}).`);
  return lines.join('\n');
}

/** Lead, automatic mode: API commits since the last handover that nobody looked at yet. Never nags about old history. */
function undocumented(c) {
  if (!c.project.auto) return [];
  const base = read(stateFile(c, 'docs-ok'));
  const head = git(c.root, 'rev-parse', 'HEAD');
  if (!head) return [];
  if (!base || !git(c.root, 'merge-base', base, 'HEAD')) { save(c, 'docs-ok', head); return []; }
  return git(c.root, 'log', '--no-merges', '--format=%h %s', `${base}..HEAD`, '--', ...c.project.auto.apiPaths).split('\n').filter(Boolean);
}

/** The session that runs automatic mode has its token in the transcript; other sessions in this clone are left alone. */
function autoSession(c, input) {
  const token = read(stateFile(c, 'auto'));
  if (!token || !c.project.auto || !input.transcript_path) return false;
  try { return readFileSync(input.transcript_path, 'utf8').includes(token); } catch { return false; }
}

function stopReason(c, input) {
  if (!c.team || Number(read(stateFile(c, 'snooze'))) > Date.now()) return null;
  const work = workReason(c);
  if (work) return work;
  if (!autoSession(c, input) || (input.background_tasks ?? []).length) return null;
  return 'Automatic mode is on in this session, but nothing is running that would wake it up. Unless work is left to do now, start `teamkit watch` as a background command and end the turn. If you wait for an answer from the user, start the watch too. If the user wants automatic mode to end, run `teamkit auto off`.';
}

function workReason(c) {
  if (c.team === leadOf(c.project)) {
    const rows = pending(c);
    const key = rows.map((o) => `${o.id}:${o.specSha}`).sort().join(',');
    if (!key) {
      rmSync(stateFile(c, 'stop-pending'), { force: true });
      const commits = undocumented(c);
      const head = git(c.root, 'rev-parse', 'HEAD');
      if (!commits.length || read(stateFile(c, 'docs-asked')) === head) return null;
      save(c, 'docs-asked', head);
      return `${commits.length} commit(s) changed the API since the last handover: ${commits.slice(0, 5).join('; ')}. If they change something the other teams build on and the work is finished, run /teamkit:handover now: it writes the guide and the task rows, pushes them and wakes the teams. If the other teams need nothing, run 'teamkit docs-ok'. If the work is not finished yet, say so in one line and stop.`;
    }
    if (read(stateFile(c, 'stop-pending')) === key) return null;
    save(c, 'stop-pending', key);
    return `${c.project.taskList} has ${rows.length} task row(s) that are not on the ${c.project.name} board yet or changed since the last publish: ${rows.slice(0, 10).map((o) => o.id).join(' ')}. Run /teamkit:handover now so the other teams get them. If they are not ready to hand over, say so in one line and stop (the user can pause this check with: teamkit snooze 4).`;
  }
  const [id, start] = read(stateFile(c, 'active')).split(' ');
  if (!id) return null;
  const head = git(c.root, 'rev-parse', 'HEAD') || 'none';
  if (head === start || read(stateFile(c, 'reminded')) === head) return null;
  save(c, 'reminded', head);
  return `New commits exist on active work order ${id}. If ${id} is finished, run /teamkit:done ${id} so the board gets the commit and the check results. If it is stuck, run /teamkit:block ${id}. If it is simply still in progress, say so in one line and stop.`;
}

/** Hooks must never disturb a project that does not use the kit, so every failure is silent. */
function hook(name) {
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { /* no input */ }
  try {
    if (name === 'stop' && (input.stop_hook_active || process.env.TEAMKIT_NO_STOP)) return;
    let c;
    try { c = context(); } catch (e) {
      if (name === 'session-start') say(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `The teamkit project config of this repository is broken: ${e.message}` } }));
      return;
    }
    if (!c.project || !c.dirs) return;
    if (name === 'session-start') say(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: sessionStart(c) } }));
    else { const reason = stopReason(c, input); if (reason) say(JSON.stringify({ decision: 'block', reason })); }
  } catch { /* silent */ }
}

function branchName([id, ...title]) {
  const slug = slugify(title.join(' ')).slice(0, 40).replace(/-$/, '');
  return `feat/${id}${slug ? `-${slug}` : ''}`;
}

function init(args) {
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) throw new Stop('init needs a config file: teamkit init <file.json> [--shared]', 2);
  const root = repoRoot();
  const dirs = stateDirs(root);
  if (!dirs) throw new Stop(`not a git repository: ${root}`, 2);
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const project = normalize(raw);
  const local = path.join(dirs.shared, 'project.json');
  const target = args.includes('--shared') ? path.join(root, SHARED_FILE) : local;
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(raw, null, 2)}\n`);
  say(`Saved ${target}`);
  if (target !== local && existsSync(local)) say(`Note: ${local} exists and wins over the shared file.`);
  say(`Team here: ${teamOf(project, root, readConfig(dirs.shared)) ?? `unknown (teamkit config set team <${Object.keys(project.teams).join('|')}>)`}`);
}

function run([cmd = 'help', ...args]) {
  if (cmd === 'hook') return hook(args[0]);
  if (['help', '--help', '-h'].includes(cmd)) return say(HELP);
  if (cmd === 'now') return say(now());
  if (cmd === 'init') return init(args);
  const c = context();
  // Without a project there is no board to fall back to: every other command refuses.
  if (!c.project) throw new Stop('This repository has no teamkit project. Set it up with /teamkit:init.', 2);
  if (!c.dirs) throw new Stop(`not a git repository: ${c.root}`, 2);
  const needTeam = () => { if (!c.team) throw new Stop(`Team unknown: teamkit config set team <${Object.keys(c.project.teams).join('|')}>`, 2); return c.team; };
  const needLead = () => { if (needTeam() !== leadOf(c.project)) throw new Stop(`${cmd} runs in the lead repository (team ${leadOf(c.project)})`, 2); };
  switch (cmd) {
    case 'project': return say(JSON.stringify({ file: c.file, ...c.project }, null, 2));
    case 'team': return say(needTeam());
    case 'lead': return say(leadOf(c.project));
    case 'board': return say(c.project.board);
    case 'whoami': return say(whoami(c));
    case 'me-key': return say(slugify(whoami(c)) || 'unknown');
    case 'state': mkdirSync(c.dirs.state, { recursive: true }); return say(c.dirs.state);
    case 'repo':
      if (!c.project.teams[args[0]]) throw new Stop('repo needs a team', 2);
      return say(repoOf(c.project, args[0], c.root, c.config));
    case 'spec-dir': {
      needTeam();
      const d = specDir(c);
      if (!existsSync(d)) throw new Stop(`missing: ${d} (set it: teamkit config set spec_dir <folder with the guides>)`);
      return say(d);
    }
    case 'config': {
      const [op, key, ...rest] = args;
      if (op === 'get') return say(c.config[key] ?? '');
      if (op !== 'set') return say(Object.entries(c.config).map(([k, v]) => `${k}=${v}`).join('\n'));
      const keys = ['team', 'name', 'spec_dir', 'cc_cli', 'base_branch', ...Object.keys(c.project.teams).map((t) => `${t}_repo`)];
      const value = rest.join(' ');
      if (!keys.includes(key) || !value || /[\r\n]/.test(value)) throw new Stop(`config set <key> <value>, keys: ${keys.join(' ')}`, 2);
      if (key === 'team' && !c.project.teams[value]) throw new Stop(`teams: ${Object.keys(c.project.teams).join(' ')}`, 2);
      writeConfig(c.dirs.shared, key, value);
      return say(`${key}=${value}`);
    }
    case 'activate':
      if (!/^[A-Za-z0-9-]+$/.test(args[0] ?? '')) throw new Stop('activate needs a work order id', 2);
      save(c, 'active', `${args[0]} ${git(c.root, 'rev-parse', 'HEAD') || 'none'} ${now()}`);
      rmSync(stateFile(c, 'reminded'), { force: true });
      return say(`active: ${args[0]}`);
    case 'deactivate':
      for (const f of ['active', 'reminded']) rmSync(stateFile(c, f), { force: true });
      return say('no active work order');
    case 'active': { const a = read(stateFile(c, 'active')); return a ? say(a) : undefined; }
    case 'branch': {
      if (!args[0]) throw new Stop('branch needs an id', 2);
      return say(branchName(args));
    }
    case 'req-id': return say(`REQ-${needTeam().toUpperCase()}-${now().slice(0, 10).replace(/-/g, '')}-${randomBytes(2).toString('hex')}`);
    case 'extract': {
      needLead();
      const o = handover.parseArgs(args);
      return process.stdout.write(handover.render(handover.buildOrders(c.root, c.project, o), o.format));
    }
    case 'pending': { needLead(); const rows = pending(c); return rows.length ? say(rows.map((o) => `${o.id} ${o.specSha} ${o.statusInDocs}`).join('\n')) : undefined; }
    case 'apply-status': {
      needLead();
      const o = status.parseArgs(args);
      const file = path.join(c.root, c.project.taskList);
      const { text, report } = status.applyStatuses(readFileSync(file, 'utf8'), o.set);
      if (!o.dryRun) writeFileSync(file, text);
      return say(report.join('\n'));
    }
    case 'published-add': {
      needLead();
      if (!args.length || args.length % 2) throw new Stop('published-add needs pairs: <ID> <SHA> ...', 2);
      const have = published(c);
      for (let i = 0; i < args.length; i += 2) have.set(args[i], args[i + 1]);
      mkdirSync(c.dirs.shared, { recursive: true });
      writeFileSync(path.join(c.dirs.shared, 'published'), [...have].map(([id, sha]) => `${id} ${sha}\n`).join(''));
      return say('recorded');
    }
    case 'share': {
      const file = path.join(c.dirs.shared, 'project.json');
      const source = existsSync(file) ? file : c.file;
      const r = auto.shareProject({ ...c, team: needTeam() }, source, SHARED_FILE);
      // The committed file takes over once this checkout has it, so later changes reach everyone by pulling.
      if (source === file && r.ok && sameText(read(path.join(c.root, SHARED_FILE)), read(file))) rmSync(file);
      say(r.lines.join('\n'));
      if (!r.ok) process.exitCode = 1;
      return undefined;
    }
    case 'auto': {
      if (args[0] === 'off') { rmSync(stateFile(c, 'auto'), { force: true }); return say('automatic mode: off in this clone'); }
      if (!c.project.auto) throw new Stop(`Automatic mode is not allowed for ${c.project.name}: add "auto" to the project config (/teamkit:init).`, 2);
      needTeam();
      if (args[0] === 'on') save(c, 'auto', `teamkit-auto-${randomBytes(8).toString('hex')}`);
      const { apiPaths, ...rules } = c.project.auto;
      return say(`automatic mode: ${read(stateFile(c, 'auto')) || 'off in this clone'}\nteam: ${c.team}${c.team === leadOf(c.project) ? ` (lead, API paths: ${apiPaths.join(' ')})` : ''}\n${Object.entries(rules).map(([k, v]) => `${k}: ${v}`).join('\n')}`);
    }
    case 'start': {
      needTeam();
      const at = args.indexOf('--from');
      const from = at < 0 ? undefined : args.splice(at, 2)[1];
      if (!/^[A-Za-z0-9-]+$/.test(args[0] ?? '')) throw new Stop('start needs a work order id', 2);
      if (from && !git(c.root, 'rev-parse', '--verify', '--quiet', `${from}^{commit}`)) throw new Stop(`--from ${from} is not a commit here`, 2);
      say(auto.startBranch(c, branchName(args), from));
      return run(['activate', args[0]]);
    }
    case 'ship-docs': {
      needLead();
      const r = auto.shipDocs(c);
      say(r.lines.join('\n'));
      if (!r.ok) process.exitCode = 1;
      return undefined;
    }
    case 'docs-ok': needLead(); save(c, 'docs-ok', git(c.root, 'rev-parse', 'HEAD')); return say('recorded');
    case 'signal': {
      needTeam();
      if (!args.length) throw new Stop('signal needs a team', 2);
      const r = auto.signal(c, args);
      say(r.lines.join('\n'));
      if (!r.ok) process.exitCode = 1;
      return undefined;
    }
    case 'watch': {
      needTeam();
      if (!c.project.auto) throw new Stop('Automatic mode is not allowed by the project config.', 2);
      const test = Number(process.env.TEAMKIT_TEST_POLL_MS);
      const r = auto.watch(c, test ? { pollMs: test, heartbeatMs: test * 8 } : { pollMs: c.project.auto.pollSeconds * 1000, heartbeatMs: c.project.auto.heartbeatMinutes * 60000 });
      say(r.text);
      process.exitCode = r.code;
      return undefined;
    }
    case 'snooze': {
      const h = Number(args[0] ?? 4);
      if (!(h > 0)) throw new Stop('snooze needs a number of hours', 2);
      save(c, 'snooze', String(Date.now() + h * 3600000));
      return say(`stop checks snoozed for ${h}h`);
    }
    case 'unsnooze': rmSync(stateFile(c, 'snooze'), { force: true }); return say('stop checks on');
    case 'cc': {
      if (args[0] === 'enabled') return say(c.project.codecanyon ? 'on' : 'off');
      if (!c.project.codecanyon) throw new Stop(`CodeCanyon checks are off for ${c.project.name}.`, 2);
      needTeam();
      mkdirSync(c.dirs.state, { recursive: true });
      process.exitCode = codecanyon(args, { repo: c.root, state: c.dirs.state, team: c.team, by: whoami(c), config: c.config, project: c.project });
      return undefined;
    }
    default: throw new Stop(`Unknown command ${cmd}\n${HELP}`, 2);
  }
}

try { run(process.argv.slice(2)); } catch (e) { process.stderr.write(`teamkit: ${e.message}\n`); process.exitCode = e.code === 2 ? 2 : 1; }
