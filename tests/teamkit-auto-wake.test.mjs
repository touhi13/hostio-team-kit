// Automatic mode: wake-ups and the watch, against real git remotes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { KIT, commit, env, git, kit, put, run, shared, stop, world } from './helpers/two-machines.mjs';

test('wake-ups travel both ways, are not lost while nobody waits, and fire once', () => {
  const w = shared();
  assert.match(kit(w.dev, 'watch'), /^heartbeat/);
  assert.match(kit(w.api, 'signal', 'fe'), /fe: woken/);
  assert.match(kit(w.dev, 'watch'), /^wake-up/);
  assert.match(kit(w.dev, 'watch'), /^heartbeat/);
  kit(w.dev, 'signal', 'be');
  kit(w.dev, 'signal', 'be');
  assert.match(kit(w.api, 'watch'), /^wake-up/);
  assert.match(kit(w.api, 'watch'), /^heartbeat/);
  assert.equal(git(join(w.base, 'shop-web.git'), 'branch'), '* main', 'no branch is created');
  assert.equal(run(w.dev, 'signal', 'nobody').status, 1);
});

test('a waiting watch wakes up, and a second watch in the same clone is refused', async () => {
  const w = shared();
  const child = spawn(process.execPath, [KIT, 'watch'], { cwd: w.dev, env: { ...env(w.dev), TEAMKIT_TEST_POLL_MS: '1500' } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const done = new Promise((r) => child.on('close', r));
  const pid = join(w.dev, '.git', 'teamkit', 'watch.pid');
  while (!existsSync(pid)) await new Promise((r) => setTimeout(r, 50));
  assert.equal(run(w.dev, 'watch').status, 3);
  kit(w.api, 'signal', 'fe');
  assert.equal(await done, 0);
  assert.match(out, /^wake-up/);
  assert.equal(existsSync(pid), false);
});

test('an unreachable remote does not end or break the watch', () => {
  const w = shared();
  git(w.dev, 'remote', 'set-url', 'origin', join(w.base, 'gone.git'));
  assert.match(kit(w.dev, 'watch'), /^heartbeat.*Not reachable: fe/);
});
