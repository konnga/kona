import { t } from '../shared/i18n'
import { z } from 'zod'
import {
  PROVIDER_CAPABLE_AGENTS,
  compatibleAgentsForProtocol,
  isAllowedCustomEnvKey,
  isLocalProviderEndpoint,
  parseProviderProfileId,
  providerAppliesToAgent,
  validateProviderBaseUrl,
  validateProviderWebsiteUrl,
  type ClaudeModelMapping,
  type ModelProvider,
  type ModelProviderFetchResult,
  type ModelProviderModel,
  type ModelProviderProtocol,
  type ModelProviderTestResult,
} from '../shared/model-providers'
import type { AgentId } from '../shared/protocol'
import type { Store } from './store'

export { isAllowedCustomEnvKey }

const CONTROL_CHARS = /[\p{Cc}\p{Cf}]/u

export const modelProviderModelSchema = z.object({
  id: z.string().trim().min(1).max(200).refine(v => !CONTROL_CHARS.test(v), t('模型 ID 含有无效字符。')),
  name: z.string().trim().max(200).optional(),
  enabled: z.boolean().default(true),
  reasoning: z.boolean().optional(),
  contextWindow: z.number().int().min(1024).max(10_000_000).optional(),
  maxTokens: z.number().int().min(64).max(2_000_000).optional(),
}).strict()

export const claudeModelMappingSchema = z.object({
  haiku: z.string().trim().max(200).optional(),
  sonnet: z.string().trim().max(200).optional(),
  opus: z.string().trim().max(200).optional(),
  smallFast: z.string().trim().max(200).optional(),
}).strict()

export const customEnvSchema = z.record(z.string().min(1).max(64), z.string().max(2000))

export const providerProbeSchema = z.object({
  protocol: z.enum(['openai-responses', 'openai-completions', 'anthropic-messages']),
  baseUrl: z.string().trim().min(1).max(2000),
  apiKey: z.string().max(32768).optional(),
}).strict()

export type ProviderProbeTarget = z.infer<typeof providerProbeSchema>

export function normalizeProviderBaseUrl(raw: string): string {
  const error = validateProviderBaseUrl(raw)
  if (error) throw new Error(error)
  return new URL(raw.trim()).href.replace(/\/+$/, '')
}

export const storedModelProviderSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  presetId: z.string().trim().min(1).max(60).optional(),
  protocol: z.enum(['openai-responses', 'openai-completions', 'anthropic-messages']),
  baseUrl: z.string().trim().min(1).max(2000),
  // Accept legacy records; validation drops the mode before use or re-saving.
  authMode: z.enum(['api-key', 'auth-token']).optional(),
  enabled: z.boolean(),
  targetAgents: z.array(z.enum(['codex', 'claude', 'pi', 'dsh', 'workbuddy', 'workbuddy-ai'])).max(16).optional(),
  defaultModel: z.string().trim().max(200),
  models: z.array(modelProviderModelSchema).max(200),
  modelMapping: claudeModelMappingSchema.optional(),
  customEnv: customEnvSchema.optional(),
  websiteUrl: z.string().trim().max(2000).optional(),
  notes: z.string().trim().max(500).optional(),
  createdAt: z.number().finite(),
  updatedAt: z.number().finite(),
}).strict()

export interface StoredModelProvider {
  id: string
  name: string
  presetId?: string
  protocol: ModelProviderProtocol
  baseUrl: string
  enabled: boolean
  targetAgents: AgentId[]
  defaultModel: string
  models: ModelProviderModel[]
  modelMapping?: ClaudeModelMapping
  customEnv?: Record<string, string>
  websiteUrl?: string
  notes?: string
  createdAt: number
  updatedAt: number
}

