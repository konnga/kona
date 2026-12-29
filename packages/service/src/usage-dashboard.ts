import { t } from '@kona/shared/i18n'
import { basename, normalize, relative, isAbsolute } from 'node:path'
import type { AgentId, Project, Session } from '@kona/shared/protocol'
import type { UsageDashboard, UsageDay, UsageFact, UsageGroup, UsageQuery, UsageSession, UsageTotals, UsagePriceRule, UsageDetailInput, UsagePricePreview } from '@kona/shared/usage-dashboard'
import { USAGE_AGENT_LABELS, canonicalUsageAgent } from '@kona/shared/usage-dashboard'
import { tokens } from './session-usage'
import { usageHash } from './usage-parsers'
import { usagePricer, PRICE_VERSION, UsagePricing, builtinPricing, type PricingData } from './usage-pricing'
import type { IndexedUsageFile, UsageRoot } from './usage-store'
import { UsageStore } from './usage-store'
import { UsageCollector, usageRoots } from './usage-collector'
import type { Store } from './store'
import type { AgentProfiles } from './agent-profiles'
import { ExternalUsageCollector } from './usage-external'
import { UsagePriceRules } from './usage-price-rules'
import { UsageDetailCache, type ResolvedUsageRecord } from './usage-details'

import { emptyUsageTotals, addUsage as add } from './usage-totals'
export { emptyUsageTotals } from './usage-totals'

