import { t, liveI18n } from './i18n'
import type { AgentId } from './protocol'

export type ModelProviderProtocol = 'openai-responses' | 'openai-completions' | 'anthropic-messages'

export const MODEL_PROVIDER_PROTOCOLS: readonly ModelProviderProtocol[] = [
  'anthropic-messages',
  'openai-responses',
  'openai-completions',
]

export const PROVIDER_CAPABLE_AGENTS: readonly AgentId[] = ['codex', 'claude', 'pi', 'dsh', 'zcode', 'workbuddy', 'workbuddy-ai']

export interface ModelProviderProtocolMeta {
  id: ModelProviderProtocol
  label: string
  shortLabel: string
  agents: readonly AgentId[]
  endpointPlaceholder: string
}

export const MODEL_PROVIDER_PROTOCOL_META: Readonly<Record<ModelProviderProtocol, ModelProviderProtocolMeta>> = {
  'anthropic-messages': {
    id: 'anthropic-messages',
    label: 'Anthropic Messages',
    shortLabel: 'Anthropic',
    agents: ['claude', 'dsh', 'zcode'],
    endpointPlaceholder: 'https://api.anthropic.com',
  },
  'openai-responses': {
    id: 'openai-responses',
    label: 'OpenAI Responses',
    shortLabel: 'Responses',
    agents: ['codex', 'dsh', 'zcode'],
    endpointPlaceholder: 'https://api.openai.com/v1',
  },
  'openai-completions': {
    id: 'openai-completions',
    label: 'OpenAI Chat Completions',
    shortLabel: 'OpenAI Chat',
    agents: ['pi', 'dsh', 'zcode', 'workbuddy', 'workbuddy-ai'],
    endpointPlaceholder: 'https://openrouter.ai/api/v1',
  },
}

export function compatibleAgentsForProtocol(protocol: ModelProviderProtocol): readonly AgentId[] {
  return MODEL_PROVIDER_PROTOCOL_META[protocol].agents
}

export function compatibleProtocolsForAgent(agentId: AgentId): ModelProviderProtocol[] {
  return MODEL_PROVIDER_PROTOCOLS.filter(protocol => MODEL_PROVIDER_PROTOCOL_META[protocol].agents.includes(agentId))
}

export function agentSupportsProvider(agentId: AgentId, protocol: ModelProviderProtocol): boolean {
  return MODEL_PROVIDER_PROTOCOL_META[protocol].agents.includes(agentId)
}

export const PROVIDER_CONTEXT_MIN = 1024
export const PROVIDER_CONTEXT_MAX = 10_000_000

export interface ModelProviderModel {
  id: string
  name: string
  enabled: boolean
  reasoning?: boolean
  contextWindow?: number
  maxTokens?: number
}

export interface ClaudeModelMapping {
  haiku?: string
  sonnet?: string
  opus?: string
  smallFast?: string
}

