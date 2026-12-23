import { t } from '@kona/shared/i18n'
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
} from '@kona/shared/model-providers'
import type { AgentId } from '@kona/shared/protocol'
import type { Store } from './store'

import {
  claudeModelMappingSchema,
  customEnvSchema,
  modelProviderModelSchema,
  normalizeProviderBaseUrl,
  providerProbeSchema,
  storedModelProviderSchema,
  validateStoredModelProvider,
  type ProviderProbeTarget,
  type StoredModelProvider,
} from '@kona/shared/model-provider-schema'

export {
  isAllowedCustomEnvKey,
  claudeModelMappingSchema,
  customEnvSchema,
  modelProviderModelSchema,
  normalizeProviderBaseUrl,
  providerProbeSchema,
  storedModelProviderSchema,
  validateStoredModelProvider,
  type ProviderProbeTarget,
  type StoredModelProvider,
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

const CONTROL_CHARS = /[\p{Cc}\p{Cf}]/u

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
