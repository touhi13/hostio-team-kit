#!/usr/bin/env node
/**
 * Bridge to the CodeCanyon kit (Claude Code plugin "codecanyon"). The hostio kit never re-implements
 * a CodeCanyon rule: it runs that kit's command line (`audit --json`, interface 1) and turns the answer
 * into a check for /hostio:done and work orders for /hostio:audit.
 *
 *   locate                                  where the codecanyon CLI is, its version and interface
 *   where                                   the codecanyon.json and component this repository belongs to
 *   setup [--dir D]                         developer machine: write and register a codecanyon.json (role developer)
 *   check [--rule ID] [--base REF] [--json] this repository: findings on the lines changed for the active work order
 *   rule <ID>                               the rule's text (why, fix, source)
 *   audit                                   owner: audit every part, keep the data for `orders`
 *   orders --board FILE [--min high]        owner: the board changes that audit asks for, as JSON
 *
 * Called through `hostio-kit cc ...`, which passes --repo, --state, --team and --by.
 * Exit codes: 0 fine, 1 findings that block, 2 wrong use or the codecanyon kit missing or too old.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const INTERFACE = 1;
export const SEVERITIES = ['blocker', 'high', 'medium', 'low', 'info'];
const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SEED_FILE = path.join(KIT, 'codecanyon', 'hostio.json');
const RULE_ID = /^[A-Z][A-Z0-9]*(-[A-Z0-9]+)+$/;
const MAX_FILES = 25;
const MAX_HISTORY = 40;

class Usage extends Error {}

/** --name value pairs; bare words go to `_`. */
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const key = a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase());
    if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) { out[key] = argv[i + 1]; i += 1; } else { out[key] = true; }
  }
  return out;
}

/** key=value lines of the clone's kit config (.git/hostio-kit/config). */
export function readConfig(stateDir) {
  const file = stateDir ? path.join(stateDir, 'config') : null;
  if (!file || !existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^([a-z_]+)=(.*)$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const severityRank = (s) => { const i = SEVERITIES.indexOf(s); return i < 0 ? SEVERITIES.length : i; };
const worstOf = (list) => list.map((f) => f.severity).sort((a, b) => severityRank(a) - severityRank(b))[0];
const sha12 = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);
const short = (text, max) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const place = (f) => (f.line ? `${f.file}:${f.line}` : String(f.file ?? '?'));

// ---------------------------------------------------------------- the codecanyon CLI

/**
 * Candidate paths of cc.mjs, most explicit first. Hooks do not get the plugins' bin folders on PATH,
 * so the Claude Code registries come next: the marketplace's own folder (what a directory marketplace
 * loads from), then the install cache, whose entry can name an older copy.
 */
export function cliCandidates({ env = process.env, config = {}, home = homedir() } = {}) {
  const out = [];
  if (env.HOSTIO_CC_CLI) out.push(env.HOSTIO_CC_CLI);
  if (config.cc_cli) out.push(config.cc_cli);
  for (const dir of String(env.PATH ?? env.Path ?? '').split(path.delimiter)) {
    if (dir) out.push(path.join(dir, 'cc.mjs'));
  }
  const plugins = path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'plugins');
  try {
    const known = JSON.parse(readFileSync(path.join(plugins, 'known_marketplaces.json'), 'utf8'));
    for (const market of Object.values(known)) {
      const root = market?.installLocation;
      if (!root) continue;
      try {
        const manifest = JSON.parse(readFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
        const entry = (manifest.plugins ?? []).find((p) => p?.name === 'codecanyon' && typeof p.source === 'string');
        if (entry) out.push(path.join(root, entry.source, 'bin', 'cc.mjs'));
      } catch { /* not a marketplace we can read */ }
    }
  } catch { /* no marketplace registry here */ }
  try {
    const installed = JSON.parse(readFileSync(path.join(plugins, 'installed_plugins.json'), 'utf8'));
    for (const [key, entries] of Object.entries(installed.plugins ?? {})) {
      if (!key.startsWith('codecanyon@')) continue;
      for (const entry of [].concat(entries)) {
        if (entry?.installPath) out.push(path.join(entry.installPath, 'bin', 'cc.mjs'));
      }
    }
  } catch { /* no Claude Code plugin registry here */ }
  return [...new Set(out)];
}

/** The first working codecanyon CLI: {cli, version, interface}; throws with a fix when there is none. */
export function locate(options = {}) {
  const tried = [];
  for (const cli of cliCandidates(options)) {
    if (!existsSync(cli)) continue;
    const run = spawnSync(process.execPath, [cli, 'version', '--json'], { encoding: 'utf8', timeout: 20000 });
    let info = null;
    try { info = JSON.parse(run.stdout); } catch { /* older kit: no version command */ }
    if (!info || typeof info.interface !== 'number') { tried.push(`${cli}: too old (no "version --json")`); continue; }
    if (info.interface !== INTERFACE) { tried.push(`${cli}: audit interface ${info.interface}, this kit reads ${INTERFACE}`); continue; }
    return { cli, version: info.version, interface: info.interface };
  }
  const why = tried.length ? `Found but unusable: ${tried.join('; ')}.` : 'Not found on PATH or in the Claude Code plugin registry.';
  throw new Usage(`CodeCanyon kit (plugin "codecanyon", 1.4.0-beta.2 or later) is needed. ${why} Install: claude plugin marketplace add touhi13/codecanyon-kit, then claude plugin install codecanyon@codecanyon-kit --scope local, then /reload-plugins. Or point to it: hostio-kit config set cc_cli <path to bin/cc.mjs>.`);
}

/** Runs the codecanyon CLI in a folder. Audit exits 1 on blockers; only 2 and up are errors. */
export function runCli(cli, args, cwd) {
  const run = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 600000, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } });
  if (run.error) throw run.error;
  if (run.status !== 0 && run.status !== 1) throw new Error(`codecanyon ${args[0]} failed (${run.status}): ${short(run.stderr || run.stdout, 400)}`);
  return run.stdout;
}

