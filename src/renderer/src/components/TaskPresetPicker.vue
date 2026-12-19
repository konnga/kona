<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch } from 'vue'
import { SlidersHorizontal, X } from '@lucide/vue'
import { BButton, BDisclosureGroup, BSelectButton } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { AgentRole, ExecutionDefaults, PresetSelection, TaskPresets, TaskTemplate } from '../../../shared/task-presets'
import TaskPresetLibrary from './TaskPresetLibrary.vue'

const props = withDefaults(defineProps<{
  modelValue: PresetSelection
  snapshot: Snapshot
  projectId: string
  active: boolean
  disabled: boolean
  side?: 'top' | 'bottom'
}>(), { side: 'bottom' })
const emit = defineEmits<{ 'update:modelValue': [value: PresetSelection]; template: [value: TaskTemplate]; defaults: [value: ExecutionDefaults] }>()

const data = ref<TaskPresets>({ roles: [], templates: [] })
const templateId = ref('none')
const roleId = ref('none')
const chosenRole = ref<AgentRole | null>(null)
const library = ref(false)
const error = ref('')
const loading = ref(false)
const roleOpen = ref(false)

const activeTemplates = computed(() => data.value.templates.filter(v => !v.archived))
const activeRoles = computed(() => data.value.roles.filter(v => !v.archived))
const isEmpty = computed(() => !loading.value && !activeTemplates.value.length && !activeRoles.value.length)
const template = computed(() => activeTemplates.value.find(v => v.id === templateId.value))
const appliedTemplate = computed(() => activeTemplates.value.find(v => v.id === props.modelValue.template?.id && v.revision === props.modelValue.template.revision) ?? null)
const stale = computed(() =>
  (!!props.modelValue.role && !activeRoles.value.some(v => v.id === props.modelValue.role?.id && v.revision === props.modelValue.role.revision))
  || (!!props.modelValue.template && !activeTemplates.value.some(v => v.id === props.modelValue.template?.id && v.revision === props.modelValue.template.revision)),
)
const roleCapabilities = computed(() => {
  const skills = chosenRole.value?.capabilities?.skills ?? []
  const mcp = chosenRole.value?.capabilities?.mcp ?? []
  return { skills, mcp, hasAny: skills.length > 0 || mcp.length > 0 }
})

function failure(cause: unknown) { return cause instanceof Error ? cause.message : t('读取角色或模板失败。') }
async function refresh() {
  loading.value = true
  try {
    data.value = await window.desktop!.taskPresets()
    chosenRole.value = activeRoles.value.find(value => value.id === props.modelValue.role?.id && value.revision === props.modelValue.role.revision) ?? null
  } catch (cause) { error.value = failure(cause) }
  finally { loading.value = false }
}
function applyTemplate() {
  const value = template.value
  if (!value) return
  const linkedRole = value.roleId ? activeRoles.value.find(v => v.id === value.roleId) : null
  if (value.roleId && !linkedRole) { error.value = t('模板角色已归档，请先编辑模板选择可用角色。'); return }
  error.value = ''
  roleId.value = linkedRole?.id ?? 'none'
  chosenRole.value = linkedRole ?? null
  emit('update:modelValue', { template: { id: value.id, revision: value.revision }, role: linkedRole ? { id: linkedRole.id, revision: linkedRole.revision } : null })
  emit('template', value)
}
function selectRole(next: string) {
  roleId.value = next
  const value = next === 'none' ? null : activeRoles.value.find(v => v.id === next) ?? null
  if (next !== 'none' && !value) return
  chosenRole.value = value
  error.value = ''
  emit('update:modelValue', { template: props.modelValue.template ? { ...props.modelValue.template } : null, role: value ? { id: value.id, revision: value.revision } : null })
  if (value) emit('defaults', { agentId: value.agentId, model: value.model, historyMode: value.historyMode })
}
function clearSelection() {
  emit('update:modelValue', { role: null, template: null })
  chosenRole.value = null
  roleId.value = 'none'
  templateId.value = 'none'
  error.value = ''
}

watch(() => props.active, value => {
  if (value) {
    templateId.value = props.modelValue.template?.id ?? 'none'
    roleId.value = props.modelValue.role?.id ?? 'none'
    chosenRole.value = null
    void refresh()
  }
}, { immediate: true })

watch(() => props.modelValue, value => {
  if (!value.role && !value.template) {
    templateId.value = 'none'
    roleId.value = 'none'
    chosenRole.value = null
  }
})
</script>

<template>
  <div class="preset-picker">
    <div v-if="isEmpty" class="preset-picker-empty">
      <span>{{ t('暂无已保存的角色或模板。') }}</span>
      <BButton size="sm" :disabled="disabled" @click="library = true">
        <SlidersHorizontal aria-hidden="true" />{{ t('管理角色与模板') }}
      </BButton>
    </div>
    <template v-else>
      <div class="preset-picker-grid">
        <div class="task-setting-field">
          <div class="task-setting-field-head">
            <span class="task-setting-field-label">{{ t('任务模板') }}</span>
            <span v-if="appliedTemplate" class="preset-applied-badge">{{ appliedTemplate.name }}</span>
          </div>
          <div class="preset-picker-row">
            <BSelectButton
              v-model="templateId"
              :label="t('任务模板')"
              :side="side"
              :options="[{ value: 'none', label: activeTemplates.length ? t('选择模板') : t('暂无模板') }, ...activeTemplates.map(v => ({ value: v.id, label: v.name }))]"
              :disabled="disabled || loading || !activeTemplates.length"
            />
            <BButton :disabled="disabled || !template" @click="applyTemplate">{{ t('载入') }}</BButton>
          </div>
        </div>
        <div class="task-setting-field">
          <div class="task-setting-field-head">
            <span class="task-setting-field-label">{{ t('Agent 角色') }}</span>
          </div>
          <BSelectButton
            :model-value="roleId"
            :label="t('Agent 角色')"
            :side="side"
            :options="[{ value: 'none', label: t('不使用角色') }, ...activeRoles.map(v => ({ value: v.id, label: v.name }))]"
            :disabled="disabled || loading"
            @update:model-value="selectRole"
          />
        </div>
      </div>
      <div v-if="chosenRole" class="preset-role-preview">
        <BDisclosureGroup v-model:open="roleOpen" :label="t('角色约定：{0}', { 0: chosenRole.name })" variant="plain">
          <pre class="preset-copy">{{ chosenRole.instructions }}</pre>
        </BDisclosureGroup>
        <div v-if="roleCapabilities.hasAny" class="preset-role-caps">
          <span v-for="skill in roleCapabilities.skills" :key="`s:${skill}`" class="sheet-pill">Skill · {{ skill }}</span>
          <span v-for="mcp in roleCapabilities.mcp" :key="`m:${mcp}`" class="sheet-pill">MCP · {{ mcp }}</span>
        </div>
      </div>
      <p v-if="error || stale" role="alert" class="inspection-error">{{ error || t('所选角色或模板已变化，请重新载入。') }}</p>
      <div class="preset-picker-footer">
        <BButton size="sm" variant="ghost" :disabled="disabled" @click="library = true">
          <SlidersHorizontal aria-hidden="true" />{{ t('管理角色与模板') }}
        </BButton>
        <BButton v-if="modelValue.role || modelValue.template" size="sm" variant="ghost" :disabled="disabled" @click="clearSelection">
          <X aria-hidden="true" />{{ t('清除来源与角色') }}
        </BButton>
      </div>
    </template>
  </div>
  <TaskPresetLibrary v-model:open="library" :snapshot="snapshot" :project-id="projectId" :available="!disabled" @changed="refresh" />
</template>
