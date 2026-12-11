<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { BButton, BPopover, BScrollArea, BSearchField, BSlider, BSpinner } from '@buddy-ui/vue'
import { Check, ChevronDown } from '@lucide/vue'
import type { AgentModel, CodexModelSelection } from '../../../shared/agent-models'
import AgentIcon from './AgentIcon.vue'

const props = defineProps<{
  projectId: string; sessionId?: string | undefined; currentModel?: string | undefined
  currentEffort?: string | null | undefined; disabled: boolean
}>()
const selection = defineModel<CodexModelSelection | null>({ required: true })
const open = ref(false), modelsExpanded = ref(false), loading = ref(false), error = ref(''), query = ref('')
const modelListId = useId()
const catalog = ref<AgentModel[] | null>(null)
const modelId = computed(() => selection.value?.model || props.currentModel || '')
const model = computed(() => catalog.value?.find(option => option.id === modelId.value))
const modelName = computed(() => model.value?.name || modelId.value || '默认模型')
const levels = computed(() => model.value?.reasoning?.levels ?? [])
const effort = computed(() => {
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && (!levels.value.length || levels.value.includes(current))) return current
  return model.value?.reasoning?.defaultLevel ?? ''
})
const effortIndex = computed(() => levels.value.indexOf(effort.value))
const models = computed(() => {
  const term = query.value.trim().toLocaleLowerCase()
  return (catalog.value ?? []).filter(option => !term || `${option.name} ${option.id}`.toLocaleLowerCase().includes(term))
})

function effortLabel(level: string): string {
  return level === 'xhigh' ? 'Extra High' : level.charAt(0).toUpperCase() + level.slice(1)
}

let generation = 0
async function loadModels() {
  if (props.disabled || loading.value) return
  const revision = ++generation
  loading.value = true
  error.value = ''
  try {
    if (!window.desktop) throw new Error('请在桌面应用中读取模型。')
    const models = props.sessionId ? await window.desktop.sessionModels(props.sessionId) : await window.desktop.agentModels(props.projectId, 'codex')
    if (revision === generation) catalog.value = models
  } catch (cause) {
    if (revision === generation) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '模型列表读取失败。'
  } finally {
    if (revision === generation) loading.value = false
  }
}
watch(open, value => {
  if (!value) modelsExpanded.value = false
  else if (!catalog.value) void loadModels()
})
watch(modelsExpanded, expanded => { if (!expanded) query.value = '' })
watch(() => props.disabled, disabled => { if (disabled) open.value = false })
onBeforeUnmount(() => { generation++ })

function chooseModel(option: AgentModel) {
  const currentEffort = effort.value
  const nextEffort = option.reasoning?.levels.includes(currentEffort)
    ? currentEffort
    : option.reasoning?.defaultLevel ?? null
  selection.value = { model: option.id, effort: nextEffort }
}
function chooseEffort(index: number) {
  const effort = levels.value[index]
  if (model.value && effort) selection.value = { model: model.value.id, effort }
}
</script>

