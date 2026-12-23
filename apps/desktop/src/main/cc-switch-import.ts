import { t } from '@kona/shared/i18n'
import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  isAllowedCustomEnvKey,
  isLocalProviderEndpoint,
  validateProviderBaseUrl,
  validateProviderWebsiteUrl,
  type CcSwitchImportCandidate,
  type CcSwitchImportPreview,
  type ClaudeModelMapping,
  type ModelProvider,
  type ModelProviderModel,
  type ModelProviderProtocol,
} from '@kona/shared/model-providers'
import type { AgentId } from '@kona/shared/protocol'

const MAX_JSON_BYTES = 32 * 1024 * 1024
const MAX_PROVIDERS = 200
const CONTROL_CHARS = /[\p{Cc}\p{Cf}]/u

const DEFAULT_CLAUDE_MODELS: readonly ModelProviderModel[] = [
  { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', enabled: true, reasoning: true },
  { id: 'claude-opus-4-6', name: 'Claude Opus 4.6', enabled: true, reasoning: true },
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', enabled: true, reasoning: false },
]

const DEFAULT_CODEX_MODELS: readonly ModelProviderModel[] = [
  { id: 'gpt-5.4', name: 'GPT-5.4', enabled: true, reasoning: true },
]

const RESERVED_CLAUDE_ENV = new Set([
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
])

export interface RawCcSwitchRow {
  id: string
  appType: string
  name: string
  settingsConfig: Record<string, unknown>
  websiteUrl?: string
  category?: string
  notes?: string
  isCurrent: boolean
}

export interface ParsedCcSwitchProvider {
  sourceKey: string
  appType: string
  name: string
  protocol: ModelProviderProtocol | null
  baseUrl: string
  apiKey: string
  isLocal: boolean
  targetAgents: AgentId[]
  defaultModel: string
  models: ModelProviderModel[]
  modelMapping?: ClaudeModelMapping
  customEnv?: Record<string, string>
  websiteUrl?: string
  notes?: string
  isCurrent: boolean
  importable: boolean
  skipReason?: string
}

export function defaultCcSwitchDbPath(): string {
  return join(homedir(), '.cc-switch', 'cc-switch.db')
}

export function displayCcSwitchPath(filePath: string): string {
  const home = homedir()
  if (filePath.startsWith(home + '/')) return '~/' + filePath.slice(home.length + 1)
  return filePath
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function cleanString(value: unknown, maxLen = 2000): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed || CONTROL_CHARS.test(trimmed)) return ''
  return trimmed.slice(0, maxLen)
}

function stripTomlComment(line: string): string {
  let quote: '"' | "'" | null = null
  let escaped = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (quote === '"') {
      if (escaped) { escaped = false; continue }
      if (ch === '\\') { escaped = true; continue }
      if (ch === '"') quote = null
    } else if (quote === "'") {
      if (ch === "'") quote = null
    } else {
      if (ch === '"' || ch === "'") quote = ch
      else if (ch === '#') return line.slice(0, i)
    }
  }
  return line
}

function parseTomlStringValue(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed.length < 2) return null
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try { return JSON.parse(trimmed) as string } catch { return trimmed.slice(1, -1) }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1)
  }
  return null
}

function unquoteTomlKey(raw: string): string {
  const trimmed = raw.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

export interface ParsedCodexToml {
  model: string
  modelProvider: string
  baseUrl: string
  wireApi: string
  envKey: string
}

export function parseCodexToml(raw: string): ParsedCodexToml {
  let section = ''
  let model = ''
  let modelProvider = ''
  const providers = new Map<string, { baseUrl?: string; wireApi?: string; envKey?: string }>()

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim()
    if (!line) continue
    if (line.startsWith('[') && line.endsWith(']') && !line.startsWith('[[')) {
      section = line.slice(1, -1).trim()
      continue
    }
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = unquoteTomlKey(line.slice(0, eq))
    const val = parseTomlStringValue(line.slice(eq + 1))
    if (val === null) continue

    if (!section) {
      if (key === 'model') model = val.trim()
      else if (key === 'model_provider') modelProvider = val.trim()
      continue
    }

    if (section.startsWith('model_providers.')) {
      const providerKey = unquoteTomlKey(section.slice('model_providers.'.length))
      if (!providerKey || providerKey.includes('.')) continue
      let entry = providers.get(providerKey)
      if (!entry) { entry = {}; providers.set(providerKey, entry) }
      if (key === 'base_url') entry.baseUrl = val.trim()
      else if (key === 'wire_api') entry.wireApi = val.trim()
      else if (key === 'env_key') entry.envKey = val.trim()
    }
  }

  const chosen = (modelProvider ? providers.get(modelProvider) : undefined)
    ?? [...providers.values()].find(entry => Boolean(entry.baseUrl))
    ?? {}

  return {
    model,
    modelProvider,
    baseUrl: chosen.baseUrl ?? '',
    wireApi: chosen.wireApi ?? '',
    envKey: chosen.envKey ?? '',
  }
}

