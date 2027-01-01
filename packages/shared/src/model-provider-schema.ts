import { z } from 'zod'
import { t } from './i18n'
import {
  PROVIDER_CONTEXT_MIN,
  PROVIDER_CONTEXT_MAX,
  compatibleAgentsForProtocol,
  isAllowedCustomEnvKey,
  validateProviderBaseUrl,
  validateProviderWebsiteUrl,
  type ClaudeModelMapping,
  type ModelProviderModel,
  type ModelProviderProtocol,
} from './model-providers'
import type { AgentId } from './protocol'

const CONTROL_CHARS = /[\p{Cc}\p{Cf}]/u

export const modelProviderModelSchema = z.object({
  id: z.string().trim().min(1).max(200).refine(v => !CONTROL_CHARS.test(v), t('模型 ID 含有无效字符。')),
  name: z.string().trim().max(200).optional(),
  enabled: z.boolean().default(true),
  reasoning: z.boolean().optional(),
  contextWindow: z.number().int().min(PROVIDER_CONTEXT_MIN).max(PROVIDER_CONTEXT_MAX).optional(),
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
  targetAgents: z.array(z.enum(['codex', 'claude', 'pi', 'dsh', 'zcode', 'workbuddy', 'workbuddy-ai'])).max(16).optional(),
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
