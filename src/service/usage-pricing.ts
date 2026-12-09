import snapshot from './usage-prices.json'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { UsageFact } from '../shared/usage-dashboard'
export const PRICE_VERSION = snapshot.version
export interface Rate { input?: number; output?: number; cache_read?: number; cache_write?: number }
export interface PricingData { exact: Record<string, Rate>; alias?: Record<string, string>; fuzzy?: { match: string; ref: string }[]; sourceAlias?: Record<string, Record<string, string>> }
export const builtinPricing: PricingData = snapshot
const PRICING_URL = 'https://api.juejin.cn/aiusage_api/functions/tud-pricing'

export function validatePricing(raw: unknown): PricingData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('价格表格式无效')
  const v = raw as PricingData
  if (!v.exact || typeof v.exact !== 'object' || Array.isArray(v.exact) || Object.keys(v.exact).length > 20000) throw new Error('价格表条目无效')
  const exact: Record<string, Rate> = Object.create(null)
  for (const [key, input] of Object.entries(v.exact)) {
    if (!key || key.length > 500 || !input || typeof input !== 'object' || Array.isArray(input)) throw new Error('价格条目无效')
    const rate: Rate = {}
    for (const field of ['input', 'output', 'cache_read', 'cache_write'] as const) {
      const n = input[field]
      if (n !== undefined) { if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1e6) throw new Error('价格数值无效'); rate[field] = n }
    }
    exact[key.toLowerCase()] = rate
  }
  const map = (raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('价格别名无效')
    const result: Record<string, string> = Object.create(null)
    for (const [key, value] of Object.entries(raw)) { if (key.length > 500 || typeof value !== 'string' || value.length > 500) throw new Error('价格别名无效'); result[key.toLowerCase()] = value.toLowerCase() }
    return result
  }
  const result: PricingData = { exact }
  if (v.alias) result.alias = map(v.alias)
  if (v.sourceAlias) { result.sourceAlias = Object.create(null); for (const [key, value] of Object.entries(v.sourceAlias)) result.sourceAlias![key] = map(value) }
  if (v.fuzzy) { if (!Array.isArray(v.fuzzy) || v.fuzzy.length > 10000) throw new Error('价格匹配表无效'); result.fuzzy = v.fuzzy.map(row => { if (!row || typeof row.match !== 'string' || typeof row.ref !== 'string' || row.match.length > 500 || row.ref.length > 500) throw new Error('价格匹配表无效'); return { match: row.match.toLowerCase(), ref: row.ref.toLowerCase() } }) }
  return result
}
const normalizedBuiltin = validatePricing(builtinPricing)
// WorkBuddy's compact model ID also appears through DSH routing. Keep this
// explicit alias outside the upstream price snapshot so rate updates still apply.
const modelAliases: Record<string, string> = {
  'hy4flash-free': 'tencent/hy4-flash',
  'workbuddy/hy4flash-free': 'tencent/hy4-flash',
}
export function lookupRate(model: string, source = '', overlay?: PricingData | null): Rate | null {
  let name = model.trim().toLowerCase()
  if (source === 'claude') name = name.replace(/\([^)]*\)/g, '').trim().replace(/^(claude-(?:sonnet|opus|haiku)-\d+)\.(\d+)/, '$1-$2')
  const lookup = (table: PricingData) => {
    const get = (key: string) => Object.hasOwn(table.exact, key) ? table.exact[key] : Object.hasOwn(normalizedBuiltin.exact, key) ? normalizedBuiltin.exact[key] : undefined
    if (Object.hasOwn(table.exact, name)) return table.exact[name]!
    const sourceAlias = table.sourceAlias?.[source], alias = sourceAlias && Object.hasOwn(sourceAlias, name) ? sourceAlias[name] : table.alias && Object.hasOwn(table.alias, name) ? table.alias[name] : Object.hasOwn(modelAliases, name) ? modelAliases[name] : null
    if (alias && get(alias)) return get(alias)!
    const bare = name.split('/').at(-1)!, normalized = bare.replace(/-(?:xhigh|high|medium|low)(?:-fast)?$/, '')
    for (const candidate of [bare, normalized]) {
      if (Object.hasOwn(table.exact, candidate)) return table.exact[candidate]!
      const keys = Object.keys(table.exact).filter(key => key.endsWith(`/${candidate}`)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
      if (keys[0]) return table.exact[keys[0]]!
    }
    for (const row of table.fuzzy ?? []) if (name.includes(row.match) && get(row.ref)) return get(row.ref)!
    return null
  }
  return overlay && lookup(overlay) || lookup(normalizedBuiltin)
}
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

/** Rates are immutable for one aggregation. Keep model/source lookup out of the fact loop. */
export function usagePricer(prices?: PricingData | null) {
  const rates = new Map<string, Rate | null>()
  return (fact: UsageFact, source: string) => {
    if (!fact.model || !fact.tokens || fact.reportedCostUsd !== undefined) return usageCost(fact, source, prices)
    const key = JSON.stringify([source, fact.model])
    if (!rates.has(key)) rates.set(key, lookupRate(fact.model, source, prices))
    return usageCost(fact, source, prices, rates.get(key)!)
  }
}

export class UsagePricing {
  private overlay: PricingData | null = null
  private checkedAt = 0
  private loading: Promise<void> | null = null
  private controller = new AbortController()
  private pending: Promise<void> | null = null
  private savedAt: number | null = null
  constructor(private home: string, private fetcher = fetch) {}
  get active() { return this.pending !== null }
  get data() { return this.overlay }
  get version() { return this.savedAt ? `${PRICE_VERSION} · 更新 ${new Date(this.savedAt).toISOString().slice(0, 10)}` : PRICE_VERSION }
  load() {
    return this.loading ??= (async () => {
      try { const cached = JSON.parse(await readFile(join(this.home, 'usage-pricing.json'), 'utf8')); this.overlay = validatePricing(cached.data); this.savedAt = cached.at } catch { /* builtin fallback */ }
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
        if (!response.ok || Number(response.headers.get('content-length')) > 4 * 1024 * 1024) return
        const reader = response.body?.getReader(); if (!reader) return
        const parts: Uint8Array[] = []; let size = 0
        try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 4 * 1024 * 1024) throw new Error('价格表过大'); parts.push(value) } } finally { await reader.cancel().catch(() => {}) }
        const data = validatePricing(JSON.parse(Buffer.concat(parts).toString('utf8'))), at = Date.now()
        const path = join(this.home, 'usage-pricing.json')
        await writeFile(`${path}.tmp`, JSON.stringify({ at, data }), { mode: 0o600 }); await rename(`${path}.tmp`, path)
        this.overlay = data; this.savedAt = at
      } catch { /* Network/validation failure leaves the last valid price snapshot intact. */ }
    })().finally(() => { this.pending = null })
    return this.pending
  }
  async close() { this.controller.abort(); await this.pending }
}