function dedupeModels(list: ModelProviderModel[]): ModelProviderModel[] {
  const seen = new Set<string>()
  const out: ModelProviderModel[] = []
  for (const item of list) {
    const id = cleanString(item.id, 200)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      name: cleanString(item.name, 200) || id,
      enabled: item.enabled,
      ...(item.reasoning !== undefined ? { reasoning: item.reasoning } : {}),
      ...(item.contextWindow !== undefined ? { contextWindow: item.contextWindow } : {}),
      ...(item.maxTokens !== undefined ? { maxTokens: item.maxTokens } : {}),
    })
    if (out.length >= 200) break
  }
  return out
}

function clampInt(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const n = Math.trunc(value)
  return n >= min && n <= max ? n : undefined
}

function sanitizeWebsite(raw?: string): string | undefined {
  const trimmed = cleanString(raw, 2000)
  if (!trimmed) return undefined
  return validateProviderWebsiteUrl(trimmed) ? undefined : new URL(trimmed).href
}

function sanitizeNotes(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim().slice(0, 500)
  return trimmed || undefined
}

function parseClaudeRow(row: RawCcSwitchRow, sourceKey: string, name: string): ParsedCcSwitchProvider {
  const cfg = row.settingsConfig
  const env = asRecord(cfg.env)
  const rawBaseUrl = cleanString(env.ANTHROPIC_BASE_URL ?? cfg.baseUrl ?? cfg.base_url, 2000)
  const apiKey = typeof env.ANTHROPIC_API_KEY === 'string' && env.ANTHROPIC_API_KEY.trim()
    ? env.ANTHROPIC_API_KEY.trim()
    : typeof env.ANTHROPIC_AUTH_TOKEN === 'string' && env.ANTHROPIC_AUTH_TOKEN.trim()
      ? env.ANTHROPIC_AUTH_TOKEN.trim()
      : ''

  const mapping: ClaudeModelMapping = {}
  const haiku = cleanString(env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 200)
  const sonnet = cleanString(env.ANTHROPIC_DEFAULT_SONNET_MODEL, 200)
  const opus = cleanString(env.ANTHROPIC_DEFAULT_OPUS_MODEL, 200)
  const smallFast = cleanString(env.ANTHROPIC_SMALL_FAST_MODEL, 200)
  if (haiku) mapping.haiku = haiku
  if (sonnet) mapping.sonnet = sonnet
  if (opus) mapping.opus = opus
  if (smallFast) mapping.smallFast = smallFast

  const rawModelIds = [
    cleanString(cfg.model, 200),
    cleanString(env.ANTHROPIC_MODEL, 200),
    sonnet,
    opus,
    haiku,
    smallFast,
    cleanString(env.ANTHROPIC_DEFAULT_FABLE_MODEL, 200),
    cleanString(env.ANTHROPIC_REASONING_MODEL, 200),
  ].filter(Boolean)

  const models = rawModelIds.length
    ? dedupeModels(rawModelIds.map(id => ({ id, name: id, enabled: true })))
    : DEFAULT_CLAUDE_MODELS.map(m => ({ ...m }))

  const customEnv: Record<string, string> = {}
  let envCount = 0
  for (const [k, v] of Object.entries(env)) {
    if (RESERVED_CLAUDE_ENV.has(k) || envCount >= 32) continue
    if (typeof v !== 'string' || !isAllowedCustomEnvKey(k) || /[\r\n\0]/.test(v)) continue
    customEnv[k] = v.slice(0, 2000)
    envCount++
  }

  return finalizeParsed({
    sourceKey,
    appType: row.appType,
    name,
    protocol: 'anthropic-messages',
    rawBaseUrl,
    apiKey,
    targetAgents: ['claude'],
    defaultModel: models[0]?.id ?? '',
    models,
    ...(Object.keys(mapping).length ? { modelMapping: mapping } : {}),
    ...(Object.keys(customEnv).length ? { customEnv } : {}),
    websiteUrl: sanitizeWebsite(row.websiteUrl),
    notes: sanitizeNotes(row.notes),
    isCurrent: row.isCurrent,
  })
}

