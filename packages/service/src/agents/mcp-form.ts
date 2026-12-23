import { t } from '@kona/shared/i18n'
import { z } from 'zod'
import { validateFormValues, type FormField, type InputForm } from '@kona/shared/input-form'

const text = z.string().max(20000), title = z.string().max(200)
const option = z.object({ const: text, title }).strict()
const meta = { title: title.optional(), description: z.string().max(4000).optional() }
const enumValues = z.array(text).min(1).max(100)
const primitive = z.union([
  z.object({ ...meta, type: z.literal('string'), enum: enumValues, enumNames: z.array(title).max(100).optional(), default: text.optional() }).strict(),
  z.object({ ...meta, type: z.literal('string'), oneOf: z.array(option).min(1).max(100), default: text.optional() }).strict(),
  z.object({ ...meta, type: z.literal('string'), minLength: z.number().int().min(0).max(20000).optional(), maxLength: z.number().int().min(0).max(20000).optional(), format: z.enum(['email', 'uri', 'date', 'date-time']).optional(), default: text.optional() }).strict(),
  z.object({ ...meta, type: z.enum(['number', 'integer']), minimum: z.number().finite().optional(), maximum: z.number().finite().optional(), default: z.number().finite().optional() }).strict(),
  z.object({ ...meta, type: z.literal('boolean'), default: z.boolean().optional() }).strict(),
  z.object({ ...meta, type: z.literal('array'), minItems: z.number().int().min(0).max(100).optional(), maxItems: z.number().int().min(0).max(100).optional(), items: z.union([z.object({ type: z.literal('string'), enum: enumValues }).strict(), z.object({ anyOf: z.array(option).min(1).max(100) }).strict()]), default: z.array(text).max(100).optional() }).strict(),
])
const key = z.string().min(1).max(128).refine(value => !['__proto__', 'constructor', 'prototype'].includes(value))
const schema = z.object({ $schema: z.string().max(1024).optional(), type: z.literal('object'), properties: z.record(key, primitive), required: z.array(key).max(30).optional() }).strict()

export function parseMcpForm(server: unknown, raw: unknown): InputForm {
  if (typeof server !== 'string' || !server || server.length > 200) throw new Error(t('MCP 表单缺少有效的来源标识。'))
  const properties = raw && typeof raw === 'object' ? (raw as { properties?: unknown }).properties : undefined
  if (properties && typeof properties === 'object' && Object.keys(properties).some(id => ['__proto__', 'constructor', 'prototype'].includes(id))) throw new Error(t('MCP 表单字段标识无效。'))
  const result = schema.safeParse(raw)
  if (!result.success) throw new Error(t('此 MCP 表单包含不支持的字段或约束，已取消。'))
  const data = result.data, entries = Object.entries(data.properties), required = data.required ?? []
  if (entries.length > 30 || new Set(required).size !== required.length || required.some(id => !Object.hasOwn(data.properties, id))) throw new Error(t('MCP 表单字段数量或必填声明无效。'))
  const fields = entries.map(([id, source]): FormField => {
    const field: FormField = { id, label: source.title || id, description: source.description ?? '', required: required.includes(id), type: source.type === 'array' ? 'multiselect' : source.type, ...(source.default !== undefined ? { default: source.default } : {}) }
    if (source.type === 'string' && 'enum' in source) {
      if (source.enumNames && source.enumNames.length !== source.enum.length) throw new Error(t('MCP 选项标签与值不匹配。'))
      field.type = 'select'; field.options = source.enum.map((value, index) => ({ value, label: source.enumNames?.[index] || value || t('（空值）') }))
    } else if (source.type === 'string' && 'oneOf' in source) {
      field.type = 'select'; field.options = source.oneOf.map(value => ({ value: value.const, label: value.title || value.const || t('（空值）') }))
    } else if (source.type === 'array') {
      field.options = 'enum' in source.items ? source.items.enum.map(value => ({ value, label: value || t('（空值）') })) : source.items.anyOf.map(value => ({ value: value.const, label: value.title || value.const || t('（空值）') }))
      if (source.minItems !== undefined) field.minItems = source.minItems
      if (source.maxItems !== undefined) field.maxItems = source.maxItems
      if ((field.minItems ?? 0) > (field.maxItems ?? 100)) throw new Error(t('MCP 多选数量范围无效。'))
    } else if (source.type === 'number' || source.type === 'integer') {
      if (source.minimum !== undefined) field.minimum = source.minimum
      if (source.maximum !== undefined) field.maximum = source.maximum
      if (field.minimum !== undefined && field.maximum !== undefined && field.minimum > field.maximum) throw new Error(t('MCP 数值范围无效。'))
    } else if (source.type === 'string') {
      if (source.minLength !== undefined) field.minLength = source.minLength
      if (source.maxLength !== undefined) field.maxLength = source.maxLength
      if (source.format !== undefined) field.format = source.format
      if ((field.minLength ?? 0) > (field.maxLength ?? 20000)) throw new Error(t('MCP 文本长度范围无效。'))
    }
    if (field.options && new Set(field.options.map(option => option.value)).size !== field.options.length) throw new Error(t('MCP 表单包含重复选项。'))
    if (field.default !== undefined && Object.keys(validateFormValues({ server, fields: [field] }, { [id]: field.default }).errors).length) throw new Error(t('MCP 表单默认值不符合声明约束。'))
    return field
  })
  return { server, fields }
}

export function mcpFormAnswers(form: InputForm, input: unknown) {
  const result = validateFormValues(form, input)
  if (Object.keys(result.errors).length) throw new Error(t('表单回答不符合当前请求，请检查必填字段、格式与取值范围。'))
  return result.values
}