export interface ModelProvider {
  id: string
  name: string
  presetId?: string
  protocol: ModelProviderProtocol
  baseUrl: string
  enabled: boolean
  hasApiKey: boolean
  boundSessionCount?: number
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

export interface ModelProviderProbeInput {
  id?: string
  protocol: ModelProviderProtocol
  baseUrl: string
  apiKey?: string
  clearApiKey?: boolean
}

export interface SaveModelProviderInput {
  id?: string
  name: string
  presetId?: string
  protocol: ModelProviderProtocol
  baseUrl: string
  enabled?: boolean
  apiKey?: string
  clearApiKey?: boolean
  targetAgents?: AgentId[]
  defaultModel: string
  models: ModelProviderModel[]
  modelMapping?: ClaudeModelMapping
  customEnv?: Record<string, string>
  websiteUrl?: string
  notes?: string
}

export interface ModelProviderTestResult {
  ok: boolean
  status: number | null
  latencyMs: number
  modelCount?: number
  detail: string
}

export interface ModelProviderFetchResult {
  models: Array<{ id: string; name: string }>
}

export interface ModelProviderPreset {
  id: string
  name: string
  protocol: ModelProviderProtocol
  baseUrl: string
  defaultTargetAgents?: AgentId[]
  websiteUrl?: string
  defaultModel: string
  models: Array<{ id: string; name: string; reasoning?: boolean; contextWindow?: number; maxTokens?: number }>
  modelMapping?: ClaudeModelMapping
  customEnv?: Record<string, string>
  local?: boolean
}

export const MODEL_PROVIDER_PRESETS: readonly ModelProviderPreset[] = liveI18n(() => ([
  {
    id: 'anthropic',
    name: 'Anthropic',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    defaultTargetAgents: ['claude'],
    websiteUrl: 'https://console.anthropic.com',
    defaultModel: 'claude-sonnet-4-6',
    models: [
      { id: 'claude-opus-4-6', name: 'Claude Opus 4.6', reasoning: true },
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', reasoning: true },
      { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', reasoning: false },
    ],
    modelMapping: {
      opus: 'claude-opus-4-6',
      sonnet: 'claude-sonnet-4-6',
      haiku: 'claude-haiku-4-5',
    },
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    defaultTargetAgents: ['codex'],
    websiteUrl: 'https://platform.openai.com',
    defaultModel: 'gpt-5.4',
    models: [
      { id: 'gpt-5.4', name: 'GPT-5.4', reasoning: true },
      { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini', reasoning: true },
      { id: 'o4-mini', name: 'o4-mini', reasoning: true },
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.deepseek.com/anthropic',
    defaultTargetAgents: ['claude', 'dsh'],
    websiteUrl: 'https://platform.deepseek.com',
    defaultModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat', reasoning: false },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', reasoning: true },
    ],
    modelMapping: {
      haiku: 'deepseek-chat',
      sonnet: 'deepseek-chat',
      opus: 'deepseek-reasoner',
    },
  },
  {
    id: 'zhipu',
    name: t('智谱 GLM'),
    protocol: 'anthropic-messages',
    baseUrl: 'https://open.bigmodel.cn/api/anthropic',
    defaultTargetAgents: ['claude', 'zcode'],
    websiteUrl: 'https://open.bigmodel.cn',
    defaultModel: 'GLM-5.4',
    models: [
      { id: 'GLM-5.4', name: 'GLM-5.4', reasoning: true },
      { id: 'GLM-5.3', name: 'GLM-5.3', reasoning: true },
      { id: 'glm-4.7', name: 'GLM-4.7', reasoning: true },
      { id: 'glm-4.5-air', name: 'GLM-4.5 Air', reasoning: false },
    ],
    modelMapping: {
      haiku: 'glm-4.5-air',
      sonnet: 'GLM-5.4',
      opus: 'GLM-5.4',
    },
  },
  {
    id: 'moonshot',
    name: 'Kimi (Moonshot)',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.moonshot.cn/anthropic',
    defaultTargetAgents: ['claude'],
    websiteUrl: 'https://platform.moonshot.cn',
    defaultModel: 'kimi-k2-thinking',
    models: [
      { id: 'kimi-k2-thinking', name: 'Kimi K2 Thinking', reasoning: true },
      { id: 'kimi-k2-0905-preview', name: 'Kimi K2', reasoning: false },
    ],
    modelMapping: {
      haiku: 'kimi-k2-0905-preview',
      sonnet: 'kimi-k2-0905-preview',
      opus: 'kimi-k2-thinking',
    },
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.minimaxi.com/anthropic',
    defaultTargetAgents: ['claude'],
    websiteUrl: 'https://platform.minimaxi.com',
    defaultModel: 'MiniMax-M1',
    models: [
      { id: 'MiniMax-M1', name: 'MiniMax M1', reasoning: true },
    ],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai-completions',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultTargetAgents: ['pi'],
    websiteUrl: 'https://openrouter.ai',
    defaultModel: 'anthropic/claude-sonnet-4',
    models: [
      { id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4', reasoning: true, contextWindow: 200000, maxTokens: 16384 },
      { id: 'openai/gpt-4.1', name: 'GPT-4.1', reasoning: false, contextWindow: 128000, maxTokens: 16384 },
      { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1', reasoning: true, contextWindow: 128000, maxTokens: 16384 },
    ],
  },
  {
    id: 'ollama',
    name: t('Ollama（本地）'),
    protocol: 'openai-completions',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultTargetAgents: ['pi'],
    defaultModel: 'qwen3:32b',
    models: [
      { id: 'qwen3:32b', name: 'Qwen 3 32B', reasoning: true, contextWindow: 32768, maxTokens: 8192 },
    ],
    local: true,
  },
]))

export function providerAppliesToAgent(
  provider: Pick<ModelProvider, 'enabled' | 'protocol' | 'targetAgents'>,
  agentId: AgentId,
): boolean {
  return provider.enabled && agentSupportsProvider(agentId, provider.protocol) && provider.targetAgents.includes(agentId)
}

const PROVIDER_PROFILE_PATTERN = /^provider:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(codex|claude|pi|dsh|zcode|workbuddy-ai|workbuddy)$/i

export function providerProfileId(providerId: string, agentId: AgentId): string {
  return `provider:${providerId}:${agentId}`
}

export function parseProviderProfileId(profileId: string): { providerId: string; agentId: AgentId } | null {
  const match = PROVIDER_PROFILE_PATTERN.exec(profileId)
  if (!match) return null
  return { providerId: match[1]!.toLowerCase(), agentId: match[2] as AgentId }
}

export function isLocalProviderEndpoint(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl.trim())
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

export function validateProviderBaseUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return t('请填写服务地址。')
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return t('请输入有效的服务地址（HTTPS 或本机 HTTP）。')
  }
  if (
    url.username || url.password || url.search || url.hash ||
    !['https:', 'http:'].includes(url.protocol) ||
    (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  ) {
    return t('服务地址须为 HTTPS，或本机 HTTP，且不能包含凭据或查询参数。')
  }
  return null
}

export function validateProviderWebsiteUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return t('官网链接格式无效。')
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    return t('官网链接仅支持普通 HTTP / HTTPS 地址。')
  }
  return null
}

const ENV_KEY_PATTERN = /^[A-Z_][A-Z0-9_]{0,63}$/
const BLOCKED_ENV_KEYS = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'TEMP', 'TMP',
  'NODE_OPTIONS', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'GIT_SSH_COMMAND',
  'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'PI_CODING_AGENT_DIR', 'DSH_HOME',
  'KONA_MODEL_KEY', 'KONA_HOME',
])
const BLOCKED_ENV_PREFIXES = ['LD_', 'DYLD_', 'ELECTRON_', 'KONA_', 'WORKBUDDY_', 'SSH_']

