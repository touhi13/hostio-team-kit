// The CodeCanyon bridge: locating the CLI, changed-line checks, developer config, audit → work orders.
// A fake codecanyon CLI stands in for the real kit, so these tests pin the contract (audit interface 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseDiff, classify, developerConfig, loadSeed, teamsOf, planOrders, boardDocs, orderId, cliCandidates, locate,
} from '../plugins/hostio/scripts/codecanyon.mjs';

const PLUGIN = fileURLToPath(new URL('../plugins/hostio/', import.meta.url));
const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Test Dev', '-c', 'user.email=t@t', ...args], { stdio: 'pipe', encoding: 'utf8' });
const tmp = (name) => mkdtempSync(join(tmpdir(), `hostio-cc-${name}-`));

/** A fake codecanyon CLI: answers from files next to it and logs its arguments. */
function fakeCli({ version = { name: 'codecanyon', version: '9.9.9', interface: 1 }, whereInfo = { config: null, components: [] }, audit = null } = {}) {
  const dir = tmp('cli');
  writeFileSync(join(dir, 'version.json'), JSON.stringify(version));
  writeFileSync(join(dir, 'where.json'), JSON.stringify(whereInfo));
  if (audit) writeFileSync(join(dir, 'audit.json'), JSON.stringify(audit));
  const cli = join(dir, 'cc.mjs');
  writeFileSync(cli, `import { appendFileSync, readFileSync } from 'node:fs';
const dir = ${JSON.stringify(dir)};
const [cmd, ...rest] = process.argv.slice(2);
appendFileSync(dir + '/calls.log', JSON.stringify({ cmd, rest, cwd: process.cwd() }) + '\\n');
const read = (f) => readFileSync(dir + '/' + f, 'utf8');
if (cmd === 'version') { const v = JSON.parse(read('version.json')); if (!v.interface) { console.log('Unknown tool version'); process.exit(2); } console.log(JSON.stringify(v)); }
else if (cmd === 'where') console.log(read('where.json'));
else if (cmd === 'audit') { console.log(read('audit.json')); process.exit(1); }
else if (cmd === 'register') console.log('Registered ' + rest[0] + ' (role: developer)');
else if (cmd === 'rules') console.log(rest.join(' ') + ': why and fix');
else process.exit(2);
`);
  return { cli, dir, calls: () => readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}

const kit = (root, cli, ...args) => spawnSync('bash', [join(PLUGIN, 'bin', 'hostio-kit'), ...args], {
  cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOSTIO_CC_CLI: cli, HOSTIO_TEAM: '' },
});