export function where(cli, cwd) {
  return JSON.parse(runCli(cli, ['where', '--json'], cwd));
}

/** The audit as data. A covered repository audits only its own component; otherwise the folder alone. */
export function auditJson(cli, cwd, { parts = ['.'], only = null, covered = true } = {}) {
  const args = ['audit', '--json', ...(covered ? (parts ? ['--parts', parts.join(',')] : []) : ['--paths', cwd]), ...(only ? ['--only', only] : [])];
  const data = JSON.parse(runCli(cli, args, cwd));
  if (data.interface !== INTERFACE) throw new Usage(`codecanyon audit interface ${data.interface}; this kit reads ${INTERFACE}. Update the hostio kit.`);
  return data;
}

// ---------------------------------------------------------------- changed lines

const git = (repo, args) => execFileSync('git', ['-C', repo, '-c', 'core.quotePath=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
const gitOk = (repo, args) => spawnSync('git', ['-C', repo, ...args], { stdio: 'ignore' }).status === 0;

/** `git diff -U0` text → Map(file → {added: boolean, ranges: [[from, to], ...]}) of the new side. */
export function parseDiff(text) {
  const files = new Map();
  let current = null;
  let fromNull = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) { current = null; fromNull = false; continue; }
    if (line.startsWith('--- ')) { fromNull = line === '--- /dev/null'; continue; }
    if (line.startsWith('+++ ')) {
      const name = line.slice(4);
      if (name === '/dev/null') { current = null; continue; }
      const file = name.replace(/^"?b\//, '').replace(/"$/, '');
      current = files.get(file) ?? { added: fromNull, ranges: [] };
      files.set(file, current);
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk && current) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      if (count > 0) current.ranges.push([start, start + count - 1]);
    }
  }
  return files;
}

/** Where this work started: the explicit ref, the active order's start, or the merge base with the main line. */
export function baseOf(repo, { base, stateDir, config = {} } = {}) {
  if (base) {
    if (!gitOk(repo, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`])) throw new Usage(`--base ${base} is not a commit here.`);
    return { ref: git(repo, ['rev-parse', base]).trim(), from: `--base ${base}` };
  }
  const active = stateDir && existsSync(path.join(stateDir, 'active')) ? readFileSync(path.join(stateDir, 'active'), 'utf8').trim().split(/\s+/) : [];
  if (active[1] && /^[0-9a-f]{7,40}$/.test(active[1]) && gitOk(repo, ['merge-base', '--is-ancestor', active[1], 'HEAD'])) {
    return { ref: active[1], from: `start of ${active[0]}` };
  }
  for (const name of [config.base_branch, 'origin/HEAD', 'origin/main', 'origin/master', 'origin/develop', 'main', 'master', 'develop'].filter(Boolean)) {
    if (!gitOk(repo, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`])) continue;
    const mb = spawnSync('git', ['-C', repo, 'merge-base', 'HEAD', name], { encoding: 'utf8' });
    if (mb.status === 0 && mb.stdout.trim()) return { ref: mb.stdout.trim(), from: `merge base with ${name}` };
  }
  return { ref: 'HEAD', from: 'HEAD (uncommitted changes only)' };
}