export function validateStoredModelProvider(input: unknown, options: { strict?: boolean } = {}): StoredModelProvider {
  const value = storedModelProviderSchema.parse(input)
  const baseUrl = normalizeProviderBaseUrl(value.baseUrl)

  let websiteUrl: string | undefined
  if (value.websiteUrl) {
    const webError = validateProviderWebsiteUrl(value.websiteUrl)
    if (webError) throw new Error(webError)
    websiteUrl = new URL(value.websiteUrl).href
  }

  if (value.defaultModel && CONTROL_CHARS.test(value.defaultModel)) {
    throw new Error(t('默认模型名称含有无效字符。'))
  }

  const seen = new Set<string>()
  const models: ModelProviderModel[] = []
  for (const raw of value.models) {
    if (seen.has(raw.id)) continue
    seen.add(raw.id)
    models.push({
      id: raw.id,
      name: raw.name?.trim() || raw.id,
      enabled: raw.enabled,
      ...(raw.reasoning !== undefined ? { reasoning: raw.reasoning } : {}),
      ...(raw.contextWindow !== undefined ? { contextWindow: raw.contextWindow } : {}),
      ...(raw.maxTokens !== undefined ? { maxTokens: raw.maxTokens } : {}),
    })
  }

  let defaultModel = value.defaultModel.trim()
  if (defaultModel && !seen.has(defaultModel)) {
    models.unshift({ id: defaultModel, name: defaultModel, enabled: true })
    seen.add(defaultModel)
  }
  const hasEnabledModel = models.some(m => m.enabled)
  if (options.strict && !hasEnabledModel) {
    throw new Error(t('请至少启用一个模型。'))
  }
  if (!defaultModel || (hasEnabledModel && !models.some(m => m.id === defaultModel && m.enabled))) {
    defaultModel = models.find(m => m.enabled)?.id ?? models[0]?.id ?? ''
  }
  if (!defaultModel || !models.length) {
    throw new Error(t('请至少填写一个模型名称。'))
  }

  const compatible = compatibleAgentsForProtocol(value.protocol)
  const targetAgents: AgentId[] = value.targetAgents === undefined
    ? [...compatible]
    : [...new Set(value.targetAgents.filter(agent => compatible.includes(agent)))]
  if (options.strict && !targetAgents.length) {
    throw new Error(t('请至少选择一个适用 Agent。'))
  }

  let modelMapping: ClaudeModelMapping | undefined
  if (value.protocol === 'anthropic-messages' && value.modelMapping) {
    const clean: ClaudeModelMapping = {}
    for (const slot of ['haiku', 'sonnet', 'opus', 'smallFast'] as const) {
      const val = value.modelMapping[slot]?.trim()
      if (!val) continue
      if (CONTROL_CHARS.test(val)) throw new Error(t('模型映射名称含有无效字符。'))
      clean[slot] = val
    }
    if (Object.keys(clean).length) modelMapping = clean
  }

  let customEnv: Record<string, string> | undefined
  if (value.customEnv) {
    const entries = Object.entries(value.customEnv)
    if (entries.length > 32) throw new Error(t('自定义环境变量最多支持 32 项。'))
    const cleanEnv: Record<string, string> = {}
    for (const [rawKey, rawVal] of entries) {
      const k = rawKey.trim()
      if (!isAllowedCustomEnvKey(k)) {
        throw new Error(t('环境变量名「{0}」不合法或属于受保护系统变量。', { 0: k }))
      }
      if (/[\r\n\0]/.test(rawVal)) {
        throw new Error(t('环境变量「{0}」的值不能包含换行符。', { 0: k }))
      }
      cleanEnv[k] = rawVal
    }
    if (Object.keys(cleanEnv).length) customEnv = cleanEnv
  }

  return {
    id: value.id,
    name: value.name,
    ...(value.presetId !== undefined ? { presetId: value.presetId } : {}),
    protocol: value.protocol,
    baseUrl,
    enabled: value.enabled,
    targetAgents,
    defaultModel,
    models,
    ...(modelMapping ? { modelMapping } : {}),
    ...(customEnv ? { customEnv } : {}),
    ...(websiteUrl ? { websiteUrl } : {}),
    ...(value.notes ? { notes: value.notes } : {}),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}

function modelsUrls(protocol: ModelProviderProtocol, baseUrl: string): string[] {
  const normalized = baseUrl.replace(/\/+$/, '')
  if (normalized.endsWith('/models')) return [normalized]
  if (protocol === 'anthropic-messages') {
    if (normalized.endsWith('/v1')) return [`${normalized}/models`]
    return [`${normalized}/v1/models`, `${normalized}/models`]
  }
  if (normalized.endsWith('/v1')) return [`${normalized}/models`]
  return [`${normalized}/models`, `${normalized}/v1/models`]
}

function authHeaders(protocol: ModelProviderProtocol, apiKey: string | undefined): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (protocol === 'anthropic-messages') {
    headers['anthropic-version'] = '2023-06-01'
    if (apiKey) headers['x-api-key'] = apiKey
  } else if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`
  }
  return headers
}

function parseModelsPayload(payload: unknown): Array<{ id: string; name: string }> {
  const result = new Map<string, string>()
  const push = (id: unknown, name?: unknown) => {
    if (typeof id !== 'string') return
    const trimmed = id.trim()
    if (!trimmed || trimmed.length > 200 || CONTROL_CHARS.test(trimmed)) return
    const display = typeof name === 'string' && name.trim() && !CONTROL_CHARS.test(name.trim())
      ? name.trim().slice(0, 200)
      : trimmed
    if (!result.has(trimmed)) result.set(trimmed, display)
  }

  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>
    const list = Array.isArray(obj.data) ? obj.data : Array.isArray(obj.models) ? obj.models : Array.isArray(payload) ? payload : []
    for (const entry of list) {
      if (typeof entry === 'string') {
        push(entry)
      } else if (entry && typeof entry === 'object') {
        const item = entry as Record<string, unknown>
        push(item.id ?? item.model ?? item.name, item.display_name ?? item.displayName ?? item.name ?? item.id)
      }
      if (result.size >= 200) break
    }
  }
  return [...result.entries()].map(([id, name]) => ({ id, name }))
}

export class ModelProviders {
  private secrets = new Map<string, string>()
  private mutating: Promise<unknown> = Promise.resolve()

  constructor(private store: Store) {}

  private rawAll(): StoredModelProvider[] {
    const raw = this.store.setting('model-providers')
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const valid: StoredModelProvider[] = []
    for (const item of parsed) {
      try { valid.push(validateStoredModelProvider(item)) } catch { /* Skip corrupted entry. */ }
    }
    return valid
  }

  private boundCounts(): Map<string, number> {
    const counts = new Map<string, number>()
    for (const session of this.store.sessions()) {
      const parsed = parseProviderProfileId(session.profileId ?? '')
      if (parsed) counts.set(parsed.providerId, (counts.get(parsed.providerId) ?? 0) + 1)
    }
    return counts
  }

  private toPublic(item: StoredModelProvider, counts?: Map<string, number>): ModelProvider {
    const bound = counts ? (counts.get(item.id) ?? 0) : (this.boundCounts().get(item.id) ?? 0)
    return {
      ...item,
      hasApiKey: this.secrets.has(item.id),
      boundSessionCount: bound,
    }
  }

  list(): ModelProvider[] {
    const counts = this.boundCounts()
    return this.rawAll().map(item => this.toPublic(item, counts))
  }

  get(id: string): ModelProvider {
    const found = this.rawAll().find(item => item.id === id)
    if (!found) throw new Error(t('模型供应商不存在。'))
    return this.toPublic(found)
  }

  find(id: string): ModelProvider | null {
    const found = this.rawAll().find(item => item.id === id)
    return found ? this.toPublic(found) : null
  }

  forAgent(agentId: AgentId): ModelProvider[] {
    return this.list().filter(provider => providerAppliesToAgent(provider, agentId))
  }

  save(input: unknown): Promise<ModelProvider> {
    const job = this.mutating.then(() => this.saveOne(input))
    this.mutating = job.catch(() => {})
    return job
  }

  private saveOne(input: unknown): ModelProvider {
    const candidate = validateStoredModelProvider(input, { strict: true })
    const all = this.rawAll()
    const index = all.findIndex(item => item.id === candidate.id)
    if (index === -1 && all.length >= 100) {
      throw new Error(t('模型供应商数量已达到上限（100）。'))
    }
    if (index !== -1 && all[index]!.protocol !== candidate.protocol) {
      const bound = this.boundCounts().get(candidate.id) ?? 0
      if (bound > 0) {
        throw new Error(t('此模型供应商已被历史会话使用，无法修改接口协议。'))
      }
    }
    const next = index === -1
      ? [...all, candidate]
      : all.map((item, i) => i === index ? { ...candidate, createdAt: item.createdAt } : item)
    this.store.setSetting('model-providers', JSON.stringify(next))
    return this.toPublic(next[index === -1 ? next.length - 1 : index]!)
  }

  toggle(id: string, enabled: boolean): ModelProvider {
    const all = this.rawAll()
    const index = all.findIndex(item => item.id === id)
    if (index === -1) throw new Error(t('模型供应商不存在。'))
    const updated: StoredModelProvider = { ...all[index]!, enabled, updatedAt: Date.now() }
    const next = all.map((item, i) => i === index ? updated : item)
    this.store.setSetting('model-providers', JSON.stringify(next))
    return this.toPublic(updated)
  }

  remove(id: string): void {
    const all = this.rawAll()
    const target = all.find(item => item.id === id)
    if (!target) throw new Error(t('模型供应商不存在。'))
    const boundSession = this.store.sessions().some(session => {
      const parsed = parseProviderProfileId(session.profileId ?? '')
      return parsed?.providerId === id
    })
    if (boundSession) {
      throw new Error(t('此模型供应商仍被历史会话使用，无法删除；可以先关闭启用开关。'))
    }
    this.store.setSetting('model-providers', JSON.stringify(all.filter(item => item.id !== id)))
    for (const agentId of PROVIDER_CAPABLE_AGENTS) {
      const selected = this.store.setting(`agent.${agentId}.profile`) ?? ''
      const parsed = parseProviderProfileId(selected)
      if (parsed?.providerId === id) {
        this.store.setSetting(`agent.${agentId}.profile`, '')
      }
    }
    this.secrets.delete(id)
  }

  setSecrets(secrets: Record<string, string>): void {
    const existingIds = new Set(this.rawAll().map(item => item.id))
    for (const id of [...this.secrets.keys()]) {
      if (!existingIds.has(id) || !(id in secrets)) this.secrets.delete(id)
    }
    for (const [id, value] of Object.entries(secrets)) {
      if (!existingIds.has(id)) continue
      if (!value || value.length > 32768 || /[\r\n\0]/.test(value)) continue
      this.secrets.set(id, value)
    }
  }

  secret(id: string): string | undefined {
    return this.secrets.get(id)
  }

  requiresApiKey(provider: Pick<ModelProvider, 'baseUrl'>): boolean {
    return !isLocalProviderEndpoint(provider.baseUrl)
  }

  async fetchModels(id: string): Promise<ModelProviderFetchResult> {
    const provider = this.get(id)
    const key = this.secret(id)
    return this.fetchModelsDirect({
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      ...(key ? { apiKey: key } : {}),
    })
  }

  async fetchModelsDirect(input: ProviderProbeTarget): Promise<ModelProviderFetchResult> {
    const parsed = providerProbeSchema.parse(input)
    const baseUrl = normalizeProviderBaseUrl(parsed.baseUrl)
    const key = parsed.apiKey?.trim() || undefined
    if (this.requiresApiKey({ baseUrl }) && !key) {
      throw new Error(t('请先填写 API Key。'))
    }
    const urls = modelsUrls(parsed.protocol, baseUrl)
    const headers = authHeaders(parsed.protocol, key)
    let lastStatus: number | null = null
    let lastError = ''

    for (const url of urls) {
      try {
        const response = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(12000) })
        lastStatus = response.status
        if (response.ok) {
          const text = await response.text()
          if (text.length > 4 * 1024 * 1024) throw new Error(t('模型列表响应过大。'))
          const models = parseModelsPayload(JSON.parse(text))
          if (!models.length) throw new Error(t('接口未返回可识别的模型列表，请手动添加模型。'))
          return { models }
        }
        if (response.status === 401 || response.status === 403) {
          throw new Error(t('认证失败（HTTP {0}），请检查 API Key。', { 0: response.status }))
        }
        if (response.status !== 404) {
          lastError = t('接口返回 HTTP {0}。', { 0: response.status })
          break
        }
      } catch (cause) {
        if (cause instanceof Error && (cause.message.includes('认证失败') || cause.message.includes('响应过大') || cause.message.includes('可识别'))) {
          throw cause
        }
        lastError = cause instanceof Error && cause.name === 'TimeoutError'
          ? t('请求超时，请检查服务地址与网络连通性。')
          : cause instanceof Error
            ? cause.message
            : t('无法连接到模型供应商。')
        break
      }
    }

    if (lastStatus === 404) {
      throw new Error(t('该服务未提供 /models 接口，请手动添加模型名称。'))
    }
    throw new Error(lastError || t('无法拉取模型列表，请检查服务地址。'))
  }

  async testConnection(id: string): Promise<ModelProviderTestResult> {
    const provider = this.get(id)
    const key = this.secret(id)
    return this.testConnectionDirect({
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      ...(key ? { apiKey: key } : {}),
    })
  }

  async testConnectionDirect(input: ProviderProbeTarget): Promise<ModelProviderTestResult> {
    const parsed = providerProbeSchema.parse(input)
    let baseUrl: string
    try {
      baseUrl = normalizeProviderBaseUrl(parsed.baseUrl)
    } catch (cause) {
      return { ok: false, status: null, latencyMs: 0, detail: cause instanceof Error ? cause.message : t('服务地址无效。') }
    }
    const key = parsed.apiKey?.trim() || undefined
    if (this.requiresApiKey({ baseUrl }) && !key) {
      return { ok: false, status: null, latencyMs: 0, detail: t('请先填写 API Key。') }
    }
    const urls = modelsUrls(parsed.protocol, baseUrl)
    const headers = authHeaders(parsed.protocol, key)
    const started = Date.now()
    let lastStatus: number | null = null

    for (const url of urls) {
      try {
        const response = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(12000) })
        const latencyMs = Date.now() - started
        lastStatus = response.status
        if (response.ok) {
          let modelCount: number | undefined
          try {
            const text = await response.text()
            if (text.length <= 4 * 1024 * 1024) {
              const payload = parseModelsPayload(JSON.parse(text))
              if (payload.length) modelCount = payload.length
            }
          } catch { /* Ignore non-JSON body on 200. */ }
          return {
            ok: true,
            status: response.status,
            latencyMs,
            ...(modelCount !== undefined ? { modelCount } : {}),
            detail: modelCount !== undefined ? t('连接成功，发现 {0} 个模型（{1} ms）。', { 0: modelCount, 1: latencyMs }) : t('连接成功（{0} ms）。', { 0: latencyMs }),
          }
        }
        if (response.status === 401 || response.status === 403) {
          return { ok: false, status: response.status, latencyMs, detail: t('认证失败（HTTP {0}），请检查 API Key。', { 0: response.status }) }
        }
        if (response.status !== 404) {
          return { ok: false, status: response.status, latencyMs, detail: t('服务返回 HTTP {0}。', { 0: response.status }) }
        }
      } catch (cause) {
        const latencyMs = Date.now() - started
        const message = cause instanceof Error && cause.name === 'TimeoutError'
          ? t('连接超时，请检查地址或网络代理。')
          : cause instanceof Error
            ? t('连接失败：{0}', { 0: cause.message })
            : t('连接失败。')
        return { ok: false, status: null, latencyMs, detail: message }
      }
    }

    const latencyMs = Date.now() - started
    if (lastStatus === 404) {
      return { ok: true, status: 404, latencyMs, detail: t('服务可达（{0} ms），但未提供 /models 列表接口。', { 0: latencyMs }) }
    }
    return { ok: false, status: lastStatus, latencyMs, detail: t('无法连接到模型供应商。') }
  }

  close(): void {
    this.secrets.clear()
  }
}
