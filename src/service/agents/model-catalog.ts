import { t } from '../../shared/i18n'
import { z } from 'zod'
import { REASONING_EFFORT_PATTERN, type AgentModel } from '../../shared/agent-models'
import { record, type Frame } from './json-process'

const reasoningEffort = z.string().regex(REASONING_EFFORT_PATTERN)
export const codexModelSelectionSchema = z.object({ model: z.string().trim().min(1).max(4096), effort: reasoningEffort.nullable() }).strict()
const modelsSchema = z.array(z.object({
  id: z.string().min(1).max(4096), name: z.string().min(1).max(200),
  isDefault: z.literal(true).optional(),
  reasoning: z.object({ levels: z.array(reasoningEffort).min(1).max(32), defaultLevel: reasoningEffort }).optional(),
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
export function acpModels(opened: Frame): AgentModel[] {
  const configs = (Array.isArray(opened.configOptions) ? opened.configOptions : []).map(record).filter(option => option.category === 'model' || (!option.category && option.id === 'model'))
  if (configs.length) {
    const config = configs[0]!
    if (configs.length !== 1 || config.type !== 'select' || !Array.isArray(config.options)) throw new Error(t('Agent 返回了不明确的模型配置。'))
    const currentValue = typeof config.currentValue === 'string' ? config.currentValue : ''
    return modelCatalog(config.options.flatMap((option: Frame) =>
      Array.isArray(option.options)
        ? option.options.map((v: Frame) => ({ id: v.value, name: `${option.name ?? option.group} · ${v.name}`, ...(currentValue && v.value === currentValue ? { isDefault: true as const } : {}) }))
        : [{ id: option.value, name: option.name, ...(currentValue && option.value === currentValue ? { isDefault: true as const } : {}) }],
    ))
  }
  if (!Array.isArray(opened.models?.availableModels)) throw new Error(t('Agent 未提供模型列表，可手动填写或沿用默认模型。'))
  const currentId = typeof opened.models?.currentModelId === 'string' ? opened.models.currentModelId : ''
  return modelCatalog(opened.models.availableModels.map((option: Frame) => ({
    id: option.modelId, name: option.name,
    ...(currentId && option.modelId === currentId ? { isDefault: true as const } : {}),
  })))
}
export function zcodeModels(settings: unknown): AgentModel[] {
  const model = record(record(settings).model)
  const options = model.available
  if (!Array.isArray(options)) throw new Error(t('此 ZCode 未返回模型目录，可手动填写或沿用默认模型。'))
  const current = record(model.current)
  const currentId = typeof current.providerId === 'string' && typeof current.modelId === 'string' ? `${current.providerId}/${current.modelId}` : ''
  return modelCatalog(options.filter((value: Frame) => !value.disabledReason).map((value: Frame) => {
    const ref = record(value.ref)
    if (typeof ref.providerId !== 'string' || !ref.providerId || ref.providerId.includes('/') || typeof ref.modelId !== 'string' || !ref.modelId || typeof value.label !== 'string') throw new Error(t('ZCode 模型标识格式不兼容。'))
    const id = `${ref.providerId}/${ref.modelId}`
    return {
      id, name: `${value.providerLabel ?? ref.providerId} · ${value.label}`,
      ...(currentId && id === currentId ? { isDefault: true as const } : {}),
    }
  }))
}
export function zcodeModelSelection(settings: unknown, requested: string): Frame {
  const model = record(record(settings).model), options = Array.isArray(model.available) ? model.available.map(record) : []
  const choices = options.filter(value => `${value.ref?.providerId}/${value.ref?.modelId}` === requested)
  if (choices.length !== 1 || choices[0]!.disabledReason) throw new Error(t('ZCode 未提供可用的指定模型，请刷新目录或沿用默认模型。'))
  const choice = choices[0]!, ref = record(choice.ref), reasoning = record(choice.reasoning)
  const levels = Array.isArray(reasoning.levels) ? reasoning.levels.map(record) : []
  const current = record(model.current), same = current.providerId === ref.providerId && current.modelId === ref.modelId
  const effort = (same ? current.options?.reasoningLevel : undefined) ?? ref.options?.reasoningLevel ?? reasoning.defaultLevel
  if (levels.length && (typeof effort !== 'string' || !levels.some(value => value.value === effort))) throw new Error(t('ZCode 未提供该模型的有效默认推理等级，请在原客户端配置后重试。'))
  return { providerId: ref.providerId, modelId: ref.modelId, ...(effort !== undefined ? { options: { reasoningLevel: effort } } : {}) }
}
