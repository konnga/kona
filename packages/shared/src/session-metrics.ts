import type { TaskRun } from './tasks'

/** Input includes cache reads/writes; cache counts are subsets, never added again to total. */
export interface SessionTokens { input: number; output: number; total: number; cacheRead: number | null; cacheWrite: number | null }
export interface SessionContext { used: number; limit: number | null; basis: 'agent' | 'last-input' }
/** Only pair output counts with the time spent generating those same tokens. */
export interface OutputSample { output: number; durationMs: number }
/** Transient estimate from streamed content, never included in billed usage or saved totals. */
export interface OutputProgress { output: number; startedAt: number; updatedAt: number }
export interface SessionUsage {
  decode?: OutputSample
  tokens: SessionTokens | null
  context: SessionContext | null
  scope: 'session' | 'observed'
  updatedAt: number | null
}
export interface SessionUsageUpdate { decode?: OutputSample; tokens?: SessionTokens; context?: SessionContext; scope?: 'session' | 'observed' }
export interface SessionTiming { latestAverage?: OutputSample; startedAt: number | null; executionMs: number; runs: number; activeStartedAt: number | null; latest: TaskRun | null }
export interface SessionMetrics { sessionId: string; live?: OutputProgress; usage: SessionUsage; timing: SessionTiming; sampledAt: number; usageError: string | null }
export interface SessionGitCounts { modified: number; added: number; deleted: number; renamed: number; copied: number; typeChanged: number; untracked: number; conflicted: number }
export interface SessionGit {
  state: 'ready' | 'not-git' | 'no-git' | 'unavailable'; branch: string; changed: number; staged: number; unstaged: number; untracked: number; conflicts: number
  counts?: SessionGitCounts
  ahead: number; behind: number; updatedAt: number; error: string | null
}
export interface SessionMetricsBridge {
  sessionMetrics(id: string, refresh?: boolean): Promise<SessionMetrics>
  sessionGit(id: string, refresh?: boolean): Promise<SessionGit>
}