function inProject(cwd: string, project: Project) { const p = relative(project.path, cwd); return !p || p !== '..' && !p.startsWith('../') && !p.startsWith('..\\') && !isAbsolute(p) }
function sessionKey(agent: string, profile: string, nativeId: string) { return JSON.stringify([agent, profile, nativeId]) }
const MAX_USAGE_SPAN_DAYS = 3660
export function usageDays(query: UsageQuery, now: number, earliestDate?: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: query.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const date = (at: number) => { const parts = formatter.formatToParts(at); return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-') }
  const today = date(now)
  const buildSpan = (fromDate: string, toDate: string) => {
    const startMs = Date.parse(`${fromDate}T12:00:00Z`), endMs = Date.parse(`${toDate}T12:00:00Z`)
    const rawLength = Math.floor((endMs - startMs) / 86400000) + 1
    const length = Math.max(1, Math.min(MAX_USAGE_SPAN_DAYS, Number.isFinite(rawLength) ? rawLength : 1))
    const days = Array.from({ length }, (_, i) => new Date(endMs - (length - i - 1) * 86400000).toISOString().slice(0, 10))
    return { date, days, from: days[0]!, to: toDate }
  }
  if (query.date) return buildSpan(query.date, query.date)
  if (query.startDate && query.endDate) {
    const [fromDate, toDate] = query.startDate <= query.endDate ? [query.startDate, query.endDate] : [query.endDate, query.startDate]
    return buildSpan(fromDate, toDate)
  }
  if (query.days === 0) {
    const fromDate = earliestDate && earliestDate <= today ? earliestDate : today
    return buildSpan(fromDate, today)
  }
  const to = today, midnight = Date.parse(`${to}T12:00:00Z`)
  const length = query.days
  const days = Array.from({ length }, (_, i) => new Date(midnight - (length - i - 1) * 86400000).toISOString().slice(0, 10))
  return { date, days, from: days[0]!, to }
}

export function aggregateDashboard(query: UsageQuery, files: IndexedUsageFile[], runs: ReturnType<UsageStore['runs']>, sessions: Session[], projects: Project[], now = Date.now(), prices?: PricingData | null, options?: { rules?: readonly UsagePriceRule[]; observe?: (record: ResolvedUsageRecord) => void }): Omit<UsageDashboard, 'collectedAt'> {
  const allTime = query.days === 0 && !query.date && !(query.startDate && query.endDate)
  let earliestAt = Infinity
  if (allTime) {
    for (const file of files) for (const fact of file.facts) if (fact.at <= now && fact.at < earliestAt) earliestAt = fact.at
    for (const run of runs) if (run.endedAt <= now && run.endedAt < earliestAt) earliestAt = run.endedAt
  }
  const earliestFormatter = allTime && Number.isFinite(earliestAt)
    ? new Intl.DateTimeFormat('en-CA', { timeZone: query.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    : null
  const earliestDate = earliestFormatter
    ? (() => { const parts = earliestFormatter.formatToParts(earliestAt); return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-') })()
    : undefined
  const { date, days, from, to } = usageDays(query, now, earliestDate)
  const price = usagePricer(prices, options?.rules)
  const totals = emptyUsageTotals(), daily = new Map<string, UsageDay>(days.map(day => [day, { id: day, label: day, ...emptyUsageTotals(), models: [] }]))
  const priorEnd = allTime ? '' : new Date(Date.parse(`${from}T12:00:00Z`) - 86400000).toISOString().slice(0, 10)
  const priorStart = allTime ? '' : new Date(Date.parse(`${priorEnd}T12:00:00Z`) - (days.length - 1) * 86400000).toISOString().slice(0, 10)
  const previous = emptyUsageTotals(), projectModels = new Map<string, Map<string, UsageGroup>>()
  const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: query.timeZone, hour: '2-digit', hourCycle: 'h23' })
  const hour = (at: number) => Number(hourFormat.format(at))
  const currentToday = to === date(now) && days.length === 1, currentHour = hour(now)
  const hourly: UsageDay[] = Array.from({ length: 24 }, (_, h) => ({ id: `${to}T${String(h).padStart(2, '0')}`, label: `${String(h).padStart(2, '0')}:00`, ...emptyUsageTotals(), models: [] }))
  const addProjectModel = (map: Map<string, UsageGroup>, fact: UsageFact, source: string, cost: number | null) => {
    const model = fact.model ?? 'unknown', id = JSON.stringify([source, model])
    let row = map.get(id)
    if (!row) { row = { id, label: fact.model ?? t('未知模型'), source, model, ...emptyUsageTotals() }; map.set(id, row) }
    add(row, fact, cost)
  }
  const groups = { agents: new Map<string, UsageGroup>(), models: new Map<string, UsageGroup>(), projects: new Map<string, UsageGroup>(), sessions: new Map<string, UsageSession>() }
  const byNative = new Map<string, Session>(), bySession = new Map(sessions.map(s => [s.id, s]))
  for (const s of sessions) if (s.nativeId) byNative.set(sessionKey(s.agentId, s.profileId ?? '', s.nativeId), s)
  const indexed = new Map(files.filter(file => file.facts.some(fact => !fact.fallback)).map(file => [sessionKey(file.source.agent, file.source.profileId, file.nativeId), file]))
  const covered = new Set<string>(), seen = new Set<string>(), notices = new Set<string>(), detectedAgents = new Set<string>()
  const sourceProjects = new Map(files.filter(file => file.projectLabel).map(file => [sessionKey(file.source.agent, file.source.profileId, file.nativeId), file.projectLabel!]))
  const locations = new Map<string, { session: Session | undefined; projectId: string; projectName: string }>()
  function location(agent: string, profile: string, nativeId: string, cwd: string, path?: string) {
    const key = JSON.stringify([agent, profile, nativeId, cwd, path]), cached = locations.get(key)
    if (cached) return cached
    const session = byNative.get(sessionKey(agent, profile, nativeId)) ?? (path ? byNative.get(sessionKey(agent, profile, path)) : undefined)
    const label = sourceProjects.get(sessionKey(agent, profile, nativeId)), named = label ? projects.filter(project => project.name === label) : []
    const project = session ? projects.find(p => p.id === session.projectId) : cwd ? projects.filter(p => inProject(cwd, p)).sort((a, b) => b.path.length - a.path.length)[0] : named.length === 1 ? named[0] : undefined
    const value = { session, projectId: project?.id ?? `external:${usageHash(cwd ? normalize(cwd) : label ?? 'unknown')}`, projectName: project?.name ?? (basename(cwd) || label || t('未知项目')) }
    locations.set(key, value)
    return value
  }
  const queryAgents = query.agents?.length ? new Set(query.agents.map(canonicalUsageAgent)) : null
  const queryAgent = query.agent ? canonicalUsageAgent(query.agent) : ''
  function matches(agent: string, projectId: string, session?: Session) {
    const canonical = canonicalUsageAgent(agent)
    return (!queryAgents || queryAgents.has(canonical)) && (!queryAgent || queryAgent === canonical) && (!query.project || query.project === projectId) && (query.scope !== 'kona' || !!session)
  }
  function record(fact: UsageFact, agent: string, profile: string, cwd: string, path?: string) {
    if (fact.at > now) return
    const factDate = date(fact.at), day = daily.get(factDate)
    const inPrevious = !allTime && factDate >= priorStart && factDate <= priorEnd
    if (!day && !inPrevious) return
    const { session, projectId, projectName } = location(agent, profile, fact.nativeId, cwd, path)
    if (!matches(agent, projectId, session)) return
    const detailSessionKey = sessionKey(agent, profile, fact.nativeId)
    if (query.model && query.model !== (fact.model ?? 'unknown') || query.session && query.session !== detailSessionKey || query.hour !== undefined && hour(fact.at) !== query.hour) return
    const identity = sessionKey(agent.startsWith('workbuddy') ? 'workbuddy' : agent, profile, fact.id)
    if (seen.has(identity)) return
    seen.add(identity)
    const cost = price(fact, agent)
    if (inPrevious) {
      if (!currentToday || hour(fact.at) <= currentHour) add(previous, fact, cost)
      return
    }
    if (!day) return
    options?.observe?.({ fact, cost, agent, profile, projectId, project: projectName, sessionKey: detailSessionKey, sessionId: session?.id ?? null, sessionLabel: session?.title ?? `${USAGE_AGENT_LABELS[agent] ?? agent} · ${projectName}`, path: path ?? '' })
    add(totals, fact, cost); add(day, fact, cost)
    if (factDate === to) {
      const row = hourly[hour(fact.at)]!
      add(row, fact, cost)
      let model = row.models.find(model => model.id === (fact.model ?? 'unknown'))
      if (!model) { model = { id: fact.model ?? 'unknown', label: fact.model ?? t('未知模型'), ...emptyUsageTotals() }; row.models.push(model) }
      add(model, fact, cost)
    }
    let projectBreakdown = projectModels.get(projectId)
    if (!projectBreakdown) { projectBreakdown = new Map(); projectModels.set(projectId, projectBreakdown) }
    addProjectModel(projectBreakdown, fact, agent, cost)
    const modelId = fact.model ?? 'unknown'
    let dailyModel = day.models.find(model => model.id === modelId)
    if (!dailyModel) { dailyModel = { id: modelId, label: fact.model ?? t('未知模型'), ...emptyUsageTotals() }; day.models.push(dailyModel) }
    add(dailyModel, fact, cost)
    for (const [kind, id, label] of [['agents', agent, USAGE_AGENT_LABELS[agent] ?? agent], ['models', fact.model ?? 'unknown', fact.model ?? t('未知模型')], ['projects', projectId, projectName]] as const) {
      let group = groups[kind].get(id)
      if (!group) { group = { id, label, ...emptyUsageTotals() }; groups[kind].set(id, group) }
      add(group, fact, cost)
    }
    const id = session?.id ?? sessionKey(agent, profile, fact.nativeId)
    let group = groups.sessions.get(id)
    if (!group) { group = { id, label: session?.title ?? `${USAGE_AGENT_LABELS[agent] ?? agent} · ${projectName}`, agent, project: projectName, sessionId: session?.id ?? null, updatedAt: fact.at, ...emptyUsageTotals() }; groups.sessions.set(id, group) }
    group.updatedAt = Math.max(group.updatedAt, fact.at); add(group, fact, cost)
  }
  const detailed = new Set(files.filter(file => file.facts.some(fact => !fact.fallback)).map(file => sessionKey(file.source.agent.startsWith('workbuddy') ? 'workbuddy' : file.source.agent, file.source.profileId, file.nativeId)))
  const codexLifetime = new Map<string, number>()
  for (const file of files) if (file.source.agent === 'codex' && file.facts.some(fact => !fact.fallback)) {
    const key = sessionKey('codex', file.source.profileId, file.nativeId)
    codexLifetime.set(key, Math.max(codexLifetime.get(key) ?? 0, file.nativeTotal ?? file.facts.reduce((sum, fact) => sum + (fact.tokens?.total ?? 0), 0)))
  }
  // A copied Codex fork contributes only events absent from its explicitly named ancestors.
  // Missing ancestry cannot safely be guessed from event counts or timestamps.
  for (const file of files) {
    if (file.source.agent !== 'codex' && file.facts.every(fact => fact.fallback) && detailed.has(sessionKey(file.source.agent.startsWith('workbuddy') ? 'workbuddy' : file.source.agent, file.source.profileId, file.nativeId))) continue
    const { source } = file, inherited = new Set<string>(), ancestors = new Set<string>()
    let parent = file.parentId, unresolved = false
    while (parent) {
      const key = sessionKey(source.agent, source.profileId, parent)
      if (ancestors.has(key) || ancestors.size > 100) { unresolved = true; break }
      ancestors.add(key)
      const ancestor = indexed.get(key)
      if (!ancestor) { unresolved = true; break }
      for (const fact of ancestor.facts) if (fact.signature) inherited.add(fact.signature)
      parent = ancestor.parentId
    }
    if (unresolved) { notices.add(t('部分分叉会话缺少父记录，尚未计入原生用量')); continue }
    for (const issue of file.issues) notices.add(`${USAGE_AGENT_LABELS[source.agent]}：${issue}`)
    if (!file.facts.length) continue
    const linked = location(source.agent, source.profileId, file.nativeId, file.cwd, file.path).session
    if (query.scope !== 'kona' || linked) detectedAgents.add(canonicalUsageAgent(source.agent))
    if (linked) covered.add(linked.id)
    covered.add(sessionKey(source.agent, source.profileId, file.nativeId))
    covered.add(sessionKey(source.agent, source.profileId, file.path))
    for (const fact of file.facts) if (!fact.signature || !inherited.has(fact.signature)) {
      if (source.agent === 'codex' && fact.fallback && fact.totalOnly) {
        const gap = Math.max(0, fact.totalOnly - (codexLifetime.get(sessionKey('codex', source.profileId, file.nativeId)) ?? 0))
        if (gap) record({ ...fact, totalOnly: gap }, source.agent, source.profileId, file.cwd, file.path)
      } else record(fact, source.agent, source.profileId, file.cwd, file.path)
    }
  }
  let runCount = 0, executionMs = 0
  for (const run of runs) {
    const session = bySession.get(run.sessionId)
    if (!session || run.endedAt > now) continue
    detectedAgents.add(canonicalUsageAgent(session.agentId))
    if (!(daily.has(date(run.endedAt)) || !allTime && date(run.endedAt) >= priorStart && date(run.endedAt) <= priorEnd) || !matches(session.agentId, session.projectId, session)) continue
    if (daily.has(date(run.endedAt))) { runCount++; executionMs += Math.max(0, run.endedAt - run.startedAt) }
    if (covered.has(session.id) || session.nativeId && covered.has(sessionKey(session.agentId, session.profileId ?? '', session.nativeId))) continue
    const t = run.summary?.tokens
    const measured = t ? tokens(t.input, t.output, t.cacheRead, t.cacheWrite, false, t.total) : null
    // Old runs do not retain their actual model. Never backfill it from a session's current selection.
    const nativeId = session.nativeId ?? `kona:${session.id}`
    byNative.set(sessionKey(session.agentId, session.profileId ?? '', nativeId), session)
    locations.clear()
    record({ id: `run:${run.id}`, nativeId, at: run.endedAt, model: null, tokens: measured, requests: null }, session.agentId, session.profileId ?? '', session.cwd)
    if (run.summary?.tokenScope === 'main') notices.add(t('部分运行统计只包含主调用，子 Agent 用量未确认'))
  }
  const sorted = (map: Map<string, UsageGroup>) => [...map.values()].sort((a, b) => b.tokens - a.tokens || a.label.localeCompare(b.label))
  for (const day of daily.values()) day.models.sort((a, b) => b.tokens - a.tokens || a.label.localeCompare(b.label))
  const sessionRows = [...groups.sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  return { query, from, to, totals, hourly, comparison: { previous, from: priorStart, to: priorEnd }, projectModels: Object.fromEntries([...projectModels].map(([id, rows]) => [id, sorted(rows)])), daily: [...daily.values()], agents: sorted(groups.agents), models: sorted(groups.models), projects: sorted(groups.projects), sessions: sessionRows.slice(0, 100), availableAgents: [...detectedAgents].sort(), runs: runCount, executionMs, priceVersion: PRICE_VERSION, notices: [...notices] }
}

export class UsageDashboardService {
  private collector: UsageCollector
  private pricing: UsagePricing
  private external: ExternalUsageCollector
  private rules: UsagePriceRules
  private detailCache = new UsageDetailCache()
  private rootsCache: { key: string; at: number; roots: UsageRoot[] } | null = null
  constructor(private store: Store, private profiles: AgentProfiles, private rootProvider?: () => UsageRoot[]) { this.collector = new UsageCollector(store.usage); this.pricing = new UsagePricing(store.home); this.rules = new UsagePriceRules(store); this.external = new ExternalUsageCollector(store.usage, store.home, rootProvider || process.env.KONA_TEST_MODE === '1' ? [] : undefined) }
  get active() { return this.collector.active || this.pricing.active || this.external.active }
  private roots() {
    if (this.rootProvider) return this.rootProvider()
    const profiles = this.profiles.allForUsage(), key = JSON.stringify(profiles)
    if (!this.rootsCache || this.rootsCache.key !== key || Date.now() - this.rootsCache.at >= 30000) this.rootsCache = { key, at: Date.now(), roots: usageRoots(this.store.home, profiles) }
    return this.rootsCache.roots
  }
  async read(query: UsageQuery, refresh = false): Promise<UsageDashboard> {
    const roots = this.roots()
    // Cached queries remain usable while any local or remote source is refreshing.
    await this.pricing.load()
    if (refresh) await Promise.all([this.collector.refresh(roots, true), this.external.refresh(true), this.pricing.refresh()])
    const sources = this.store.usage.statuses([...roots, ...this.external.roots])
    const updated = sources.flatMap(s => s.updatedAt === null ? [] : [s.updatedAt])
    return { ...aggregateDashboard(query, [...this.store.usage.files(roots), ...this.external.files()], this.store.usage.runs(), this.store.sessions(), this.store.projects(), Date.now(), this.pricing.data, { rules: this.rules.rules }), priceVersion: this.pricing.version, collectedAt: updated.length ? Math.max(...updated) : null }
  }
  async details(input: UsageDetailInput) {
    await this.pricing.load()
    const roots = this.roots(), sessions = this.store.sessions(), projects = this.store.projects(), runs = this.store.usage.runs()
    const revision = usageHash([this.store.usage.revision, roots.map(root => root.id), this.rules.revision, this.pricing.revision, sessions, projects, runs])
    return this.detailCache.read(input, revision, this.pricing.data, this.rules.rules, this.pricing.version, observe => aggregateDashboard(input.query, [...this.store.usage.files(roots), ...this.external.files()], runs, sessions, projects, Date.now(), this.pricing.data, { rules: this.rules.rules, observe }))
  }
  async priceSettings() {
    await this.pricing.load()
    return { revision: this.priceRevision(), rules: this.rules.rules, models: [...new Set([...Object.keys(builtinPricing.exact), ...Object.keys(this.pricing.data?.exact ?? {})])].sort(), priceVersion: this.pricing.version }
  }
  private priceRevision() { return usageHash([this.rules.revision, this.pricing.data, PRICE_VERSION]) }
  async previewPrice(rule: UsagePriceRule, remove: boolean, query: UsageQuery): Promise<UsagePricePreview> {
    await this.pricing.load()
    const next = this.rules.changed(rule, remove, this.pricing.data), before = usagePricer(this.pricing.data, this.rules.rules), after = usagePricer(this.pricing.data, next)
    const report: UsagePricePreview = { records: 0, tokens: 0, before: 0, after: 0, beforeUnpriced: 0, afterUnpriced: 0, revision: this.priceRevision(), query, rule, remove }
    const matchedQuery: UsageQuery = { ...query, model: undefined }
    aggregateDashboard(matchedQuery, [...this.store.usage.files(this.roots()), ...this.external.files()], this.store.usage.runs(), this.store.sessions(), this.store.projects(), Date.now(), this.pricing.data, { rules: this.rules.rules, observe: record => {
      if (record.fact.model?.trim().toLowerCase() !== rule.model.trim().toLowerCase() || rule.source && rule.source !== record.agent) return
      const tokens = record.fact.tokens?.total ?? record.fact.totalOnly ?? 0, a = before(record.fact, record.agent), b = after(record.fact, record.agent)
      report.records++; report.tokens += tokens; report.before += a ?? 0; report.after += b ?? 0
      if (a === null) report.beforeUnpriced += tokens; if (b === null) report.afterUnpriced += tokens
    } })
    return report
  }
  async savePrice(rule: UsagePriceRule, remove: boolean, revision: string) {
    await this.pricing.load()
    if (revision !== this.priceRevision()) throw new Error(t('价格表或计价设置已变化，请重新预览后保存。'))
    this.rules.save(rule, remove, this.rules.revision, this.pricing.data); this.detailCache.clear()
  }
  async close() { this.detailCache.clear(); await Promise.all([this.collector.close(), this.pricing.close(), this.external.close()]) }
}
