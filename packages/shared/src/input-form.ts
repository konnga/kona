import { t } from './i18n'
export type FormValue = string | number | boolean | string[]
export interface FormField {
  id: string; label: string; description: string; required: boolean
  type: 'string' | 'number' | 'integer' | 'boolean' | 'select' | 'multiselect'
  options?: { value: string; label: string }[]
  default?: FormValue
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number
  minItems?: number; maxItems?: number; format?: 'email' | 'uri' | 'date' | 'date-time'
}
export interface InputForm { server: string; fields: FormField[] }
export interface FormValidation { values: Record<string, FormValue>; errors: Record<string, string> }

const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
function formatValid(value: string, format: FormField['format']): boolean {
  if (format === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  if (format === 'uri') { try { return !!new URL(value).protocol } catch { return false } }
  if (format === 'date') return date(value)
  if (format === 'date-time') return date(value.slice(0, 10)) && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) && Number.isFinite(Date.parse(value))
  return true
}

// Application-level form validation, independent of any Agent wire protocol.
// Both the UI and backend use these normalized rules; the backend is authoritative.
export function validateFormValues(form: InputForm, input: unknown): FormValidation {
  const values: Record<string, FormValue> = Object.create(null), errors: Record<string, string> = Object.create(null)
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { values, errors: { form: t('表单数据无效。') } }
  const data = input as Record<string, unknown>, ids = new Set(form.fields.map(field => field.id))
  if (Object.keys(data).some(id => !ids.has(id))) errors.form = t('回答包含当前表单之外的字段。')
  for (const field of form.fields) {
    let value = Object.hasOwn(data, field.id) ? data[field.id] : undefined
    if (value === undefined || (['number', 'integer'].includes(field.type) && value === '')) {
      if (field.required) errors[field.id] = t('请填写此字段。')
      continue
    }
    if (field.type === 'number' || field.type === 'integer') {
      if (typeof value === 'string' && /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(value.trim())) value = Number(value)
      if (typeof value !== 'number' || !Number.isFinite(value) || field.type === 'integer' && !Number.isSafeInteger(value)) errors[field.id] = field.type === 'integer' ? t('请输入有效整数。') : t('请输入有效数字。')
      else if (field.minimum !== undefined && value < field.minimum || field.maximum !== undefined && value > field.maximum) errors[field.id] = t('数字超出允许范围。')
      else values[field.id] = value
    } else if (field.type === 'boolean') {
      if (typeof value !== 'boolean') errors[field.id] = t('请选择是或否。')
      else values[field.id] = value
    } else if (field.type === 'multiselect') {
      if (!Array.isArray(value) || value.some(choice => typeof choice !== 'string' || !field.options?.some(option => option.value === choice)) || new Set(value).size !== value.length) errors[field.id] = t('请选择列表中的选项。')
      else if (value.length < (field.minItems ?? 0) || value.length > (field.maxItems ?? 100)) errors[field.id] = t('所选数量不符合要求。')
      else values[field.id] = [...value] as string[]
    } else {
      if (typeof value !== 'string') errors[field.id] = t('请输入文本。')
      else if (field.type === 'select' && !field.options?.some(option => option.value === value)) errors[field.id] = t('请选择列表中的选项。')
      else if ([...value].length < (field.minLength ?? 0) || [...value].length > (field.maxLength ?? 20000)) errors[field.id] = t('文本长度不符合要求。')
      else if (!formatValid(value, field.format)) errors[field.id] = t('输入格式不符合要求。')
      else values[field.id] = value
    }
  }
  return { values, errors }
}
