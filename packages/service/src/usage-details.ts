import { t } from '@kona/shared/i18n'
import type { UsageDashboard, UsageDetailGroup, UsageDetailInput, UsageDetailPage, UsageFact, UsagePriceRule, UsageRecordDetail } from '@kona/shared/usage-dashboard'
import { USAGE_AGENT_LABELS } from '@kona/shared/usage-dashboard'
import { addUsage, emptyUsageTotals } from './usage-totals'
import { createUsagePricer, type PricingData } from './usage-pricing'
import { usageHash } from './usage-parsers'
export interface ResolvedUsageRecord {
  fact: UsageFact; cost: number | null; agent: string; profile: string; projectId: string; project: string
  sessionKey: string; sessionId: string | null; sessionLabel: string; path: string
}
function granularity(record: ResolvedUsageRecord): UsageRecordDetail['granularity'] {
  if (record.fact.totalOnly !== undefined) return 'ledger'
  if (record.fact.estimated) return 'estimate'
  if (record.fact.granularity === 'aggregate' || record.fact.nativeId.startsWith('adapter:')) return 'aggregate'
  return record.fact.singleRequest ? 'request' : 'aggregate'
}
const isMissingUsage = (fact: UsageFact) => !fact.tokens && !fact.totalOnly
interface DetailSnapshot {
  key: string; queryKey: string; priceKey: string; at: number; bytes: number; totals: UsageDashboard['totals']; entries: ResolvedUsageRecord[]
  groups: Map<string, UsageDetailGroup[]>; prices: ReturnType<typeof createUsagePricer>; priceVersion: string
}
const MAX_BYTES = 24 * 1024 * 1024, TTL = 60000
/** Only opened details retain a bounded snapshot. Subsequent pages do not reparse indexes or reprice history. */
export class UsageDetailCache {
  private entries = new Map<string, DetailSnapshot>()
  private bytes = 0
  clear() { this.entries.clear(); this.bytes = 0 }
  read(input: UsageDetailInput, revision: string, prices: PricingData | null, rules: readonly UsagePriceRule[], priceVersion: string,
    build: (observe: (record: ResolvedUsageRecord) => void) => Pick<UsageDashboard, 'totals'>): UsageDetailPage {
    const now = Date.now(), day = new Intl.DateTimeFormat('en-CA', { timeZone: input.query.timeZone }).format(now)
    const queryKey = usageHash([input.query, day]), priceKey = usageHash([prices, rules])
    let key = usageHash([revision, input.query, day])
    for (const [id, entry] of this.entries) if (now - entry.at > TTL) { this.entries.delete(id); this.bytes -= entry.bytes }
    const filter = input.filter ?? 'all'
    let offset = 0
    if (input.cursor) {
      const parts = input.cursor.split(':')
      const [snapshot, view, third, fourth] = parts
      const cursorFilter = parts.length === 4 ? third : 'all'
      const position = parts.length === 4 ? fourth : third
      const held = this.entries.get(snapshot ?? '')
      // A short-lived immutable snapshot keeps pages consistent while collection continues.
      if (held && held.queryKey === queryKey && held.priceKey === priceKey) key = held.key
      if (snapshot !== key || view !== input.view || cursorFilter !== filter || !/^\d+$/.test(position ?? '')) throw new Error(t('用量或价格已更新，请重新打开明细。'))
      offset = Number(position)
      if (!Number.isSafeInteger(offset)) throw new Error(t('明细分页无效'))
    }
    let snapshot = this.entries.get(key)
    if (!snapshot) {
      const entries: ResolvedUsageRecord[] = []
      const result = build(record => entries.push(record))
      entries.sort((a, b) => b.fact.at - a.fact.at || a.agent.localeCompare(b.agent) || a.profile.localeCompare(b.profile) || a.fact.id.localeCompare(b.fact.id))
      snapshot = { key, queryKey, priceKey, at: now, bytes: entries.length * 1024 + 2048, entries, totals: result.totals, groups: new Map(), prices: createUsagePricer(prices, rules), priceVersion }
      if (snapshot.bytes <= MAX_BYTES) {
        while (this.entries.size >= 4 || this.bytes + snapshot.bytes > MAX_BYTES) { const first = this.entries.keys().next().value!; this.bytes -= this.entries.get(first)!.bytes; this.entries.delete(first) }
        this.entries.set(key, snapshot); this.bytes += snapshot.bytes
      }
    } else { this.entries.delete(key); this.entries.set(key, snapshot) }
    const limit = Math.min(100, Math.max(1, input.limit ?? 50))
    let rows: UsageDetailGroup[] = [], records: UsageRecordDetail[] = [], count = 0
    if (input.view === 'records') {
      const filtered = filter === 'missing'
        ? snapshot.entries.filter(record => isMissingUsage(record.fact))
        : filter === 'unpriced'
          ? snapshot.entries.filter(record => record.cost === null)
          : snapshot.entries
      count = filtered.length
      records = filtered.slice(offset, offset + limit).map(record => {
        const totals = emptyUsageTotals(); addUsage(totals, record.fact, record.cost)
        return { id: usageHash([record.agent, record.profile, record.fact.id]), at: record.fact.at, source: record.agent, sourceLabel: USAGE_AGENT_LABELS[record.agent] ?? record.agent, profile: record.profile, model: record.fact.model,
          project: record.project, sessionKey: record.sessionKey, sessionId: record.sessionId, sessionLabel: record.sessionLabel, granularity: granularity(record), nativeId: record.fact.nativeId, reference: record.path,
          tokens: totals.tokens, breakdown: totals.breakdown, requests: record.fact.requests, pricing: snapshot!.prices.explain(record.fact, record.agent), ...(isMissingUsage(record.fact) ? { missingUsage: true } : {}) }
      })
    } else {
      let groups = snapshot.groups.get(input.view)
      if (!groups) {
        const grouped = new Map<string, UsageDetailGroup>()
        for (const record of snapshot.entries) {
          const model = record.fact.model ?? 'unknown', id = input.view === 'models' ? JSON.stringify([record.agent, model]) : record.sessionKey
          let row = grouped.get(id)
          if (!row) {
            row = { id, source: record.agent, label: input.view === 'models' ? model === 'unknown' ? t('未知模型') : model : record.sessionLabel, ...emptyUsageTotals(), ...(input.view === 'models' ? { model } : { sessionId: record.sessionId, granularity: granularity(record) }) }
            grouped.set(id, row)
          }
          addUsage(row, record.fact, record.cost)
        }
        groups = [...grouped.values()].sort((a, b) => b.tokens - a.tokens || a.id.localeCompare(b.id)); snapshot.groups.set(input.view, groups)
      }
      const filtered = filter === 'missing'
        ? groups.filter(row => row.unknownRecords > 0)
        : filter === 'unpriced'
          ? groups.filter(row => row.unpricedTokens > 0)
          : groups
      count = filtered.length; rows = filtered.slice(offset, offset + limit)
    }
    return { query: input.query, totals: snapshot.totals, rows, records, count, nextCursor: offset + limit < count ? `${key}:${input.view}:${filter}:${offset + limit}` : null, priceVersion: snapshot.priceVersion, snapshot: key }
  }
}