/** Lines changed since base, in commits and in the working tree, plus untracked files as wholly new. */
export function changedLines(repo, baseRef) {
  const files = parseDiff(git(repo, ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', baseRef, '--']));
  for (const file of git(repo, ['ls-files', '--others', '--exclude-standard']).split(/\r?\n/).filter(Boolean)) {
    files.set(file, { added: true, ranges: [] });
  }
  return files;
}

/** new = on a changed line or in a new file; touched = elsewhere in a changed file; other = not changed. */
export function classify(findings, changed) {
  const out = { new: [], touched: [], other: [] };
  for (const f of findings) {
    if (f.waived) continue;
    const entry = changed.get(String(f.file ?? '').replace(/\\/g, '/'));
    if (!entry) { out.other.push(f); continue; }
    if (entry.added || (f.line && entry.ranges.some(([a, b]) => f.line >= a && f.line <= b))) out.new.push(f);
    else out.touched.push(f);
  }
  return out;
}

// ---------------------------------------------------------------- developer config

export function loadSeed(file = SEED_FILE) {
  const seed = JSON.parse(readFileSync(file, 'utf8'));
  if (!seed.product || !seed.components) throw new Error(`${file}: product and components are required.`);
  return seed;
}

/** component name → team, from the seed. */
export const teamsOf = (seed) => Object.fromEntries(Object.entries(seed.components).map(([name, c]) => [name, c.team]));

/** A codecanyon.json (role developer) for this machine; paths relative to dir, absent clones marked missing. */
export function developerConfig(seed, { dir, repo, team, folders = {} }) {
  const components = {};
  for (const [name, c] of Object.entries(seed.components)) {
    const folder = c.team === team ? repo : path.resolve(folders[c.team] ?? path.join(path.dirname(repo), c.repo));
    const { team: _t, repo: _r, ...rest } = c;
    const entry = { path: path.relative(dir, folder).split(path.sep).join('/') || '.', ...rest };
    if (!existsSync(folder)) entry.missing = `not cloned on this machine (expected ${folder}; hostio-kit config set ${c.team}_repo <folder>)`;
    components[name] = entry;
  }
  const { _about, components: _c, ...product } = seed;
  return { ...product, role: 'developer', hook: true, components, waivers: seed.waivers ?? [] };
}

function insideGitRepo(dir) {
  let d = path.resolve(dir);
  while (!existsSync(d)) d = path.dirname(d);
  return spawnSync('git', ['-C', d, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim() || null;
}

// ---------------------------------------------------------------- audit → work orders

/** Accepts db_query output in any of its shapes: [doc], {documents|results|items|docs: [...]}, entries with data/version. */
export function boardDocs(raw) {
  const list = Array.isArray(raw) ? raw : (raw?.documents ?? raw?.results ?? raw?.items ?? raw?.docs ?? []);
  return list.map((entry) => {
    const data = entry?.data && typeof entry.data === 'object' ? entry.data : entry;
    const id = data?.id ?? String(entry?.path ?? '').split('/').pop();
    return { ...data, id, _version: entry?.version ?? data?._version ?? null };
  }).filter((d) => d.id);
}

export const orderId = (team, rule) => `CC-${String(team).toUpperCase()}-${rule}`;

/** One group per component and rule, for the components this audit could read. */
export function groups(audit, teams) {
  const available = new Set(audit.components.filter((c) => c.available).map((c) => c.name));
  const map = new Map();
  for (const f of audit.findings) {
    if (f.waived || !available.has(f.component)) continue;
    const key = `${f.component}\u0000${f.rule}`;
    if (!map.has(key)) map.set(key, { component: f.component, team: teams[f.component] ?? null, rule: f.rule, findings: [] });
    map.get(key).findings.push(f);
  }
  return [...map.values()];
}

/** The board fields an audit group asks for. Only rule texts, ids and file:line places; never messages or code. */
export function auditFields(group, audit) {
  const rule = audit.rules?.[group.rule] ?? {};
  const component = audit.components.find((c) => c.name === group.component) ?? {};
  const places = [...new Set(group.findings.map(place))].sort();
  const worst = worstOf(group.findings);
  const fix = short(rule.fix, 300);
  return {
    title: short(`${rule.title ?? group.rule} (${group.rule})`, 120),
    task: short(`CodeCanyon audit: ${group.findings.length} ${worst} finding(s) of ${group.rule} in ${group.component}.${fix ? ` Fix: ${fix}` : ''}`, 500),
    audit: {
      rule: group.rule, component: group.component, severity: worst, ruleKind: rule.kind ?? null, area: rule.area ?? null,
      count: group.findings.length, files: places.slice(0, MAX_FILES), more: Math.max(0, places.length - MAX_FILES),
      fix, auditAt: audit.generatedAt, commit: component.commit ?? null,
    },
    specSha: sha12(`${group.rule}\n${places.join('\n')}`),
  };
}

const withHistory = (doc, entry) => [...(Array.isArray(doc.history) ? doc.history : []), entry].slice(-MAX_HISTORY);

/**
 * The board changes for one audit. isAncestor(componentDir, commit, auditedCommit) → true | false | null
 * (null: the commit is not in this clone).
 */
export function planOrders({ audit, board, teams, min = 'high', by = 'backend', now = new Date().toISOString(), isAncestor = () => null }) {
  if (!SEVERITIES.includes(min)) throw new Usage(`--min must be one of ${SEVERITIES.join(', ')}.`);
  const docs = new Map(boardDocs(board).filter((d) => d.kind === 'audit').map((d) => [d.id, d]));
  const ops = [];
  const skipped = [];
  const waiting = [];
  const seen = new Set();
  const date = String(audit.generatedAt).slice(0, 10);
  const componentOf = (name) => audit.components.find((c) => c.name === name) ?? {};
  for (const group of groups(audit, teams)) {
    const worst = worstOf(group.findings);
    if (!group.team) { skipped.push({ component: group.component, rule: group.rule, count: group.findings.length, worst, why: 'no team owns this component' }); continue; }
    if (!RULE_ID.test(group.rule)) { skipped.push({ component: group.component, rule: group.rule, count: group.findings.length, worst, why: 'rule id not usable as an order id' }); continue; }
    const rule = audit.rules?.[group.rule];
    const id = orderId(group.team, group.rule);
    seen.add(id);
    const doc = docs.get(id);
    const fields = auditFields(group, audit);
    const ifVersion = doc?._version ?? undefined;
    if (!doc) {
      if (severityRank(worst) > severityRank(min)) continue;
      if (!rule?.fix) { skipped.push({ component: group.component, rule: group.rule, count: group.findings.length, worst, why: rule?.ask ? `a decision, not a code fix: ${short(rule.ask, 200)}` : 'the rule has no code fix' }); continue; }
      const history = [{ at: now, by, team: 'be', action: 'published', to: 'open', note: `audit ${date}` }];
      ops.push({ op: 'create', id, doc: { schema: 1, id, kind: 'audit', team: group.team, ...fields, epic: 'CC', epicHeading: 'CodeCanyon audit', acceptance: [`hostio-kit cc check --rule ${group.rule} reports 0 findings in ${group.component}`, "This repository's own checks still pass"], status: 'open', assignee: '', needsRecheck: false, history, createdAt: now, updatedAt: now, createdBy: by } });
      continue;
    }
    if (doc.status === 'cancelled') continue;
    if (doc.status === 'done') {
      const fixed = doc.proof?.commit ? isAncestor(componentOf(group.component).dir, doc.proof.commit, componentOf(group.component).commit) : true;
      if (fixed === true) {
        const note = doc.proof?.commit ? `still found at ${componentOf(group.component).commit} after fix ${doc.proof.commit}` : `found again in audit ${date}`;
        ops.push({ op: 'update', id, ifVersion, reason: 'reopen', fields: { ...fields, status: 'open', assignee: '', needsRecheck: false, updatedAt: now, history: withHistory(doc, { at: now, by, team: 'be', action: 'audit-reopen', from: 'done', to: 'open', note }) } });
      } else {
        waiting.push({ id, commit: doc.proof.commit, why: fixed === false ? 'the fix commit is not in the audited checkout yet' : 'the fix commit is not in this clone: pull, then audit again' });
      }
      continue;
    }
    const changed = fields.specSha !== doc.specSha;
    const proofIn = doc.status === 'review' && doc.proof?.commit ? isAncestor(componentOf(group.component).dir, doc.proof.commit, componentOf(group.component).commit) : null;
    if (proofIn === true && !doc.needsRecheck) {
      ops.push({ op: 'update', id, ifVersion, reason: 'still-found', fields: { ...fields, needsRecheck: true, updatedAt: now, history: withHistory(doc, { at: now, by, team: 'be', action: 'audit-still-found', note: `${group.findings.length} left at ${componentOf(group.component).commit}, which has ${doc.proof.commit}` }) } });
    } else if (changed) {
      ops.push({ op: 'update', id, ifVersion, reason: 'refresh', fields: { ...fields, updatedAt: now, history: withHistory(doc, { at: now, by, team: 'be', action: 'audit-refresh', note: `${group.findings.length} ${worst} in audit ${date}` }) } });
    }
  }
  const available = new Set(audit.components.filter((c) => c.available).map((c) => c.name));
  for (const doc of docs.values()) {
    if (seen.has(doc.id) || ['done', 'cancelled'].includes(doc.status)) continue;
    const component = doc.audit?.component;
    if (!component || !available.has(component)) continue;
    const commit = componentOf(component).commit;
    ops.push({ op: 'update', id: doc.id, ifVersion: doc._version ?? undefined, reason: 'close', fields: { status: 'done', needsRecheck: false, updatedAt: now, audit: { ...doc.audit, count: 0, files: [], more: 0, auditAt: audit.generatedAt, commit }, history: withHistory(doc, { at: now, by, team: 'be', action: 'audit-clear', from: doc.status, to: 'done', note: `audit ${date} at ${commit}: 0 findings` }) } });
  }
  const count = (reason) => ops.filter((o) => (o.op === 'create' ? 'create' : o.reason) === reason).length;
  return {
    audit: { generatedAt: audit.generatedAt, verdict: audit.verdict, counts: audit.counts, components: audit.components.map((c) => ({ name: c.name, available: c.available, commit: c.commit })) },
    summary: { create: count('create'), refresh: count('refresh'), stillFound: count('still-found'), close: count('close'), reopen: count('reopen'), skipped: skipped.length, waiting: waiting.length },
    ops, skipped, waiting,
  };
}

const ancestorInRepo = (dir, commit, target) => {
  if (!dir || !commit || !target || !/^[0-9a-f]{7,40}$/i.test(commit) || !/^[0-9a-f]{7,40}$/i.test(target)) return null;
  if (!gitOk(dir, ['cat-file', '-e', `${commit}^{commit}`])) return null;
  return gitOk(dir, ['merge-base', '--is-ancestor', commit, target]);
};

// ---------------------------------------------------------------- commands

function report(lines) { process.stdout.write(`${lines.filter((l) => l !== null).join('\n')}\n`); }

function cmdCheck(opts, ctx) {
  if (opts.rule && !RULE_ID.test(opts.rule)) throw new Usage(`Not a rule id: ${opts.rule}`);
  const { cli, version } = locate(ctx);
  const w = where(cli, ctx.repo);
  const covered = Boolean(w.config && w.here);
  const data = auditJson(cli, ctx.repo, { covered, only: opts.rule ?? null });
  const component = covered ? w.here : data.components.find((c) => c.available)?.name;
  const findings = data.findings.filter((f) => f.component === component && !f.waived);
  const note = covered ? null : 'No codecanyon.json covers this repository, so brand and author rules ran without the product\'s patterns: run `hostio-kit cc setup`.';
  if (opts.rule) {
    const left = findings.filter((f) => f.rule === opts.rule);
    const result = { mode: 'rule', rule: opts.rule, component, version, left: left.length, places: left.map(place), ok: left.length === 0, note };
    if (opts.json) { report([JSON.stringify(result)]); return result.ok ? 0 : 1; }
    report([
      `codecanyon ${version} · ${component} · rule ${opts.rule}`,
      left.length ? `${left.length} place(s) left:` : 'No place left.',
      ...left.slice(0, 40).map((f) => `  ${f.severity.padEnd(7)} ${place(f)}  ${short(f.message, 120)}`),
      note,
      `Proof line: codecanyon check --rule ${opts.rule} → ${left.length ? `fail (${left.length} left)` : 'pass (0 left)'}; codecanyon ${version}`,
    ]);
    return result.ok ? 0 : 1;
  }
  const base = baseOf(ctx.repo, { base: opts.base, stateDir: ctx.state, config: ctx.config });
  const split = classify(findings, changedLines(ctx.repo, base.ref));
  const blocking = split.new.filter((f) => severityRank(f.severity) <= severityRank('high'));
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length]));
  const result = { mode: 'changes', component, version, base: base.ref, baseFrom: base.from, new: split.new.length, blocking: blocking.length, touched: split.touched.length, repository: counts, ok: blocking.length === 0, note };
  if (opts.json) { report([JSON.stringify({ ...result, newPlaces: split.new.map((f) => ({ rule: f.rule, severity: f.severity, place: place(f) })) })]); return result.ok ? 0 : 1; }
  const fixOf = (rule) => short(data.rules?.[rule]?.fix, 140);
  report([
    `codecanyon ${version} · ${component} · changes since ${base.ref.slice(0, 10)} (${base.from})`,
    split.new.length ? `New on changed lines: ${split.new.length} (${blocking.length} blocker/high)` : 'New on changed lines: none',
    ...split.new.sort((a, b) => severityRank(a.severity) - severityRank(b.severity)).slice(0, 40).map((f) => `  ${severityRank(f.severity) <= 1 ? '✗' : '·'} ${f.severity.padEnd(7)} ${f.rule}  ${place(f)}  ${short(f.message, 100)}${fixOf(f.rule) ? `\n      fix: ${fixOf(f.rule)}` : ''}`),
    split.touched.length ? `Older findings in files you changed: ${split.touched.length} (not blocking; fix them if they are in your way)` : null,
    `Whole repository: ${SEVERITIES.slice(0, 3).map((s) => `${counts[s]} ${s}`).join(', ')} (tracked as CC- work orders by /hostio:audit)`,
    note,
    `Result: ${result.ok ? 'pass' : 'fail: fix the new blocker/high findings above before /hostio:done'}`,
    `Proof line: codecanyon check → ${result.ok ? 'pass' : 'fail'} (${blocking.length} new blocker/high on changed lines since ${base.ref.slice(0, 10)}); codecanyon ${version}`,
  ]);
  return result.ok ? 0 : 1;
}

function cmdSetup(opts, ctx) {
  const { cli } = locate(ctx);
  const w = where(cli, ctx.repo);
  if (w.config) {
    report([`Already covered: ${w.config} (role ${w.role}); this repository is its "${w.here ?? 'none'}" component.`, ...w.components.filter((c) => !c.available).map((c) => `  ${c.name}: not on this machine`)]);
    return w.here ? 0 : 1;
  }
  if (!['be', 'fe', 'mob'].includes(ctx.team)) throw new Usage('Team unknown: hostio-kit config set team fe (or be, mob) first.');
  const dir = path.resolve(opts.dir ?? path.join(path.dirname(ctx.repo), 'hostio-submission'));
  const repoOfDir = insideGitRepo(dir);
  if (repoOfDir) throw new Usage(`${dir} is inside the git repository ${repoOfDir}. codecanyon.json must stay outside every repository: pass --dir <folder>.`);
  const file = path.join(dir, 'codecanyon.json');
  if (existsSync(file)) throw new Usage(`${file} exists but does not cover this repository. Fix its component paths and run: node ${cli} register ${file}`);
  const folders = { be: ctx.config.be_repo, fe: ctx.config.fe_repo, mob: ctx.config.mob_repo };
  const config = developerConfig(loadSeed(), { dir, repo: ctx.repo, team: ctx.team, folders });
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  report([`Wrote ${file} (role developer).`, runCli(cli, ['register', file], ctx.repo).trim(), ...Object.entries(config.components).map(([n, c]) => `  ${n}: ${c.missing ? c.missing : c.path}`), 'Reports and the audit of this machine stay in that folder, outside the repositories.']);
  return 0;
}

function cmdAudit(_opts, ctx) {
  const { cli, version } = locate(ctx);
  const w = where(cli, ctx.repo);
  if (!w.config) throw new Usage('No codecanyon.json covers this repository. On the owner\'s machine it is hostio-submission/codecanyon.json.');
  if (w.role === 'developer') throw new Usage(`${w.config} has role developer: /hostio:audit runs on the owner's machine.`);
  const data = auditJson(cli, ctx.repo, { parts: null });
  writeFileSync(path.join(ctx.state, 'cc-audit.json'), JSON.stringify(data));
  const teams = teamsOf(loadSeed());
  report([
    `codecanyon ${version} · ${data.product} · ${data.verdict} · ${SEVERITIES.map((s) => `${data.counts[s]} ${s}`).join(', ')}`,
    ...data.components.map((c) => (c.available ? `  ${c.name} (${teams[c.name] ?? 'no team'}) at ${c.commit ?? 'no commit'}${c.uncommitted ? `, ${c.uncommitted} uncommitted` : ''}: ${['blocker', 'high'].map((s) => `${data.findings.filter((f) => f.component === c.name && f.severity === s && !f.waived).length} ${s}`).join(', ')}` : `  ${c.name}: not audited (${c.reason})`)),
    data.report ? `Report: ${data.report}` : null,
    `Saved for orders: ${path.join(ctx.state, 'cc-audit.json')}`,
  ]);
  return 0;
}

function cmdOrders(opts, ctx) {
  if (!opts.board || opts.board === true) throw new Usage('orders needs --board <file with the db_query result for kind == "audit">.');
  const auditFile = opts.audit && opts.audit !== true ? opts.audit : path.join(ctx.state, 'cc-audit.json');
  if (!existsSync(auditFile)) throw new Usage(`No audit data at ${auditFile}: run hostio-kit cc audit first.`);
  const audit = JSON.parse(readFileSync(auditFile, 'utf8'));
  const board = JSON.parse(readFileSync(opts.board, 'utf8'));
  const plan = planOrders({ audit, board, teams: teamsOf(loadSeed()), min: opts.min && opts.min !== true ? opts.min : 'high', by: ctx.by, isAncestor: ancestorInRepo });
  report([JSON.stringify(plan, null, opts.pretty ? 2 : 0)]);
  return 0;
}

function cmdRule(opts, ctx) {
  const id = opts._[1];
  if (!id || !RULE_ID.test(id)) throw new Usage('rule needs a rule id, e.g. NXT-IMAGES.');
  const { cli } = locate(ctx);
  report([runCli(cli, ['rules', '--id', id], ctx.repo).trim()]);
  return 0;
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const repo = path.resolve(opts.repo && opts.repo !== true ? opts.repo : process.cwd());
  const state = opts.state && opts.state !== true ? opts.state : null;
  const ctx = { repo, state, team: opts.team, by: opts.by && opts.by !== true ? opts.by : 'backend', config: readConfig(state) };
  try {
    switch (opts._[0]) {
      case 'locate': {
        const found = locate(ctx);
        report([opts.json ? JSON.stringify(found) : `codecanyon ${found.version} (audit interface ${found.interface}) at ${found.cli}`]);
        return 0;
      }
      case 'where': {
        const w = where(locate(ctx).cli, repo);
        report([opts.json ? JSON.stringify(w) : w.config ? `${w.config} (role ${w.role}); this repository: ${w.here ?? 'not one of its components'}` : 'No codecanyon.json covers this repository: hostio-kit cc setup']);
        return 0;
      }
      case 'check': return cmdCheck(opts, ctx);
      case 'setup': return cmdSetup(opts, ctx);
      case 'audit': return cmdAudit(opts, ctx);
      case 'orders': return cmdOrders(opts, ctx);
      case 'rule': return cmdRule(opts, ctx);
      default:
        report(['hostio-kit cc <locate | where | setup [--dir D] | check [--rule ID] [--base REF] [--json] | rule ID | audit | orders --board FILE [--min high]>']);
        return opts._[0] ? 2 : 0;
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main();
}