<template>
  <div class="composer-agent composer-model-control">
    <BPopover v-model:open="open" label="模型和思考等级" side="top" align="end" :width="256">
      <template #trigger>
        <BButton variant="ghost" size="sm" class="composer-model-trigger" :disabled="disabled" aria-label="模型和思考等级"
          :title="[modelName, effort && effortLabel(effort)].filter(Boolean).join(' · ')">
          <AgentIcon agent="codex" />
          <span class="composer-model">{{ modelName }}</span><span v-if="effort" class="composer-effort">{{ effortLabel(effort) }}</span>
        </BButton>
      </template>
      <div v-if="loading" class="composer-model-status"><BSpinner size="sm" label="正在读取模型" />正在读取模型…</div>
      <div v-else-if="error" class="composer-model-status"><span role="alert">{{ error }}</span><BButton size="sm" @click="loadModels">重试</BButton></div>
      <template v-else-if="catalog?.length">
        <div class="composer-model-options">
          <strong v-if="effort" class="composer-effort-value" aria-hidden="true">{{ effortLabel(effort) }}</strong>
          <BButton variant="ghost" size="sm" class="composer-model-name" :title="modelName"
            :aria-label="`选择模型，当前 ${modelName}`" :aria-expanded="modelsExpanded" :aria-controls="modelListId"
            @click="modelsExpanded = !modelsExpanded">
            <span>{{ modelName }}</span><ChevronDown aria-hidden="true" />
          </BButton>
        </div>
        <div :id="modelListId">
          <div v-if="modelsExpanded" class="composer-model-list">
            <BSearchField v-if="catalog.length > 8" v-model="query" label="搜索模型" hidden-label placeholder="搜索模型" />
            <BScrollArea v-if="models.length" label="可选模型" class="composer-model-choices" :viewport-attrs="{ tabindex: -1 }">
              <div class="composer-model-rows">
                <BButton v-for="option in models" :key="option.id" variant="ghost" size="sm" class="composer-model-option" :title="option.id"
                  :aria-pressed="option.id === modelId" @click="chooseModel(option)">
                  <span>{{ option.name }}</span><Check v-if="option.id === modelId" aria-hidden="true" />
                </BButton>
              </div>
            </BScrollArea>
            <p v-else class="composer-model-status" role="status">没有匹配的模型。</p>
          </div>
        </div>
        <div v-if="levels.length > 1" class="composer-effort-scale">
          <BSlider :model-value="effortIndex" label="思考等级" aria-label="思考等级" :value-text="effortLabel(effort)" :max="levels.length - 1" @update:model-value="chooseEffort" />
          <div class="composer-effort-ticks" aria-hidden="true"><span v-for="level in levels" :key="level" :data-current="level === effort || undefined" /></div>
        </div>
      </template>
      <p v-else class="composer-model-status" role="status">Codex 未返回可选模型。</p>
    </BPopover>
  </div>
</template>

<style scoped>
.composer-model-trigger.au-button {
  max-width: 100%; min-width: 0; min-height: 28px; border-radius: 999px; padding: 3px 9px;
  font-size: 12px; gap: 5px; background: color-mix(in srgb, var(--au-text) 6%, transparent);
}
.composer-model-trigger .composer-model, .composer-model-name span, .composer-model-option span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.composer-model-trigger .composer-effort { flex: none; color: var(--au-text-secondary); }
.composer-model-options { display: flex; flex-direction: column; align-items: center; min-width: 0; padding: 3px 4px 0; }
.composer-effort-value { color: var(--au-accent); font-size: 15px; font-weight: 550; }
.composer-model-name.au-button { max-width: 100%; gap: 3px; color: var(--au-text-secondary); font-size: 13px; font-weight: 600; }
.composer-model-name .lucide, .composer-model-option .lucide { width: 13px; height: 13px; }
.composer-model-name[aria-expanded='true'] .lucide { transform: rotate(180deg); }
.composer-effort-scale { position: relative; margin: 4px 4px 0; --au-slider-track-height: 23px; --au-slider-thumb-size: 27px; --au-slider-track: var(--au-surface-muted); --au-slider-thumb-border: var(--au-line); --au-radius: 999px; }
.composer-effort-scale :deep(.au-numeric-heading) { display: none; }
.composer-effort-ticks { position: absolute; top: 50%; inset-inline: calc(var(--au-slider-thumb-size) / 2); display: flex; justify-content: space-between; transform: translateY(-50%); pointer-events: none; }
.composer-effort-ticks span { width: 4px; height: 4px; border-radius: 50%; background: var(--au-text); opacity: .24; }
.composer-effort-ticks [data-current] { visibility: hidden; }
.composer-model-list { display: grid; gap: 6px; min-width: 0; margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--au-line); }
.composer-model-choices { max-height: min(180px, 30dvh); }
.composer-model-rows { display: grid; gap: 2px; padding: 2px; }
.composer-model-option.au-button { min-width: 0; justify-content: space-between; }
.composer-model-option[aria-pressed='true'] { background: var(--au-selection-surface); }
.composer-model-status { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin: 0; color: var(--au-text-secondary); font-size: 12px; }
</style>
