import { t } from '@kona/shared/i18n'
import { z } from 'zod'
import { CONTEXT_WINDOW_PATTERN, REASONING_EFFORT_PATTERN, type AgentModel, type AgentModelOption } from '@kona/shared/agent-models'
import { record, type Frame } from './json-process'

const reasoningEffort = z.string().regex(REASONING_EFFORT_PATTERN)
const contextWindowValue = z.string().regex(CONTEXT_WINDOW_PATTERN)
export const codexModelSelectionSchema = z.object({
  model: z.string().trim().min(1).max(4096),
  effort: reasoningEffort.nullable(),
  contextWindow: contextWindowValue.nullable().optional(),
}).strict()
const modelsSchema = z.array(z.object({
  id: z.string().min(1).max(4096),
  name: z.string().min(1).max(200),
  description: z.string().max(400).optional(),
  credits: z.string().max(64).optional(),
  disabled: z.boolean().optional(),
  isDefault: z.literal(true).optional(),
  reasoning: z.object({ levels: z.array(reasoningEffort).min(1).max(32), defaultLevel: reasoningEffort }).optional(),
  contextWindow: z.object({
    options: z.array(z.object({ value: contextWindowValue, label: z.string().min(1).max(64) })).min(1).max(16),
    defaultValue: contextWindowValue,
  }).optional(),
})).max(500)
export function modelCatalog(input: unknown): AgentModel[] {
  const parsed = modelsSchema.safeParse(input)
  if (!parsed.success) throw new Error(t('Agent 模型目录格式不兼容或超过 500 个模型。'))
  const result = new Map<string, AgentModel>()
  for (const item of parsed.data) {
    const previous = result.get(item.id)
    if (previous && JSON.stringify(previous) !== JSON.stringify(item)) throw new Error(t('Agent 返回了含义不一致的重复模型标识。'))
    result.set(item.id, item)
  }
  return [...result.values()]
}
function extractClaudeDefaultModel(text: string): string {
  const wrapped = text.match(/^(?:use\s+the\s+default\s+model|default(?:\s+model)?)\s*\(\s*currently\s+(.+)\s*\)$/i)
  if (wrapped?.[1]) return wrapped[1].trim()
  const inline = text.match(/\(\s*currently\s+([^()]+?)\s*\)/i)
  if (inline?.[1]) return inline[1].trim()
  return ''
}
function concreteClaudeName(value: string, displayName: string, description: string, envModel?: string): string {
  const trimmedName = displayName.trim()
  const desc = description.trim()
  const isGenericDefault = value === 'default'
    && (!trimmedName || /^(?:default\b|use\s+the\s+default\s+model\b|默认)/i.test(trimmedName))
  if (isGenericDefault) {
    if (envModel?.trim()) return envModel.trim()
    const current = extractClaudeDefaultModel(desc) || extractClaudeDefaultModel(trimmedName)
    if (current) return current
    if (desc && !/^use\s+the\s+default\s+model\b/i.test(desc)) {
      const head = desc.split(/\s*[·—|]\s*|\s+-\s+/)[0]?.trim() ?? ''
      if (head && head.length <= 64) return head
    }
    return t('默认模型')
  }
  if (desc) {
    const head = desc.split(/\s*[·—|]\s*|\s+-\s+/)[0]?.trim() ?? ''
    if (head && head.length <= 64 && /^(?:sonnet|opus|haiku|fable)$/i.test(trimmedName) && head.toLowerCase().startsWith(trimmedName.toLowerCase())) {
      return head
    }
  }
  return trimmedName || value
}
export function claudeModels(input: Frame[], envModel?: string): AgentModel[] {
  const envTrimmed = envModel?.trim() || ''
  return modelCatalog(input.map(record).map(value => {
    const id = typeof value.value === 'string' ? value.value : ''
    const displayName = typeof value.displayName === 'string' ? value.displayName : ''
    const description = typeof value.description === 'string' ? value.description : ''
    const name = concreteClaudeName(id, displayName, description, envTrimmed)
    const isDefault = value.isDefault === true
      || id === 'default'
      || (Boolean(envTrimmed) && (id === envTrimmed || displayName === envTrimmed))
    return { id, name, ...(isDefault ? { isDefault: true as const } : {}) }
  }))
}
export function codexModels(input: Frame[], defaultModelId?: string): AgentModel[] {
  return modelCatalog(input.map(record).filter(model => !model.hidden).map(model => {
    const options: unknown[] = Array.isArray(model.supportedReasoningEfforts) ? model.supportedReasoningEfforts : []
    const levels = [...new Set(options.map(value => record(value).reasoningEffort).filter((level): level is string => typeof level === 'string' && REASONING_EFFORT_PATTERN.test(level)))].slice(0, 32)
    const defaultLevel = model.defaultReasoningEffort
    const isDefault = model.isDefault === true || (Boolean(defaultModelId) && model.model === defaultModelId)
    return {
      id: model.model, name: model.displayName,
      ...(isDefault ? { isDefault: true as const } : {}),
      ...(typeof defaultLevel === 'string' && levels.includes(defaultLevel) ? { reasoning: { levels, defaultLevel } } : {}),
    }
  }))
}
function formatContextWindowLabel(tokens: number): string {
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) return `${tokens / 1_000_000}M`
  if (tokens >= 1_000 && tokens % 1_000 === 0) return `${tokens / 1_000}K`
  return String(tokens)
}

