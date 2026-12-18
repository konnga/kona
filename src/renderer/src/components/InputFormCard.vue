<script setup lang="ts">
import { t } from '../i18n'
import { ref, watch } from 'vue'
import { BButton, BCheckbox, BSelectButton, BTextField } from '@buddy-ui/vue'
import type { ChatItem, PermissionAnswer } from '../../../shared/protocol'
import { validateFormValues, type FormField, type FormValue } from '../../../shared/input-form'

const props = defineProps<{ item: ChatItem }>()
const emit = defineEmits<{ answer: [input: PermissionAnswer] }>()
const values = ref<Record<string, FormValue>>(Object.create(null)), errors = ref<Record<string, string>>({})
watch(() => props.item.requestId, () => {
  values.value = Object.create(null); errors.value = {}
  for (const field of props.item.form?.fields ?? []) if (field.default !== undefined) values.value[field.id] = Array.isArray(field.default) ? [...field.default] : field.default
}, { immediate: true })
watch(() => props.item.state, value => { if (value !== 'pending') { values.value = Object.create(null); errors.value = {} } })
function select(field: FormField): string {
  const value = values.value[field.id]
  if (value === undefined) return ''
  if (field.type === 'boolean') return value ? 'yes' : 'no'
  const index = field.options?.findIndex(option => option.value === value) ?? -1
  return index < 0 ? '' : `choice:${index}`
}
function setValue(field: FormField, value: FormValue): void { values.value[field.id] = value; delete errors.value[field.id]; delete errors.value.form }
function selected(field: FormField, value: string): void {
  if (field.type === 'boolean') setValue(field, value === 'yes')
  else { const option = field.options?.[Number(value.slice(7))]; if (option) setValue(field, option.value) }
}
function toggle(field: FormField, choice: string, enabled: boolean): void {
  const value = values.value[field.id], selected = Array.isArray(value) ? value : []
  setValue(field, enabled ? [...new Set([...selected, choice])] : selected.filter(value => value !== choice))
}
function answer(allowed: boolean): void {
  if (props.item.state !== 'pending' || !props.item.requestId || !props.item.form) return
  const result = validateFormValues(props.item.form, values.value)
  errors.value = allowed ? result.errors : {}
  if (allowed && Object.keys(result.errors).length) return
  emit('answer', { sessionId: props.item.sessionId, requestId: props.item.requestId, allowed, ...(allowed ? { formValues: result.values } : {}) })
}
</script>

<template>
  <form class="question-card mcp-form" :aria-label="item.title" novalidate @submit.prevent="answer(true)">
    <h3>{{ item.title }}</h3>
    <p v-if="item.text" class="mcp-form-message">{{ item.text }}</p>
    <template v-if="item.state === 'pending'">
      <div v-for="field in item.form?.fields" :key="field.id" class="question-field">
        <p v-if="field.type === 'boolean' || field.type === 'select'" class="mcp-form-label">{{ field.label }}{{ field.required ? ' *' : '' }}</p>
        <BSelectButton v-if="field.type === 'boolean' || field.type === 'select'" :model-value="select(field)" :label="field.label" :required="field.required" :options="field.type === 'boolean' ? [{ value: 'yes', label: t('是') }, { value: 'no', label: t('否') }] : (field.options ?? []).map((option, index) => ({ value: `choice:${index}`, label: option.label }))" @update:model-value="selected(field, $event)" />
        <fieldset v-else-if="field.type === 'multiselect'" class="mcp-form-choices">
          <legend>{{ field.label }}{{ field.required ? ' *' : '' }}</legend>
          <BCheckbox v-for="option in field.options" :key="option.value" :label="option.label" :model-value="Array.isArray(values[field.id]) && (values[field.id] as string[]).includes(option.value)" @update:model-value="toggle(field, option.value, $event)" />
        </fieldset>
        <BTextField v-else :label="field.label" :model-value="String(values[field.id] ?? '')" :required="field.required" :inputmode="field.type === 'integer' ? 'numeric' : field.type === 'number' ? 'decimal' : undefined" :maxlength="field.maxLength ?? 20000" :hint="field.format === 'date' ? 'YYYY-MM-DD' : field.format === 'date-time' ? 'YYYY-MM-DDTHH:mm:ssZ' : ''" @update:model-value="setValue(field, $event)" />
        <p v-if="field.description" class="muted mcp-form-message">{{ field.description }}</p>
        <p v-if="errors[field.id]" class="inspection-error" role="alert">{{ errors[field.id] }}</p>
        <BButton v-if="!field.required && values[field.id] !== undefined" variant="ghost" size="sm" class="mcp-form-clear" :aria-label="t('不填写 {0}', { 0: field.label })" @click="delete values[field.id]">{{ t('不填写') }}</BButton>
      </div>
      <p v-if="errors.form" class="inspection-error" role="alert">{{ errors.form }}</p>
      <div class="inline-actions"><BButton @click="answer(false)">{{ t('拒绝') }}</BButton><BButton type="submit" variant="primary">{{ t('提交信息') }}</BButton></div>
    </template>
    <p v-else class="muted">{{ item.state === 'approved' ? t('已提交') : item.state === 'denied' ? t('已拒绝') : t('请求已过期') }}</p>
  </form>
</template>
