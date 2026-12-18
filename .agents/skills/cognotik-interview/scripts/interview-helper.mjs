#!/usr/bin/env node
/**
 * Zero-dependency helper for the cognotik-interview skill (Node.js >= 22).
 *
 * Subcommands:
 *   validate <file.json>                  Validate a v1.0 questionnaire JSON file
 *   url <file.json> [--base <url>]        Validate and mint a compressed #q= link
 *   find-cli                              Locate cognotik-interview.mjs locally or print download command
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

const VALID_MODES = new Set(['intake', 'prep', 'quiz', 'poll', 'decision']);
const VALID_TYPES = new Set(['single', 'multi', 'freeform', 'guided', 'rating']);
const VALID_OPERATORS = new Set([
  'equals',
  'notEquals',
  'includes',
  'excludes',
  'isEmpty',
  'notEmpty',
  'matchesRegex',
]);
const LIMITS = {
  maxQuestions: 500,
  maxOptionsPerQuestion: 50,
  maxRequirementsPerQuestion: 30,
  maxBranchDepth: 8,
  recommendedUrlLength: 8000,
  maxPayloadBytes: 2 * 1024 * 1024,
};

function validateShowIf(pred, loc, questionIds, errors, warnings, depth = 0) {
  if (depth > LIMITS.maxBranchDepth) {
    errors.push(`${loc}: showIf exceeds max nesting depth of ${LIMITS.maxBranchDepth}`);
    return;
  }
  if (!pred || typeof pred !== 'object' || Array.isArray(pred)) {
    errors.push(`${loc}: showIf must be an object`);
    return;
  }
  if ('all' in pred) {
    if (!Array.isArray(pred.all)) {
      errors.push(`${loc}.all: must be an array`);
      return;
    }
    pred.all.forEach((c, i) =>
      validateShowIf(c, `${loc}.all[${i}]`, questionIds, errors, warnings, depth + 1)
    );
    return;
  }
  if ('any' in pred) {
    if (!Array.isArray(pred.any)) {
      errors.push(`${loc}.any: must be an array`);
      return;
    }
    pred.any.forEach((c, i) =>
      validateShowIf(c, `${loc}.any[${i}]`, questionIds, errors, warnings, depth + 1)
    );
    return;
  }
  if ('not' in pred) {
    validateShowIf(pred.not, `${loc}.not`, questionIds, errors, warnings, depth + 1);
    return;
  }
  if (typeof pred.questionId !== 'string' || !pred.questionId.trim()) {
    errors.push(`${loc}.questionId: required non-empty string`);
  } else if (!questionIds.has(pred.questionId)) {
    warnings.push(`${loc}.questionId: references unknown questionId "${pred.questionId}"`);
  }
  if (typeof pred.operator !== 'string' || !VALID_OPERATORS.has(pred.operator)) {
    errors.push(
      `${loc}.operator: invalid operator "${String(pred.operator)}" (expected ${[...VALID_OPERATORS].join(', ')})`
    );
  }
}

function validateQuestionnaire(raw) {
  const errors = [];
  const warnings = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['$: questionnaire must be a JSON object'], warnings };
  }
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    errors.push('$.title: required non-empty string');
  }
  if (raw.mode !== undefined && !VALID_MODES.has(raw.mode)) {
    errors.push(`$.mode: invalid mode "${String(raw.mode)}" (expected ${[...VALID_MODES].join(', ')})`);
  }
  if (!Array.isArray(raw.questions) || raw.questions.length === 0) {
    errors.push('$.questions: required non-empty array');
    return { valid: false, errors, warnings };
  }
  if (raw.questions.length > LIMITS.maxQuestions) {
    errors.push(`$.questions: exceeds max of ${LIMITS.maxQuestions} questions`);
  }

  const questionIds = new Set();
  for (let i = 0; i < raw.questions.length; i++) {
    const q = raw.questions[i];
    const loc = `$.questions[${i}]`;
    if (!q || typeof q !== 'object' || Array.isArray(q)) {
      errors.push(`${loc}: must be an object`);
      continue;
    }
    const id = typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q${i + 1}`;
    if (questionIds.has(id)) {
      errors.push(`${loc}.id: duplicate question id "${id}"`);
    }
    questionIds.add(id);

    if (typeof q.prompt !== 'string' || !q.prompt.trim()) {
      errors.push(`${loc}.prompt: required non-empty string`);
    }
    const type = typeof q.type === 'string' ? q.type : 'single';
    if (!VALID_TYPES.has(type)) {
      errors.push(`${loc}.type: invalid type "${type}"`);
    }

    if (type === 'single' || type === 'multi') {
      if (!Array.isArray(q.options) || q.options.length === 0) {
        errors.push(`${loc}.options: required non-empty array for type "${type}"`);
      } else {
        if (q.options.length > LIMITS.maxOptionsPerQuestion) {
          errors.push(`${loc}.options: exceeds max of ${LIMITS.maxOptionsPerQuestion}`);
        }
        const optIds = new Set();
        q.options.forEach((opt, j) => {
          const oLoc = `${loc}.options[${j}]`;
          if (typeof opt === 'string') {
            if (!opt.trim()) errors.push(`${oLoc}: empty option string`);
            return;
          }
          if (!opt || typeof opt !== 'object' || Array.isArray(opt)) {
            errors.push(`${oLoc}: must be an object or string`);
            return;
          }
          const oId = typeof opt.id === 'string' && opt.id.trim() ? opt.id.trim() : `opt_${j + 1}`;
          if (optIds.has(oId)) errors.push(`${oLoc}.id: duplicate option id "${oId}"`);
          optIds.add(oId);
          if (typeof opt.label !== 'string' || !opt.label.trim()) {
            errors.push(`${oLoc}.label: required non-empty string`);
          }
        });
      }
    }

    if (type === 'guided') {
      if (!Array.isArray(q.requirements) || q.requirements.length === 0) {
        errors.push(`${loc}.requirements: required non-empty array for type "guided"`);
      } else if (q.requirements.length > LIMITS.maxRequirementsPerQuestion) {
        errors.push(`${loc}.requirements: exceeds max of ${LIMITS.maxRequirementsPerQuestion}`);
      }
    }
  }

  raw.questions.forEach((q, i) => {
    if (q && typeof q === 'object' && q.showIf) {
      validateShowIf(q.showIf, `$.questions[${i}].showIf`, questionIds, errors, warnings);
    }
  });

  return { valid: errors.length === 0, errors, warnings };
}

function readJsonFile(filePath) {
  const text = filePath === '-' ? readFileSync(0, 'utf8') : readFileSync(path.resolve(filePath), 'utf8');
  return JSON.parse(text);
}

function makeInterviewUrl(questionnaire, base = 'https://interview.cognotik.com/') {
  const json = JSON.stringify(questionnaire);
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > LIMITS.maxPayloadBytes) {
    throw new Error(`Payload size (${bytes} bytes) exceeds 2 MB limit.`);
  }
  const compressed = deflateRawSync(Buffer.from(json, 'utf8'));
  const b64url = compressed
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}#q=${b64url}`;
}

function findCli() {
  const candidates = [
    path.resolve('Tools/tools/interview/dist/cognotik-interview.mjs'),
    path.resolve('tools/interview/dist/cognotik-interview.mjs'),
    path.resolve('dist/cognotik-interview.mjs'),
    path.resolve('cognotik-interview.mjs'),
    '/tmp/cognotik-interview.mjs',
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      console.log(candidate);
      return 0;
    }
  }
  console.error(
    'cognotik-interview.mjs not found locally. Download it once with:\n' +
      '  curl -fsSL https://interview.cognotik.com/cognotik-interview.mjs -o /tmp/cognotik-interview.mjs'
  );
  return 1;
}

const [, , cmd, ...args] = process.argv;

if (!cmd || cmd === '-h' || cmd === '--help') {
  console.log(
    'Usage:\n' +
      '  node interview-helper.mjs validate <file.json|->\n' +
      '  node interview-helper.mjs url <file.json|-> [--base https://interview.cognotik.com/]\n' +
      '  node interview-helper.mjs find-cli'
  );
  process.exit(0);
}

if (cmd === 'find-cli') {
  process.exit(findCli());
}

if (cmd === 'validate' || cmd === 'url') {
  const filePath = args[0];
  if (!filePath) {
    console.error(`Missing file argument for "${cmd}".`);
    process.exit(1);
  }
  let data;
  try {
    data = readJsonFile(filePath);
  } catch (err) {
    console.error(`Failed to read/parse JSON: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  const result = validateQuestionnaire(data);
  for (const w of result.warnings) console.error(`WARN: ${w}`);
  for (const e of result.errors) console.error(`ERROR: ${e}`);
  if (!result.valid) process.exit(1);

  if (cmd === 'validate') {
    console.log(`OK (${data.questions.length} question(s), mode="${data.mode ?? 'intake'}")`);
    process.exit(0);
  }

  const baseIdx = args.indexOf('--base');
  const base = baseIdx !== -1 && args[baseIdx + 1] ? args[baseIdx + 1] : 'https://interview.cognotik.com/';
  const url = makeInterviewUrl(data, base);
  if (url.length > LIMITS.recommendedUrlLength) {
    console.error(
      `WARN: Generated URL is ${url.length} chars (recommended <= ${LIMITS.recommendedUrlLength}). Consider using the local CLI or splitting the interview.`
    );
  }
  console.log(url);
  process.exit(0);
}

console.error(`Unknown subcommand "${cmd}". Use --help for usage.`);
process.exit(1);