function feRepo(parent = tmp('parent')) {
  const root = join(parent, 'Restaurant-Hostio');
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  writeFileSync(join(root, 'package.json'), '{"dependencies":{"next":"16.0.0"}}');
  writeFileSync(join(root, 'a.ts'), 'one\ntwo\nthree\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'base');
  return { parent, root };
}

const finding = (o) => ({ rule: 'CODE-DEBUG', area: 'code', severity: 'high', kind: 'reviewer', component: 'frontend', file: 'a.ts', line: 1, message: 'console.log() SECRET-ISH', waived: null, known: false, ...o });
const auditOf = (findings, extra = {}) => ({
  interface: 1, product: 'Hostio', config: 'C:/x/codecanyon.json', parts: null, generatedAt: '2026-12-09T10:00:00.000Z', verdict: 'NO-GO',
  counts: { blocker: 0, high: findings.length, medium: 0, low: 0, info: 0 }, baseline: null,
  components: [{ name: 'backend', dir: '/be', available: true, commit: 'aaaaaaa' }, { name: 'frontend', dir: '/fe', available: true, commit: 'bbbbbbb' }, { name: 'mobile', dir: '/mob', available: false, commit: null, reason: 'missing' }],
  findings,
  rules: {
    'CODE-DEBUG': { title: 'Debug output', area: 'code', severity: 'high', kind: 'reviewer', fix: 'Remove debug calls.', ask: null, owner: null },
    'NXT-IMAGES': { title: 'Open image proxy', area: 'nextjs', severity: 'high', kind: 'craft', fix: 'Only the API host, from env.', ask: null, owner: null },
    'ACC-AI': { title: 'AI use', area: 'account', severity: 'blocker', kind: 'hard', fix: null, ask: 'Was AI used?', owner: 'user' },
  },
  errors: [], ...extra,
});

test('parseDiff: added lines per file, new files, deletions and empty hunks', () => {
  const diff = [
    'diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -2 +2,2 @@', '-two', '+TWO', '+two and a half', '@@ -5,2 +6,0 @@',
    'diff --git a/new.ts b/new.ts', 'new file mode 100644', '--- /dev/null', '+++ b/new.ts', '@@ -0,0 +1,3 @@',
    'diff --git a/gone.ts b/gone.ts', '--- a/gone.ts', '+++ /dev/null', '@@ -1 +0,0 @@',
    'diff --git a/one.ts b/one.ts', '--- a/one.ts', '+++ b/one.ts', '@@ -4 +4 @@',
  ].join('\n');
  const files = parseDiff(diff);
  assert.deepEqual(files.get('a.ts'), { added: false, ranges: [[2, 3]] });
  assert.deepEqual(files.get('new.ts'), { added: true, ranges: [[1, 3]] });
  assert.equal(files.has('gone.ts'), false);
  assert.deepEqual(files.get('one.ts').ranges, [[4, 4]]);
});

test('classify: new on changed lines, touched elsewhere in the file, waived ignored', () => {
  const changed = new Map([['a.ts', { added: false, ranges: [[2, 3]] }], ['n.ts', { added: true, ranges: [] }]]);
  const out = classify([
    finding({ line: 2 }), finding({ line: 9 }), finding({ line: null }), finding({ file: 'n.ts', line: null }),
    finding({ file: 'b.ts' }), finding({ line: 3, waived: 'accepted' }),
  ], changed);
  assert.deepEqual(out.new.map((f) => `${f.file}:${f.line}`), ['a.ts:2', 'n.ts:null']);
  assert.equal(out.touched.length, 2);
  assert.equal(out.other.length, 1);
});

test('locate: explicit path first, too old and wrong interface refused with the install command', () => {
  const ok = fakeCli();
  assert.equal(locate({ env: { HOSTIO_CC_CLI: ok.cli, PATH: '' }, home: tmp('home') }).version, '9.9.9');
  const old = fakeCli({ version: { name: 'codecanyon', version: '1.4.0-beta.1' } });
  assert.throws(() => locate({ env: { HOSTIO_CC_CLI: old.cli, PATH: '' }, home: tmp('home') }), /too old.*claude plugin install codecanyon@codecanyon-kit/s);
  const future = fakeCli({ version: { name: 'codecanyon', version: '3.0.0', interface: 2 } });
  assert.throws(() => locate({ env: { HOSTIO_CC_CLI: future.cli, PATH: '' }, home: tmp('home') }), /interface 2/);
  assert.throws(() => locate({ env: { PATH: '' }, home: tmp('home') }), /Not found/);
  const home = tmp('home');
  mkdirSync(join(home, '.claude', 'plugins'), { recursive: true });
  writeFileSync(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'codecanyon@codecanyon-kit': [{ installPath: join(ok.dir, '..', 'x') }] } }));
  assert.ok(cliCandidates({ env: { PATH: '' }, home }).some((p) => p.endsWith(join('x', 'bin', 'cc.mjs'))));
});

test('locate: a directory marketplace wins over a stale install-cache entry (hooks have no plugin bins on PATH)', () => {
  const home = tmp('home');
  const plugins = join(home, '.claude', 'plugins');
  mkdirSync(plugins, { recursive: true });
  const stale = fakeCli({ version: { name: 'codecanyon', version: '1.4.0-beta.1' } });
  const market = tmp('market');
  mkdirSync(join(market, '.claude-plugin'));
  mkdirSync(join(market, 'plugins', 'codecanyon', 'bin'), { recursive: true });
  writeFileSync(join(market, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'codecanyon-kit', plugins: [{ name: 'codecanyon', source: './plugins/codecanyon' }] }));
  const fresh = fakeCli({ version: { name: 'codecanyon', version: '1.4.0-beta.2', interface: 1 } });
  writeFileSync(join(market, 'plugins', 'codecanyon', 'bin', 'cc.mjs'), readFileSync(fresh.cli));
  writeFileSync(join(plugins, 'known_marketplaces.json'), JSON.stringify({ 'codecanyon-kit': { installLocation: market }, broken: { installLocation: join(market, 'nope') } }));
  writeFileSync(join(plugins, 'installed_plugins.json'), JSON.stringify({ plugins: { 'codecanyon@codecanyon-kit': [{ installPath: join(stale.cli, '..', '..') }] } }));
  assert.equal(locate({ env: { PATH: '' }, home }).version, '1.4.0-beta.2');
  assert.equal(locate({ env: { PATH: '', CLAUDE_CONFIG_DIR: join(home, '.claude') }, home: tmp('elsewhere') }).version, '1.4.0-beta.2', 'CLAUDE_CONFIG_DIR moves the registries');
});

