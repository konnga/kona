<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSelectButton } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { AgentRole, ExecutionDefaults, PresetSelection, TaskPresets, TaskTemplate } from '../../../shared/task-presets'
import TaskPresetLibrary from './TaskPresetLibrary.vue'
const props = defineProps<{ modelValue: PresetSelection; snapshot: Snapshot; projectId: string; active: boolean; disabled: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: PresetSelection]; template: [value: TaskTemplate]; defaults: [value: ExecutionDefaults] }>()
const data = ref<TaskPresets>({ roles: [], templates: [] }), templateId = ref('none'), roleId = ref('none'), chosenRole = ref<AgentRole | null>(null), library = ref(false), error = ref(''), loading = ref(false), roleOpen = ref(false)
const template = computed(() => data.value.templates.find(v => v.id === templateId.value && !v.archived)), role = computed(() => data.value.roles.find(v => v.id === roleId.value && !v.archived))
const stale = computed(() => !!props.modelValue.role && (!data.value.roles.some(v => !v.archived && v.id === props.modelValue.role?.id && v.revision === props.modelValue.role.revision)) || !!props.modelValue.template && !data.value.templates.some(v => !v.archived && v.id === props.modelValue.template?.id && v.revision === props.modelValue.template.revision))
function failure(cause: unknown) { return cause instanceof Error ? cause.message : t('读取角色或模板失败。') }
async function refresh() {
  loading.value = true
  try {
    data.value = await window.desktop!.taskPresets()
    chosenRole.value = data.value.roles.find(value => value.id === props.modelValue.role?.id && value.revision === props.modelValue.role.revision && !value.archived) ?? null
  } catch (cause) { error.value = failure(cause) }
  finally { loading.value = false }
}
function applyTemplate() {
  const value = template.value; if (!value) return
  const role = value.roleId ? data.value.roles.find(v => v.id === value.roleId && !v.archived) : null
  if (value.roleId && !role) { error.value = t('模板角色已归档，请先编辑模板选择可用角色。'); return }
  error.value = ''; roleId.value = role?.id ?? 'none'; chosenRole.value = role ?? null
  emit('update:modelValue', { template: { id: value.id, revision: value.revision }, role: role ? { id: role.id, revision: role.revision } : null }); emit('template', value)
}
function applyRole() {
  if (roleId.value !== 'none' && !role.value) return
  const value = role.value; chosenRole.value = value ?? null; error.value = ''
  emit('update:modelValue', { template: props.modelValue.template ? { ...props.modelValue.template } : null, role: value ? { id: value.id, revision: value.revision } : null })
  if (value) emit('defaults', { agentId: value.agentId, model: value.model, historyMode: value.historyMode })
}
watch(() => props.active, value => { if (value) { templateId.value = props.modelValue.template?.id ?? 'none'; roleId.value = props.modelValue.role?.id ?? 'none'; chosenRole.value = null; void refresh() } }, { immediate: true })
</script>
<template>
  <div class="preset-picker">
    <div class="preset-picker-row"><BSelectButton v-model="templateId" :label="t('任务模板')" :options="[{ value: 'none', label: t('选择模板') }, ...data.templates.filter(v => !v.archived).map(v => ({ value: v.id, label: v.name }))]" :disabled="disabled || loading" /><BButton :disabled="disabled || !template" @click="applyTemplate">{{ t('载入模板') }}</BButton></div>
    <div class="preset-picker-row"><BSelectButton v-model="roleId" :label="t('任务角色')" :options="[{ value: 'none', label: t('不使用角色') }, ...data.roles.filter(v => !v.archived).map(v => ({ value: v.id, label: v.name }))]" :disabled="disabled || loading" /><BButton :disabled="disabled || loading" @click="applyRole">{{ t('应用角色') }}</BButton></div>
    <BDisclosureGroup v-if="chosenRole" v-model:open="roleOpen" :label="t('角色约定：{0}', { 0: chosenRole.name })" variant="plain"><pre class="preset-copy">{{ chosenRole.instructions }}</pre></BDisclosureGroup>
    <p v-if="error || stale" role="alert" class="inspection-error">{{ error || t('所选角色或模板已变化，请重新载入。') }}</p>
    <div class="task-actions"><BButton size="sm" variant="ghost" :disabled="disabled" @click="library = true">{{ t('管理角色与模板') }}</BButton><BButton v-if="modelValue.role || modelValue.template" size="sm" variant="ghost" :disabled="disabled" @click="emit('update:modelValue', { role: null, template: null }); chosenRole = null; roleId = 'none'; templateId = 'none'">{{ t('清除来源与角色') }}</BButton></div>
  </div>
  <TaskPresetLibrary v-model:open="library" :snapshot="snapshot" :project-id="projectId" :available="!disabled" @changed="refresh" />
</template>