function acpConfigReasoning(opened: Frame): { levels: string[]; defaultLevel: string } | undefined {
  const configs = (Array.isArray(opened.configOptions) ? opened.configOptions : []).map(record)
  const thought = configs.find(option => option.type === 'select' && (option.category === 'thought_level' || option.id === 'thought_level'))
  if (!thought || !Array.isArray(thought.options)) return undefined
  const levels = [...new Set(thought.options
    .map(opt => record(opt).value)
    .filter((v): v is string => typeof v === 'string' && REASONING_EFFORT_PATTERN.test(v)))]
    .slice(0, 32)
  if (!levels.length) return undefined
  const current = typeof thought.currentValue === 'string' && levels.includes(thought.currentValue)
    ? thought.currentValue
    : levels[0]!
  return { levels, defaultLevel: current }
}

function acpConfigContextWindow(opened: Frame): { options: AgentModelOption[]; defaultValue: string } | undefined {
  const configs = (Array.isArray(opened.configOptions) ? opened.configOptions : []).map(record)
  const cw = configs.find(option => option.type === 'select' && (option.category === 'context_window' || option.id === 'context_window'))
  if (!cw || !Array.isArray(cw.options)) return undefined
  const seen = new Set<string>()
  const options: AgentModelOption[] = []
  for (const raw of cw.options) {
    const opt = record(raw)
    const value = typeof opt.value === 'string' ? opt.value.trim() : ''
    if (!value || !CONTEXT_WINDOW_PATTERN.test(value) || seen.has(value)) continue
    seen.add(value)
    const label = typeof opt.name === 'string' && opt.name.trim() ? opt.name.trim().slice(0, 64) : formatContextWindowLabel(Number(value))
    options.push({ value, label })
    if (options.length >= 16) break
  }
  if (options.length < 2) return undefined
  const current = typeof cw.currentValue === 'string' && seen.has(cw.currentValue) ? cw.currentValue : options[0]!.value
  return { options, defaultValue: current }
}

function extractAcpModelExtras(meta: Frame): Pick<AgentModel, 'credits' | 'reasoning'> {
  const credits = typeof meta.credits === 'string' && meta.credits.trim() ? meta.credits.trim().slice(0, 64) : undefined
  const rawEfforts = Array.isArray(meta.effortOptions) ? meta.effortOptions : []
  const effortLevels = [...new Set(rawEfforts
    .map(item => record(item).value)
    .filter((v): v is string => typeof v === 'string' && REASONING_EFFORT_PATTERN.test(v)))]
    .slice(0, 32)
  const reasoning = effortLevels.length
    ? { levels: effortLevels, defaultLevel: effortLevels.includes('high') ? 'high' : effortLevels[0]! }
    : undefined
  return { ...(credits ? { credits } : {}), ...(reasoning ? { reasoning } : {}) }
}

