import { USAGE_SOURCE_LABELS } from './usage-sources'
import type { SessionTokens } from './session-metrics'

export interface UsageQuery { days: 1 | 7 | 30 | 90 | 365; timeZone: string; date?: string | undefined; agents?: string[] | undefined; agent?: string | undefined; project?: string | undefined; scope?: 'all' | 'kona' | undefined }
export interface UsageTotals {
  tokens: number; input: number; output: number; cacheRead: number | null; cacheWrite: number | null
  /** Cache ratio is computed on this measured subset when other records have missing usage. */
  cacheSampleInput: number; cacheSampleRead: number
  records: number; unknownRecords: number; requests: number; unknownRequests: number
  costUsd: number; pricedTokens: number; unpricedTokens: number
  unsplitTokens: number; estimatedTokens: number
}
export interface UsageGroup extends UsageTotals { id: string; label: string }
export interface UsageDay extends UsageGroup { models: UsageGroup[] }
export interface UsageComparison { previous: UsageTotals; from: string; to: string }
export interface UsageSession extends UsageGroup { agent: string; project: string; sessionId: string | null; updatedAt: number }
export interface UsageSourceStatus { agent: string; label: string; files: number; updatedAt: number | null; issues: string[] }
export interface UsageDashboard {
  query: UsageQuery; from: string; to: string; totals: UsageTotals; daily: UsageDay[]
  hourly: UsageDay[]; comparison: UsageComparison; projectModels: Record<string, UsageGroup[]>
  agents: UsageGroup[]; models: UsageGroup[]; projects: UsageGroup[]; sessions: UsageSession[]
  sources: UsageSourceStatus[]; collectedAt: number | null; runs: number; executionMs: number
  priceVersion: string; notices: string[]
}
export interface UsageDashboardBridge { usageDashboard(query: UsageQuery, refresh?: boolean): Promise<UsageDashboard> }

/** Internal numeric facts. Input includes cache; neither cache nor reasoning is added to total again. */
export interface UsageFact {
  id: string; nativeId: string; at: number; model: string | null; tokens: SessionTokens | null
  requests: number | null; signature?: string; singleRequest?: boolean; cacheWriteHour?: number | null
  totalOnly?: number; estimated?: boolean; reasoning?: number; source?: string; fallback?: boolean
  reportedCostUsd?: number; requestsComplete?: boolean
}
export interface UsageCursor { version: number; offset: number; size: number; identity: string; head: string; boundary: string; complete: boolean; state: Record<string, unknown> }
export interface UsageFile { nativeId: string; cwd: string; parentId: string | null; facts: UsageFact[]; issues: string[]; cursor?: UsageCursor; nativeTotal?: number; projectLabel?: string }
export const USAGE_AGENT_LABELS: Record<string, string> = USAGE_SOURCE_LABELS
