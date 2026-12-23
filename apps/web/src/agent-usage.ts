import { t, intlLocale } from './i18n'
import type { AgentInfo, Session } from '@kona/shared/protocol'
import type { AgentCreditBucket, AgentCredits, AgentUsage, AgentUsageWindow } from '@kona/shared/agent-usage'

export function agentUsageContext(agent: AgentInfo, session: Session | null) {
  const current = session?.agentId === agent.id ? session : null
  return JSON.stringify([agent.id, agent.command, agent.version, agent.accountRevision, agent.accountConnected, current ? current.profileId ?? '' : agent.selectedProfile?.id ?? '', agent.nativeAccount?.state])
}
export function primaryCreditBucket(credits: AgentCredits | undefined): AgentCreditBucket | undefined {
  if (!credits?.buckets.length) return undefined
  return credits.buckets.find(bucket => bucket.id === 'total') ?? credits.buckets[0]
}
export function formatCredits(value: number): string {
  if (!Number.isFinite(value)) return '0'
  if (Math.abs(value - Math.round(value)) < 0.005) return Math.round(value).toLocaleString(intlLocale())
  return value.toLocaleString(intlLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}
export function usageHeadline(windows: AgentUsageWindow[]) {
  const first = windows.find(window => window.durationMinutes === 300) ?? windows[0]
  if (!first) return []
  const group = windows.filter(window => window.group === first.group)
  const headline = group.filter(window => window.durationMinutes === 300 || window.durationMinutes === 10080)
  return (headline.length ? headline : group).slice(0, 2).sort((a, b) => (a.durationMinutes ?? Infinity) - (b.durationMinutes ?? Infinity))
}
export function usageStateLabel(usage: AgentUsage | undefined, loading: boolean) {
  if (loading && !usage) return t('读取中')
  if (!usage || usage.state === 'idle') return t('未读取')
  if (usage.state === 'expired') return t('待更新')
  if (usage.state === 'not-installed') return t('未安装')
  if (usage.state === 'signed-out') return t('需登录')
  if (usage.state === 'unsupported') return usage.detail.includes('API 配置') ? 'API' : t('未提供额度')
  if (usage.state === 'stale') return t('上次额度')
  if (usage.state === 'unavailable') return t('读取失败')
  if (usage.state === 'update-required') return t('需重启')
  return ''
}
export { usageRequestFailure } from '@kona/shared/agent-usage'
