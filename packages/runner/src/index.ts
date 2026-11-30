export * from './report.ts';
export { escapeHtml, htmlReport } from './html.ts';
export { compactReport, expandReport } from './compact.ts';
export type { CompactReport } from './compact.ts';
export { analyzeChange, applyProofs, databasePlan } from './engine.ts';
export type { AnalyzeRequest } from './engine.ts';
export { dockerAvailable } from './docker.ts';
export { Sandbox, isolationFlags, removeOwnRuns, removeRun, removeStaleRuns, LIMITS } from './sandbox.ts';