function parseCodexRow(row: RawCcSwitchRow, sourceKey: string, name: string): ParsedCcSwitchProvider {
  const cfg = row.settingsConfig
  const auth = asRecord(cfg.auth)
  const toml = typeof cfg.config === 'string' ? parseCodexToml(cfg.config) : { model: '', modelProvider: '', baseUrl: '', wireApi: '', envKey: '' }

  const rawBaseUrl = toml.baseUrl || cleanString(cfg.baseUrl ?? cfg.base_url, 2000)
  const keyFromEnv = toml.envKey && typeof auth[toml.envKey] === 'string' ? String(auth[toml.envKey]).trim() : ''
  const keyFromOpenai = typeof auth.OPENAI_API_KEY === 'string' ? auth.OPENAI_API_KEY.trim() : ''
  const apiKey = keyFromEnv || keyFromOpenai

  const catalogList: ModelProviderModel[] = []
  const rawCatalog = asRecord(cfg.modelCatalog).models
  if (Array.isArray(rawCatalog)) {
    for (const item of rawCatalog) {
      const entry = asRecord(item)
      const id = cleanString(entry.model ?? entry.id, 200)
      if (!id) continue
      const contextWindow = clampInt(entry.contextWindow, 1024, 10_000_000)
      const maxTokens = clampInt(entry.maxTokens, 64, 2_000_000)
      const reasoning = Array.isArray(entry.reasoningLevels) && entry.reasoningLevels.length > 0
      catalogList.push({
        id,
        name: cleanString(entry.displayName ?? entry.name, 200) || id,
        enabled: true,
        ...(reasoning ? { reasoning: true } : {}),
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(maxTokens !== undefined ? { maxTokens } : {}),
      })
    }
  }
  const tomlModel = cleanString(toml.model, 200)
  if (tomlModel) {
    catalogList.unshift({ id: tomlModel, name: tomlModel, enabled: true, reasoning: true })
  }

  const models = catalogList.length
    ? dedupeModels(catalogList)
    : DEFAULT_CODEX_MODELS.map(m => ({ ...m }))

  return finalizeParsed({
    sourceKey,
    appType: row.appType,
    name,
    protocol: 'openai-responses',
    rawBaseUrl,
    apiKey,
    targetAgents: ['codex'],
    defaultModel: tomlModel || models[0]?.id || '',
    models,
    websiteUrl: sanitizeWebsite(row.websiteUrl),
    notes: sanitizeNotes(row.notes),
    isCurrent: row.isCurrent,
  })
}

