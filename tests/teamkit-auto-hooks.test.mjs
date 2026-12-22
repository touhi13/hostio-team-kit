// Automatic mode: the Stop hook and permission, against real git remotes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { KIT, commit, env, git, kit, put, run, shared, stop, world } from './helpers/two-machines.mjs';

test('lead: API commits ask for a handover once; docs-ok and other files stay quiet', () => {
  const { api } = shared();
  put(api, 'docs/project-task-list.md', '# Tasks\n');
  git(api, 'add', '.'); git(api, 'commit', '-qm', 'docs');
  assert.equal(stop(api), '', 'old history is not nagged about');
  commit(api, 'tests/a.php');
  assert.equal(stop(api), '');
  commit(api, 'app/Order.php');
  assert.match(stop(api), /1 commit\(s\) changed the API[\s\S]*teamkit:handover/);
  assert.equal(stop(api), '');
  kit(api, 'docs-ok');
  commit(api, 'app/Item.php');
  assert.match(stop(api), /app\/Item\.php/);
});

test('only the session that runs automatic mode is kept waiting for wake-ups', () => {
  const { dev, base } = shared();
  const token = /teamkit-auto-[0-9a-f]{16}/.exec(kit(dev, 'auto', 'on'))[0];
  const mine = join(base, 'mine.jsonl');
  const other = join(base, 'other.jsonl');
  writeFileSync(mine, `{"text":"automatic mode: ${token}"}`);
  writeFileSync(other, '{}');
  assert.match(stop(dev, { transcript_path: mine, background_tasks: [] }), /teamkit watch/);
  assert.equal(stop(dev, { transcript_path: mine, background_tasks: [{ type: 'shell', command: 'teamkit watch' }] }), '');
  assert.equal(stop(dev, { transcript_path: mine, stop_hook_active: true }), '');
  assert.equal(stop(dev, { transcript_path: other, background_tasks: [] }), '');
  kit(dev, 'auto', 'off');
  assert.equal(stop(dev, { transcript_path: mine, background_tasks: [] }), '');
});

test('automatic mode needs the project\'s permission', () => {
  const w = world();
  const raw = JSON.parse(readFileSync(w.file, 'utf8'));
  delete raw.auto;
  writeFileSync(w.file, JSON.stringify(raw));
  kit(w.api, 'init', w.file);
  assert.equal(run(w.api, 'auto', 'on').status, 2);
  assert.equal(run(w.api, 'watch').status, 2);
});
