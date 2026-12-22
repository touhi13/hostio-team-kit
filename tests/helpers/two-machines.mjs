// Two machines and local bare remotes for the automatic mode tests.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PLUGIN = fileURLToPath(new URL('../../plugins/teamkit/', import.meta.url));
export const KIT = join(PLUGIN, 'scripts', 'kit.mjs');
const ID = { GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@t' };
export const env = (root) => ({ ...process.env, ...ID, CLAUDE_PROJECT_DIR: root, TEAMKIT_TEST_POLL_MS: '250' });
export const run = (root, ...args) => spawnSync(process.execPath, [KIT, ...args], { cwd: root, encoding: 'utf8', env: env(root) });
export const kit = (root, ...args) => { const r = run(root, ...args); assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout.trim(); };
export const stop = (root, input = {}) => { const r = spawnSync(process.execPath, [KIT, 'hook', 'stop'], { cwd: root, input: JSON.stringify(input), encoding: 'utf8', env: env(root) }); return r.stdout ? JSON.parse(r.stdout).reason : ''; };
export const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, ...ID } }).trim();
export const put = (root, file, text) => { mkdirSync(join(root, file, '..'), { recursive: true }); writeFileSync(join(root, file), text); };
export const commit = (root, file, text = 'x') => { put(root, file, text); git(root, 'add', '.'); git(root, 'commit', '-qm', `change ${file}`); };

/** Two machines: the lead's has both clones, the web developer's has only its own. */
export function world() {
  const base = mkdtempSync(join(tmpdir(), 'teamkit auto-'));
  const lead = join(base, 'lead');
  const dev = join(base, 'dev');
  mkdirSync(lead); mkdirSync(dev);
  for (const n of ['shop-api', 'shop-web']) {
    const bare = join(base, `${n}.git`);
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
    const seed = join(base, `seed-${n}`);
    execFileSync('git', ['init', '-q', '-b', 'main', seed]);
    commit(seed, 'README.md', n);
    git(seed, 'push', '-q', bare, 'main');
    execFileSync('git', ['clone', '-q', bare, join(lead, n)], { stdio: 'pipe' });
  }
  execFileSync('git', ['clone', '-q', join(base, 'shop-web.git'), join(dev, 'shop-web')], { stdio: 'pipe' });
  const file = join(base, 'config.json');
  writeFileSync(file, JSON.stringify({ schema: 1, name: 'Shop', board: '11111111-2222-3333-4444-555555555555', auto: { apiPaths: ['app'] }, teams: { be: { name: 'API', repo: 'shop-api', lead: true }, fe: { name: 'web', repo: 'shop-web', prefix: 'FE', guide: 'frontend-guide', specDirs: ['docs'] } } }));
  return { base, file, api: join(lead, 'shop-api'), web: join(lead, 'shop-web'), dev: join(dev, 'shop-web') };
}
export function shared() {
  const w = world();
  kit(w.api, 'init', w.file);
  kit(w.api, 'share');
  git(w.dev, 'pull', '-q');
  return w;
}
