<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BPopover, BScrollArea, BSearchField, BSlider, BSpinner } from '@buddy-ui/vue'
import { Check } from '@lucide/vue'
import type { AgentId } from '../../../shared/protocol'
import type { AgentModel, CodexModelSelection } from '../../../shared/agent-models'
import AgentIcon from './AgentIcon.vue'

const DEFAULT_CODEX_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

const props = defineProps<{
  agentId: AgentId
  agentName?: string | undefined
  projectId: string
  sessionId?: string | undefined
  currentModel?: string | undefined
  currentEffort?: string | null | undefined
  disabled: boolean
}>()
const selection = defineModel<CodexModelSelection | null>({ required: true })
const open = ref(false), loading = ref(false), error = ref(''), query = ref('')
const catalog = ref<AgentModel[] | null>(null)
const modelId = computed(() => selection.value?.model || props.currentModel || '')
const model = computed(() => catalog.value?.find(option => option.id === modelId.value))
const modelName = computed(() => model.value?.name || modelId.value || '默认模型')

const catalogModels = computed<Array<AgentModel & { external?: boolean }>>(() => {
  const list = catalog.value ?? []
  if (!modelId.value || list.some(option => option.id === modelId.value)) return list
  return [{ id: modelId.value, name: modelId.value, external: true }, ...list]
})

const levels = computed(() => {
  const raw = model.value?.reasoning?.levels
    ?? catalog.value?.find(option => (option.reasoning?.levels.length ?? 0) > 1)?.reasoning?.levels
    ?? (props.agentId === 'codex' && (props.currentEffort || selection.value?.effort) ? [...DEFAULT_CODEX_EFFORT_LEVELS] : [])
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && raw.length && !raw.includes(current)) return [...raw, current]
  return raw
})

const effort = computed(() => {
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && (!levels.value.length || levels.value.includes(current))) return current
  return model.value?.reasoning?.defaultLevel
    ?? catalog.value?.find(option => option.reasoning?.defaultLevel)?.reasoning?.defaultLevel
    ?? ''
})

const effortIndex = computed(() => {
  const idx = levels.value.indexOf(effort.value)
  return idx >= 0 ? idx : 0
})

const models = computed(() => {
  const term = query.value.trim().toLocaleLowerCase()
  return catalogModels.value.filter(option => !term || `${option.name} ${option.id}`.toLocaleLowerCase().includes(term))
})

const pickerLabel = computed(() => props.agentId === 'codex' || levels.value.length > 1 ? '模型和思考等级' : '选择模型')

function effortLabel(level: string): string {
  if (level === 'xhigh') return 'Extra High'
  if (level === 'max') return 'Max'
  return level.charAt(0).toUpperCase() + level.slice(1)
}

let generation = 0
async function loadModels() {
  if (props.disabled || loading.value) return
  const revision = ++generation
  loading.value = true
  error.value = ''
  try {
    if (!window.desktop) throw new Error('请在桌面应用中读取模型。')
    const result = props.sessionId
      ? await window.desktop.sessionModels(props.sessionId)
      : await window.desktop.agentModels(props.projectId, props.agentId)
    if (revision === generation) catalog.value = result
  } catch (cause) {
    if (revision === generation) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '模型列表读取失败。'
  } finally {
    if (revision === generation) loading.value = false
  }
}

watch(open, value => {
  if (!value) query.value = ''
  else if (!catalog.value) void loadModels()
})
watch(() => props.disabled, disabled => { if (disabled) open.value = false })
onBeforeUnmount(() => { generation++ })

function chooseDefault() {
  selection.value = null
  if (levels.value.length <= 1) open.value = false
}

function chooseModel(option: AgentModel) {
  const currentEffort = effort.value
  const available = option.reasoning?.levels ?? levels.value
  const nextEffort = currentEffort && (!available.length || available.includes(currentEffort))
    ? currentEffort
    : option.reasoning?.defaultLevel ?? null
  selection.value = { model: option.id, effort: nextEffort }
  if (levels.value.length <= 1) open.value = false
}

function chooseEffort(index: number) {
  const level = levels.value[index]
  const targetModel = model.value?.id || modelId.value || catalog.value?.[0]?.id
  if (targetModel && level) selection.value = { model: targetModel, effort: level }
}
</script>

