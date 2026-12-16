<script lang="ts">
import type { AgentModel } from '../../../shared/agent-models'

const MAX_CATALOG_CACHE = 40
const catalogCache = new Map<string, AgentModel[]>()

function rememberCatalog(key: string, items: AgentModel[]) {
  if (catalogCache.has(key)) catalogCache.delete(key)
  catalogCache.set(key, items)
  while (catalogCache.size > MAX_CATALOG_CACHE) {
    const oldest = catalogCache.keys().next().value
    if (oldest !== undefined) catalogCache.delete(oldest)
  }
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BPopover, BScrollArea, BSearchField, BSlider, BSpinner } from '@buddy-ui/vue'
import { Check } from '@lucide/vue'
import type { AgentId } from '../../../shared/protocol'
import type { CodexModelSelection } from '../../../shared/agent-models'
import {
  PROVIDER_CAPABLE_AGENTS,
  parseProviderProfileId,
  providerAppliesToAgent,
  providerProfileId,
  type ModelProvider,
} from '../../../shared/model-providers'
import AgentIcon from './AgentIcon.vue'

const DEFAULT_CODEX_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

const props = defineProps<{
  agentId: AgentId
  agentName?: string | undefined
  projectId: string
  sessionId?: string | undefined
  selectedProfileId?: string | undefined
  selectedProfileName?: string | undefined
  currentModel?: string | undefined
  currentEffort?: string | null | undefined
  disabled: boolean
}>()
const emit = defineEmits<{ profileChanged: []; openProviders: [] }>()
const selection = defineModel<CodexModelSelection | null>({ required: true })
const open = ref(false), loading = ref(false), switchingProvider = ref(false), error = ref(''), query = ref('')
const catalog = ref<AgentModel[] | null>(null)
const providers = ref<ModelProvider[]>([])
const supportsProviders = computed(() => !props.sessionId && PROVIDER_CAPABLE_AGENTS.includes(props.agentId))
const compatibleProviders = computed(() =>
  providers.value.filter(provider => providerAppliesToAgent(provider, props.agentId)),
)
const activeProviderId = computed(() => parseProviderProfileId(props.selectedProfileId ?? '')?.providerId ?? '')
const activeProvider = computed(() => compatibleProviders.value.find(provider => provider.id === activeProviderId.value) ?? null)
const activeProviderDefaultName = computed(() => {
  const provider = activeProvider.value
  if (!provider) return ''
  const id = provider.defaultModel || provider.models.find(m => m.enabled)?.id || ''
  if (!id) return ''
  return provider.models.find(m => m.id === id)?.name || id
})
const cacheKey = computed(() =>
  props.sessionId
    ? `session:${props.sessionId}:${props.selectedProfileId ?? ''}`
    : `agent:${props.agentId}:${props.projectId}:${props.selectedProfileId ?? ''}`,
)
const modelId = computed(() => selection.value?.model || props.currentModel || '')
const defaultOption = computed(() => catalog.value?.find(option => option.isDefault) ?? catalog.value?.[0] ?? null)
const model = computed(() => catalog.value?.find(option => option.id === modelId.value))
const effectiveModel = computed(() => model.value ?? (!modelId.value ? defaultOption.value : null))
const modelName = computed(() =>
  model.value?.name
  || modelId.value
  || activeProviderDefaultName.value
  || defaultOption.value?.name
  || (loading.value ? '读取模型…' : '选择模型'),
)

const catalogModels = computed<Array<AgentModel & { external?: boolean }>>(() => {
  const list = catalog.value ?? []
  if (!modelId.value || list.some(option => option.id === modelId.value)) return list
  return [{ id: modelId.value, name: modelId.value, external: true }, ...list]
})

const popoverWidth = computed(() => {
  let maxUnits = 24
  for (const option of catalogModels.value) {
    let units = 0
    for (const ch of option.name) units += ch.charCodeAt(0) > 0x7f ? 1.75 : 1
    if (option.external || option.isDefault || option.id === defaultOption.value?.id) units += 6
    if (units > maxUnits) maxUnits = units
  }
  return Math.min(480, Math.max(340, Math.ceil(maxUnits * 7.8 + 88)))
})

