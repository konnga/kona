import { t } from '@kona/shared/i18n'
import snapshot from './usage-prices.json'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { UsageFact, UsagePriceExplanation, UsagePriceRule, UsageRate } from '@kona/shared/usage-dashboard'
const snapshotDate = typeof snapshot._meta?.generated_at === 'string' ? snapshot._meta.generated_at.slice(0, 10) : null
export const PRICE_VERSION = t('内置价格快照{0}', { 0: snapshotDate ? ` · ${snapshotDate}` : '' })
export type Rate = UsageRate
export interface PricingData { exact: Record<string, Rate>; alias?: Record<string, string>; fuzzy?: { match: string; ref: string }[]; sourceAlias?: Record<string, Record<string, string>> }
export const builtinPricing: PricingData = snapshot
const PRICING_URL = 'https://models.dev/api.json'

export function validatePricing(raw: unknown): PricingData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(t('价格表格式无效'))
  const v = raw as PricingData
  if (!v.exact || typeof v.exact !== 'object' || Array.isArray(v.exact) || Object.keys(v.exact).length > 20000) throw new Error(t('价格表条目无效'))
  const exact: Record<string, Rate> = Object.create(null)
  for (const [key, input] of Object.entries(v.exact)) {
    if (!key || key.length > 500 || !input || typeof input !== 'object' || Array.isArray(input)) throw new Error(t('价格条目无效'))
    const rate: Rate = {}
    for (const field of ['input', 'output', 'cache_read', 'cache_write'] as const) {
      const n = input[field]
      if (n !== undefined) { if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1e6) throw new Error(t('价格数值无效')); rate[field] = n }
    }
    exact[key.toLowerCase()] = rate
  }
  const map = (raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(t('价格别名无效'))
    const result: Record<string, string> = Object.create(null)
    for (const [key, value] of Object.entries(raw)) { if (key.length > 500 || typeof value !== 'string' || value.length > 500) throw new Error(t('价格别名无效')); result[key.toLowerCase()] = value.toLowerCase() }
    return result
  }
  const result: PricingData = { exact }
  if (v.alias) result.alias = map(v.alias)
  if (v.sourceAlias) { result.sourceAlias = Object.create(null); for (const [key, value] of Object.entries(v.sourceAlias)) result.sourceAlias![key] = map(value) }
  if (v.fuzzy) { if (!Array.isArray(v.fuzzy) || v.fuzzy.length > 10000) throw new Error(t('价格匹配表无效')); result.fuzzy = v.fuzzy.map(row => { if (!row || typeof row.match !== 'string' || typeof row.ref !== 'string' || row.match.length > 500 || row.ref.length > 500) throw new Error(t('价格匹配表无效')); return { match: row.match.toLowerCase(), ref: row.ref.toLowerCase() } }) }
  return result
}
const normalizedBuiltin = validatePricing(builtinPricing)
const modelDevProviders = new Set(Object.keys(normalizedBuiltin.exact).flatMap(key => {
  const slash = key.indexOf('/')
  return slash > 0 ? [key.slice(0, slash)] : []
}))
const nonTokenModels = /(?:audio|video|image|embedding|(?:^|[-_/])embed(?:$|[-_/])|tts|stt|transcri(?:be|ption)|moderation|realtime)/i
/** Project the public Models.dev catalog onto the provider namespaces in Kona's curated snapshot. */
export function modelsDevPricing(raw: unknown): PricingData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(t('Models.dev 目录格式无效'))
  const providers = Object.entries(raw as Record<string, unknown>)
  if (!providers.length || providers.length > 1000) throw new Error(t('Models.dev 服务商目录无效'))
  const exact: Record<string, Rate> = Object.create(null), bare = new Map<string, Rate | null>()
  let modelCount = 0, pricedCount = 0
  for (const [providerId, value] of providers) {
    if (!modelDevProviders.has(providerId.toLowerCase())) continue
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(t('Models.dev 服务商格式无效'))
    const models = (value as { models?: unknown }).models
    if (!models || typeof models !== 'object' || Array.isArray(models)) throw new Error(t('Models.dev 型号目录无效'))
    const entries = Object.entries(models as Record<string, unknown>)
    modelCount += entries.length
    if (modelCount > 20000) throw new Error(t('Models.dev 型号数量超出限制'))
    for (const [modelId, value] of entries) {
      if (!value || typeof value !== 'object' || Array.isArray(value) || !modelId || modelId.length > 500) continue
      const model = value as { name?: unknown; family?: unknown; cost?: unknown }
      if (nonTokenModels.test(`${modelId} ${typeof model.name === 'string' ? model.name : ''} ${typeof model.family === 'string' ? model.family : ''}`)) continue
      if (!model.cost || typeof model.cost !== 'object' || Array.isArray(model.cost)) continue
      const cost = model.cost as Record<string, unknown>
      if (typeof cost.input !== 'number' || typeof cost.output !== 'number') continue
      const rate: Rate = { input: cost.input, output: cost.output }
      if (cost.cache_read !== undefined && cost.cache_read !== null) rate.cache_read = cost.cache_read as number
      if (cost.cache_write !== undefined && cost.cache_write !== null) rate.cache_write = cost.cache_write as number
      exact[`${providerId}/${modelId}`] = rate
      const bareId = modelId.toLowerCase()
      if (!bareId.includes('/')) bare.set(bareId, bare.has(bareId) ? null : rate)
      pricedCount++
    }
  }
  if (pricedCount < 100) throw new Error(t('Models.dev 可计价型号不足'))
  for (const [modelId, rate] of bare) if (rate) exact[modelId] = rate
  return validatePricing({ exact })
}
// WorkBuddy's compact model ID also appears through DSH routing. Keep this
// explicit alias outside the upstream price snapshot so rate updates still apply.
const modelAliases: Record<string, string> = {
  'hy4flash-free': 'tencent/hy4-flash',
  'workbuddy/hy4flash-free': 'tencent/hy4-flash',
  'hy4.1-flash-free': 'tencent/hy4.1-flash',
  'workbuddy/hy4.1-flash-free': 'tencent/hy4.1-flash',
  'tencent/hy4.1-flash-free': 'tencent/hy4.1-flash',
  'orchestrator-neon': 'google/gemini-4-neon',
  'orchestrator-carbon': 'google/gemini-4-carbon',
  'gemini-pro-orchestrator-neon': 'google/gemini-4-neon',
  'gemini-pro-orchestrator': 'google/gemini-4-carbon',
  'gemini-neon': 'google/gemini-4-neon',
  'gemini-carbon': 'google/gemini-4-carbon',
  'gemini-hydrogen': 'google/gemini-4-hydrogen',
}
const sourceModelAliases: Record<string, Record<string, string>> = {
  antigravity: {
    orchestrator: 'google/gemini-4-neon',
  },
}
export interface PriceMatch { rate: Rate; model: string; origin: 'builtin' | 'remote' | 'custom' }
export function matchPrice(model: string, source = '', overlay?: PricingData | null): PriceMatch | null {
  let name = model.trim().toLowerCase()
  if (source === 'claude') name = name.replace(/\([^)]*\)/g, '').trim().replace(/^(claude-(?:sonnet|opus|haiku)-\d+)\.(\d+)/, '$1-$2')
  const lookup = (table: PricingData, origin: 'builtin' | 'remote'): PriceMatch | null => {
    const get = (key: string): PriceMatch | null => Object.hasOwn(table.exact, key) ? { rate: table.exact[key]!, model: key, origin } : Object.hasOwn(normalizedBuiltin.exact, key) ? { rate: normalizedBuiltin.exact[key]!, model: key, origin: 'builtin' } : null
    if (Object.hasOwn(table.exact, name)) return get(name)
    const sourceAlias = table.sourceAlias?.[source], builtinSourceAlias = Object.hasOwn(sourceModelAliases, source) ? sourceModelAliases[source] : undefined
    const alias = sourceAlias && Object.hasOwn(sourceAlias, name) ? sourceAlias[name] : builtinSourceAlias && Object.hasOwn(builtinSourceAlias, name) ? builtinSourceAlias[name] : table.alias && Object.hasOwn(table.alias, name) ? table.alias[name] : Object.hasOwn(modelAliases, name) ? modelAliases[name] : null
    if (alias && get(alias)) return get(alias)
    const bare = name.split('/').at(-1)!, normalized = bare.replace(/-(?:xhigh|high|medium|low)(?:-fast)?$/, '')
    for (const candidate of [bare, normalized]) {
      if (Object.hasOwn(table.exact, candidate)) return get(candidate)
      const keys = Object.keys(table.exact).filter(key => key.endsWith(`/${candidate}`)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
      if (origin === 'remote' && keys.length > 1) continue
      if (keys[0]) return get(keys[0])
    }
    for (const row of table.fuzzy ?? []) if (name.includes(row.match) && get(row.ref)) return get(row.ref)
    return null
  }
  return overlay && lookup(overlay, 'remote') || lookup(normalizedBuiltin, 'builtin')
}
export function lookupRate(model: string, source = '', overlay?: PricingData | null): Rate | null { return matchPrice(model, source, overlay)?.rate ?? null }
export function usageCost(fact: UsageFact, source = '', overlay?: PricingData | null, resolvedRate?: Rate | null): number | null {
  if (typeof fact.reportedCostUsd === 'number' && Number.isFinite(fact.reportedCostUsd) && fact.reportedCostUsd >= 0) return fact.reportedCostUsd
  // Codex's lifetime ledger only records an unsplit token gap. When the ledger
  // still identifies its model, match Codex's input-equivalent estimate while
  // keeping the gap visibly unclassified in the token breakdown.
  if (fact.totalOnly !== undefined) {
    if (source !== 'codex' || !fact.model) return null
    const rate = resolvedRate === undefined ? lookupRate(fact.model, source, overlay) : resolvedRate
    return rate?.input === undefined ? null : fact.totalOnly * rate.input / 1e6
  }
  if (!fact.model || !fact.tokens) return null
  const rate = resolvedRate === undefined ? lookupRate(fact.model, source, overlay) : resolvedRate, t = fact.tokens
  if (!rate || t.cacheRead === null || t.cacheWrite === null || t.cacheRead + t.cacheWrite > t.input) return null
  if (t.cacheRead > 0 && rate.cache_read === undefined || t.cacheWrite > 0 && rate.cache_write === undefined) return null
  // Standard-price equivalent. The cache-write table uses the provider's default TTL.
  const write = fact.cacheWriteHour != null && fact.model.includes('claude')
    ? (t.cacheWrite - fact.cacheWriteHour) * (rate.cache_write ?? 0) + fact.cacheWriteHour * (rate.input ?? 0) * 2
    : t.cacheWrite * (rate.cache_write ?? 0)
  if (write < 0) return null
  return ((t.input - t.cacheRead - t.cacheWrite) * (rate.input ?? 0) + t.output * (rate.output ?? 0) + t.cacheRead * (rate.cache_read ?? 0) + write) / 1e6
}

