#!/usr/bin/env node
/**
 * scripts/distill-build-scripts-audit.mjs
 *
 * Reads reports/build-scripts-audit.json and distills it into a concise,
 * prioritized, deduplicated Markdown action plan for achieving compliance
 * with docs/build-scripts.md.
 *
 * Usage:
 *   node scripts/distill-build-scripts-audit.mjs [options]
 *
 * Options:
 *   -i, --input <path>    Input JSON path (default: reports/build-scripts-audit.json)
 *   -o, --output <path>   Output Markdown path (default: reports/build-scripts-action-plan.md)
 *   --filter <text>       Only include repos whose path contains <text> (case-insensitive)
 *   --group <name>        Only include repos in group <name> (case-insensitive)
 *   --stdout              Print Markdown to stdout instead of writing a file
 *   -h, --help            Show this help text
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UBERREPO_ROOT = path.resolve(__dirname, '..');

function printHelp() {
  console.log(`
Build Scripts Audit Distiller

Turns reports/build-scripts-audit.json into a concise, prioritized Markdown
action plan grouped by leverage and repository archetype.

Usage:
  node scripts/distill-build-scripts-audit.mjs [options]

Options:
  -i, --input <path>    Input audit JSON (default: reports/build-scripts-audit.json)
  -o, --output <path>   Output Markdown file (default: reports/build-scripts-action-plan.md)
  --filter <text>       Filter repos by path substring (case-insensitive)
  --group <name>        Filter repos by top-level group (case-insensitive)
  --stdout              Write report to stdout instead of a file
  -h, --help            Show this help
`.trim());
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = {
    input: path.join(UBERREPO_ROOT, 'reports', 'build-scripts-audit.json'),
    output: path.join(UBERREPO_ROOT, 'reports', 'build-scripts-action-plan.md'),
    filter: null,
    group: null,
    stdout: false,
    help: false,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') {
      opts.help = true;
    } else if ((a === '-i' || a === '--input') && args[i + 1]) {
      opts.input = path.resolve(args[++i]);
    } else if (a.startsWith('--input=')) {
      opts.input = path.resolve(a.slice('--input='.length));
    } else if ((a === '-o' || a === '--output') && args[i + 1]) {
      opts.output = path.resolve(args[++i]);
    } else if (a.startsWith('--output=')) {
      opts.output = path.resolve(a.slice('--output='.length));
    } else if (a === '--filter' && args[i + 1]) {
      opts.filter = args[++i];
    } else if (a.startsWith('--filter=')) {
      opts.filter = a.slice('--filter='.length);
    } else if (a === '--group' && args[i + 1]) {
      opts.group = args[++i];
    } else if (a.startsWith('--group=')) {
      opts.group = a.slice('--group='.length);
    } else if (a === '--stdout') {
      opts.stdout = true;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

/**
 * Classify a repo into a rollout template archetype based on its native build files.
 */
function classifyArchetype(repo) {
  const ecos = new Set(repo.buildSystem?.ecosystems || []);
  const scripts = new Set(repo.buildSystem?.npmScripts || []);

  if (ecos.has('rust')) {
    return ecos.has('node') ? 'Rust + Node (WASM / hybrid)' : 'Rust (Cargo)';
  }
  if (ecos.has('python')) {
    return 'Python (pyproject.toml)';
  }
  if (ecos.has('hugo')) {
    return 'Hugo static site';
  }
  if (ecos.has('node')) {
    const hasQualityScripts = ['lint', 'test', 'validate', 'build', 'format', 'fixup'].some((k) =>
      scripts.has(k)
    );
    return hasQualityScripts
      ? 'Node.js (existing npm build/lint/test scripts)'
      : 'Node.js (minimal package.json)';
  }
  if (ecos.has('static-web')) {
    return 'Pure static web (index.html only)';
  }
  return 'Meta / non-buildable (profile, docs, or no-op)';
}

/**
 * Extract useful npm script hints already available in package.json.
 */
function relevantNpmScripts(repo) {
  const interesting = [
    'fixup',
    'format',
    'lint',
    'lint:fix',
    'build',
    'validate',
    'test',
    'test:coverage',
    'coverage',
    'deploy',
    'check',
  ];
  const present = (repo.buildSystem?.npmScripts || []).filter((s) =>
    interesting.some((k) => s === k || s.startsWith(`${k}:`))
  );
  return present.slice(0, 6);
}

/**
 * Extract non-trivial defects (everything other than "Missing root <script>")
 * so existing script bugs stand out clearly.
 */
function specificDefects(repo) {
  const isMissingRoot = (msg) => /^Missing root (fixup|validate|deploy)\.sh$/.test(msg);
  return {
    errors: (repo.errors || []).filter((e) => !isMissingRoot(e)),
    warnings: repo.warnings || [],
  };
}