test('cc check: blocks a new high on a changed line, passes when it is only in older code', () => {
  const { root } = feRepo();
  writeFileSync(join(root, 'a.ts'), 'one\ntwo changed\nthree\n');
  git(root, 'commit', '-qam', 'work');
  const where = { config: 'C:/s/codecanyon.json', product: 'Hostio', role: 'developer', here: 'frontend', components: [] };
  const blocking = fakeCli({ whereInfo: where, audit: auditOf([finding({ line: 2 }), finding({ line: 3, severity: 'medium' })]) });
  const run = kit(root, blocking.cli, 'cc', 'check', '--base', 'HEAD~1');
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stdout, /New on changed lines: 1 \(1 blocker\/high\)/);
  assert.match(run.stdout, /Proof line: codecanyon check → fail/);
  const audit = blocking.calls().find((c) => c.cmd === 'audit');
  assert.deepEqual(audit.rest, ['--json', '--parts', '.']);
  const older = fakeCli({ whereInfo: where, audit: auditOf([finding({ line: 1 })]) });
  const pass = kit(root, older.cli, 'cc', 'check', '--base', 'HEAD~1');
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stdout, /Older findings in files you changed: 1/);
  assert.match(pass.stdout, /Proof line: codecanyon check → pass \(0 new blocker\/high/);
});

test('cc check: the active order start is the base; untracked files are new; no config falls back to the folder', () => {
  const { root } = feRepo();
  kit(root, '', 'activate', 'FE-420');
  writeFileSync(join(root, 'fresh.ts'), 'console.log(1)\n');
  const adHoc = { components: [{ name: 'Restaurant-Hostio', dir: root, available: true, commit: 'bbbbbbb' }] };
  const fake = fakeCli({ audit: auditOf([finding({ component: 'Restaurant-Hostio', file: 'fresh.ts', line: 1 })], adHoc) });
  const run = kit(root, fake.cli, 'cc', 'check');
  assert.equal(run.status, 1);
  assert.match(run.stdout, /start of FE-420/);
  assert.match(run.stdout, /run `hostio-kit cc setup`/);
  assert.deepEqual(fake.calls().find((c) => c.cmd === 'audit').rest.slice(0, 2), ['--json', '--paths']);
});

test('cc check --rule: passes only when no place of that rule is left; rejects odd ids', () => {
  const { root } = feRepo();
  const where = { config: 'C:/s/codecanyon.json', role: 'developer', here: 'frontend', components: [] };
  const left = fakeCli({ whereInfo: where, audit: auditOf([finding({ rule: 'NXT-IMAGES', file: 'next.config.ts', line: 4 })]) });
  const run = kit(root, left.cli, 'cc', 'check', '--rule', 'NXT-IMAGES');
  assert.equal(run.status, 1);
  assert.match(run.stdout, /1 place\(s\) left/);
  assert.deepEqual(left.calls().find((c) => c.cmd === 'audit').rest, ['--json', '--parts', '.', '--only', 'NXT-IMAGES']);
  const none = fakeCli({ whereInfo: where, audit: auditOf([]) });
  assert.equal(kit(root, none.cli, 'cc', 'check', '--rule', 'NXT-IMAGES').status, 0);
  assert.equal(kit(root, none.cli, 'cc', 'check', '--rule', 'x; rm -rf /').status, 2);
});

