// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  parseTaskList, parseRefs, sectionText, leadingStatus, stripStatus, buildOrders, render, guideFile,
} from '../plugins/hostio/scripts/extract-handover.mjs';
import { applyStatuses } from '../plugins/hostio/scripts/apply-status.mjs';

const TASKS = `# Tasks

## B80. From \`frontend-guide-v69.md\` — demo seed ✅

| ID | Task | Commit / guide |
|---|---|---|
| FE-419 | ✅ Demo login tables list the server | v69 §105 |

## B81. From \`frontend-guide-v70.md\` — table transfer 🔲

| ID | Task | Commit / guide |
|---|---|---|
| FE-420 | 🔲 Transfer button on the table sheet \\| keeps the order | v70 §106.1 |
| FE-421 | Legacy row without status | v70 §106 |

## M32. From \`mobile-pos-guide-v28.md\` — paid-out row 🔍 (app)

| ID | Task | Guide |
|---|---|---|
| MOB-2801 | 🔍 Record the paid-out row | v28 §67.2–§67.3 |

## Open tasks reviewed

| MOB-9999 | 🔲 Not in an epic, must be ignored | v28 §67 |
`;

const FE70 = `# Frontend Guide v70

## 106. Table transfer — *added 2026-12-09*

Intro.

### 106.1 Transfer endpoint

POST /tables/{id}/transfer

### 106.2 Errors

422 errors.table

## 107. Next
`;

const MOB28 = `# Mobile v28

## 67. Paid-out row

### 67.2 Recorder

Record it.

### 67.3 Tests

Switch tests.

## 68. Other
`;

function fixtureRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'hostio-kit-'));
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs', 'project-task-list.md'), TASKS);
  writeFileSync(join(dir, 'docs', 'frontend-guide-v70.md'), FE70);
  writeFileSync(join(dir, 'docs', 'mobile-pos-guide-v28.md'), MOB28);
  writeFileSync(join(dir, 'docs', 'openapi.json'), '{"openapi":"3.1.0"}');
  return dir;
}

test('status emoji is read and stripped', () => {
  assert.equal(leadingStatus('🔍 Record it'), 'review');
  assert.equal(leadingStatus('Legacy row'), null);
  assert.equal(stripStatus('✅ Done thing'), 'Done thing');
});

test('task list parsing keeps epics, guides and escaped pipes, and ignores rows outside B/M epics', () => {
  const epics = parseTaskList(TASKS);
  assert.deepEqual(epics.map(e => e.epic), ['B80', 'B81', 'M32']);
  assert.equal(epics[1].guide, 'frontend-guide-v70.md');
  assert.equal(epics[1].rows[0].task, '🔲 Transfer button on the table sheet | keeps the order');
  assert.ok(!epics.flatMap(e => e.rows).some(r => r.id === 'MOB-9999'));
});

test('guide references expand versions and ranges', () => {
  assert.deepEqual(parseRefs('v28 §67.2–§67.3', 1), [{ version: 28, section: '67.2' }, { version: 28, section: '67.3' }]);
  assert.deepEqual(parseRefs('§30, §31', 4), [{ version: 4, section: '30' }, { version: 4, section: '31' }]);
  assert.equal(guideFile('fe', 1), 'frontend-guide.md');
  assert.equal(guideFile('mob', 28), 'mobile-pos-guide-v28.md');
});

test('section text stops at the next heading of the same level', () => {
  const t = sectionText(FE70, '106.1');
  assert.match(t, /POST \/tables/);
  assert.doesNotMatch(t, /422/);
  assert.match(sectionText(FE70, '106'), /106\.2 Errors/);
  assert.equal(sectionText(FE70, '999'), null);
});

test('default build publishes only rows with an open status, with their spec', () => {
  const r = buildOrders(fixtureRepo(), { ids: null, epic: null, team: null, allStatus: false, maxSpec: 20000 });
  assert.deepEqual(r.orders.map(o => o.id), ['FE-420', 'MOB-2801']);
  const mob = r.orders[1];
  assert.equal(mob.statusInDocs, 'review');
  assert.deepEqual(mob.guide.refs, ['mobile-pos-guide-v28.md §67.2', 'mobile-pos-guide-v28.md §67.3']);
  assert.match(mob.spec, /Record it/);
  assert.match(mob.spec, /Switch tests/);
  assert.deepEqual(mob.specMissing, []);
  assert.ok(r.openapiSha && r.openapiSha.length === 12);
});

test('a status flip does not change the spec hash, a text change does', () => {
  const dir = fixtureRepo();
  const opts = { ids: new Set(['FE-420']), epic: null, team: null, allStatus: false, maxSpec: 20000 };
  const before = buildOrders(dir, opts).orders[0].specSha;
  const file = join(dir, 'docs', 'project-task-list.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('| FE-420 | 🔲', '| FE-420 | 🔍'));
  assert.equal(buildOrders(dir, opts).orders[0].specSha, before);
  writeFileSync(join(dir, 'docs', 'frontend-guide-v70.md'), FE70.replace('POST /tables/{id}/transfer', 'POST /tables/{id}/move'));
  assert.notEqual(buildOrders(dir, opts).orders[0].specSha, before);
});

test('lines and board formats stay small', () => {
  const r = buildOrders(fixtureRepo(), { ids: null, epic: null, team: null, allStatus: false, maxSpec: 20000 });
  assert.match(render(r, 'lines'), /^FE-420 [0-9a-f]{12} open\nMOB-2801 [0-9a-f]{12} review\n$/);
  assert.ok(!('spec' in JSON.parse(render(r, 'board')).orders[0]));
});

test('apply-status flips only the emoji and keeps escaped pipes', () => {
  const { text, report } = applyStatuses(TASKS, new Map([['FE-420', 'review'], ['FE-421', 'done'], ['MOB-2801', 'review'], ['FE-999', 'done']]));
  assert.match(text, /\| FE-420 \| 🔍 Transfer button on the table sheet \\\| keeps the order \| v70 §106\.1 \|/);
  assert.match(text, /\| FE-421 \| ✅ Legacy row without status \| v70 §106 \|/);
  assert.deepEqual(report, ['FE-420 🔲->🔍', 'FE-421 (none)->✅', 'MOB-2801 unchanged', 'FE-999 not-found']);
  assert.equal(text.split('\n').length, TASKS.split('\n').length);
});

test('CLI prints lines and exits non-zero on bad input', () => {
  const dir = fixtureRepo();
  const script = new URL('../plugins/hostio/scripts/extract-handover.mjs', import.meta.url);
  const out = execFileSync(process.execPath, [script.pathname.replace(/^\/([A-Za-z]:)/, '$1'), '--repo', dir, '--format', 'lines'], { encoding: 'utf8' });
  assert.equal(out.trim().split('\n').length, 2);
  assert.throws(() => execFileSync(process.execPath, [script.pathname.replace(/^\/([A-Za-z]:)/, '$1'), '--format', 'xml'], { stdio: 'pipe' }));
});