const EFFORT_LEVEL_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
const KNOWN_EFFORT_LEVELS = new Set<string>(EFFORT_LEVEL_ORDER)

function inferAcpVariantReasoning(
  id: string,
  availableIds: readonly string[],
  currentReasoning?: { levels: string[]; defaultLevel: string },
): { levels: string[]; defaultLevel: string } | undefined {
  const allowed = new Set<string>(KNOWN_EFFORT_LEVELS)
  for (const level of currentReasoning?.levels ?? []) allowed.add(level)
  const prefix = `${id}-`
  const discovered: string[] = []
  const seen = new Set<string>()
  for (const candidate of availableIds) {
    if (!candidate.startsWith(prefix)) continue
    const suffix = candidate.slice(prefix.length)
    if (!suffix || !allowed.has(suffix) || !REASONING_EFFORT_PATTERN.test(suffix) || seen.has(suffix)) continue
    seen.add(suffix)
    discovered.push(suffix)
  }
  if (!discovered.length) return undefined
  const rank = (level: string) => {
    const currentIdx = currentReasoning?.levels.indexOf(level) ?? -1
    if (currentIdx >= 0) return currentIdx
    const knownIdx = EFFORT_LEVEL_ORDER.indexOf(level as (typeof EFFORT_LEVEL_ORDER)[number])
    if (knownIdx >= 0) return 100 + knownIdx
    return 1000 + discovered.indexOf(level)
  }
  const levels = [...discovered].sort((a, b) => rank(a) - rank(b)).slice(0, 32)
  const defaultLevel = levels.includes('high') ? 'high' : levels[0]!
  return { levels, defaultLevel }
}

