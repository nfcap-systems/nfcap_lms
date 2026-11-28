#!/usr/bin/env node
/**
 * Flags `throw new Error(...)` written directly in a Server Action, outside a recognized
 * access-control guard — the exact shape of bug behind CLAUDE.local.md #11 and the
 * `Minified React error #441` incidents on /coordinator/[caseId] and /learner/funding: a thrown
 * error from an action on a page whose render shape varies with data can get swallowed by
 * cacheComponents' resumable-tree reconciliation instead of reaching the user. See CLAUDE.md's
 * "Error handling convention" for the full story and the fix (return `{ ok, error }` instead).
 *
 * A throw is allowed when any of:
 *   1. It's lexically inside a function whose name starts with `require` (the codebase's existing
 *      naming convention for access-control guards — requireUser, requireAdmin,
 *      requireMasterCaseAccess, etc., in guard.ts and per-file private helpers of the same shape).
 *      These run before any conditional rendering is reached and are supposed to hit the error
 *      boundary, per the convention.
 *   2. It's lexically inside a `try { ... }` block whose own `catch` does not itself rethrow —
 *      the established pattern in this file (advanceWioaEligibilityStatus, advanceWioaFundingStatus,
 *      updateWioaFunding): validate inside the try, let the catch convert it to
 *      `{ ok: false, error }`. The throw never crosses the action's own return boundary.
 *   3. The throw (or a comment on one of the few lines directly above it) is marked
 *      `// SAFE-THROW: <reason>` — a deliberate, reviewed exception (typically a helper function
 *      whose only caller wraps it in such a try, or a genuine inline access-control check not
 *      using the requireX naming convention), not a default escape hatch.
 *
 * This is a line-based heuristic, not a real parser — brace-counting can be fooled by braces
 * inside strings/template literals/comments. It is meant to catch the common case and prompt a
 * human look, not to be a sound type system. False positives get a `SAFE-THROW` comment; false
 * negatives are why this is paired with the written convention, not a replacement for it.
 *
 * Usage: node scripts/check-action-throws.mjs [--enforce=file1.ts,file2.ts] [--report-only]
 *   --enforce: comma-separated filenames (relative to src/lib/actions/) that fail the build on any
 *              unmarked violation. Every other file in src/lib/actions/ is still scanned and
 *              reported, but only as information — not yet audited, not yet a hard gate.
 *   --report-only: never exit non-zero, even for --enforce files (for local/manual runs).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ACTIONS_DIR = join(process.cwd(), 'src', 'lib', 'actions');
const SAFE_MARKER = 'SAFE-THROW';
const THROW_RE = /\bthrow\s+new\s+Error\s*\(/;
const ANY_THROW_RE = /\bthrow\b/;
const FN_START_RE = /^\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/;
const TRY_START_RE = /^\s*try\s*\{?\s*$/;
const CATCH_START_RE = /\bcatch\s*\(/;

const args = process.argv.slice(2);
const enforceArg = args.find((a) => a.startsWith('--enforce='));
const enforceFiles = new Set(enforceArg ? enforceArg.slice('--enforce='.length).split(',') : []);
const reportOnly = args.includes('--report-only');

/** Single pass over the file tracking brace depth once, with three independent stacks (named
 * functions, try-blocks, catch-blocks) all keyed off that same depth — so a `{`/`}` is never
 * double-counted across span types. Each stack closes its top entry the same way: once depth has
 * gone above the entry's start depth, closing back down to it ends the span. */
function findSpans(lines) {
  const fnSpans = [];
  const trySpans = [];
  const catchSpans = [];
  const fnStack = [];
  const tryStack = [];
  const catchStack = [];
  let depth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fnMatch = line.match(FN_START_RE);
    if (fnMatch) fnStack.push({ name: fnMatch[1], startDepth: depth, start: i, seenOpen: false });
    if (TRY_START_RE.test(line)) tryStack.push({ startDepth: depth, start: i, seenOpen: false });
    if (CATCH_START_RE.test(line)) catchStack.push({ startDepth: depth, start: i, seenOpen: false });

    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }

    for (const [stack, out] of [
      [fnStack, fnSpans],
      [tryStack, trySpans],
      [catchStack, catchSpans],
    ]) {
      if (stack.length === 0) continue;
      const top = stack[stack.length - 1];
      if (!top.seenOpen && depth > top.startDepth) top.seenOpen = true;
      if (top.seenOpen && depth <= top.startDepth) {
        out.push({ ...top, end: i });
        stack.pop();
      }
    }
  }
  return { fnSpans, trySpans, catchSpans };
}

