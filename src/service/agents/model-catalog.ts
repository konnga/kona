import { z } from 'zod'
import { REASONING_EFFORT_PATTERN, type AgentModel } from '../../shared/agent-models'
import { record, type Frame } from './json-process'

const reasoningEffort = z.string().regex(REASONING_EFFORT_PATTERN)
export const codexModelSelectionSchema = z.object({ model: z.string().trim().min(1).max(4096), effort: reasoningEffort.nullable() }).strict()
const modelsSchema = z.array(z.object({
  id: z.string().min(1).max(4096), name: z.string().min(1).max(200),
  reasoning: z.object({ levels: z.array(reasoningEffort).min(1).max(32), defaultLevel: reasoningEffort }).optional(),
})).max(500)
export function modelCatalog(input: unknown): AgentModel[] {
  const parsed = modelsSchema.safeParse(input)
  if (!parsed.success) throw new Error('Agent 模型目录格式不兼容或超过 500 个模型。')
  const result = new Map<string, AgentModel>()
  for (const item of parsed.data) {
    const previous = result.get(item.id)
    if (previous && JSON.stringify(previous) !== JSON.stringify(item)) throw new Error('Agent 返回了含义不一致的重复模型标识。')
    result.set(item.id, item)
  }
  return [...result.values()]
}
export function codexModels(input: Frame[]): AgentModel[] {
  return modelCatalog(input.map(record).filter(model => !model.hidden).map(model => {
    const options: unknown[] = Array.isArray(model.supportedReasoningEfforts) ? model.supportedReasoningEfforts : []
    const levels = [...new Set(options.map(value => record(value).reasoningEffort).filter((level): level is string => typeof level === 'string' && REASONING_EFFORT_PATTERN.test(level)))].slice(0, 32)
    const defaultLevel = model.defaultReasoningEffort
    return { id: model.model, name: model.displayName,
      ...(typeof defaultLevel === 'string' && levels.includes(defaultLevel) ? { reasoning: { levels, defaultLevel } } : {}) }
  }))
}
export function acpModels(opened: Frame): AgentModel[] {
  const configs = (Array.isArray(opened.configOptions) ? opened.configOptions : []).map(record).filter(option => option.category === 'model' || (!option.category && option.id === 'model'))
  if (configs.length) {
    const config = configs[0]!
    if (configs.length !== 1 || config.type !== 'select' || !Array.isArray(config.options)) throw new Error('Agent 返回了不明确的模型配置。')
    return modelCatalog(config.options.flatMap((option: Frame) => Array.isArray(option.options) ? option.options.map((v: Frame) => ({ id: v.value, name: `${option.name ?? option.group} · ${v.name}` })) : [{ id: option.value, name: option.name }]))
  }
  if (!Array.isArray(opened.models?.availableModels)) throw new Error('Agent 未提供模型列表，可手动填写或沿用默认模型。')
  return modelCatalog(opened.models.availableModels.map((option: Frame) => ({ id: option.modelId, name: option.name })))
}
export function zcodeModels(settings: unknown): AgentModel[] {
  const options = record(record(settings).model).available
  if (!Array.isArray(options)) throw new Error('此 ZCode 未返回模型目录，可手动填写或沿用默认模型。')
  return modelCatalog(options.filter((value: Frame) => !value.disabledReason).map((value: Frame) => {
    const ref = record(value.ref)
    if (typeof ref.providerId !== 'string' || !ref.providerId || ref.providerId.includes('/') || typeof ref.modelId !== 'string' || !ref.modelId || typeof value.label !== 'string') throw new Error('ZCode 模型标识格式不兼容。')
    return { id: `${ref.providerId}/${ref.modelId}`, name: `${value.providerLabel ?? ref.providerId} · ${value.label}` }
  }))
}
export function zcodeModelSelection(settings: unknown, requested: string): Frame {
  const model = record(record(settings).model), options = Array.isArray(model.available) ? model.available.map(record) : []
  const choices = options.filter(value => `${value.ref?.providerId}/${value.ref?.modelId}` === requested)
  if (choices.length !== 1 || choices[0]!.disabledReason) throw new Error('ZCode 未提供可用的指定模型，请刷新目录或沿用默认模型。')
  const choice = choices[0]!, ref = record(choice.ref), reasoning = record(choice.reasoning)
  const levels = Array.isArray(reasoning.levels) ? reasoning.levels.map(record) : []
  const current = record(model.current), same = current.providerId === ref.providerId && current.modelId === ref.modelId
  const effort = (same ? current.options?.reasoningLevel : undefined) ?? ref.options?.reasoningLevel ?? reasoning.defaultLevel
  if (levels.length && (typeof effort !== 'string' || !levels.some(value => value.value === effort))) throw new Error('ZCode 未提供该模型的有效默认推理等级，请在原客户端配置后重试。')
  return { providerId: ref.providerId, modelId: ref.modelId, ...(effort !== undefined ? { options: { reasoningLevel: effort } } : {}) }
}