<template>
  <div class="composer-agent composer-model-control">
    <BPopover v-model:open="open" :label="pickerLabel" side="top" align="end" :width="276">
      <template #trigger>
        <BButton variant="ghost" size="sm" class="composer-model-trigger" :disabled="disabled" :aria-label="pickerLabel"
          :title="[modelName, effort && effortLabel(effort)].filter(Boolean).join(' · ')">
          <AgentIcon v-if="sessionId" :agent="agentId" />
          <span class="composer-model">{{ modelName }}</span><span v-if="effort" class="composer-effort">{{ effortLabel(effort) }}</span>
        </BButton>
      </template>
      <div v-if="loading" class="composer-model-status"><BSpinner size="sm" label="正在读取模型" />正在读取模型…</div>
      <div v-else-if="error" class="composer-model-status"><span role="alert">{{ error }}</span><BButton size="sm" @click="loadModels">重试</BButton></div>
      <div v-else-if="catalogModels.length" class="composer-model-popover">
        <div class="composer-model-section">
          <div class="composer-section-head">
            <span>模型</span>
          </div>
          <BSearchField v-if="catalogModels.length > 8" v-model="query" label="搜索模型" hidden-label placeholder="搜索模型" />
          <BScrollArea v-if="models.length || !query.trim()" label="可选模型" class="composer-model-choices" :viewport-attrs="{ tabindex: -1 }">
            <div class="composer-model-rows">
              <button
                v-if="!sessionId && !query.trim() && agentId !== 'codex'"
                type="button"
                class="composer-model-option"
                :aria-pressed="!modelId"
                @click="chooseDefault"
              >
                <span class="composer-model-option-label">沿用默认模型</span>
                <Check v-if="!modelId" class="composer-model-check" aria-hidden="true" />
              </button>
              <button
                v-for="option in models"
                :key="option.id"
                type="button"
                class="composer-model-option"
                :aria-pressed="option.id === modelId"
                @click="chooseModel(option)"
              >
                <span class="composer-model-option-label">{{ option.name }}</span>
                <span v-if="option.external" class="composer-model-tag">当前</span>
                <Check v-if="option.id === modelId" class="composer-model-check" aria-hidden="true" />
              </button>
            </div>
          </BScrollArea>
          <p v-else class="composer-model-status" role="status">没有匹配的模型。</p>
        </div>

        <div v-if="levels.length > 1" class="composer-model-section">
          <div class="composer-section-head">
            <span>思考强度</span>
            <strong v-if="effort" class="composer-effort-value">{{ effortLabel(effort) }}</strong>
          </div>
          <div class="composer-effort-scale">
            <BSlider :model-value="effortIndex" label="思考等级" aria-label="思考等级" :value-text="effortLabel(effort)" :max="levels.length - 1" @update:model-value="chooseEffort" />
            <div class="composer-effort-ticks" aria-hidden="true">
              <span
                v-for="(level, index) in levels"
                :key="level"
                :data-filled="index < effortIndex || undefined"
                :data-current="index === effortIndex || undefined"
              />
            </div>
          </div>
        </div>
      </div>
      <p v-else class="composer-model-status" role="status">{{ agentName || '当前 Agent' }} 未返回可选模型。</p>
    </BPopover>
  </div>
</template>

<style scoped>
.composer-model-trigger.au-button {
  max-width: 100%; min-width: 0; min-height: 28px; border-radius: 999px; padding: 3px 9px;
  font-size: 12px; gap: 5px; background: color-mix(in srgb, var(--au-text) 6%, transparent);
}
.composer-model-trigger .composer-model,
.composer-model-option-label {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.composer-model-trigger .composer-effort { flex: none; color: var(--au-text-secondary); }

.composer-model-popover {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.composer-model-section {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.composer-model-section + .composer-model-section {
  padding-top: 10px;
  border-top: 1px solid var(--au-line);
}
.composer-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-inline: 2px;
  font-size: 12px;
  color: var(--au-text-secondary);
}
.composer-effort-value {
  color: var(--au-accent);
  font-size: 13px;
  font-weight: 600;
}
.composer-effort-scale {
  position: relative;
  margin: 2px 0 0;
  --au-slider-track-height: 26px;
  --au-slider-thumb-size: 28px;
  --au-slider-track: var(--au-surface-muted);
  --au-slider-thumb-border: var(--au-line);
  --au-slider-thumb-shadow: 0 1px 4px rgb(0 0 0 / 0.16);
  --au-radius: 999px;
}
.composer-effort-scale :deep(.au-numeric-heading) { display: none; }
.composer-effort-scale :deep(.au-slider-input) { min-height: 30px; }
.composer-effort-ticks {
  position: absolute;
  top: 50%;
  inset-inline: calc(var(--au-slider-thumb-size) / 2);
  display: flex;
  justify-content: space-between;
  transform: translateY(-50%);
  pointer-events: none;
}
.composer-effort-ticks span {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--au-text) 28%, transparent);
}
.composer-effort-ticks [data-filled] {
  background: rgb(255 255 255 / 0.45);
}
.composer-effort-ticks [data-current] {
  visibility: hidden;
}

.composer-model-choices { max-height: min(196px, 32dvh); }
.composer-model-rows { display: grid; gap: 2px; }
.composer-model-option {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  min-height: 32px;
  padding: 5px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--au-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease;
}
.composer-model-option:hover {
  background: var(--au-item-hover);
}
.composer-model-option[aria-pressed='true'] {
  background: var(--au-selection-surface);
  font-weight: 550;
}
.composer-model-option:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: -2px;
}
.composer-model-option-label {
  flex: 1;
}
.composer-model-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 400;
}
.composer-model-check {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--au-accent);
}
.composer-model-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  margin: 0;
  color: var(--au-text-secondary);
  font-size: 12px;
}
</style>
