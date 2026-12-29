import { USAGE_SOURCE_LABELS, canonicalUsageAgent } from './usage-sources'
export { canonicalUsageAgent }
import type { SessionTokens } from './session-metrics'

export interface UsageQuery { days: 0 | 1 | 7 | 30 | 90 | 365; timeZone: string; date?: string | undefined; startDate?: string | undefined; endDate?: string | undefined; agents?: string[] | undefined; agent?: string | undefined; project?: string | undefined; scope?: 'all' | 'kona' | undefined; model?: string | undefined; session?: string | undefined; hour?: number | undefined }
/** Mutually exclusive parts of the recorded total, including unresolved token categories. */
export interface UsageTokenBreakdown { input: number; output: number; cacheRead: number; cacheWrite: number; unclassified: number }
export interface UsageTotals {
  tokens: number; input: number; output: number; cacheRead: number | null; cacheWrite: number | null
  breakdown: UsageTokenBreakdown
  /** Cache ratio is computed on this measured subset when other records have missing usage. */
  cacheSampleInput: number; cacheSampleRead: number
  records: number; unknownRecords: number; requests: number; unknownRequests: number
  costUsd: number; pricedTokens: number; unpricedTokens: number
  unsplitTokens: number; estimatedTokens: number
}
export interface UsageGroup extends UsageTotals { id: string; label: string; source?: string; model?: string }
export interface UsageDay extends UsageGroup { models: UsageGroup[] }
export interface UsageComparison { previous: UsageTotals; from: string; to: string }
export interface UsageSession extends UsageGroup { agent: string; project: string; sessionId: string | null; updatedAt: number }
export type UsageCollectionState = 'pending' | 'success' | 'partial' | 'failed' | 'absent'
export interface UsageSourceStatus { id?: string; agent: string; label: string; files: number; updatedAt: number | null; attemptedAt?: number | null; succeededAt?: number | null; state?: UsageCollectionState; issues: string[] }
export interface UsageDashboard {
  query: UsageQuery; from: string; to: string; totals: UsageTotals; daily: UsageDay[]
  hourly: UsageDay[]; comparison: UsageComparison; projectModels: Record<string, UsageGroup[]>
  agents: UsageGroup[]; models: UsageGroup[]; projects: UsageGroup[]; sessions: UsageSession[]
  availableAgents?: string[]
  collectedAt: number | null; runs: number; executionMs: number
  priceVersion: string; notices: string[]
}
export interface UsageRate { input?: number | undefined; output?: number | undefined; cache_read?: number | undefined; cache_write?: number | undefined }
export interface UsagePriceRule { source: string; model: string; target: string | null; rate: UsageRate | null }
export interface UsagePriceExplanation {
  costUsd: number | null; basis: 'reported' | 'model' | 'custom' | 'ledger' | 'unknown'
  model: string | null; matchedModel: string | null; rate: UsageRate | null
  origin: 'builtin' | 'remote' | 'custom' | null; reason: string | null
}
export interface UsageRecordDetail {
  id: string; at: number; source: string; sourceLabel: string; profile: string; model: string | null
  project: string; sessionKey: string; sessionId: string | null; sessionLabel: string
  granularity: 'request' | 'aggregate' | 'ledger' | 'estimate'; nativeId: string; reference: string
  tokens: number; breakdown: UsageTokenBreakdown; requests: number | null; pricing: UsagePriceExplanation
  missingUsage?: boolean
}
export type UsageDetailFilter = 'all' | 'unpriced' | 'missing'
export interface UsageDetailInput { query: UsageQuery; view: 'models' | 'sessions' | 'records'; filter?: UsageDetailFilter | undefined; cursor?: string | undefined; limit?: number | undefined }
export interface UsageDetailGroup extends UsageGroup { sessionId?: string | null; granularity?: UsageRecordDetail['granularity'] }
export interface UsageDetailPage {
  query: UsageQuery; totals: UsageTotals; rows: UsageDetailGroup[]; records: UsageRecordDetail[]
  count: number; nextCursor: string | null; priceVersion: string; snapshot: string
}
export interface UsagePriceSettings { revision: string; rules: UsagePriceRule[]; models: string[]; priceVersion: string }
export interface UsagePricePreview {
  records: number; tokens: number; before: number; after: number; beforeUnpriced: number; afterUnpriced: number
  revision: string; query: UsageQuery; rule: UsagePriceRule; remove: boolean
}
export interface UsageDashboardBridge {
  usageDashboard(query: UsageQuery, refresh?: boolean): Promise<UsageDashboard>
  usageDetails(input: UsageDetailInput): Promise<UsageDetailPage>
  usagePriceSettings(): Promise<UsagePriceSettings>
  usagePricePreview(rule: UsagePriceRule, remove: boolean, query: UsageQuery): Promise<UsagePricePreview>
  usagePriceSave(rule: UsagePriceRule, remove: boolean, revision: string): Promise<void>
}

/** Internal numeric facts. Input includes cache; neither cache nor reasoning is added to total again. */
export interface UsageFact {
  id: string; nativeId: string; at: number; model: string | null; tokens: SessionTokens | null
  requests: number | null; signature?: string; singleRequest?: boolean; cacheWriteHour?: number | null
  totalOnly?: number; estimated?: boolean; reasoning?: number; source?: string; fallback?: boolean
  reportedCostUsd?: number; requestsComplete?: boolean; granularity?: UsageRecordDetail['granularity']
}
export interface UsageCursor { version: number; offset: number; size: number; identity: string; head: string; boundary: string; complete: boolean; state: Record<string, unknown> }
export interface UsageFile { nativeId: string; cwd: string; parentId: string | null; facts: UsageFact[]; issues: string[]; cursor?: UsageCursor; nativeTotal?: number; projectLabel?: string }
export const USAGE_AGENT_LABELS: Record<string, string> = USAGE_SOURCE_LABELS
