/**
 * Compact, agent-ready Failure Handoff Report generator.
 * Extracts repro commands, logfile locations, high-signal error lines,
 * and trimmed log tails for every failed task in a run.
 */

import { fmtMs } from './utils.mjs';

const ERROR_LINE_RE =
  /(?:\berror\b|\bERR!\b|\bFAIL(?:ED)?\b|\bpanic(?:ked)?\b|\bException\b|\b(?:Type|Syntax|Reference|Assertion)Error\b|\bENOENT\b|\bCannot find module\b|\berror\[E\d+\]|\bTS\d{4}:|\b✖|\b×\s)/i;

export function extractErrorLines(plainLog, maxLines = 15) {
  if (!plainLog) return [];
  const lines = plainLog.split(/\r?\n/);
  const hits = [];
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trimEnd();
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (ERROR_LINE_RE.test(trimmed)) {
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        hits.push(raw);
        if (hits.length >= maxLines) break;
      }
    }
  }
  return hits;
}

export function buildFailureHandoff(snap, logStore, { tailLines = 25 } = {}) {
  const failed = (snap.tasks || []).filter((t) => t.status === 'failed');
  const blocked = (snap.tasks || []).filter((t) => t.status === 'blocked');

  if (failed.length === 0) {
    return `# cbuild Run ${snap.runId}: No Failures\n\nAll tasks completed without failure.\n`;
  }

  const out = [];
  out.push(`# cbuild Failure Handoff — \`${snap.runId}\``);
  out.push('');
  out.push(
    `- **Tasks:** \`${(snap.requestedTasks || []).join(' ') || 'unknown'}\` | ` +
      `**Failed:** ${failed.length} | **Blocked:** ${blocked.length} | ` +
      `**Passed:** ${snap.counts?.passed ?? 0} | **Duration:** ${fmtMs(snap.durationMs)}`
  );
  if (snap.rootDir) out.push(`- **Root:** \`${snap.rootDir}\`${snap.gitSha ? ` (git \`${snap.gitSha}\`)` : ''}`);
  if (snap.failedLogPath) out.push(`- **Combined Failed Log:** \`${snap.failedLogPath}\``);
  if (snap.reportHtmlPath) out.push(`- **HTML Report:** \`${snap.reportHtmlPath}\``);
  out.push('');

  for (const t of failed) {
    const logPath = logStore.taskLogPaths(t.id).plain;
    const plainLog = logStore.readTaskLog(t.id, { plain: true });
    const reproSteps = (t.steps || []).map((s) => s.cmd || s.label).filter(Boolean);
    const reproCmd = `cd ${JSON.stringify(t.cwd)} && ${reproSteps.join(' && ')}`;

    out.push(`## FAILED: \`${t.id}\` (exit ${t.exitCode ?? '?'}, ${fmtMs(t.durationMs)})`);
    if (t.failedStep) out.push(`- **Failed Step:** \`${t.failedStep}\``);
    out.push(`- **Command:** \`${reproCmd}\``);
    out.push(`- **Log File:** \`${logPath}\``);

    const extracted = extractErrorLines(plainLog, 12);
    if (extracted.length > 0) {
      out.push('- **Extracted Errors:**');
      out.push('```text');
      out.push(extracted.join('\n'));
      out.push('```');
    }

    const tail = logStore.readTaskLogTail(t.id, tailLines);
    if (tail) {
      out.push(`- **Log Tail (last ${tailLines} lines):**`);
      out.push('```text');
      out.push(tail);
      out.push('```');
    }
    out.push('');
  }

  if (blocked.length > 0) {
    out.push('## Blocked Downstream Tasks');
    for (const b of blocked) {
      out.push(`- \`${b.id}\` (blocked by \`${b.blockedBy || 'upstream failure'}\`)`);
    }
    out.push('');
  }

  return out.join('\n');
}
