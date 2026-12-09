#!/usr/bin/env node
// Writes board statuses back into docs/project-task-list.md: flips the leading
// status emoji of FE-xxx / MOB-xxxx rows. Only the emoji changes, so the row text
// (and the spec hash the handover uses) stays the same.
//
// Usage: node apply-status.mjs [--repo <path>] [--dry-run] --set FE-420=review [--set MOB-2901=done ...]
// Prints one line per row: "ID old->new", "ID unchanged" or "ID not-found".
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const EMOJI_BY_STATUS = { open: '🔲', in_progress: '🟡', review: '🔍', done: '✅', blocked: '⛔' };
const STATUS_PREFIX = /^(\s*)(?:🔲|🟡|🔍|✅|⛔)️?\s*/u;

export function parseArgs(argv) {
  const o = { repo: process.cwd(), dryRun: false, set: new Map() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo') o.repo = argv[++i];
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--set') {
      const [id, status] = String(argv[++i] ?? '').split('=');
      if (!/^(FE|MOB)-\d+$/i.test(id || '') || !EMOJI_BY_STATUS[status]) throw new Error(`Bad --set value "${argv[i]}" (want ID=open|in_progress|review|done|blocked)`);
      o.set.set(id.toUpperCase(), status);
    } else throw new Error(`Unknown argument ${a}`);
  }
  if (!o.set.size) throw new Error('Nothing to set: pass at least one --set ID=status');
  return o;
}

/** Returns {text, report} with the status emoji of each named row replaced. */
export function applyStatuses(md, wanted) {
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  const seen = new Set();
  const report = [];
  const lines = md.split(/\r?\n/).map(line => {
    // prefix = "| FE-420 | ", cell = task text up to the next pipe, rest = "|ref |" (kept byte for byte).
    const m = line.match(/^(\| ((?:FE|MOB)-\d+) \| *)([^|]*)(\|.*)$/u);
    if (!m || !wanted.has(m[2])) return line;
    const [, prefix, id, cell, rest] = m;
    seen.add(id);
    const old = (cell.match(STATUS_PREFIX) || [])[0]?.trim() || '';
    const emoji = EMOJI_BY_STATUS[wanted.get(id)];
    if (old === emoji) {
      report.push(`${id} unchanged`);
      return line;
    }
    report.push(`${id} ${old || '(none)'}->${emoji}`);
    return `${prefix}${emoji} ${cell.replace(STATUS_PREFIX, '')}${rest}`;
  });
  for (const id of wanted.keys()) if (!seen.has(id)) report.push(`${id} not-found`);
  return { text: lines.join(eol), report };
}

if (process.argv[1] && /apply-status\.mjs$/.test(process.argv[1])) {
  try {
    const o = parseArgs(process.argv.slice(2));
    const file = join(o.repo, 'docs', 'project-task-list.md');
    const { text, report } = applyStatuses(readFileSync(file, 'utf8'), o.set);
    if (!o.dryRun) writeFileSync(file, text);
    process.stdout.write(report.join('\n') + '\n');
  } catch (err) {
    process.stderr.write(`apply-status: ${err.message}\n`);
    process.exit(1);
  }
}