export function isAllowedCustomEnvKey(key: string): boolean {
  if (!ENV_KEY_PATTERN.test(key)) return false
  if (BLOCKED_ENV_KEYS.has(key)) return false
  return !BLOCKED_ENV_PREFIXES.some(prefix => key.startsWith(prefix))
}

export function validateCustomEnvRows(rows: readonly { key: string; value: string }[]): string | null {
  const seen = new Set<string>()
  let count = 0
  for (const row of rows) {
    const k = row.key.trim()
    if (!k) {
      if (row.value.length > 0) return t('请填写环境变量名，或移除未完成的变量行。')
      continue
    }
    if (!isAllowedCustomEnvKey(k)) return t('环境变量名「{0}」不合法或属于受保护系统变量。', { 0: k })
    if (seen.has(k)) return t('环境变量名「{0}」重复。', { 0: k })
    if (/[\r\n\0]/.test(row.value)) return t('环境变量「{0}」的值不能包含换行符。', { 0: k })
    seen.add(k)
    count++
    if (count > 32) return t('自定义环境变量最多支持 32 项。')
  }
  return null
}

export type CcSwitchConflictStrategy = 'skip' | 'overwrite' | 'copy'

export interface CcSwitchImportCandidate {
  sourceKey: string
  appType: string
  name: string
  protocol: ModelProviderProtocol | null
  baseUrl: string
  hasApiKey: boolean
  isLocal: boolean
  targetAgents: AgentId[]
  defaultModel: string
  modelCount: number
  isCurrent: boolean
  alreadyExists: boolean
  existingId?: string
  existingName?: string
  importable: boolean
  skipReason?: string
}

export interface CcSwitchImportPreview {
  found: boolean
  cancelled?: boolean
  sourceToken: string
  sourceLabel: string
  sourceKind: 'sqlite' | 'json'
  candidates: CcSwitchImportCandidate[]
}

export interface CcSwitchImportInput {
  sourceToken: string
  selectedKeys: string[]
  conflictStrategy: CcSwitchConflictStrategy
}

export interface CcSwitchImportResult {
  imported: number
  overwritten: number
  skipped: number
  failed: Array<{ name: string; reason: string }>
}

export interface ModelProviderBridge {
  modelProviders(): Promise<ModelProvider[]>
  modelProviderApiKey(id: string): Promise<{ apiKey: string }>
  saveModelProvider(input: SaveModelProviderInput): Promise<ModelProvider>
  removeModelProvider(id: string): Promise<void>
  toggleModelProvider(id: string, enabled: boolean): Promise<ModelProvider>
  testModelProvider(input: ModelProviderProbeInput): Promise<ModelProviderTestResult>
  fetchModelProviderModels(input: ModelProviderProbeInput): Promise<ModelProviderFetchResult>
  previewCcSwitchImport(pickFile?: boolean): Promise<CcSwitchImportPreview>
  importCcSwitchProviders(input: CcSwitchImportInput): Promise<CcSwitchImportResult>
}