/** A query shares one resolution per source/model; explanations are created only for visible records. */
export function createUsagePricer(prices?: PricingData | null, rules: readonly UsagePriceRule[] = []) {
  const matches = new Map<string, PriceMatch | null>(), custom = new Set<string>()
  const ruleMap = new Map(rules.map(rule => [JSON.stringify([rule.source, rule.model.toLowerCase()]), rule]))
  const resolve = (model: string | null, source: string) => {
    if (!model) return null
    const key = JSON.stringify([source, model.trim().toLowerCase()])
    if (!matches.has(key)) {
      const rule = ruleMap.get(key) ?? ruleMap.get(JSON.stringify(['', model.trim().toLowerCase()]))
      if (rule) custom.add(key)
      matches.set(key, rule?.rate ? { rate: rule.rate, model: rule.model, origin: 'custom' } : matchPrice(rule?.target ?? model, source, prices))
    }
    return matches.get(key)!
  }
  const cost = (fact: UsageFact, source: string) => usageCost(fact, source, prices, resolve(fact.model, source)?.rate ?? null)
  const explain = (fact: UsageFact, source: string): UsagePriceExplanation => {
    const reported = typeof fact.reportedCostUsd === 'number' && Number.isFinite(fact.reportedCostUsd) && fact.reportedCostUsd >= 0
    const match = reported ? null : resolve(fact.model, source), amount = cost(fact, source)
    const customized = fact.model && custom.has(JSON.stringify([source, fact.model.trim().toLowerCase()]))
    const reason = amount !== null ? null : !fact.model ? t('原始记录未提供模型') : !match ? t('未匹配到模型价格') : fact.totalOnly !== undefined ? t('累计总量缺少可计价分类') : !fact.tokens ? t('原始记录缺少用量') : fact.tokens.cacheRead === null || fact.tokens.cacheWrite === null ? t('缓存分类不完整') : t('该缓存类别缺少单价')
    return { costUsd: amount, basis: reported ? 'reported' : amount === null ? 'unknown' : fact.totalOnly !== undefined ? 'ledger' : customized ? 'custom' : 'model', model: fact.model, matchedModel: match?.model ?? null, rate: match?.rate ?? null, origin: match?.origin ?? null, reason }
  }
  return { cost, explain }
}
export function usagePricer(prices?: PricingData | null, rules: readonly UsagePriceRule[] = []) { return createUsagePricer(prices, rules).cost }