function parseGenericOpenAiOrDshRow(row: RawCcSwitchRow, sourceKey: string, name: string): ParsedCcSwitchProvider {
  const cfg = row.settingsConfig
  const options = asRecord(cfg.options)
  const rawApi = cleanString(cfg.api, 60)
  const protocol: ModelProviderProtocol = rawApi === 'anthropic-messages'
    ? 'anthropic-messages'
    : rawApi === 'openai-responses'
      ? 'openai-responses'
      : 'openai-completions'

  const targetAgents: AgentId[] = protocol === 'anthropic-messages'
    ? [row.appType === 'dsh' ? 'dsh' : 'claude']
    : protocol === 'openai-responses'
      ? ['codex']
      : ['pi']

  const rawBaseUrl = cleanString(cfg.baseURL ?? cfg.baseUrl ?? options.baseURL ?? options.baseUrl, 2000)
  const apiKey = typeof options.apiKey === 'string' && options.apiKey.trim()
    ? options.apiKey.trim()
    : typeof cfg.apiKey === 'string' && cfg.apiKey.trim()
      ? cfg.apiKey.trim()
      : ''

  const rawModels: ModelProviderModel[] = []
  if (Array.isArray(cfg.models)) {
    for (const item of cfg.models) {
      const entry = asRecord(item)
      const id = cleanString(entry.id ?? entry.model, 200)
      if (!id) continue
      const limit = asRecord(entry.limit)
      const contextWindow = clampInt(entry.contextWindow ?? limit.context, 1024, 10_000_000)
      const maxTokens = clampInt(entry.maxTokens ?? limit.output, 64, 2_000_000)
      rawModels.push({
        id,
        name: cleanString(entry.name, 200) || id,
        enabled: entry.enabled !== false,
        ...(entry.reasoning === true ? { reasoning: true } : {}),
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(maxTokens !== undefined ? { maxTokens } : {}),
      })
    }
  } else if (cfg.models && typeof cfg.models === 'object') {
    for (const [key, value] of Object.entries(cfg.models as Record<string, unknown>)) {
      const entry = asRecord(value)
      const id = cleanString(entry.id ?? key, 200)
      if (!id) continue
      const limit = asRecord(entry.limit)
      const contextWindow = clampInt(entry.contextWindow ?? limit.context, 1024, 10_000_000)
      const maxTokens = clampInt(entry.maxTokens ?? limit.output, 64, 2_000_000)
      rawModels.push({
        id,
        name: cleanString(entry.name, 200) || id,
        enabled: entry.enabled !== false,
        ...(entry.reasoning === true ? { reasoning: true } : {}),
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(maxTokens !== undefined ? { maxTokens } : {}),
      })
    }
  }

  const models = dedupeModels(rawModels)
  const explicitDefault = cleanString(cfg.defaultModel ?? cfg.model, 200)
  const defaultModel = models.find(m => m.id === explicitDefault && m.enabled)?.id
    ?? models.find(m => m.enabled)?.id
    ?? ''

  return finalizeParsed({
    sourceKey,
    appType: row.appType,
    name,
    protocol,
    rawBaseUrl,
    apiKey,
    targetAgents,
    defaultModel,
    models,
    websiteUrl: sanitizeWebsite(row.websiteUrl),
    notes: sanitizeNotes(row.notes),
    isCurrent: row.isCurrent,
  })
}

