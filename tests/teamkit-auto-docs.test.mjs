// Automatic mode: config and docs delivery, and branches, against real git remotes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { KIT, commit, env, git, kit, put, run, shared, stop, world } from './helpers/two-machines.mjs';

test('share puts the board link in every repository; a colleague only pulls', () => {
  const w = shared();
  assert.equal(kit(w.dev, 'team'), 'fe');
  assert.match(kit(w.dev, 'board'), /^11111111/);
  assert.equal(existsSync(join(w.api, '.git', 'teamkit', 'project.json')), false, 'the committed file is the only one left');
  assert.equal(kit(w.api, 'team'), 'be');
  assert.match(kit(w.api, 'share'), /already on main/);
});

test('ship-docs delivers only docs, and leaves a colleague\'s checkout and other changes alone', () => {
  const w = shared();
  put(w.api, 'docs/project-task-list.md', '## B1. From `frontend-guide-v1.md` — list 🔲\n\n| ID | Task | Guide |\n|---|---|---|\n| FE-1 | 🔲 List | v1 §1 |\n');
  put(w.api, 'docs/frontend-guide-v1.md', '## 1. List\n\nBody\n');
  put(w.api, 'docs/private-notes.md', 'not for others');
  put(w.api, 'staged.txt', 'half done');
  git(w.api, 'add', 'staged.txt');
  git(w.web, 'switch', '-qc', 'mine');
  put(w.web, 'README.md', 'my unsaved work');
  assert.match(kit(w.api, 'ship-docs'), /lead: committed[\s\S]*fe: pushed docs\/frontend-guide-v1\.md to main/);
  assert.equal(git(w.web, 'branch', '--show-current'), 'mine');
  assert.equal(readFileSync(join(w.web, 'README.md'), 'utf8'), 'my unsaved work');
  assert.equal(git(w.web, 'worktree', 'list').split('\n').length, 1);
  assert.match(git(w.api, 'status', '--porcelain'), /A  staged\.txt/);
  assert.match(git(w.api, 'status', '--porcelain'), /private-notes/);
  assert.match(kit(w.api, 'ship-docs'), /already up to date/);
  assert.match(kit(w.dev, 'start', 'FE-1', 'List'), /created feat\/FE-1-list from origin\/main/);
  assert.equal(existsSync(join(w.dev, 'docs', 'frontend-guide-v1.md')), true, 'the guide is there when the work starts');
  assert.match(kit(w.dev, 'active'), /^FE-1 /);
});

test('ship-docs reports a refused push instead of claiming success, and never forces', () => {
  const w = shared();
  put(w.api, 'docs/project-task-list.md', '# Tasks\n');
  put(w.api, 'docs/frontend-guide-v1.md', '## 1. List\n');
  const hook = join(w.base, 'shop-web.git', 'hooks', 'pre-receive');
  mkdirSync(join(hook, '..'), { recursive: true });
  writeFileSync(hook, '#!/bin/sh\necho "protected branch" >&2\nexit 1\n', { mode: 0o755 });
  const r = run(w.api, 'ship-docs');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /fe: ✗ push to main was refused/);
  assert.equal(git(w.web, 'worktree', 'list').split('\n').length, 1);
});

test('start refuses to carry uncommitted work along', () => {
  const { dev } = shared();
  writeFileSync(join(dev, 'README.md'), 'changed');
  const r = run(dev, 'start', 'FE-1', 'x');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /uncommitted/);
  assert.equal(git(dev, 'branch', '--show-current'), 'main');
});

test('ship-docs never writes through a symbolic link in the target repository', () => {
  const w = shared();
  put(w.api, 'docs/project-task-list.md', '# Tasks\n');
  put(w.api, 'docs/frontend-guide-v1.md', '## 1. List\n');
  // Added through the index, so the test needs no right to create links on Windows.
  const outside = join(w.base, 'outside');
  mkdirSync(outside);
  put(w.base, 'link.txt', outside.replace(/\\/g, '/'));
  const blob = git(w.dev, 'hash-object', '-w', join(w.base, 'link.txt'));
  git(w.dev, 'update-index', '--add', '--cacheinfo', `120000,${blob},docs`);
  git(w.dev, 'commit', '-qm', 'docs is a link');
  git(w.dev, 'push', '-q', 'origin', 'main');
  const before = git(w.dev, 'rev-parse', 'HEAD');
  const r = run(w.api, 'ship-docs');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /fe: ✗ docs is a symbolic link/);
  assert.equal(existsSync(join(outside, 'frontend-guide-v1.md')), false);
  assert.equal(git(w.web, 'ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0], before);
});