function missingScripts(repo) {
  return ['fixup.sh', 'validate.sh', 'deploy.sh'].filter((s) => !repo.scripts?.[s]?.exists);
}

function formatCodeList(items) {
  return items.map((x) => `\`${x}\``).join(', ');
}

function distill(payload, opts) {
  let repos = payload.results || [];
  if (opts.group) {
    const g = opts.group.toLowerCase();
    repos = repos.filter((r) => (r.group || '').toLowerCase() === g);
  }
  if (opts.filter) {
    const f = opts.filter.toLowerCase();
    repos = repos.filter((r) => r.path.toLowerCase().includes(f));
  }

  const actionable = repos.filter((r) => r.status !== 'compliant');
  const compliant = repos.filter((r) => r.status === 'compliant');
  const uninitialized = repos.filter((r) => r.status === 'uninitialized');

  const parents = actionable.filter((r) => r.isParent);
  const partialLeaves = actionable.filter((r) => !r.isParent && r.status === 'partial');
  const legacyLeaves = actionable.filter(
    (r) => !r.isParent && r.status === 'non-compliant' && (r.legacyScripts?.length || 0) > 0
  );
  const greenfieldLeaves = actionable.filter(
    (r) => !r.isParent && r.status === 'non-compliant' && (r.legacyScripts?.length || 0) === 0
  );

  const lines = [];
  const scopeLabel = opts.group
    ? `group \`${opts.group}\``
    : opts.filter
      ? `filter \`${opts.filter}\``
      : 'all repositories';

  lines.push('# Build & Deploy Scripts — Actionable Remediation Plan');
  lines.push('');
  lines.push(
    `> Distilled from \`${path.relative(UBERREPO_ROOT, opts.input)}\` (${payload.summary?.generatedAt || 'unknown'}) · Scope: ${scopeLabel} · Spec: [docs/build-scripts.md](../docs/build-scripts.md)`
  );
  lines.push('');

  // 1. At-a-glance summary
  lines.push('## At a Glance');
  lines.push('');
  lines.push(
    `- **${compliant.length}/${repos.length}** repositories compliant (**${actionable.length}** need action${uninitialized.length ? `, ${uninitialized.length} uninitialized` : ''}).`
  );
  lines.push(`- **P1 — ${parents.length} parent repo(s)** need recursive \`fixup.sh\`, \`validate.sh\`, \`deploy.sh\` with \`--no-recurse\`.`);
  lines.push(`- **P2 — ${partialLeaves.length} leaf repo(s)** already have a root \`deploy.sh\` that needs spec fixes + \`fixup.sh\`/\`validate.sh\`.`);
  lines.push(`- **P3 — ${legacyLeaves.length} leaf repo(s)** have legacy scripts (\`scripts/deploy.sh\`, \`build.sh\`) ready to migrate to root.`);
  lines.push(`- **P4 — ${greenfieldLeaves.length} leaf repo(s)** have no build scripts yet (batch-fixable by ecosystem template).`);
  lines.push('');

  if (actionable.length === 0) {
    lines.push('All repositories in scope are fully compliant.');
    return `${lines.join('\n')}\n`;
  }

  // 2. Priority 1: Parent repositories
  if (parents.length > 0) {
    lines.push('## P1: Parent Repositories (Highest Leverage)');
    lines.push('');
    lines.push('Implement bottom-up recursion + `--no-recurse` here first so the uberproject tree can be driven uniformly.');
    lines.push('');
    lines.push('| Repo | Children | Missing | Legacy / Existing Hooks | Specific Issues to Fix |');
    lines.push('| :--- | ---: | :--- | :--- | :--- |');
    for (const r of parents) {
      const miss = missingScripts(r);
      const hooks = [
        ...(r.legacyScripts || []),
        ...relevantNpmScripts(r).map((s) => `npm:${s}`),
      ];
      const def = specificDefects(r);
      const issues = [...def.errors, ...def.warnings];
      lines.push(
        `| \`${r.path}\` | ${r.childCount} | ${miss.length ? formatCodeList(miss) : 'none'} | ${hooks.length ? formatCodeList(hooks) : '—'} | ${issues.length ? issues.join('; ') : 'Create standard recursive scripts'} |`
      );
    }
    lines.push('');
  }

  // 3. Priority 2: Partial leaf repos (existing deploy.sh with defects)
  if (partialLeaves.length > 0) {
    lines.push('## P2: Existing `deploy.sh` Scripts to Bring Into Compliance');
    lines.push('');
    lines.push('These leaf repos already have a root `deploy.sh` but are missing `fixup.sh` & `validate.sh` and have specific `deploy.sh` gaps:');
    lines.push('');

    // Group by specific defect so patterns are crystal clear
    const defectMap = new Map();
    for (const r of partialLeaves) {
      const def = specificDefects(r);
      for (const err of def.errors) {
        if (!defectMap.has(err)) defectMap.set(err, { severity: 'error', repos: [] });
        defectMap.get(err).repos.push(r.path);
      }
      for (const warn of def.warnings) {
        if (!defectMap.has(warn)) defectMap.set(warn, { severity: 'warn', repos: [] });
        defectMap.get(warn).repos.push(r.path);
      }
    }

    if (defectMap.size > 0) {
      lines.push('### Defects by Pattern');
      lines.push('');
      const sortedDefects = [...defectMap.entries()].sort((a, b) => {
        if (a[1].severity !== b[1].severity) return a[1].severity === 'error' ? -1 : 1;
        return b[1].repos.length - a[1].repos.length;
      });
      for (const [msg, info] of sortedDefects) {
        const tag = info.severity === 'error' ? '**[ERROR]**' : '[warn]';
        lines.push(`- ${tag} **${msg}** (${info.repos.length}): ${formatCodeList(info.repos)}`);
      }
      lines.push('');
    }

    lines.push('### Per-Repo Checklist');
    lines.push('');
    for (const r of partialLeaves) {
      const def = specificDefects(r);
      const extras = [...def.errors, ...def.warnings];
      const eco = r.buildSystem?.ecosystems?.join(', ') || 'unknown';
      const npm = relevantNpmScripts(r);
      const hint = npm.length ? ` · npm: ${formatCodeList(npm)}` : '';
      lines.push(
        `- [ ] \`${r.path}\` (${eco}${hint}) — add \`fixup.sh\`, \`validate.sh\`${extras.length ? `; fix: ${extras.join('; ')}` : ''}`
      );
    }
    lines.push('');
  }

  // 4. Priority 3: Leaf repos with legacy scripts
  if (legacyLeaves.length > 0) {
    lines.push('## P3: Leaf Repositories with Legacy Scripts to Migrate');
    lines.push('');
    lines.push('Wrap or replace existing legacy scripts with root `fixup.sh`, `validate.sh`, and `deploy.sh`:');
    lines.push('');
    for (const r of legacyLeaves) {
      const eco = r.buildSystem?.ecosystems?.join(', ') || 'unknown';
      const npm = relevantNpmScripts(r);
      const hint = npm.length ? ` · npm: ${formatCodeList(npm)}` : '';
      lines.push(
        `- [ ] \`${r.path}\` (${eco}${hint}) — migrate ${formatCodeList(r.legacyScripts)}`
      );
    }
    lines.push('');
  }

  // 5. Priority 4: Bulk leaf rollout by ecosystem archetype
  if (greenfieldLeaves.length > 0) {
    lines.push('## P4: Remaining Leaf Repositories (Batch Rollout by Archetype)');
    lines.push('');
    lines.push('All repositories below are missing `fixup.sh`, `validate.sh`, and `deploy.sh`. Roll out one shared template per archetype:');
    lines.push('');

    const byArchetype = new Map();
    for (const r of greenfieldLeaves) {
      const arch = classifyArchetype(r);
      if (!byArchetype.has(arch)) byArchetype.set(arch, []);
      byArchetype.get(arch).push(r);
    }

    const sortedArch = [...byArchetype.entries()].sort((a, b) => b[1].length - a[1].length);
    for (const [arch, list] of sortedArch) {
      lines.push(`### ${arch} (${list.length})`);
      lines.push('');
      // Compact grouped listing by parent/group
      const byGroup = new Map();
      for (const r of list) {
        if (!byGroup.has(r.group)) byGroup.set(r.group, []);
        byGroup.get(r.group).push(r);
      }
      for (const [grp, grpList] of byGroup.entries()) {
        const items = grpList.map((r) => {
          const npm = relevantNpmScripts(r);
          return npm.length ? `\`${r.path}\` (${npm.join('/')})` : `\`${r.path}\``;
        });
        lines.push(`- **${grp}** (${grpList.length}): ${items.join(', ')}`);
      }
      lines.push('');
    }
  }

  return `${lines.join('\n')}\n`;
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }

  if (!fs.existsSync(opts.input)) {
    throw new Error(
      `Audit JSON not found at ${opts.input}. Run "npm run audit:build-scripts" first.`
    );
  }

  const payload = JSON.parse(fs.readFileSync(opts.input, 'utf8'));
  const md = distill(payload, opts);

  if (opts.stdout) {
    process.stdout.write(md);
    return;
  }

  fs.mkdirSync(path.dirname(opts.output), { recursive: true });
  fs.writeFileSync(opts.output, md, 'utf8');
  console.log(`Wrote actionable report to ${path.relative(UBERREPO_ROOT, opts.output)}`);
}

try {
  main();
} catch (err) {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
}
