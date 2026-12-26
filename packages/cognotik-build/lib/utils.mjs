/**
 * Shared utility helpers: ANSI colors, ANSI stripping, secret redaction,
 * formatting, safe filenames, and synchronous git inspection.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const USE_COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

export const c = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[2m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  blue: USE_COLOR ? '\x1b[34m' : '',
  magenta: USE_COLOR ? '\x1b[35m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
  gray: USE_COLOR ? '\x1b[90m' : '',
};

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

export function stripAnsi(str) {
  return String(str || '').replace(ANSI_RE, '');
}

const SECRET_PATTERNS = [
  /(AWS_SECRET_ACCESS_KEY\s*=\s*)([^\s'"]+)/gi,
  /(AWS_SESSION_TOKEN\s*=\s*)([^\s'"]+)/gi,
  /(GEMINI_API_KEY\s*=\s*)([^\s'"]+)/gi,
  /(OPENAI_API_KEY\s*=\s*)([^\s'"]+)/gi,
  /(ANTHROPIC_API_KEY\s*=\s*)([^\s'"]+)/gi,
  /(GITHUB_TOKEN\s*=\s*)([^\s'"]+)/gi,
  /(GH_TOKEN\s*=\s*)([^\s'"]+)/gi,
  /(Authorization:\s*Bearer\s+)([^\s'"]+)/gi,
  /(AKIA[0-9A-Z]{16})/g,
];

export function redactSecrets(text) {
  let out = String(text || '');
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (match, prefix) => {
      if (prefix && match.length > prefix.length) {
        return `${prefix}[REDACTED]`;
      }
      return '[REDACTED]';
    });
  }
  // Also redact exact values of known secret env vars if present and non-trivial
  for (const key of [
    'AWS_SECRET_ACCESS_KEY',
    'AWS_SESSION_TOKEN',
    'GEMINI_API_KEY',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'GITHUB_TOKEN',
    'GH_TOKEN',
  ]) {
    const val = process.env[key];
    if (val && val.length >= 8 && out.includes(val)) {
      out = out.split(val).join('[REDACTED]');
    }
  }
  return out;
}

export function fmtMs(ms) {
  if (ms == null || Number.isNaN(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = ((ms % 60_000) / 1000).toFixed(0).padStart(2, '0');
  return `${m}m${s}s`;
}

export function safeFileName(id) {
  return String(id).replace(/[^A-Za-z0-9._-]/g, '__');
}

export function makeRunId(tasks = []) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const ts =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const label = tasks.length > 0 ? tasks.slice(0, 2).join('-') : 'run';
  const rand = crypto.randomBytes(2).toString('hex');
  return `${ts}-${safeFileName(label)}-${rand}`;
}

export function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function fileExists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

export function isExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function sha256File(filePath) {
  if (!fileExists(filePath)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function sha256String(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

export function gitSync(cwd, args, { timeout = 10_000 } = {}) {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return {
    ok: res.status === 0,
    status: res.status ?? 1,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
  };
}

export function getGitInfo(repoPath) {
  const branchRes = gitSync(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const shaRes = gitSync(repoPath, ['rev-parse', '--short', 'HEAD']);
  const statusRes = gitSync(repoPath, ['status', '--porcelain']);
  const aheadRes = gitSync(repoPath, ['rev-list', '--count', '@{u}..HEAD']);

  const dirtyLines = statusRes.ok && statusRes.stdout ? statusRes.stdout.split('\n').filter(Boolean) : [];
  return {
    branch: branchRes.ok ? branchRes.stdout : 'unknown',
    sha: shaRes.ok ? shaRes.stdout : '',
    dirtyCount: dirtyLines.length,
    dirty: dirtyLines.length > 0,
    ahead: aheadRes.ok ? Number.parseInt(aheadRes.stdout, 10) || 0 : 0,
  };
}

export function toPosixRel(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath).split(path.sep).join('/');
  return rel || '.';
}

export function matchesFilter(target, filters) {
  if (!filters || filters.length === 0) return true;
  const hay = String(target).toLowerCase();
  return filters.some((f) => {
    const token = String(f).trim().toLowerCase();
    if (!token) return false;
    if (token.startsWith('=')) {
      return hay === token.slice(1);
    }
    if (token.includes('*')) {
      const re = new RegExp('^' + token.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
      return re.test(hay);
    }
    return hay.includes(token);
  });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
