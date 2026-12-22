// The git side of automatic mode: carry docs and config between repositories, wake the other teams, wait for a wake-up.
// Rules: never force-push a branch, never touch a checkout's unrelated changes, never skip git hooks.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { leadOf, repoOf } from './project.mjs';

export function git(dir, args, { input, timeout = 120000 } = {}) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', input, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr || r.error?.message || r.stdout || '').trim() };
}
function must(dir, args, opts) {
  const r = git(dir, args, opts);
  if (!r.ok) throw new Error(`git ${args[0]} failed in ${dir}: ${r.err.split('\n').slice(-6).join(' ')}`);
  return r.out;
}

/** The branch work starts from and docs land on: teams.<key>.branch, else the remote's default. */
export function baseBranch(dir, team = {}) {
  if (team.branch) return team.branch;
  const head = git(dir, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  if (head.ok) return head.out.replace(/^origin\//, '');
  for (const b of ['main', 'master']) if (git(dir, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${b}`]).ok) return b;
  throw new Error(`${dir}: no main branch found on origin; set teams.<key>.branch in the project config`);
}

const isRepo = (dir) => existsSync(path.join(dir, '.git'));

/** Commits only the given paths of a checkout (nothing else that is changed or staged) and pushes its current branch. */
export function commitHere(dir, paths, message, { force = false } = {}) {
  const present = paths.filter((p) => existsSync(path.join(dir, p)));
  const branch = git(dir, ['symbolic-ref', '--short', 'HEAD']);
  if (!branch.ok) throw new Error(`${dir} is not on a branch`);
  let commit = null;
  if (present.length) {
    must(dir, ['add', ...(force ? ['-f'] : []), '--', ...present]);
    if (!git(dir, ['diff', '--cached', '--quiet', '--', ...present]).ok) {
      must(dir, ['commit', '-m', message, '--', ...present], { timeout: 600000 });
      commit = must(dir, ['rev-parse', '--short', 'HEAD']);
    }
  }
  must(dir, ['push', '-u', 'origin', `HEAD:refs/heads/${branch.out}`], { timeout: 600000 });
  return { branch: branch.out, commit };
}

/**
 * Where a file may be written in a fresh worktree. A repository can hold a symbolic link (or submodule) on the way,
 * which would lead the write outside it. The index is asked too: on Windows git checks links out as plain files.
 */
export function safeTarget(tree, to) {
  const parts = to.split('/');
  if (path.isAbsolute(to) || parts.some((p) => p === '..' || p === '' || p.toLowerCase() === '.git')) throw new Error(`${to} is not a path inside the repository`);
  for (let i = 1; i <= parts.length; i += 1) {
    const part = parts.slice(0, i).join('/');
    const linked = must(tree, ['ls-files', '-s', '--', `:(literal)${part}`]).split('\n').some((l) => /^1[26]0000 /.test(l) && l.split('\t')[1] === part);
    if (linked || lstatSync(path.join(tree, part), { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${part} is a symbolic link or submodule in that repository; refusing to write through it`);
  }
  return path.join(tree, ...parts);
}

/**
 * Puts files on a repository's main branch without touching anyone's checkout: a temporary worktree of origin/<base>,
 * one commit, a normal push. files: [{from, to}]. Retries when a colleague pushed first.
 */
export function commitToBase(dir, base, files, message, { force = false } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    must(dir, ['fetch', '--quiet', 'origin', base]);
    const holder = mkdtempSync(path.join(tmpdir(), 'teamkit-'));
    const tree = path.join(holder, 'tree');
    try {
      must(dir, ['worktree', 'add', '--quiet', '--detach', tree, `refs/remotes/origin/${base}`]);
      for (const f of files) {
        if (!lstatSync(f.from).isFile()) throw new Error(`${f.from} is not a regular file; refusing to copy it`);
        const target = safeTarget(tree, f.to);
        mkdirSync(path.dirname(target), { recursive: true });
        copyFileSync(f.from, target);
      }
      must(tree, ['add', ...(force ? ['-f'] : []), '--', ...files.map((f) => f.to)]);
      if (git(tree, ['diff', '--cached', '--quiet']).ok) return { base, commit: null };
      const changed = must(tree, ['diff', '--cached', '--name-only']).split('\n');
      must(tree, ['commit', '-m', message], { timeout: 600000 });
      const push = git(tree, ['push', 'origin', `HEAD:refs/heads/${base}`], { timeout: 600000 });
      if (push.ok) return { base, commit: must(tree, ['rev-parse', '--short', 'HEAD']), changed };
      if (attempt >= 3 || !/non-fast-forward|fetch first|cannot lock ref|stale info/i.test(push.err)) throw new Error(`push to ${base} was refused in ${dir}: ${push.err.split('\n').slice(-6).join(' ')}`);
    } finally {
      git(dir, ['worktree', 'remove', '--force', tree]);
      rmSync(holder, { recursive: true, force: true });
      git(dir, ['worktree', 'prune']);
    }
  }
}

/** Fast-forwards a checkout when that is harmless: on its main branch, nothing changed. */
export function refresh(dir, base) {
  if (git(dir, ['symbolic-ref', '--short', 'HEAD']).out !== base) return 'on another branch, not pulled';
  if (git(dir, ['status', '--porcelain', '--untracked-files=no']).out) return 'has local changes, not pulled';
  return git(dir, ['merge', '--ff-only', '--quiet', `refs/remotes/origin/${base}`]).ok ? 'pulled' : 'could not fast-forward, not pulled';
}

/** Lead: commit and push the task list, API description and guides here, and copy the guides to the teams that keep them. */
export function shipDocs(c) {
  const { project, root } = c;
  const docs = path.join(root, project.docs);
  const inDocs = existsSync(docs) ? readdirSync(docs) : [];
  const guidesOf = (t) => (t.guide ? inDocs.filter((f) => new RegExp(`^${t.guide}(-v\\d+)?\\.md$`).test(f)) : []);
  const teams = Object.entries(project.teams).filter(([, t]) => !t.lead && t.guide);
  const own = [...new Set([project.taskList, project.openapi, ...teams.flatMap(([, t]) => guidesOf(t).map((f) => `${project.docs}/${f}`))])];
  const lines = [];
  let ok = true;
  const here = commitHere(root, own, 'docs: hand over to the other teams');
  lines.push(`lead: ${here.commit ? `committed ${here.commit}, ` : ''}pushed ${here.branch}`);
  for (const [key, t] of teams) {
    const dir = repoOf(project, key, root, c.config);
    const dest = path.posix.normalize((t.specDirs?.[0] ?? project.docs).replace(/\\/g, '/'));
    const guides = guidesOf(t);
    if (!guides.length) { lines.push(`${key}: no guide files yet`); continue; }
    if (dest.startsWith('..') || path.isAbsolute(dest)) { lines.push(`${key}: reads the guides outside its repository (${dest}), nothing copied`); continue; }
    if (!isRepo(dir)) { ok = false; lines.push(`${key}: ✗ ${dir} is not cloned here, so the guides were not delivered`); continue; }
    try {
      const r = commitToBase(dir, baseBranch(dir, t), guides.map((f) => ({ from: path.join(docs, f), to: `${dest}/${f}` })), 'docs: guides from the lead team');
      lines.push(r.commit ? `${key}: pushed ${r.changed.join(', ')} to ${r.base} (${r.commit})` : `${key}: guides already up to date on ${r.base}`);
    } catch (e) { ok = false; lines.push(`${key}: ✗ ${e.message}`); }
  }
  return { ok, lines };
}

/** Saves the config as a committed file in every repository of the project that is cloned here. */
export function shareProject(c, file, sharedFile) {
  const to = sharedFile.split(path.sep).join('/');
  const lines = [];
  let ok = true;
  for (const [key, t] of Object.entries(c.project.teams)) {
    const dir = key === c.team ? c.root : repoOf(c.project, key, c.root, c.config);
    if (!isRepo(dir)) { ok = false; lines.push(`${key}: ✗ not cloned here (${dir}); run this there, or copy ${to}`); continue; }
    try {
      const base = baseBranch(dir, t);
      const r = commitToBase(dir, base, [{ from: file, to }], 'chore: teamkit project config', { force: true });
      lines.push(`${key}: ${r.commit ? `pushed ${to} to ${base} (${r.commit})` : `already on ${base}`}; checkout ${refresh(dir, base)}`);
    } catch (e) { ok = false; lines.push(`${key}: ✗ ${e.message}`); }
  }
  return { ok, lines };
}

// ---------------------------------------------------------------- wake-ups
// A wake-up is a marker ref (refs/teamkit/<team>) in the non-lead team's repository. It is no branch, starts no
// CI and carries no content: the board says what to do. A lost wake-up only costs time, the heartbeat catches it.

const signalRef = (team) => `refs/teamkit/${team}`;

/** Repositories on this machine where a wake-up for `to` can be left by `from`, or read by `to`. */
function signalRepo(c, from, to) {
  const lead = leadOf(c.project);
  const owner = to === lead ? from : to;
  return owner === c.team ? c.root : repoOf(c.project, owner, c.root, c.config);
}

export function signal(c, teams) {
  const lines = [];
  let ok = true;
  for (const to of teams) {
    if (!c.project.teams[to] || to === c.team) { ok = false; lines.push(`${to}: ✗ not another team of this project`); continue; }
    const dir = signalRepo(c, c.team, to);
    if (!isRepo(dir)) { ok = false; lines.push(`${to}: ✗ ${dir} is not cloned here; they will see it at their next regular check`); continue; }
    try {
      const tree = must(dir, ['hash-object', '-t', 'tree', '-w', '--stdin'], { input: '' });
      const commit = must(dir, ['commit-tree', tree, '-m', `teamkit wake-up ${randomBytes(6).toString('hex')}`]);
      must(dir, ['push', '--quiet', 'origin', `+${commit}:${signalRef(to)}`]);
      lines.push(`${to}: woken`);
    } catch (e) { ok = false; lines.push(`${to}: ✗ ${e.message}`); }
  }
  return { ok, lines };
}

/** Current wake-up markers for this team: {repository key: sha}; unreachable remotes are listed apart. */
export function readSignals(c) {
  const lead = leadOf(c.project);
  const senders = c.team === lead ? Object.keys(c.project.teams).filter((k) => k !== lead) : [c.team];
  const seen = {};
  const unreachable = [];
  for (const key of senders) {
    const dir = key === c.team ? c.root : repoOf(c.project, key, c.root, c.config);
    if (!isRepo(dir)) { unreachable.push(`${key} (not cloned here)`); continue; }
    const r = git(dir, ['ls-remote', 'origin', signalRef(c.team)], { timeout: 30000 });
    if (!r.ok) unreachable.push(`${key} (${r.err.split('\n').pop()})`);
    else if (r.out) seen[key] = r.out.split(/\s/)[0];
  }
  return { seen, unreachable };
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** Blocks until another team left a new wake-up, or the heartbeat is due. Costs no tokens while it waits. */
export function watch(c, { pollMs, heartbeatMs }) {
  mkdirSync(c.dirs.state, { recursive: true });
  const lock = path.join(c.dirs.state, 'watch.pid');
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, 'utf8'));
    if (pid && alive(pid) && Date.now() - statSync(lock).mtimeMs < pollMs * 3 + 120000) return { code: 3, text: 'Another watch already runs in this clone. Do not start a second one.' };
  }
  writeFileSync(lock, String(process.pid));
  const seenFile = path.join(c.dirs.state, 'signals.json');
  let last = {};
  try { last = JSON.parse(readFileSync(seenFile, 'utf8')); } catch { /* first watch: any marker counts as new */ }
  const end = Date.now() + heartbeatMs;
  try {
    for (;;) {
      const { seen, unreachable } = readSignals(c);
      const fresh = Object.keys(seen).filter((k) => seen[k] !== last[k]);
      if (fresh.length) {
        writeFileSync(seenFile, JSON.stringify({ ...last, ...seen }));
        return { code: 0, text: `wake-up: the board changed for team ${c.team}. Do one round of /teamkit:auto now.` };
      }
      if (Date.now() + pollMs > end) return { code: 0, text: `heartbeat: no wake-up came; do one round of /teamkit:auto now.${unreachable.length ? ` Not reachable: ${unreachable.join('; ')}` : ''}` };
      sleep(pollMs);
      utimesSync(lock, new Date(), new Date());
    }
  } finally { rmSync(lock, { force: true }); }
}

/** Puts this clone on the work order's branch, from the newest main branch. Refuses to carry other work along. */
export function startBranch(c, branch, from) {
  if (git(c.root, ['status', '--porcelain', '--untracked-files=no']).out) throw new Error('this checkout has uncommitted changes that are not part of this work order; commit or move them first');
  must(c.root, ['fetch', '--quiet', 'origin']);
  if (git(c.root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).ok) { must(c.root, ['switch', '--quiet', branch]); return `continued ${branch}`; }
  if (git(c.root, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`]).ok) { must(c.root, ['switch', '--quiet', '--track', '-c', branch, `origin/${branch}`]); return `continued ${branch} from origin`; }
  const start = from ?? `origin/${baseBranch(c.root, c.project.teams[c.team])}`;
  must(c.root, ['switch', '--quiet', '--no-track', '-c', branch, start]);
  return `created ${branch} from ${start}`;
}