function finalizeParsed(input: {
  sourceKey: string
  appType: string
  name: string
  protocol: ModelProviderProtocol
  rawBaseUrl: string
  apiKey: string
  targetAgents: AgentId[]
  defaultModel: string
  models: ModelProviderModel[]
  modelMapping?: ClaudeModelMapping
  customEnv?: Record<string, string>
  websiteUrl?: string | undefined
  notes?: string | undefined
  isCurrent: boolean
}): ParsedCcSwitchProvider {
  const urlError = validateProviderBaseUrl(input.rawBaseUrl)
  const normalizedUrl = urlError ? input.rawBaseUrl : new URL(input.rawBaseUrl.trim()).href.replace(/\/+$/, '')
  const isLocal = !urlError && isLocalProviderEndpoint(normalizedUrl)

  let skipReason: string | undefined
  if (!input.rawBaseUrl) skipReason = t('未配置服务地址（官方默认账号）')
  else if (urlError) skipReason = urlError
  else if (!isLocal && !input.apiKey) skipReason = t('缺少 API Key')
  else if (!input.models.some(m => m.enabled)) skipReason = t('未配置可用模型')

  return {
    sourceKey: input.sourceKey,
    appType: input.appType,
    name: input.name,
    protocol: input.protocol,
    baseUrl: normalizedUrl,
    apiKey: input.apiKey,
    isLocal,
    targetAgents: input.targetAgents,
    defaultModel: input.defaultModel || input.models.find(m => m.enabled)?.id || '',
    models: input.models,
    ...(input.modelMapping ? { modelMapping: input.modelMapping } : {}),
    ...(input.customEnv ? { customEnv: input.customEnv } : {}),
    ...(input.websiteUrl ? { websiteUrl: input.websiteUrl } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
    isCurrent: input.isCurrent,
    importable: !skipReason,
    ...(skipReason ? { skipReason } : {}),
  }
}

export function parseCcSwitchRow(row: RawCcSwitchRow): ParsedCcSwitchProvider {
  const appType = row.appType.trim().toLowerCase()
  const sourceKey = `${appType}:${row.id}`
  const name = cleanString(row.name, 80) || t('cc-switch 供应商')

  if (appType === 'claude') return parseClaudeRow(row, sourceKey, name)
  if (appType === 'codex') return parseCodexRow(row, sourceKey, name)
  if (appType === 'dsh' || appType === 'opencode' || appType === 'pi') {
    return parseGenericOpenAiOrDshRow(row, sourceKey, name)
  }

  return {
    sourceKey,
    appType,
    name,
    protocol: null,
    baseUrl: '',
    apiKey: '',
    isLocal: false,
    targetAgents: [],
    defaultModel: '',
    models: [],
    isCurrent: row.isCurrent,
    importable: false,
    skipReason: t('暂不支持导入 {0} 类型供应商', { 0: row.appType }),
  }
}

function readSqliteRows(filePath: string): RawCcSwitchRow[] {
  const db = new DatabaseSync(filePath, { readOnly: true })
  try {
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='providers'").get()
    if (!table) throw new Error(t('所选数据库不包含 cc-switch 的 providers 表。'))
    const columns = new Set(
      (db.prepare('PRAGMA table_info(providers)').all() as Array<{ name: string }>).map(col => col.name),
    )
    if (!columns.has('id') || !columns.has('app_type') || !columns.has('name') || !columns.has('settings_config')) {
      throw new Error(t('所选数据库结构与 cc-switch 不兼容。'))
    }
    const selectCols = [
      'id',
      'app_type',
      'name',
      'settings_config',
      columns.has('website_url') ? 'website_url' : 'NULL AS website_url',
      columns.has('category') ? 'category' : 'NULL AS category',
      columns.has('notes') ? 'notes' : 'NULL AS notes',
      columns.has('is_current') ? 'is_current' : '0 AS is_current',
    ].join(', ')
    const orderCols = [
      'app_type',
      ...(columns.has('sort_index') ? ['sort_index'] : []),
      ...(columns.has('created_at') ? ['created_at'] : []),
    ].join(', ')
    const rows = db.prepare(`SELECT ${selectCols} FROM providers ORDER BY ${orderCols} LIMIT ${MAX_PROVIDERS}`).all() as Array<Record<string, unknown>>
    const result: RawCcSwitchRow[] = []
    for (const row of rows) {
      let settingsConfig: Record<string, unknown> = {}
      if (typeof row.settings_config === 'string' && row.settings_config.trim()) {
        try { settingsConfig = asRecord(JSON.parse(row.settings_config)) } catch { settingsConfig = {} }
      }
      result.push({
        id: String(row.id ?? ''),
        appType: String(row.app_type ?? ''),
        name: String(row.name ?? ''),
        settingsConfig,
        ...(typeof row.website_url === 'string' ? { websiteUrl: row.website_url } : {}),
        ...(typeof row.category === 'string' ? { category: row.category } : {}),
        ...(typeof row.notes === 'string' ? { notes: row.notes } : {}),
        isCurrent: Boolean(row.is_current),
      })
    }
    return result
  } finally {
    db.close()
  }
}

async function readJsonRows(filePath: string): Promise<RawCcSwitchRow[]> {
  const info = await stat(filePath)
  if (info.size > MAX_JSON_BYTES) throw new Error(t('所选 JSON 配置文件超过 32 MB 限制。'))
  const parsed = JSON.parse(await readFile(filePath, 'utf8')) as unknown
  const root = asRecord(parsed)
  const rows: RawCcSwitchRow[] = []

  const pushEntry = (appType: string, fallbackId: string, raw: unknown, currentId?: string) => {
    if (rows.length >= MAX_PROVIDERS) return
    const item = asRecord(raw)
    const id = String(item.id ?? fallbackId)
    if (!id) return
    const rawSettings = item.settingsConfig ?? item.settings_config
    const settingsConfig = typeof rawSettings === 'string'
      ? (() => { try { return asRecord(JSON.parse(rawSettings)) } catch { return {} } })()
      : asRecord(rawSettings)
    rows.push({
      id,
      appType: String(item.appType ?? item.app_type ?? appType),
      name: String(item.name ?? ''),
      settingsConfig,
      ...(typeof (item.websiteUrl ?? item.website_url) === 'string' ? { websiteUrl: String(item.websiteUrl ?? item.website_url) } : {}),
      ...(typeof item.category === 'string' ? { category: item.category } : {}),
      ...(typeof item.notes === 'string' ? { notes: item.notes } : {}),
      isCurrent: Boolean(item.isCurrent ?? item.is_current ?? (currentId && currentId === id)),
    })
  }

  if (Array.isArray(root.providers)) {
    for (let i = 0; i < root.providers.length; i++) {
      pushEntry('', String(i + 1), root.providers[i])
    }
    return rows
  }

  for (const appType of ['claude', 'codex', 'dsh', 'opencode', 'pi', 'gemini']) {
    const section = asRecord(root[appType])
    const currentId = typeof section.current === 'string' ? section.current : undefined
    const providers = section.providers
    if (Array.isArray(providers)) {
      for (let i = 0; i < providers.length; i++) pushEntry(appType, String(i + 1), providers[i], currentId)
    } else if (providers && typeof providers === 'object') {
      for (const [key, val] of Object.entries(providers as Record<string, unknown>)) {
        pushEntry(appType, key, val, currentId)
      }
    }
  }

  if (!rows.length) throw new Error(t('JSON 文件中未找到可识别的 cc-switch 供应商配置。'))
  return rows
}

export async function readCcSwitchProviders(filePath: string): Promise<{ sourceKind: 'sqlite' | 'json'; providers: ParsedCcSwitchProvider[] }> {
  if (!existsSync(filePath)) {
    throw new Error(t('未找到配置文件：{0}', { 0: displayCcSwitchPath(filePath) }))
  }
  const ext = extname(filePath).toLowerCase()
  const sourceKind: 'sqlite' | 'json' = ext === '.json' ? 'json' : 'sqlite'
  const rawRows = sourceKind === 'json' ? await readJsonRows(filePath) : readSqliteRows(filePath)
  return { sourceKind, providers: rawRows.map(parseCcSwitchRow) }
}

export function findMatchingExistingProvider(
  candidate: Pick<ParsedCcSwitchProvider, 'name' | 'protocol' | 'baseUrl'>,
  existing: readonly ModelProvider[],
): ModelProvider | undefined {
  if (!candidate.protocol) return undefined
  const lowerName = candidate.name.trim().toLowerCase()
  const normalizedUrl = candidate.baseUrl.replace(/\/+$/, '').toLowerCase()
  return existing.find(item =>
    item.protocol === candidate.protocol && (
      item.name.trim().toLowerCase() === lowerName
      || (normalizedUrl && item.baseUrl.replace(/\/+$/, '').toLowerCase() === normalizedUrl)
    ),
  )
}

export function buildCcSwitchPreview(
  filePath: string,
  sourceToken: string,
  sourceKind: 'sqlite' | 'json',
  parsed: readonly ParsedCcSwitchProvider[],
  existing: readonly ModelProvider[],
): CcSwitchImportPreview {
  const candidates: CcSwitchImportCandidate[] = parsed.map(item => {
    const match = findMatchingExistingProvider(item, existing)
    return {
      sourceKey: item.sourceKey,
      appType: item.appType,
      name: item.name,
      protocol: item.protocol,
      baseUrl: item.baseUrl,
      hasApiKey: Boolean(item.apiKey),
      isLocal: item.isLocal,
      targetAgents: item.targetAgents,
      defaultModel: item.defaultModel,
      modelCount: item.models.filter(m => m.enabled).length,
      isCurrent: item.isCurrent,
      alreadyExists: Boolean(match),
      ...(match ? { existingId: match.id, existingName: match.name } : {}),
      importable: item.importable,
      ...(item.skipReason ? { skipReason: item.skipReason } : {}),
    }
  })

  return {
    found: true,
    sourceToken,
    sourceLabel: displayCcSwitchPath(filePath) || basename(filePath),
    sourceKind,
    candidates,
  }
}
