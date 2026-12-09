#!/usr/bin/env node
// Reads the backend repo's handover docs and prints work orders.
//
// The source of truth stays in git: docs/project-task-list.md (section B holds the
// frontend FE-xxx rows, section M the mobile MOB-xxxx rows) and the versioned guides.
// This script never talks to the board. The /hostio:handover skill upserts its
// output through the artifact MCP tools.
//
// Usage: node extract-handover.mjs [--repo <path>] [--ids FE-420,MOB-2901]
//        [--epic B81] [--team fe|mob] [--all-status] [--max-spec 20000]
//        [--format full|board|lines]
//   full  = orders with the guide excerpt (default)
//   board = orders without the excerpt, small enough to write to the board
//   lines = one "ID SPECSHA STATUS" line per order (used by the hooks)
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export const STATUS_BY_EMOJI = { '🔲': 'open', '🟡': 'in_progress', '🔍': 'review', '✅': 'done', '⛔': 'blocked' };
const TEAM_BY_PREFIX = { FE: 'fe', MOB: 'mob' };
const GUIDE_BASE = { fe: 'frontend-guide', mob: 'mobile-pos-guide' };
const STATUS_PREFIX = /^\s*(?:🔲|🟡|🔍|✅|⛔)️?\s*/u;

export function parseArgs(argv) {
  const o = { repo: process.cwd(), ids: null, epic: null, team: null, allStatus: false, maxSpec: 20000, format: 'full' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${a} needs a value`);
      return x;
    };
    if (a === '--repo') o.repo = v();
    else if (a === '--ids') o.ids = new Set(v().split(',').map(s => s.trim().toUpperCase()).filter(Boolean));
    else if (a === '--epic') o.epic = v().toUpperCase();
    else if (a === '--team') o.team = v();
    else if (a === '--all-status') o.allStatus = true;
    else if (a === '--max-spec') o.maxSpec = Number(v());
    else if (a === '--format') o.format = v();
    else throw new Error(`Unknown argument ${a}`);
  }
  if (!['full', 'board', 'lines'].includes(o.format)) throw new Error(`Unknown format ${o.format}`);
  return o;
}

/** Leading status emoji of a task cell, or null for legacy rows without one. */
export function leadingStatus(cell) {
  const first = [...cell.trim()][0];
  return STATUS_BY_EMOJI[first] ?? null;
}

/** Task text without its leading status emoji, so a status flip never changes the spec hash. */
export function stripStatus(task) {
  return task.replace(STATUS_PREFIX, '');
}

/** Splits a markdown table row into trimmed cells, keeping escaped pipes. */
export function cells(line) {
  const parts = line.replace(/\\\|/g, '\u0000').split('|').slice(1, -1);
  return parts.map(p => p.replace(/\u0000/g, '|').trim());
}

/** Parses B/M epics and their FE/MOB rows from project-task-list.md. */
export function parseTaskList(md) {
  const epics = [];
  let cur = null;
  for (const line of md.split(/\r?\n/)) {
    const h = line.match(/^## ([BM]\d+)\. (.*)$/);
    if (h) {
      const guide = (h[2].match(/`((?:frontend|mobile-pos)-guide(?:-v\d+)?\.md)`/) || [])[1] ?? null;
      cur = { epic: h[1], heading: h[2].trim(), guide, rows: [] };
      epics.push(cur);
      continue;
    }
    if (/^## /.test(line)) {
      cur = null;
      continue;
    }
    if (!cur) continue;
    const r = line.match(/^\| ((FE|MOB)-\d+) \|/);
    if (!r) continue;
    const c = cells(line);
    const task = c[1] ?? '';
    cur.rows.push({ id: r[1], team: TEAM_BY_PREFIX[r[2]], task, ref: c[2] ?? '', status: leadingStatus(task) });
  }
  return epics;
}

export function guideVersion(file) {
  if (!file) return null;
  const m = file.match(/-v(\d+)\.md$/);
  return m ? Number(m[1]) : 1;
}

export function guideFile(team, version) {
  return version === 1 ? `${GUIDE_BASE[team]}.md` : `${GUIDE_BASE[team]}-v${version}.md`;
}

/** "v70 §106", "v27 §66.5", "§67.2–§67.3", "§30, §31" → [{version, section}] */
export function parseRefs(ref, defaultVersion) {
  const out = [];
  let version = defaultVersion;
  const re = /v(\d+)|§\s*(\d+(?:\.\d+)*)/g;
  let m;
  while ((m = re.exec(ref))) {
    if (m[1]) version = Number(m[1]);
    else out.push({ version, section: m[2] });
  }
  return out;
}

/** Text of one numbered section ("106" or "66.5") up to the next heading of the same or a higher level. */
export function sectionText(md, section) {
  const lines = md.split(/\r?\n/);
  const esc = section.replace(/\./g, '\\.');
  const start = lines.findIndex(l => new RegExp(`^(#{2,4}) ${esc}\\.?(\\s|$)`).test(l));
  if (start < 0) return null;
  const level = lines[start].match(/^#+/)[0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const h = lines[i].match(/^(#+) /);
    if (h && h[1].length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n').trim();
}

export function title(task) {
  const plain = stripStatus(task).replace(/^\([^)]*\)\s*/, '');
  return plain.length > 120 ? plain.slice(0, 117).trimEnd() + '…' : plain;
}

function git(repo, args) {
  try {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

export function buildOrders(repo, opts) {
  const docs = join(repo, 'docs');
  const md = readFileSync(join(docs, 'project-task-list.md'), 'utf8');
  const openapiPath = join(docs, 'openapi.json');
  const openapiSha = existsSync(openapiPath) ? createHash('sha256').update(readFileSync(openapiPath)).digest('hex').slice(0, 12) : null;
  const apiCommit = git(repo, ['rev-parse', '--short', 'HEAD']) || null;
  const guideCache = new Map();
  const readGuide = f => {
    if (!guideCache.has(f)) guideCache.set(f, existsSync(join(docs, f)) ? readFileSync(join(docs, f), 'utf8') : null);
    return guideCache.get(f);
  };

  const orders = [];
  for (const e of parseTaskList(md)) {
    if (opts.epic && e.epic !== opts.epic) continue;
    for (const row of e.rows) {
      if (opts.ids && !opts.ids.has(row.id)) continue;
      if (opts.team && row.team !== opts.team) continue;
      // Legacy rows carry no status emoji: they are history and are only published when named.
      if (!opts.ids && !opts.allStatus && (row.status === null || row.status === 'done')) continue;
      const refs = parseRefs(row.ref, guideVersion(e.guide) ?? 1);
      const parts = [];
      const missing = [];
      for (const r of refs) {
        const f = guideFile(row.team, r.version);
        const g = readGuide(f);
        const t = g ? sectionText(g, r.section) : null;
        if (t) parts.push(`<!-- ${f} §${r.section} -->\n${t}`);
        else missing.push(`${f} §${r.section}`);
      }
      let spec = [...new Set(parts)].join('\n\n');
      const specTruncated = spec.length > opts.maxSpec;
      if (specTruncated) spec = spec.slice(0, opts.maxSpec) + '\n\n[…truncated; read the full section in the guide file]';
      const task = stripStatus(row.task);
      orders.push({
        id: row.id,
        team: row.team,
        title: title(row.task),
        task,
        epic: e.epic,
        epicHeading: e.heading,
        statusInDocs: row.status ?? 'open',
        guide: { file: e.guide, version: guideVersion(e.guide), refs: refs.map(r => `${guideFile(row.team, r.version)} §${r.section}`) },
        spec,
        specTruncated,
        specMissing: missing,
        specSha: createHash('sha256').update(task + '\n' + row.ref + '\n' + spec).digest('hex').slice(0, 12),
      });
    }
  }
  return { apiCommit, openapiSha, generatedAt: new Date().toISOString(), count: orders.length, orders };
}

export function render(result, format) {
  if (format === 'lines') return result.orders.map(o => `${o.id} ${o.specSha} ${o.statusInDocs}`).join('\n') + (result.orders.length ? '\n' : '');
  if (format === 'board') {
    const slim = { ...result, orders: result.orders.map(({ spec, specTruncated, ...o }) => o) };
    return JSON.stringify(slim, null, 1) + '\n';
  }
  return JSON.stringify(result, null, 2) + '\n';
}

if (process.argv[1] && /extract-handover\.mjs$/.test(process.argv[1])) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    process.stdout.write(render(buildOrders(opts.repo, opts), opts.format));
  } catch (err) {
    process.stderr.write(`extract-handover: ${err.message}\n`);
    process.exit(1);
  }
}