export function acpModels(opened: Frame): AgentModel[] {
  const availableById = new Map<string, Frame>()
  if (Array.isArray(opened.models?.availableModels)) {
    for (const raw of opened.models.availableModels) {
      const entry = record(raw)
      if (typeof entry.modelId === 'string' && entry.modelId) availableById.set(entry.modelId, entry)
    }
  }
  const availableIds = [...availableById.keys()]
  const currentReasoning = acpConfigReasoning(opened)
  const currentContextWindow = acpConfigContextWindow(opened)

  const enrich = (id: string, name: string, isCurrent: boolean, rawDesc?: unknown, inferVariants = false): AgentModel => {
    const metaEntry = availableById.get(id)
    const meta = record(metaEntry?._meta)
    const extras = extractAcpModelExtras(meta)
    const descSource = typeof rawDesc === 'string' ? rawDesc.trim() : typeof metaEntry?.description === 'string' ? metaEntry.description.trim() : ''
    const description = descSource ? descSource.slice(0, 400) : undefined
    const reasoning = isCurrent && currentReasoning
      ? currentReasoning
      : (extras.reasoning ?? (inferVariants ? inferAcpVariantReasoning(id, availableIds, currentReasoning) : undefined))
    const contextWindow = isCurrent && currentContextWindow ? currentContextWindow : undefined
    return {
      id,
      name,
      ...(description ? { description } : {}),
      ...(extras.credits ? { credits: extras.credits } : {}),
      ...(isCurrent ? { isDefault: true as const } : {}),
      ...(reasoning ? { reasoning } : {}),
      ...(contextWindow ? { contextWindow } : {}),
    }
  }

  const configs = (Array.isArray(opened.configOptions) ? opened.configOptions : []).map(record).filter(option => option.category === 'model' || (!option.category && option.id === 'model'))
  if (configs.length) {
    const config = configs[0]!
    if (configs.length !== 1 || config.type !== 'select' || !Array.isArray(config.options)) throw new Error(t('Agent 返回了不明确的模型配置。'))
    const currentValue = typeof config.currentValue === 'string' ? config.currentValue : ''
    const disabled = (option: Frame) => option.disabled === true || option.enabled === false || (typeof option.disabledReason === 'string' && Boolean(option.disabledReason.trim()))
    return modelCatalog(config.options.flatMap((option: Frame) =>
      Array.isArray(option.options)
        ? option.options.map((v: Frame) => ({ ...enrich(v.value, `${option.name ?? option.group} · ${v.name}`, Boolean(currentValue && v.value === currentValue), v.description, true), ...(disabled(option) || disabled(v) ? { disabled: true } : {}) }))
        : [{ ...enrich(option.value, option.name, Boolean(currentValue && option.value === currentValue), option.description, true), ...(disabled(option) ? { disabled: true } : {}) }],
    ))
  }
  if (!Array.isArray(opened.models?.availableModels)) throw new Error(t('Agent 未提供模型列表，可手动填写或沿用默认模型。'))
  const currentId = typeof opened.models?.currentModelId === 'string' ? opened.models.currentModelId : ''
  return modelCatalog(opened.models.availableModels.map((option: Frame) =>
    enrich(option.modelId, option.name, Boolean(currentId && option.modelId === currentId), option.description, false),
  ))
}
export function zcodeModels(settings: unknown): AgentModel[] {
  const model = record(record(settings).model)
  const options = model.available
  if (!Array.isArray(options)) throw new Error(t('此 ZCode 未返回模型目录，可手动填写或沿用默认模型。'))
  const enabled = options.filter((value: Frame) => !value.disabledReason)
  if (!enabled.length) {
    throw new Error(t('ZCode 未返回可用模型。ZCode 桌面端内置 CLI 不会向外部协议暴露账号登录模型；请在「模型供应商」中为 ZCode 绑定 API Key，或在 ZCode 中配置 API Key 供应商。'))
  }
  const current = record(model.current)
  const currentId = typeof current.providerId === 'string' && typeof current.modelId === 'string' ? `${current.providerId}/${current.modelId}` : ''
  return modelCatalog(enabled.map((value: Frame) => {
    const ref = record(value.ref)
    if (typeof ref.providerId !== 'string' || !ref.providerId || ref.providerId.includes('/') || typeof ref.modelId !== 'string' || !ref.modelId || typeof value.label !== 'string') throw new Error(t('ZCode 模型标识格式不兼容。'))
    const id = `${ref.providerId}/${ref.modelId}`
    const reasoningRaw = record(value.reasoning)
    const levels = Array.isArray(reasoningRaw.levels)
      ? [...new Set(reasoningRaw.levels.map((item: unknown) => record(item).value).filter((v): v is string => typeof v === 'string' && REASONING_EFFORT_PATTERN.test(v)))]
      : []
    const defaultLevel = typeof reasoningRaw.defaultLevel === 'string' && levels.includes(reasoningRaw.defaultLevel)
      ? reasoningRaw.defaultLevel
      : levels[0]
    return {
      id, name: `${value.providerLabel ?? ref.providerId} · ${value.label}`,
      ...(currentId && id === currentId ? { isDefault: true as const } : {}),
      ...(levels.length > 1 && defaultLevel ? { reasoning: { levels, defaultLevel } } : {}),
    }
  }))
}
export function zcodeModelSelection(settings: unknown, requested: string, requestedEffort?: string | null): Frame {
  const model = record(record(settings).model), options = Array.isArray(model.available) ? model.available.map(record) : []
  const choices = options.filter(value => `${value.ref?.providerId}/${value.ref?.modelId}` === requested)
  if (choices.length !== 1 || choices[0]!.disabledReason) throw new Error(t('ZCode 未提供可用的指定模型，请刷新目录或沿用默认模型。'))
  const choice = choices[0]!, ref = record(choice.ref), reasoning = record(choice.reasoning)
  const levels = Array.isArray(reasoning.levels) ? reasoning.levels.map(record) : []
  const current = record(model.current), same = current.providerId === ref.providerId && current.modelId === ref.modelId
  const explicitEffort = typeof requestedEffort === 'string' && requestedEffort.trim() ? requestedEffort.trim() : undefined
  const effort = explicitEffort ?? (same ? current.options?.reasoningLevel : undefined) ?? ref.options?.reasoningLevel ?? reasoning.defaultLevel
  if (levels.length && (typeof effort !== 'string' || !levels.some(value => value.value === effort))) throw new Error(t('ZCode 未提供该模型的有效默认推理等级，请在原客户端配置后重试。'))
  return { providerId: ref.providerId, modelId: ref.modelId, ...(effort !== undefined ? { options: { reasoningLevel: effort } } : {}) }
}