function innermost(spans, lineIdx) {
  let best = null;
  for (const s of spans) {
    if (lineIdx >= s.start && lineIdx <= s.end) {
      if (!best || s.end - s.start < best.end - best.start) best = s;
    }
  }
  return best;
}

/** A try-block protects a throw inside it only if its paired catch (the next catch-span starting
 * at or after the try's own end line) doesn't itself contain a bare `throw` (a rethrow) — a catch
 * that rethrows just moves the same danger one frame out, it doesn't convert anything. */
function isInsideCatchingTry(lines, trySpans, catchSpans, lineIdx) {
  const tryS = innermost(trySpans, lineIdx);
  if (!tryS) return false;
  const pairedCatch = catchSpans
    .filter((c) => c.start >= tryS.end)
    .sort((a, b) => a.start - b.start)[0];
  if (!pairedCatch) return false;
  for (let i = pairedCatch.start; i <= pairedCatch.end; i++) {
    if (ANY_THROW_RE.test(lines[i])) return false;
  }
  return true;
}

function hasNearbyMarker(lines, lineIdx) {
  // 6 lines, not 3 — a marker's own comment is often multi-line, so the literal "SAFE-THROW"
  // keyword (always on the comment's first line) can sit several lines above the throw/if it's
  // explaining, not just immediately above it.
  for (let i = lineIdx; i >= Math.max(0, lineIdx - 6); i--) {
    if (lines[i].includes(SAFE_MARKER)) return true;
  }
  return false;
}

const files = readdirSync(ACTIONS_DIR).filter((f) => f.endsWith('.ts'));
let violations = [];
let totalFlagged = 0;

for (const file of files) {
  const text = readFileSync(join(ACTIONS_DIR, file), 'utf8');
  const lines = text.split('\n');
  const { fnSpans, trySpans, catchSpans } = findSpans(lines);

  lines.forEach((line, idx) => {
    if (!THROW_RE.test(line)) return;
    const fn = innermost(fnSpans, idx);
    if (fn && fn.name.startsWith('require')) return;
    if (isInsideCatchingTry(lines, trySpans, catchSpans, idx)) return;
    if (hasNearbyMarker(lines, idx)) return;

    totalFlagged++;
    violations.push({
      file,
      line: idx + 1,
      fn: fn?.name ?? '(module scope)',
      snippet: line.trim(),
    });
  });
}

const byFile = new Map();
for (const v of violations) {
  if (!byFile.has(v.file)) byFile.set(v.file, []);
  byFile.get(v.file).push(v);
}

console.log(`\nchecked ${files.length} files in src/lib/actions/, ${totalFlagged} unmarked throw(s) outside a requireX guard:\n`);
for (const [file, vs] of byFile) {
  const enforced = enforceFiles.has(file);
  console.log(`  ${file}${enforced ? ' [ENFORCED]' : ' [report-only, not yet audited]'} — ${vs.length}`);
  for (const v of vs) {
    console.log(`    ${file}:${v.line} in ${v.fn}() — ${v.snippet}`);
  }
}
if (violations.length === 0) {
  console.log('  (none)');
}

const hardFailures = violations.filter((v) => enforceFiles.has(v.file));
if (hardFailures.length > 0 && !reportOnly) {
  console.error(
    `\n${hardFailures.length} unmarked throw(s) in enforced file(s): ${[...enforceFiles].join(', ')}.\n` +
      `Either return { ok: false, error } instead (see CLAUDE.md's "Error handling convention"), ` +
      `or mark it with a "// ${SAFE_MARKER}: <reason>" comment if it's genuine access control.\n`,
  );
  process.exit(1);
}

console.log('\nOK\n');