export class UsagePricing {
  revision = 0
  private overlay: PricingData | null = null
  private checkedAt = 0
  private loading: Promise<void> | null = null
  private controller = new AbortController()
  private pending: Promise<void> | null = null
  private savedAt: number | null = null
  constructor(private home: string, private fetcher = fetch) {}
  get active() { return this.pending !== null }
  get data() { return this.overlay }
  get version() { return this.savedAt ? t('models.dev · 更新 {0}', { 0: new Date(this.savedAt).toISOString().slice(0, 10) }) : PRICE_VERSION }
  load() {
    return this.loading ??= (async () => {
      try {
        const cached = JSON.parse(await readFile(join(this.home, 'usage-pricing.json'), 'utf8'))
        // Ignore legacy response caches; only direct Models.dev snapshots are current.
        if (cached.source !== 'models.dev' || !Number.isSafeInteger(cached.at) || cached.at <= 0) return
        this.overlay = validatePricing(cached.data); this.savedAt = cached.at; this.revision++
      } catch { /* builtin fallback */ }
    })()
  }
  async refresh() {
    await this.load()
    if (this.pending) return this.pending
    if (Date.now() - this.checkedAt < 3600000 || this.controller.signal.aborted) return
    this.checkedAt = Date.now()
    this.pending = (async () => {
      try {
        const response = await this.fetcher(PRICING_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.any([this.controller.signal, AbortSignal.timeout(4000)]), redirect: 'error' })
        if (!response.ok || Number(response.headers.get('content-length')) > 8 * 1024 * 1024) return
        const reader = response.body?.getReader(); if (!reader) return
        const parts: Uint8Array[] = []; let size = 0
        try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 8 * 1024 * 1024) throw new Error(t('价格表过大')); parts.push(value) } } finally { await reader.cancel().catch(() => {}) }
        const data = modelsDevPricing(JSON.parse(Buffer.concat(parts).toString('utf8'))), at = Date.now()
        const path = join(this.home, 'usage-pricing.json')
        await writeFile(`${path}.tmp`, JSON.stringify({ source: 'models.dev', at, data }), { mode: 0o600 }); await rename(`${path}.tmp`, path)
        this.overlay = data; this.savedAt = at; this.revision++
      } catch { /* Network/validation failure leaves the last valid price snapshot intact. */ }
    })().finally(() => { this.pending = null })
    return this.pending
  }
  async close() { this.controller.abort(); await this.pending }
}