test('cc setup: writes a developer config outside the repositories and registers it; never overwrites', () => {
  const { parent, root } = feRepo();
  mkdirSync(join(parent, 'hostio'));
  const fake = fakeCli();
  const run = kit(root, fake.cli, 'cc', 'setup');
  assert.equal(run.status, 0, run.stderr);
  const file = join(parent, 'hostio-submission', 'codecanyon.json');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(config.role, 'developer');
  assert.equal(config.components.frontend.path, '../Restaurant-Hostio');
  assert.equal(config.components.backend.path, '../hostio');
  assert.equal(config.components.backend.missing, undefined);
  assert.match(config.components.mobile.missing, /not cloned/);
  assert.equal(config.components.frontend.team, undefined, 'kit-only keys stay out of codecanyon.json');
  assert.deepEqual(config.brand.authorPatterns, loadSeed().brand.authorPatterns);
  assert.deepEqual(fake.calls().find((c) => c.cmd === 'register').rest, [file]);
  const again = kit(root, fake.cli, 'cc', 'setup');
  assert.equal(again.status, 2);
  assert.match(again.stderr, /exists but does not cover/);
  const inside = kit(root, fake.cli, 'cc', 'setup', '--dir', join(root, 'sub'));
  assert.equal(inside.status, 2);
  assert.match(inside.stderr, /inside the git repository/);
});

test('developerConfig honours clones with other names', () => {
  const { parent, root } = feRepo();
  const be = join(parent, 'api-clone');
  mkdirSync(be);
  const config = developerConfig(loadSeed(), { dir: join(parent, 'hostio-submission'), repo: root, team: 'fe', folders: { be } });
  assert.equal(config.components.backend.path, '../api-clone');
  assert.equal(existsSync(join(parent, 'hostio-submission')), false, 'building a config writes nothing');
});

test('planOrders: creates per team and rule, skips decisions, ids are stable, no messages on the board', () => {
  const audit = auditOf([
    finding({ line: 2 }), finding({ line: 7 }), finding({ rule: 'NXT-IMAGES', file: 'next.config.ts', line: 4 }),
    finding({ component: 'backend', file: 'app/A.php', line: 3 }), finding({ rule: 'ACC-AI', severity: 'blocker', file: null, line: null }),
    finding({ component: 'mobile', file: 'lib/a.dart' }), finding({ rule: 'CODE-DEBUG', file: 'x.ts', severity: 'low', component: 'frontend', line: 1 }),
  ]);
  const plan = planOrders({ audit, board: [], teams: teamsOf(loadSeed()), by: 'Owner', now: '2026-12-09T11:00:00Z' });
  const ids = plan.ops.map((o) => o.id).sort();
  assert.deepEqual(ids, ['CC-BE-CODE-DEBUG', 'CC-FE-CODE-DEBUG', 'CC-FE-NXT-IMAGES']);
  const fe = plan.ops.find((o) => o.id === 'CC-FE-CODE-DEBUG').doc;
  assert.equal(fe.kind, 'audit');
  assert.equal(fe.team, 'fe');
  assert.equal(fe.status, 'open');
  assert.deepEqual(fe.audit.files, ['a.ts:2', 'a.ts:7', 'x.ts:1']);
  assert.equal(fe.audit.severity, 'high');
  assert.equal(fe.audit.commit, 'bbbbbbb');
  assert.match(fe.acceptance[0], /hostio-kit cc check --rule CODE-DEBUG/);
  assert.equal(plan.skipped.length, 1);
  assert.match(plan.skipped[0].why, /decision.*Was AI used/);
  assert.ok(!JSON.stringify(plan.ops).includes('SECRET-ISH'), 'finding messages never reach the board');
  assert.equal(orderId('fe', 'NXT-IMAGES'), 'CC-FE-NXT-IMAGES');
});

