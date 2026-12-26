#!/usr/bin/env node
/**
 * cbuild — Unified Cognotik Build, Demo, Deploy, Commit, Crawl & Control Plane CLI.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  discoverWorkspace,
  serializeWorkspace,
  createPlan,
  VALID_TASKS,
  BuildScheduler,
  RunLogStore,
  renderHtmlReport,
  attachCliReporter,
  printRunSummary,
  printPlan,
  runInteractivePrompt,
  attachInteractiveDashboard,
  startServer,
  syncDistributeTarget,
  PACKAGE_ROOT,
  DscrClient,
  findDscrBinary,
} from '../lib/index.mjs';
import { c, getGitInfo, makeRunId } from '../lib/utils.mjs';

function printHelp() {
  console.log(`
${c.bold}cbuild${c.reset} — Unified Cognotik Build & Orchestration CLI

${c.bold}Usage:${c.reset}
  cbuild <task...> [options]
  cbuild -i [options]              Interactive selector & live TUI dashboard
  cbuild serve [--port 4173]       Start hosted realtime Web UI & SSE control plane
  cbuild graph [--json]            Inspect discovered Git Repos & Build Modules

${c.bold}Tasks:${c.reset}
  ${c.cyan}install${c.reset}      Install JS/TS dependencies and Rust CLI tools (install.sh / cargo fetch)
  ${c.cyan}fixup${c.reset}        Run idempotent formatters & linters in auto-fix mode (repo-serialized)
  ${c.cyan}build${c.reset}        Build all modules bottom-up (leaf packages -> hubs -> root)
  ${c.cyan}validate${c.reset}     Non-mutating typecheck, lint, format:check, tests (parallel)
  ${c.cyan}deploy${c.reset}       Deploy to public sites bottom-up (S3 + CloudFront, AWS_PAGER="")
  ${c.cyan}demo${c.reset}         Run e2e demo:series & HyperFrames render.sh (port-isolated, bounded)
  ${c.cyan}commit${c.reset}       Bottom-up per-repo git add . && git chat commit; git push origin
  ${c.cyan}crawl${c.reset}        Site-ring wide crawl (sitedr + Playwright via scripts/crawl-sites.mjs)
  ${c.cyan}distribute${c.reset}   Sync self-contained .cognotik-build/ to all repos (--check for drift audit)
  ${c.cyan}serve${c.reset}        Launch realtime web dashboard (HTTP + SSE)

${c.bold}Options:${c.reset}
  --root <dir>           Workspace root directory (default: cwd)
  --only <a,b>           Include targets matching substring or glob (repeatable)
  --skip <a,b>           Exclude targets matching substring or glob (repeatable)
  --changed              Only include dirty/ahead git repos (+ ancestor hubs)
  --no-recurse           Only run against the current directory (skip child repos/modules)
  --plan                 Print resolved DAG, locks, and commands without executing
  --include-noops        Include no-op modules/repos in plan and execution
  --dry-run              Simulate execution without mutating files or remote infra
  --fail-fast            Stop on first failure (default: fail-at-end)
  -i, --interactive      Interactive ANSI TUI mode
  -v, --verbose          Stream all task logs to stdout
  --json                 Emit machine-readable JSON output
  -j, --jobs <n>         Override CPU pool concurrency
  --cargo-jobs <n>       Override Cargo pool concurrency (default: 1)
  --browser-jobs <n>     Override Browser/Demo pool concurrency (default: 1-2)
  --aws-jobs <n>         Override AWS deploy pool concurrency (default: 4)
  --llm-jobs <n>         Override LLM commit pool concurrency (default: 2)
  --log-dir <dir>        Custom base directory for run logs
  --keep-logs            Do not prune older successful run directories
  --tail-lines <n>       Trailing lines printed per failed task (default: 30)
  --no-push              For commit: skip git push origin
  --message <msg>        For commit: use git commit -m <msg> instead of git chat commit
  --skip-build           For deploy: skip build step
  --no-prune             For deploy: omit --prune in s3-sync
  --no-invalidate        For deploy: skip CloudFront invalidation
  --skip-main-video      For demo: skip HyperFrames render.sh
  --main-video-only      For demo: only run HyperFrames render.sh
  --check                For distribute: check version/hash parity without writing
  --force                For distribute/install: force reinstall/rewrite
  --executor <mode>      Execution backend: auto | dscr | local (default: auto)
  --dscr-url <url>       Deep Screen daemon URL (default: http://127.0.0.1:7890)
  --graph-id <id>        Deep Screen graph_id to attach operations to
  --standalone           For serve: use standalone node:http server instead of dscr --plugin
  --port <n>             For serve: HTTP port (default: 7890 for dscr, 4173 for --standalone)
  --host <addr>          For serve: bind address (default: 127.0.0.1)
  -h, --help             Show this help message
`);
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  const opts = {
    tasks: [],
    root: process.cwd(),
    only: [],
    skip: [],
    changed: false,
    noRecurse: false,
    plan: false,
    includeNoops: false,
    dryRun: false,
    failFast: false,
    interactive: false,
    verbose: false,
    json: false,
    keepLogs: false,
    tailLines: 30,
    logDir: null,
    pools: {},
    noPush: false,
    message: null,
    skipBuild: false,
    prune: true,
    invalidate: true,
    skipMainVideo: false,
    mainVideoOnly: false,
    check: false,
    force: false,
    syncRing: false,
    executor: 'auto',
    dscrUrl: null,
    graphId: null,
    standalone: false,
    target: null,
    repoId: null,
    port: null,
    host: '127.0.0.1',
    help: false,
    crawlArgs: [],
  };

  const nextVal = (i, flag) => {
    if (i + 1 >= args.length) throw new Error(`${flag} requires a value`);
    return args[i + 1];
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      opts.crawlArgs.push(...args.slice(i + 1));
      break;
    }
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '-i' || a === '--interactive') opts.interactive = true;
    else if (a === '-v' || a === '--verbose') opts.verbose = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--plan') opts.plan = true;
    else if (a === '--include-noops') opts.includeNoops = true;
    else if (a === '--dry-run' || a === '-n') opts.dryRun = true;
    else if (a === '--fail-fast') opts.failFast = true;
    else if (a === '--continue-on-error') opts.failFast = false;
    else if (a === '--changed') opts.changed = true;
    else if (a === '--no-recurse') opts.noRecurse = true;
    else if (a === '--keep-logs') opts.keepLogs = true;
    else if (a === '--no-push') opts.noPush = true;
    else if (a === '--skip-build') opts.skipBuild = true;
    else if (a === '--no-prune') opts.prune = false;
    else if (a === '--no-invalidate') opts.invalidate = false;
    else if (a === '--skip-main-video') opts.skipMainVideo = true;
    else if (a === '--main-video-only') opts.mainVideoOnly = true;
    else if (a === '--check') opts.check = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--sync-ring') opts.syncRing = true;
    else if (a === '--standalone') opts.standalone = true;
    else if (a === '--executor') { opts.executor = nextVal(i, a); i++; }
    else if (a.startsWith('--executor=')) opts.executor = a.slice(11);
    else if (a === '--dscr-url') { opts.dscrUrl = nextVal(i, a); i++; }
    else if (a.startsWith('--dscr-url=')) opts.dscrUrl = a.slice(11);
    else if (a === '--graph-id') { opts.graphId = nextVal(i, a); i++; }
    else if (a.startsWith('--graph-id=')) opts.graphId = a.slice(11);
    else if (a === '--target') { opts.target = nextVal(i, a); i++; }
    else if (a.startsWith('--target=')) opts.target = a.slice(9);
    else if (a === '--repo-id') { opts.repoId = nextVal(i, a); i++; }
    else if (a.startsWith('--repo-id=')) opts.repoId = a.slice(10);
    else if (a === '--root') { opts.root = path.resolve(nextVal(i, a)); i++; }
    else if (a.startsWith('--root=')) opts.root = path.resolve(a.slice(7));
    else if (a === '--only') { opts.only.push(...nextVal(i, a).split(',').filter(Boolean)); i++; }
    else if (a.startsWith('--only=')) opts.only.push(...a.slice(7).split(',').filter(Boolean));
    else if (a === '--skip') { opts.skip.push(...nextVal(i, a).split(',').filter(Boolean)); i++; }
    else if (a.startsWith('--skip=')) opts.skip.push(...a.slice(7).split(',').filter(Boolean));
    else if (a === '--log-dir') { opts.logDir = nextVal(i, a); i++; }
    else if (a.startsWith('--log-dir=')) opts.logDir = a.slice(10);
    else if (a === '--tail-lines') { opts.tailLines = Number.parseInt(nextVal(i, a), 10); i++; }
    else if (a.startsWith('--tail-lines=')) opts.tailLines = Number.parseInt(a.slice(13), 10);
    else if (a === '-j' || a === '--jobs') { opts.pools.cpu = Number.parseInt(nextVal(i, a), 10); i++; }
    else if (a.startsWith('--jobs=')) opts.pools.cpu = Number.parseInt(a.slice(7), 10);
    else if (a === '--cargo-jobs') { opts.pools.cargo = Number.parseInt(nextVal(i, a), 10); i++; }
    else if (a === '--browser-jobs') { opts.pools.browser = Number.parseInt(nextVal(i, a), 10); i++; }
    else if (a === '--aws-jobs') { opts.pools.aws = Number.parseInt(nextVal(i, a), 10); i++; }
    else if (a === '--llm-jobs') { opts.pools.llm = Number.parseInt(nextVal(i, a), 10); i++; }
    else if (a === '--message' || a === '-m') { opts.message = nextVal(i, a); i++; }
    else if (a.startsWith('--message=')) opts.message = a.slice(10);
    else if (a === '--port') { opts.port = Number.parseInt(nextVal(i, a), 10); i++; }
    else if (a.startsWith('--port=')) opts.port = Number.parseInt(a.slice(7), 10);
    else if (a === '--host') { opts.host = nextVal(i, a); i++; }
    else if (a.startsWith('--host=')) opts.host = a.slice(7);
    else if (a.startsWith('-')) throw new Error(`Unknown option: ${a} (try --help)`);
    else opts.tasks.push(a);
  }

  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }

  // Internal OS-executable step helper (`cbuild _internal distribute-sync --target <dir>`)
  if (opts.tasks[0] === '_internal' && opts.tasks[1] === 'distribute-sync') {
    if (!opts.target) {
      throw new Error('_internal distribute-sync requires --target <path>');
    }
    const res = syncDistributeTarget(path.resolve(opts.target), {
      checkOnly: opts.check,
      force: opts.force,
      repoId: opts.repoId || undefined,
    });
    if (!res.ok) process.exitCode = res.code || 1;
    return;
  }

  // `cbuild serve` — prefers Deep Screen (`dscr daemon start --plugin <pkg>/plugin`)
  if (opts.tasks[0] === 'serve') {
    const pluginDir = path.join(PACKAGE_ROOT, 'plugin');
    const useDscr = !opts.standalone && fs.existsSync(path.join(pluginDir, 'index.html'));
    if (useDscr) {
      const dscrPort = opts.port ?? 7890;
      const dscrUrl = opts.dscrUrl || `http://${opts.host}:${dscrPort}`;
      const probe = new DscrClient({ url: dscrUrl });
      const health = await probe.health();
      if (health?.ok) {
        const mounted = Array.isArray(health.plugins) && health.plugins.some((p) => p.id === 'cbuild');
        if (mounted) {
          console.log(`${c.bold}${c.cyan}cbuild Control Plane (Deep Screen Plugin)${c.reset} already running at ${c.bold}${dscrUrl}/plugins/cbuild/${c.reset}`);
          return;
        }
        console.log(`${c.yellow}Deep Screen is already running on ${dscrUrl} without the cbuild plugin mounted.${c.reset}`);
        console.log(`Restart it with: ${c.cyan}dscr daemon start --plugin ${pluginDir} --default-ui cbuild${c.reset}`);
        console.log(`Or pass ${c.cyan}--port <other>${c.reset} / ${c.cyan}--standalone${c.reset}.`);
        process.exitCode = 1;
        return;
      }

      const dscrBin = findDscrBinary(opts.root);
      if (dscrBin) {
        console.log(`${c.bold}${c.cyan}Launching Deep Screen with cbuild UI plugin...${c.reset}`);
        const child = spawn(
          dscrBin,
          [
            'daemon',
            'start',
            '--host',
            opts.host,
            '--port',
            String(dscrPort),
            '--plugin',
            pluginDir,
            '--default-ui',
            'cbuild',
          ],
          { cwd: opts.root, stdio: 'inherit' }
        );
        const forward = (sig) => {
          try {
            child.kill(sig);
          } catch {}
        };
        process.on('SIGINT', () => forward('SIGINT'));
        process.on('SIGTERM', () => forward('SIGTERM'));
        await new Promise((resolve) => {
          child.on('exit', (code) => {
            if (code && code !== 0) process.exitCode = code;
            resolve();
          });
        });
        return;
      }
      console.log(`${c.yellow}dscr binary not found; falling back to standalone cbuild server.${c.reset}`);
    }

    const srv = await startServer(opts.root, {
      host: opts.host,
      port: opts.port ?? 4173,
      logDir: opts.logDir,
    });
    console.log(`${c.bold}${c.cyan}cbuild Control Plane (standalone)${c.reset} listening on ${c.bold}${srv.url}${c.reset}`);
    console.log(`${c.dim}Press Ctrl+C to stop.${c.reset}`);
    const shutdown = async () => {
      console.log('\nShutting down cbuild server...');
      await srv.close();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  const ws = await discoverWorkspace(opts.root, {
    recurse: !opts.noRecurse,
    includeGitStatus: true,
  });

  // `cbuild graph` (introspection command)
  if (opts.tasks[0] === 'graph') {
    const data = serializeWorkspace(ws);
    if (opts.json) {
      console.log(JSON.stringify(data, null, 2));
      return;
    }
    const dirty = data.repos.filter((r) => r.git?.dirty).length;
    console.log(
      `${c.bold}Workspace Graph${c.reset}: ${data.repos.length} git repos (${dirty} dirty), ${data.modules.length} build modules`
    );
    console.log(`\n${c.bold}Git Repositories:${c.reset}`);
    for (const r of data.repos) {
      const st = !r.initialized
        ? `${c.dim}uninitialized${c.reset}`
        : r.git?.dirty
          ? `${c.yellow}${r.git.dirtyCount} dirty${c.reset}`
          : `${c.green}clean${c.reset}`;
      console.log(`  ${'  '.repeat(r.depth)}${r.id.padEnd(42 - r.depth * 2)} ${st}  ${c.dim}(${r.moduleIds.length} module(s))${c.reset}`);
    }
    console.log(`\n${c.bold}Build Modules:${c.reset}`);
    for (const m of data.modules) {
      console.log(
        `  ${m.id.padEnd(44)} ${c.cyan}[${m.ecosystems.join(', ')}]${c.reset} ${c.dim}repo=${m.repoId}${c.reset}`
      );
    }
    return;
  }

  // Interactive prompt if `-i` with no tasks, or no args in a TTY
  let requestedTasks = opts.tasks;
  let runOpts = opts;
  if (requestedTasks.length === 0) {
    if (opts.interactive || process.stdin.isTTY) {
      const picked = await runInteractivePrompt(ws, opts);
      requestedTasks = picked.tasks;
      runOpts = { ...opts, ...picked.options, interactive: true };
    } else {
      printHelp();
      process.exitCode = 2;
      return;
    }
  }

  // Validate task names
  for (const t of requestedTasks) {
    if (!VALID_TASKS.includes(t)) {
      throw new Error(`Unknown task "${t}". Valid tasks: ${VALID_TASKS.join(', ')}, serve, graph`);
    }
  }

  const planned = createPlan(ws, requestedTasks, runOpts);

  if (runOpts.plan) {
    if (runOpts.json) {
      console.log(JSON.stringify(planned, null, 2));
    } else {
      printPlan(planned);
    }
    return;
  }

  if (planned.length === 0) {
    console.log('No tasks matched the current workspace and filters.');
    return;
  }

  // Resolve execution backend (Deep Screen daemon vs. local Node child_process)
  let dscrClient = null;
  if (runOpts.executor === 'dscr' || runOpts.executor === 'auto') {
    const candidate = new DscrClient({ url: runOpts.dscrUrl || undefined });
    const health = await candidate.health();
    if (health?.ok && health.authenticated) {
      dscrClient = candidate;
      if (!runOpts.json) {
        console.log(`${c.dim}[cbuild] Using Deep Screen execution backend (${candidate.baseUrl})${c.reset}`);
      }
    } else if (runOpts.executor === 'dscr') {
      throw new Error(
        `--executor dscr requested, but Deep Screen daemon is unreachable or unauthenticated at ${candidate.baseUrl}`
      );
    }
  } else if (runOpts.executor !== 'local') {
    throw new Error(`Invalid --executor "${runOpts.executor}". Expected: auto | dscr | local`);
  }

  const runId = makeRunId(requestedTasks);
  const logStore = new RunLogStore(opts.root, runId, {
    logDir: runOpts.logDir,
    keepLogs: runOpts.keepLogs,
  });
  const git = getGitInfo(opts.root);
  const scheduler = new BuildScheduler(planned, logStore, {
    dryRun: runOpts.dryRun,
    failFast: runOpts.failFast,
    requestedTasks,
    cliArgs: process.argv.slice(2),
    rootDir: opts.root,
    gitSha: git.sha,
    pools: runOpts.pools,
    dscrClient,
    dscrGraphId: runOpts.graphId || `cbuild_${runId}`,
  });

  const useTui = runOpts.interactive && process.stdout.isTTY && process.stdin.isTTY && !runOpts.json;
  let cleanupTui = null;
  if (useTui) {
    cleanupTui = attachInteractiveDashboard(scheduler, logStore);
  } else {
    attachCliReporter(scheduler, logStore, {
      verbose: runOpts.verbose,
      tailLines: runOpts.tailLines,
      json: runOpts.json,
    });
  }

  const onSigint = () => scheduler.cancelRun();
  process.once('SIGINT', onSigint);

  const snap = await scheduler.run();
  process.off('SIGINT', onSigint);
  if (cleanupTui) cleanupTui();

  // Generate self-contained HTML report
  const html = renderHtmlReport(snap, logStore);
  snap.reportHtmlPath = logStore.writeHtmlReport(html);
  logStore.writeRunJson(snap);

  if (useTui) {
    printRunSummary(snap, logStore, { tailLines: runOpts.tailLines });
  } else if (runOpts.json) {
    console.log(JSON.stringify(snap, null, 2));
  } else {
    console.log(`${c.cyan}HTML report:${c.reset}          ${snap.reportHtmlPath}`);
  }

  if (snap.counts.failed > 0 || snap.counts.cancelled > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`${c.red}cbuild error:${c.reset} ${err?.message || err}`);
  process.exitCode = 1;
});
