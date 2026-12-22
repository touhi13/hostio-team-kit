// Writes board statuses back into the task list: flips the leading status emoji of the named rows.
// Only the emoji changes, so the row text (and the spec hash the handover uses) stays the same.
export const EMOJI_BY_STATUS = { open: '🔲', in_progress: '🟡', review: '🔍', done: '✅', blocked: '⛔' };
const STATUS_PREFIX = /^(\s*)(?:🔲|🟡|🔍|✅|⛔)️?\s*/u;

export function parseArgs(argv) {
  const o = { dryRun: false, set: new Map() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--set') {
      const [id, status] = String(argv[++i] ?? '').split('=');
      if (!/^[A-Z][A-Z0-9]*-\d+$/i.test(id || '') || !EMOJI_BY_STATUS[status]) throw new Error(`Bad --set value "${argv[i]}" (want ID=open|in_progress|review|done|blocked)`);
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
    const m = line.match(/^(\| ([A-Z][A-Z0-9]*-\d+) \| *)([^|]*)(\|.*)$/u);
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
