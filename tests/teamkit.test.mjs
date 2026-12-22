// The generic kit: project config, no default board, hooks silent without a project, handover and hand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalize } from '../plugins/teamkit/scripts/project.mjs';
import { developerConfig, planOrders, teamsOf } from '../plugins/teamkit/scripts/codecanyon.mjs';

const PLUGIN = fileURLToPath(new URL('../plugins/teamkit/', import.meta.url));
const BOARD = '11111111-2222-3333-4444-555555555555';
const project = (o = {}) => ({
  schema: 1, name: 'Shop', board: BOARD, codecanyon: false,
  teams: {
    api: { name: 'API', repo: 'shop-api', lead: true },
    web: { name: 'web app', repo: 'shop-web', prefix: 'WEB', guide: 'web-guide' },
    qa: { name: 'QA', repo: 'shop-qa', prefix: 'QA' },
  }, ...o,
});
const env = (root) => { const e = { ...process.env, CLAUDE_PROJECT_DIR: root }; delete e.TEAMKIT_NO_STOP; return e; };
const run = (root, ...args) => spawnSync('bash', [join(PLUGIN, 'bin', 'teamkit'), ...args], { cwd: root, encoding: 'utf8', env: env(root) });
const kit = (root, ...args) => { const r = run(root, ...args); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const hook = (root, name, input = '{}') => { const r = spawnSync('bash', [join(PLUGIN, 'scripts', 'hook.sh'), name], { cwd: root, input, encoding: 'utf8', env: env(root) }); assert.equal(r.status, 0); assert.equal(r.stderr, ''); return r.stdout.trim(); };
const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@t', ...args], { stdio: 'pipe' });
const commit = (root, name) => { writeFileSync(join(root, name), 'x'); git(root, 'add', '.'); git(root, 'commit', '-qm', name); };

function repos(config = project()) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'teamkit test-'))); // git answers with the real path
  const file = join(base, 'project.json');
  writeFileSync(file, JSON.stringify(config));
  const out = { base, file };
  for (const n of ['api', 'web', 'qa']) {
    out[n] = join(base, `shop-${n}`);
    mkdirSync(out[n]);
    git(out[n], 'init', '-q');
  }
  mkdirSync(join(out.api, 'docs'));
  writeFileSync(join(out.api, 'docs', 'project-task-list.md'), '## B1. From `web-guide-v2.md` — list 🔲\n\n| ID | Task | Guide |\n|---|---|---|\n| WEB-1 | 🔲 Show a \\| b | v2 §3 |\n| QA-7 | 🔲 Try it |  |\n| WEB-2 | ✅ Old | v2 §3 |\n| OPS-1 | 🔲 Not a team | v2 §3 |\n');
  writeFileSync(join(out.api, 'docs', 'web-guide-v2.md'), '## 3. List\n\nBody\n\n## 4. Next\n');
  for (const n of ['api', 'web', 'qa']) commit(out[n], 'first.txt');
  return out;
}

test('without a project: hooks are silent, leave no trace, and commands refuse instead of using some board', () => {
  const { api } = repos();
  assert.equal(hook(api, 'session-start'), '');
  assert.equal(hook(api, 'stop'), '');
  for (const cmd of ['board', 'team', 'pending', 'project']) assert.equal(run(api, cmd).status, 2);
  assert.equal(existsSync(join(api, '.git', 'teamkit')), false);
  const plain = mkdtempSync(join(tmpdir(), 'plain-'));
  assert.equal(hook(plain, 'session-start'), '');
  assert.equal(hook(plain, 'stop'), '');
});

