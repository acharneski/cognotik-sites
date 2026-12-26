/**
 * Public programmatic API for @cognotik/build.
 */

export { discoverWorkspace, serializeWorkspace } from './discover.mjs';
export { createPlan, VALID_TASKS } from './planner.mjs';
export { BuildScheduler, defaultPoolLimits } from './scheduler.mjs';
export { RunLogStore, listHistoricalRuns } from './logs.mjs';
export { renderHtmlReport } from './reporter-html.mjs';
export { buildFailureHandoff, extractErrorLines } from './failure-report.mjs';
export { attachCliReporter, printRunSummary, printPlan } from './reporter-cli.mjs';
export { runInteractivePrompt, attachInteractiveDashboard } from './interactive.mjs';
export { startServer } from './server.mjs';
export { computeBundleFingerprint, syncDistributeTarget, PACKAGE_ROOT } from './tasks/distribute.mjs';
export { DscrClient, findDscrBinary, compilePlanToBulkGraph } from './dscr-client.mjs';