test('planOrders: refresh, close, reopen after a merged fix, wait for an unmerged one, flag review', () => {
  const teams = teamsOf(loadSeed());
  const first = planOrders({ audit: auditOf([finding({ line: 2 })]), board: [], teams, now: 't0' });
  const doc = first.ops[0].doc;
  const entry = (d, version) => ({ path: `orders/${d.id}`, version, data: d });
  // same findings → nothing to do; moved findings → refresh
  assert.equal(planOrders({ audit: auditOf([finding({ line: 2 })]), board: { documents: [entry(doc, 'v1')] }, teams }).ops.length, 0);
  const refresh = planOrders({ audit: auditOf([finding({ line: 5 })]), board: { documents: [entry(doc, 'v1')] }, teams, now: 't1' });
  assert.equal(refresh.ops[0].reason, 'refresh');
  assert.equal(refresh.ops[0].ifVersion, 'v1');
  assert.equal(refresh.ops[0].fields.history.at(-1).action, 'audit-refresh');
  // gone → close (only for components the audit could read)
  const close = planOrders({ audit: auditOf([]), board: [entry({ ...doc, status: 'in_progress' }, 'v2')], teams, now: 't2' });
  assert.equal(close.ops[0].reason, 'close');
  assert.equal(close.ops[0].fields.status, 'done');
  assert.equal(close.ops[0].fields.audit.count, 0);
  const mobDoc = { ...doc, id: 'CC-MOB-CODE-DEBUG', team: 'mob', audit: { ...doc.audit, component: 'mobile' } };
  assert.equal(planOrders({ audit: auditOf([]), board: [entry(mobDoc, 'v1')], teams }).ops.length, 0, 'an unread component closes nothing');
  // done with a fix that is in the audited commit → reopen; not in it → waiting
  const done = { ...doc, status: 'done', proof: { commit: 'ccccccc' } };
  const reopened = planOrders({ audit: auditOf([finding({ line: 2 })]), board: [entry(done, 'v3')], teams, isAncestor: () => true });
  assert.equal(reopened.ops[0].reason, 'reopen');
  assert.equal(reopened.ops[0].fields.status, 'open');
  const waiting = planOrders({ audit: auditOf([finding({ line: 2 })]), board: [entry(done, 'v3')], teams, isAncestor: () => false });
  assert.equal(waiting.ops.length, 0);
  assert.match(waiting.waiting[0].why, /not in the audited checkout/);
  // review whose fix is in the audited commit but the rule is still found → needsRecheck
  const review = { ...doc, status: 'review', proof: { commit: 'ccccccc' } };
  const flagged = planOrders({ audit: auditOf([finding({ line: 2 })]), board: [entry(review, 'v4')], teams, isAncestor: () => true });
  assert.equal(flagged.ops[0].reason, 'still-found');
  assert.equal(flagged.ops[0].fields.needsRecheck, true);
  // history stays bounded
  const long = { ...doc, history: Array.from({ length: 45 }, (_, i) => ({ action: `h${i}` })) };
  assert.equal(planOrders({ audit: auditOf([finding({ line: 9 })]), board: [entry(long, 'v5')], teams }).ops[0].fields.history.length, 40);
  // handover orders on the board are never touched
  assert.equal(planOrders({ audit: auditOf([]), board: [entry({ id: 'FE-420', kind: 'handover', status: 'open' }, 'v1')], teams }).ops.length, 0);
  assert.equal(boardDocs([{ id: 'X', kind: 'audit' }])[0].id, 'X');
});

test('cc orders end to end through hostio-kit, with the saved audit and a board file', () => {
  const { root } = feRepo();
  const fake = fakeCli({ whereInfo: { config: 'C:/s/codecanyon.json', role: 'owner', here: 'frontend', components: [] }, audit: auditOf([finding({ line: 2 })]) });
  const audit = kit(root, fake.cli, 'cc', 'audit');
  assert.equal(audit.status, 0, audit.stderr);
  assert.match(audit.stdout, /frontend \(fe\) at bbbbbbb: 0 blocker, 1 high/);
  assert.deepEqual(fake.calls().find((c) => c.cmd === 'audit').rest, ['--json']);
  const board = join(tmp('board'), 'board.json');
  writeFileSync(board, '[]');
  const orders = kit(root, fake.cli, 'cc', 'orders', '--board', board);
  assert.equal(orders.status, 0, orders.stderr);
  assert.equal(JSON.parse(orders.stdout).summary.create, 1);
  const dev = fakeCli({ whereInfo: { config: 'C:/s/codecanyon.json', role: 'developer', here: 'frontend', components: [] } });
  assert.equal(kit(root, dev.cli, 'cc', 'audit').status, 2, 'audit runs only on the owner machine');
});
