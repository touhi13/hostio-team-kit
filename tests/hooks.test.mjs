// Run: node --test tests/*.test.mjs   (needs bash and git on PATH; Git Bash on Windows)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PLUGIN = fileURLToPath(new URL('../plugins/hostio/', import.meta.url));
const sh = (script, root, input = '{}', env = {}) =>
  execFileSync('bash', [join(PLUGIN, 'scripts', script)], {
    input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOSTIO_TEAM: '', ...env },
  }).trim();
const kit = (root, ...args) =>
  execFileSync('bash', [join(PLUGIN, 'bin', 'hostio-kit'), ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } }).trim();
const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Test Dev', '-c', 'user.email=t@t', ...args], { stdio: 'pipe' });

function repo(kind) {
  const dir = mkdtempSync(join(tmpdir(), `hostio-${kind}-`));
  git(dir, 'init', '-q');
  if (kind === 'fe') writeFileSync(join(dir, 'package.json'), '{"dependencies":{"next":"16.0.0"}}');
  if (kind === 'mob') writeFileSync(join(dir, 'pubspec.yaml'), 'name: app\n');
  if (kind === 'be') {
    writeFileSync(join(dir, 'artisan'), '');
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'project-task-list.md'), '## B81. From `frontend-guide-v70.md` — x 🔲\n\n| ID | Task | Guide |\n|---|---|---|\n| FE-420 | 🔲 Do it | v70 §106 |\n');
    writeFileSync(join(dir, 'docs', 'frontend-guide-v70.md'), '## 106. X\n\nBody\n');
  }
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'init');
  return dir;
}

test('team detection follows the repository markers and the config override', () => {
  assert.equal(kit(repo('fe'), 'team'), 'fe');
  assert.equal(kit(repo('mob'), 'team'), 'mob');
  const be = repo('be');
  assert.equal(kit(be, 'team'), 'be');
  kit(be, 'config', 'set', 'team', 'fe');
  assert.equal(kit(be, 'team'), 'fe');
});

test('session start prints valid JSON context and stays silent outside a hostio repo', () => {
  const out = JSON.parse(sh('session-start.sh', repo('be')));
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(out.hookSpecificOutput.additionalContext, /team be/);
  assert.match(out.hookSpecificOutput.additionalContext, /not yet on the board.*FE-420/s);
  const plain = mkdtempSync(join(tmpdir(), 'plain-'));
  git(plain, 'init', '-q');
  assert.equal(sh('session-start.sh', plain), '');
});

test('backend stop check blocks once per pending list and clears after publishing', () => {
  const be = repo('be');
  const first = JSON.parse(sh('stop-check.sh', be));
  assert.equal(first.decision, 'block');
  assert.match(first.reason, /FE-420/);
  assert.equal(sh('stop-check.sh', be), '');
  const [id, sha] = kit(be, 'pending').split(' ');
  kit(be, 'published-add', id, sha);
  assert.equal(kit(be, 'pending'), '');
  assert.equal(sh('stop-check.sh', be), '');
});

test('client stop check reminds once per new commit, never when stop_hook_active or snoozed', () => {
  const fe = repo('fe');
  kit(fe, 'activate', 'FE-420');
  assert.equal(sh('stop-check.sh', fe), '');
  writeFileSync(join(fe, 'a.txt'), 'x');
  git(fe, 'add', '.');
  git(fe, 'commit', '-qm', 'FE-420: work');
  assert.equal(sh('stop-check.sh', fe, '{"stop_hook_active":true}'), '');
  assert.equal(JSON.parse(sh('stop-check.sh', fe)).decision, 'block');
  assert.equal(sh('stop-check.sh', fe), '');
  kit(fe, 'snooze', '1');
  writeFileSync(join(fe, 'b.txt'), 'y');
  git(fe, 'add', '.');
  git(fe, 'commit', '-qm', 'more');
  assert.equal(sh('stop-check.sh', fe), '');
});

test('helper ids are board-safe', () => {
  const fe = repo('fe');
  assert.match(kit(fe, 'req-id'), /^REQ-FE-\d{8}-[0-9a-f]{4}$/);
  assert.match(kit(fe, 'branch', 'FE-420', 'Transfer: the table!'), /^feat\/FE-420-transfer-the-table$/);
});

test('spec-dir: a frontend repo reads the guide copies in its own docs/', () => {
  const base = mkdtempSync(join(tmpdir(), 'hostio-fe-'));
  const fe = join(base, 'Restaurant-Hostio');
  mkdirSync(join(fe, 'docs'), { recursive: true });
  mkdirSync(join(base, 'hostio', 'docs'), { recursive: true });
  writeFileSync(join(fe, 'package.json'), JSON.stringify({ dependencies: { next: '16.0.0' } }));
  git(fe, 'init', '-q');

  assert.match(kit(fe, 'spec-dir'), /hostio[\/]docs$/);

  writeFileSync(join(fe, 'docs', 'frontend-guide-v70.md'), '# v70\n');
  assert.match(kit(fe, 'spec-dir'), /Restaurant-Hostio[\/]docs$/);
});