const levels = computed(() => {
  const raw = effectiveModel.value?.reasoning?.levels
    ?? catalog.value?.find(option => (option.reasoning?.levels.length ?? 0) > 1)?.reasoning?.levels
    ?? (props.agentId === 'codex' && (props.currentEffort || selection.value?.effort) ? [...DEFAULT_CODEX_EFFORT_LEVELS] : [])
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && raw.length && !raw.includes(current)) return [...raw, current]
  return raw
})

const effort = computed(() => {
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && (!levels.value.length || levels.value.includes(current))) return current
  return effectiveModel.value?.reasoning?.defaultLevel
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
async function loadModels(force = false) {
  if (props.disabled || loading.value) return
  if (!props.sessionId && !props.projectId) return
  const key = cacheKey.value
  if (!force) {
    const cached = catalogCache.get(key)
    if (cached) {
      catalog.value = cached
      return
    }
  }
  const revision = ++generation
  loading.value = true
  error.value = ''
  try {
    if (!window.desktop) throw new Error('请在桌面应用中读取模型。')
    const result = props.sessionId
      ? await window.desktop.sessionModels(props.sessionId)
      : await window.desktop.agentModels(props.projectId, props.agentId)
    if (revision === generation) {
      catalog.value = result
      rememberCatalog(key, result)
    }
  } catch (cause) {
    if (revision === generation) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '模型列表读取失败。'
  } finally {
    if (revision === generation) loading.value = false
  }
}

async function loadProviders() {
  if (!supportsProviders.value || !window.desktop?.modelProviders) return
  try {
    providers.value = await window.desktop.modelProviders()
  } catch { /* Non-fatal if provider list unavailable. */ }
}

async function switchSource(targetProfileId: string) {
  if (switchingProvider.value || !window.desktop?.selectAgentProfile) return
  const current = props.selectedProfileId ?? ''
  if (current === targetProfileId) return
  switchingProvider.value = true
  error.value = ''
  try {
    await window.desktop.selectAgentProfile(props.agentId, targetProfileId)
    selection.value = null
    catalog.value = null
    catalogCache.delete(cacheKey.value)
    emit('profileChanged')
    await loadModels(true)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '切换模型供应商失败。'
  } finally {
    switchingProvider.value = false
  }
}

watch([cacheKey, () => props.disabled], ([key, disabled]) => {
  if (disabled) { open.value = false; return }
  const cached = catalogCache.get(key)
  if (cached) catalog.value = cached
  void loadProviders()
  if (!cached) void loadModels()
}, { immediate: true })

watch(open, value => {
  if (!value) query.value = ''
  else {
    void loadProviders()
    if (!catalog.value) void loadModels(true)
  }
})
onBeforeUnmount(() => { generation++ })

function isOptionSelected(option: AgentModel): boolean {
  if (modelId.value) return option.id === modelId.value
  return defaultOption.value?.id === option.id
}

function chooseModel(option: AgentModel) {
  if (!props.sessionId && option.id === 'default') {
    selection.value = null
    if (levels.value.length <= 1) open.value = false
    return
  }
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
  const targetModel = effectiveModel.value?.id || modelId.value || catalog.value?.[0]?.id
  if (targetModel && level) selection.value = { model: targetModel, effort: level }
}
</script>

<template>
  <div class="composer-agent composer-model-control">
    <BPopover v-model:open="open" :label="pickerLabel" side="top" align="end" :width="popoverWidth">
      <template #trigger>
        <BButton variant="ghost" size="sm" class="composer-model-trigger" :disabled="disabled" :aria-label="pickerLabel"
          :title="[sessionId ? agentName : '', selectedProfileName, modelName, effort && effortLabel(effort)].filter(Boolean).join(' · ')">
          <AgentIcon v-if="sessionId" :agent="agentId" />
          <span v-if="!sessionId && activeProviderId && selectedProfileName && modelName !== selectedProfileName" class="composer-provider-tag">{{ selectedProfileName }}</span>
          <span class="composer-model">{{ modelName }}</span><span v-if="effort" class="composer-effort">{{ effortLabel(effort) }}</span>
        </BButton>
      </template>
      <div class="composer-model-shell">
      <div v-if="supportsProviders && compatibleProviders.length" class="composer-model-section composer-provider-section">
        <div class="composer-section-head">
          <span>来源</span>
          <button type="button" class="composer-provider-manage" @click="open = false; emit('openProviders')">管理供应商</button>
        </div>
        <div class="composer-provider-pills">
          <button
            type="button"
            class="composer-provider-pill"
            :data-active="!selectedProfileId || undefined"
            :disabled="switchingProvider"
            @click="switchSource('')"
          >
            原生
          </button>
          <button
            v-for="provider in compatibleProviders"
            :key="provider.id"
            type="button"
            class="composer-provider-pill"
            :data-active="activeProviderId === provider.id || undefined"
            :disabled="switchingProvider"
            @click="switchSource(providerProfileId(provider.id, agentId))"
          >
            {{ provider.name }}
          </button>
        </div>
      </div>
      <div v-if="loading || switchingProvider" class="composer-model-status"><BSpinner size="sm" label="正在读取模型" />正在读取模型…</div>
      <div v-else-if="error" class="composer-model-status"><span role="alert">{{ error }}</span><BButton size="sm" @click="loadModels(true)">重试</BButton></div>
      <div v-else-if="catalogModels.length" class="composer-model-popover">
        <div class="composer-model-section">
          <div class="composer-section-head">
            <span>模型</span>
            <button v-if="supportsProviders && !compatibleProviders.length" type="button" class="composer-provider-manage" @click="open = false; emit('openProviders')">自定义供应商</button>
          </div>
          <BSearchField v-if="catalogModels.length > 8" v-model="query" label="搜索模型" hidden-label placeholder="搜索模型" />
          <BScrollArea v-if="models.length || !query.trim()" label="可选模型" class="composer-model-choices" :viewport-attrs="{ tabindex: -1 }">
            <div class="composer-model-rows">
              <button
                v-for="option in models"
                :key="option.id"
                type="button"
                class="composer-model-option"
                :aria-pressed="isOptionSelected(option)"
                :title="option.id !== option.name ? `${option.name} (${option.id})` : option.name"
                @click="chooseModel(option)"
              >
                <span class="composer-model-option-label">{{ option.name }}</span>
                <span v-if="option.external" class="composer-model-tag">当前</span>
                <span v-else-if="option.isDefault || option.id === defaultOption?.id" class="composer-model-tag">默认</span>
                <Check v-if="isOptionSelected(option)" class="composer-model-check" aria-hidden="true" />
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
      </div>
    </BPopover>
  </div>
</template>

<style scoped>
.composer-model-trigger.au-button {
  max-width: 100%; min-width: 0; min-height: 28px; border-radius: 999px; padding: 3px 9px;
  font-size: 12px; gap: 5px; background: color-mix(in srgb, var(--au-text) 6%, transparent);
}
.composer-model-trigger .composer-model {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.composer-model-shell {
  margin: -6px;
}
.composer-model-trigger .composer-effort { flex: none; color: var(--au-text-secondary); }
.composer-provider-tag { flex: none; color: var(--au-text-secondary); }
.composer-provider-section { padding-bottom: 10px; margin-bottom: 10px; border-bottom: 1px solid var(--au-line); }
.composer-provider-manage {
  border: 0; background: transparent; padding: 0; color: var(--au-accent); font-size: 11.5px;
}
.composer-provider-manage:hover { text-decoration: underline; }
.composer-provider-pills { display: flex; flex-wrap: wrap; gap: 5px; }
.composer-provider-pill {
  display: inline-flex; align-items: center; max-width: 100%; height: 24px; padding: 0 8px;
  border: 1px solid var(--au-line); border-radius: 999px; background: var(--au-surface);
  color: var(--au-text-secondary); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.composer-provider-pill[data-active] {
  border-color: color-mix(in srgb, var(--au-accent) 45%, var(--au-line));
  background: var(--au-selection-surface); color: var(--au-text); font-weight: 500;
}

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
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.35;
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
