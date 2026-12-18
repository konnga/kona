import { t } from './i18n'
import type { AgentId } from './protocol'

export interface AgentUsageWindow {
  id: string
  group: string
  label: string
  durationMinutes: number | null
  usedPercent: number
  resetsAt: number | null
}
export interface AgentBalance {
  provider: 'deepseek'
  source: 'harness-account' | 'api-key'
  amounts: { currency: 'CNY' | 'USD'; total: number; granted: number; toppedUp: number }[]
}
export interface AgentCreditBucket {
  id: 'total' | 'plan' | 'extra' | 'enterprise' | 'prepaid'
  label: string
  used: number
  total: number | null
  remaining: number
  resetsAt: number | null
  expiresAt?: number | null
  expiringAmount?: number | null
}
export interface AgentCredits {
  provider: 'workbuddy' | 'workbuddy-ai'
  plan: string
  unit: 'credits'
  buckets: AgentCreditBucket[]
}
export interface AgentUsage {
  agentId: AgentId
  profileId: string
  state: 'idle' | 'ready' | 'stale' | 'expired' | 'unavailable' | 'unsupported' | 'signed-out' | 'not-installed' | 'update-required'
  detail: string
  checkedAt: number
  updatedAt: number | null
  windows: AgentUsageWindow[]
  balance?: AgentBalance
  credits?: AgentCredits
  failureKind?: 'network' | 'timeout' | 'rate-limited' | 'parse' | 'login-required' | 'command-unsupported' | 'version' | 'cancelled'
  retryAt?: number
  automaticPaused?: boolean
  expiresAt?: number
}
export type AgentUsageReadMode = 'cached' | 'activation' | 'poll' | 'manual'
export interface AgentUsageTarget { agentId: AgentId; sessionId?: string | undefined }
export interface AgentUsageSubscription { id: string; targets: AgentUsageTarget[] }
export interface AgentUsageUpdate { subscriptionId: string; agentId: AgentId; loading: boolean; usage?: AgentUsage }
export const USAGE_POLL_MS = 15 * 60 * 1000
export const USAGE_FRESH_MS = 5 * 60 * 1000
export const USAGE_STALE_MS = 30 * 60 * 1000
export const USAGE_LIMITED_STALE_MS = 24 * 60 * 60 * 1000
export interface AgentUsageBridge {
  agentUsage(id: AgentId, sessionId?: string, refresh?: boolean): Promise<AgentUsage>
  watchAgentUsage(subscription: AgentUsageSubscription): Promise<void>
  unwatchAgentUsage(subscriptionId: string): Promise<void>
  onAgentUsage(listener: (update: AgentUsageUpdate) => void): () => void
}

// Time invalidates an observation; it never manufactures a full allowance.
export function visibleAgentUsage(value: AgentUsage, now = Date.now()): AgentUsage {
  if (!value.windows.length && !value.balance && !value.credits) return value
  const expired = value.expiresAt !== undefined && value.expiresAt <= now
  if (expired && value.balance) { const { balance: _balance, ...rest } = value; return { ...rest, windows: [], state: 'expired', detail: t('上次余额已过期，请刷新。') } }
  if (expired && value.credits) { const { credits: _credits, ...rest } = value; return { ...rest, windows: [], state: 'expired', detail: t('上次积分已过期，请刷新。') } }
  const windows = expired ? [] : value.windows.filter(window => window.resetsAt === null || window.resetsAt > now)
  if (windows.length === value.windows.length) return value
  return { ...value, windows, ...(windows.length ? {} : { state: 'expired' as const, detail: t('上次额度已过期，请刷新。') }) }
}

export function usageRequestFailure(agentId: AgentId, profileId: string, error: unknown, hasBridge = true): AgentUsage {
  const message = error instanceof Error ? error.message : String(error)
  const outdated = !hasBridge || /请求参数无效|上一版本的后台|旧版后台|invalid request|previous version|legacy backend|舊版後台|旧バージョン|이전 버전|(?:unknown|unsupported|not found).*agents\.usage/i.test(message)
  return { agentId, profileId, state: outdated ? 'update-required' : 'unavailable', checkedAt: Date.now(), updatedAt: null, windows: [], detail: outdated ? t('桌面程序尚未加载额度接口，请重新启动 Kona。') : t('暂时无法读取额度，请稍后刷新。') }
}
export function usageRemaining(window: AgentUsageWindow) { return Math.round(100 - window.usedPercent) }
export function usageWindowLabel(minutes: number | null) {
  if (minutes === 300) return '5h'
  if (minutes === 10080) return '1w'
  if (minutes === null) return t('额度')
  return minutes % 1440 === 0 ? `${minutes / 1440}d` : minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`
}
