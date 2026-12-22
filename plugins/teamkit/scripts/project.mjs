// The project config: which board, which teams, which docs. Nothing project-specific lives in this plugin.
// Looked up in the clone's private .git/teamkit/project.json first, then in the committed .claude/teamkit.json.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const SHARED_FILE = path.join('.claude', 'teamkit.json');
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const nativePath = (p) => (process.platform === 'win32' ? p.replace(/^\/([a-zA-Z])(?=\/|$)/, '$1:') : p);
const gitOut = (dir, args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

export function repoRoot() {
  const start = nativePath(process.env.CLAUDE_PROJECT_DIR || process.cwd());
  return path.resolve(gitOut(start, ['rev-parse', '--show-toplevel']) || start);
}

/** shared = one per clone (config, project); state = one per worktree (active order, reminders). Null outside git. */
export function stateDirs(root) {
  const state = gitOut(root, ['rev-parse', '--absolute-git-dir']);
  const common = gitOut(root, ['rev-parse', '--git-common-dir']);
  if (!state || !common) return null;
  return { state: path.join(path.resolve(state), 'teamkit'), shared: path.join(path.resolve(root, common), 'teamkit') };
}

export function readConfig(sharedDir) {
  const out = {};
  const file = path.join(sharedDir, 'config');
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^([a-z0-9_]+)=(.*)$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

export function writeConfig(sharedDir, key, value) {
  mkdirSync(sharedDir, { recursive: true });
  const next = { ...readConfig(sharedDir), [key]: value };
  writeFileSync(path.join(sharedDir, 'config'), Object.entries(next).map(([k, v]) => `${k}=${v}\n`).join(''));
}

/** What automatic mode may do without asking. merge is off unless the project turns it on. */
export const AUTO_DEFAULTS = { push: true, accept: true, merge: false, pollSeconds: 60, heartbeatMinutes: 30, maxOrders: 10, apiPaths: ['app', 'routes', 'src'] };

/** Checks a config and fills defaults. Throws one error that lists every problem. */
export function normalize(raw) {
  const bad = [];
  const text = (v) => typeof v === 'string' && v.trim() !== '';
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('the project config must be a JSON object');
  if (raw.schema !== 1) bad.push('schema must be 1');
  if (!text(raw.name)) bad.push('name is required');
  if (!UUID.test(raw.board ?? '')) bad.push('board must be the slug (UUID) of this project\'s own board artifact');
  const teams = raw.teams && typeof raw.teams === 'object' ? raw.teams : {};
  const entries = Object.entries(teams);
  if (entries.length < 2) bad.push('teams needs at least two teams');
  if (entries.filter(([, t]) => t?.lead === true).length !== 1) bad.push('exactly one team needs "lead": true');
  const prefixes = new Set();
  const repos = new Set();
  for (const [key, t] of entries) {
    if (!/^[a-z][a-z0-9]{0,9}$/.test(key)) bad.push(`team key "${key}" must be 1-10 lower-case letters or digits`);
    if (!text(t?.name)) bad.push(`teams.${key}.name is required`);
    if (!text(t?.repo) || /[\\/]/.test(t.repo)) bad.push(`teams.${key}.repo must be the folder name of its repository`);
    else if (repos.has(t.repo.toLowerCase())) bad.push(`teams.${key}.repo is used by two teams`);
    else repos.add(t.repo.toLowerCase());
    if (!t?.lead && !t?.prefix) bad.push(`teams.${key}.prefix is required (task IDs such as FE-12)`);
    if (t?.prefix) {
      if (!/^[A-Z][A-Z0-9]*$/.test(t.prefix) || ['CC', 'REQ'].includes(t.prefix)) bad.push(`teams.${key}.prefix must be capital letters or digits, not CC or REQ`);
      if (prefixes.has(t.prefix)) bad.push(`prefix ${t.prefix} is used by two teams`);
      prefixes.add(t.prefix);
    }
    if (t?.guide && !/^[A-Za-z0-9_-]+$/.test(t.guide)) bad.push(`teams.${key}.guide must be a file name without -vN and .md`);
    if (t?.branch !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._\/-]*$/.test(t.branch)) bad.push(`teams.${key}.branch is not a branch name`);
    for (const f of ['specDirs', 'checks']) if (t?.[f] !== undefined && !(Array.isArray(t[f]) && t[f].every(text))) bad.push(`teams.${key}.${f} must be a list of strings`);
  }
  const auto = raw.auto ? { ...AUTO_DEFAULTS, ...(typeof raw.auto === 'object' ? raw.auto : {}) } : false;
  if (auto) {
    for (const k of ['push', 'accept', 'merge']) if (typeof auto[k] !== 'boolean') bad.push(`auto.${k} must be true or false`);
    for (const [k, min, max] of [['pollSeconds', 15, 3600], ['heartbeatMinutes', 5, 720], ['maxOrders', 1, 100]]) if (!(auto[k] >= min && auto[k] <= max)) bad.push(`auto.${k} must be ${min} to ${max}`);
    if (!Array.isArray(auto.apiPaths) || !auto.apiPaths.every(text)) bad.push('auto.apiPaths must be a list of paths');
  }
  const docs = raw.docs ?? 'docs';
  for (const [k, v] of Object.entries({ docs, taskList: raw.taskList, openapi: raw.openapi })) {
    if (v !== undefined && (!text(v) || path.isAbsolute(v) || v.split(/[\\/]/).includes('..'))) bad.push(`${k} must be a path inside the lead repository`);
  }
  const cc = raw.codecanyon ?? false;
  if (cc !== false && (typeof cc !== 'object' || cc === null || !text(cc.product))) bad.push('codecanyon must be false, or an object with at least product');
  if (bad.length) throw new Error(`Project config is not usable:\n  - ${bad.join('\n  - ')}`);
  return { ...raw, docs, taskList: raw.taskList ?? `${docs}/project-task-list.md`, openapi: raw.openapi ?? `${docs}/openapi.json`, codecanyon: cc, auto };
}

/** {project, file} or null when this repository has no config. Throws when there is one but it is broken. */
export function loadProject(root, dirs = stateDirs(root)) {
  for (const file of [dirs && path.join(dirs.shared, 'project.json'), path.join(root, SHARED_FILE)]) {
    if (!file || !existsSync(file)) continue;
    try { return { project: normalize(JSON.parse(readFileSync(file, 'utf8'))), file }; } catch (e) { throw new Error(`${file}: ${e.message}`); }
  }
  return null;
}

export const leadOf = (project) => Object.keys(project.teams).find((k) => project.teams[k].lead);

/** The clone's setting wins; then the repository folder name. */
export function teamOf(project, root, config = {}) {
  if (config.team && project.teams[config.team]) return config.team;
  const name = path.basename(root).toLowerCase();
  return Object.keys(project.teams).find((k) => project.teams[k].repo.toLowerCase() === name) ?? null;
}

export const repoOf = (project, team, root, config = {}) => path.resolve(root, config[`${team}_repo`] || path.join('..', project.teams[team].repo));