test('nothing in the generic plugin points at the Hostio board or repositories', () => {
  const files = readdirSync(PLUGIN, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  for (const f of files) {
    const text = readFileSync(join(f.parentPath, f.name), 'utf8');
    assert.doesNotMatch(text, /7951465b|FytQmt3k|Restaurant-Hostio|hostio_pos|hostio-submission|\/hostio:/, f.name);
  }
});

test('config problems are all reported', () => {
  assert.throws(() => normalize({ schema: 1, name: 'x', board: 'nope', teams: { a: { name: 'A', repo: '../a' } } }), /board must be[\s\S]*at least two[\s\S]*exactly one team[\s\S]*folder name/);
  assert.throws(() => normalize(project({ taskList: '../x.md' })), /taskList/);
  const p = project(); p.teams.qa.prefix = 'WEB';
  assert.throws(() => normalize(p), /used by two teams/);
});

test('lead: hand over once, then quiet until the specification changes', () => {
  const { api, file } = repos();
  kit(api, 'init', file);
  assert.equal(kit(api, 'team'), 'api');
  assert.equal(kit(api, 'board'), BOARD);
  const rows = kit(api, 'pending').split('\n').map((l) => l.split(' '));
  assert.deepEqual(rows.map((r) => r[0]), ['WEB-1', 'QA-7']);
  const full = JSON.parse(kit(api, 'extract', '--ids', 'WEB-1')).orders[0];
  assert.equal(full.team, 'web');
  assert.match(full.spec, /Body/);
  assert.deepEqual(full.guide.refs, ['web-guide-v2.md §3']);
  assert.match(JSON.parse(hook(api, 'session-start')).hookSpecificOutput.additionalContext, /lead team[\s\S]*WEB-1 QA-7/);
  assert.equal(JSON.parse(hook(api, 'stop')).decision, 'block');
  assert.equal(hook(api, 'stop'), '');
  kit(api, 'published-add', ...rows.flatMap(([id, sha]) => [id, sha]));
  assert.equal(kit(api, 'pending'), '');
  assert.equal(kit(api, 'apply-status', '--set', 'WEB-1=in_progress'), 'WEB-1 🔲->🟡');
  assert.equal(kit(api, 'pending'), '', 'a status flip is not a new specification');
  writeFileSync(join(api, 'docs', 'web-guide-v2.md'), '## 3. List\n\nOther\n');
  assert.match(kit(api, 'pending'), /^WEB-1 /);
});

test('other teams: shared config, folder detection, override, reminder once per commit', () => {
  const { web, file, base } = repos();
  kit(web, 'init', file, '--shared');
  assert.equal(existsSync(join(web, '.claude', 'teamkit.json')), true);
  assert.equal(kit(web, 'team'), 'web');
  assert.match(kit(web, 'spec-dir'), /shop-api[\\/]docs$/);
  assert.equal(run(web, 'pending').status, 2);
  assert.match(kit(web, 'req-id'), /^REQ-WEB-\d{8}-[0-9a-f]{4}$/);
  assert.equal(kit(web, 'branch', 'WEB-1', 'Show: the list!'), 'feat/WEB-1-show-the-list');
  assert.equal(kit(web, 'repo', 'api'), join(base, 'shop-api'));
  kit(web, 'activate', 'WEB-1');
  assert.equal(hook(web, 'stop'), '');
  commit(web, 'work.txt');
  assert.equal(hook(web, 'stop', '{"stop_hook_active":true}'), '');
  assert.equal(JSON.parse(hook(web, 'stop')).decision, 'block');
  assert.equal(hook(web, 'stop'), '');
  kit(web, 'snooze', '1');
  commit(web, 'more.txt');
  assert.equal(hook(web, 'stop'), '');
  kit(web, 'config', 'set', 'team', 'qa');
  assert.equal(kit(web, 'team'), 'qa');
});

test('a linked worktree uses the same project', () => {
  const { web, file, base } = repos();
  kit(web, 'init', file);
  kit(web, 'config', 'set', 'team', 'web');
  const tree = join(base, 'tree');
  git(web, 'worktree', 'add', '-q', tree);
  assert.equal(kit(tree, 'team'), 'web');
});

test('codecanyon is off unless configured, and then uses the project\'s own product', () => {
  const { web, file } = repos();
  kit(web, 'init', file);
  assert.equal(kit(web, 'cc', 'enabled'), 'off');
  assert.equal(run(web, 'cc', 'check').status, 2);
  const p = normalize(project({ codecanyon: { product: 'Shop', brand: { patterns: ['Shop'] } } }));
  p.teams.web.component = 'frontend';
  const dev = developerConfig(p, { dir: join(web, '..', 'sub'), repo: web, team: 'web' });
  assert.equal(dev.product, 'Shop');
  assert.equal(dev.role, 'developer');
  assert.equal(dev.components.frontend.path, '../shop-web');
  const audit = { generatedAt: '2026-12-09T10:00:00Z', components: [{ name: 'frontend', available: true, commit: 'bbbbbbb' }], findings: [{ rule: 'CODE-DEBUG', severity: 'high', component: 'frontend', file: 'a.ts', line: 1, message: 'SECRET' }], rules: { 'CODE-DEBUG': { title: 'Debug', fix: 'Remove.' } } };
  const plan = planOrders({ audit, board: [], teams: teamsOf(p), lead: 'api' });
  assert.equal(plan.ops[0].id, 'CC-WEB-CODE-DEBUG');
  assert.equal(plan.ops[0].doc.history[0].team, 'api');
  assert.doesNotMatch(JSON.stringify(plan), /SECRET/);
});

test('the commands are executable in git, or macOS and Linux refuse to run them', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = execFileSync('git', ['-C', root, 'ls-files', '-s', '--', 'plugins/*/bin/*'], { encoding: 'utf8' }).trim().split('\n');
  assert.equal(files.length, 2);
  for (const line of files) assert.match(line, /^100755 /, line);
});
