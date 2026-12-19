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
import { t } from '../i18n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BPopover, BScrollArea, BSearchField, BSlider, BSpinner } from '@buddy-ui/vue'
import { Check, CircleAlert, RefreshCw } from '@lucide/vue'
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
import EmptyStateIllustration from './EmptyStateIllustration.vue'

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
  currentContextWindow?: string | null | undefined
  disabled: boolean
}>()
const emit = defineEmits<{ profileChanged: []; openProviders: [] }>()
const selection = defineModel<CodexModelSelection | null>({ required: true })
const open = ref(false), loading = ref(false), previewLoading = ref(false), switchingProvider = ref(false), error = ref(''), previewError = ref(''), query = ref('')
const catalog = ref<AgentModel[] | null>(null)
const previewCatalog = ref<AgentModel[] | null>(null)
const providers = ref<ModelProvider[]>([])
const supportsProviders = computed(() => !props.sessionId && PROVIDER_CAPABLE_AGENTS.includes(props.agentId))
const compatibleProviders = computed(() =>
  providers.value.filter(provider => providerAppliesToAgent(provider, props.agentId)),
)
const activeProfileId = computed(() => props.selectedProfileId ?? '')
const browsingProfileId = ref(activeProfileId.value)
const isBrowsingActiveSource = computed(() => browsingProfileId.value === activeProfileId.value)
const activeProviderId = computed(() => parseProviderProfileId(activeProfileId.value)?.providerId ?? '')
const activeProvider = computed(() => compatibleProviders.value.find(provider => provider.id === activeProviderId.value) ?? null)
const activeProviderDefaultName = computed(() => {
  const provider = activeProvider.value
  if (!provider) return ''
  const id = provider.defaultModel || provider.models.find(m => m.enabled)?.id || ''
  if (!id) return ''
  return provider.models.find(m => m.id === id)?.name || id
})
function cacheKeyFor(profileId: string): string {
  return props.sessionId
    ? `session:${props.sessionId}:${profileId}`
    : `agent:${props.agentId}:${props.projectId}:${profileId}`
}
const cacheKey = computed(() => cacheKeyFor(activeProfileId.value))
const modelId = computed(() => selection.value?.model || props.currentModel || '')
const defaultOption = computed(() => catalog.value?.find(option => option.isDefault) ?? catalog.value?.[0] ?? null)
const model = computed(() => catalog.value?.find(option => option.id === modelId.value))
const effectiveModel = computed(() => model.value ?? (!modelId.value ? defaultOption.value : null))
const modelName = computed(() =>
  model.value?.name
  || modelId.value
  || activeProviderDefaultName.value
  || defaultOption.value?.name
  || (loading.value ? t('读取模型…') : t('选择模型')),
)

const activeCatalogModels = computed<Array<AgentModel & { external?: boolean }>>(() => {
  const list = catalog.value ?? []
  if (!modelId.value || list.some(option => option.id === modelId.value)) return list
  return [{ id: modelId.value, name: modelId.value, external: true }, ...list]
})

const catalogModels = computed<Array<AgentModel & { external?: boolean }>>(() =>
  isBrowsingActiveSource.value ? activeCatalogModels.value : (previewCatalog.value ?? []),
)

const displayedDefaultOption = computed(() =>
  isBrowsingActiveSource.value
    ? defaultOption.value
    : (previewCatalog.value?.find(option => option.isDefault) ?? previewCatalog.value?.[0] ?? null),
)

const displayedLoading = computed(() =>
  switchingProvider.value || (isBrowsingActiveSource.value ? loading.value : previewLoading.value),
)
const displayedError = computed(() =>
  isBrowsingActiveSource.value ? error.value : previewError.value,
)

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
  const modelLevels = effectiveModel.value?.reasoning?.levels
  if (modelLevels?.length) {
    const current = selection.value ? selection.value.effort : props.currentEffort
    return current && !modelLevels.includes(current) ? [...modelLevels, current] : modelLevels
  }
  const fallback = props.agentId === 'codex'
    ? (catalog.value?.find(option => (option.reasoning?.levels.length ?? 0) > 1)?.reasoning?.levels
      ?? ((props.currentEffort || selection.value?.effort) ? [...DEFAULT_CODEX_EFFORT_LEVELS] : []))
    : []
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && fallback.length && !fallback.includes(current)) return [...fallback, current]
  return fallback
})

const effort = computed(() => {
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && (!levels.value.length || levels.value.includes(current))) return current
  return effectiveModel.value?.reasoning?.defaultLevel
    ?? (props.agentId === 'codex' ? catalog.value?.find(option => option.reasoning?.defaultLevel)?.reasoning?.defaultLevel : undefined)
    ?? ''
})

const effortIndex = computed(() => {
  const idx = levels.value.indexOf(effort.value)
  return idx >= 0 ? idx : 0
})

const contextWindowOptions = computed(() => effectiveModel.value?.contextWindow?.options ?? [])

const contextWindow = computed(() => {
  const options = contextWindowOptions.value
  if (!options.length) return ''
  const current = selection.value && selection.value.contextWindow !== undefined
    ? selection.value.contextWindow
    : props.currentContextWindow
  if (current && options.some(opt => opt.value === current)) return current
  return effectiveModel.value?.contextWindow?.defaultValue ?? options[0]?.value ?? ''
})

const contextWindowLabel = computed(() =>
  contextWindowOptions.value.find(opt => opt.value === contextWindow.value)?.label ?? '',
)

const hasExtraConfig = computed(() => levels.value.length > 1 || contextWindowOptions.value.length > 1)

const models = computed(() => {
  const term = query.value.trim().toLocaleLowerCase()
  return catalogModels.value.filter(option => !term || `${option.name} ${option.id}`.toLocaleLowerCase().includes(term))
})

const pickerLabel = computed(() => props.agentId === 'codex' || hasExtraConfig.value ? t('模型和思考等级') : t('选择模型'))

function effortLabel(level: string): string {
  if (level === 'disabled') return t('关闭')
  if (level === 'enabled') return t('开启')
  if (level === 'minimal') return 'Minimal'
  if (level === 'xhigh') return 'Extra High'
  if (level === 'max') return 'Max'
  return level.charAt(0).toUpperCase() + level.slice(1)
}

let generation = 0
let previewGeneration = 0

function providerModelsLocal(provider: ModelProvider): AgentModel[] {
  const enabled = provider.models.filter(m => m.enabled)
  const list = enabled.map(m => ({
    id: m.id,
    name: m.name?.trim() || m.id,
    isDefault: m.id === provider.defaultModel,
  }))
  if (provider.defaultModel && !list.some(m => m.id === provider.defaultModel)) {
    list.unshift({ id: provider.defaultModel, name: provider.defaultModel, isDefault: true })
  }
  return list
}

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
    if (!window.desktop) throw new Error(t('请在桌面应用中读取模型。'))
    const result = props.sessionId
      ? await window.desktop.sessionModels(props.sessionId)
      : await window.desktop.agentModels(props.projectId, props.agentId)
    if (revision === generation) {
      catalog.value = result
      rememberCatalog(key, result)
    }
  } catch (cause) {
    if (revision === generation) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('模型列表读取失败。')
  } finally {
    if (revision === generation) loading.value = false
  }
}

async function loadPreviewModels(targetProfileId: string, force = false) {
  if (props.disabled) return
  if (!props.sessionId && !props.projectId) return
  const key = cacheKeyFor(targetProfileId)
  if (!force) {
    const cached = catalogCache.get(key)
    if (cached) {
      previewCatalog.value = cached
      previewLoading.value = false
      previewError.value = ''
      return
    }
  }
  const parsed = parseProviderProfileId(targetProfileId)
  if (parsed) {
    const provider = compatibleProviders.value.find(item => item.id === parsed.providerId)
    if (provider) {
      const local = providerModelsLocal(provider)
      previewCatalog.value = local
      rememberCatalog(key, local)
      previewLoading.value = false
      previewError.value = ''
      return
    }
  }
  const revision = ++previewGeneration
  previewLoading.value = true
  previewError.value = ''
  previewCatalog.value = null
  try {
    if (!window.desktop) throw new Error(t('请在桌面应用中读取模型。'))
    const result = await window.desktop.agentModels(props.projectId, props.agentId, targetProfileId)
    if (revision === previewGeneration && browsingProfileId.value === targetProfileId) {
      previewCatalog.value = result
      rememberCatalog(key, result)
    }
  } catch (cause) {
    if (revision === previewGeneration && browsingProfileId.value === targetProfileId) {
      previewError.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('模型列表读取失败。')
    }
  } finally {
    if (revision === previewGeneration) previewLoading.value = false
  }
}

async function loadProviders() {
  if (!supportsProviders.value || !window.desktop?.modelProviders) return
  try {
    providers.value = await window.desktop.modelProviders()
  } catch { /* Non-fatal if provider list unavailable. */ }
}

function browseSource(targetProfileId: string) {
  if (switchingProvider.value) return
  if (browsingProfileId.value === targetProfileId) return
  browsingProfileId.value = targetProfileId
  query.value = ''
  previewError.value = ''
  if (targetProfileId === activeProfileId.value) {
    previewGeneration++
    previewLoading.value = false
    if (!catalog.value) void loadModels(true)
    return
  }
  void loadPreviewModels(targetProfileId)
}

const browsingProvider = computed(() => {
  const parsed = parseProviderProfileId(browsingProfileId.value)
  return parsed ? compatibleProviders.value.find(item => item.id === parsed.providerId) ?? null : null
})

function retryLoad() {
  if (isBrowsingActiveSource.value) void loadModels(true)
  else void loadPreviewModels(browsingProfileId.value, true)
}

async function applyBrowsingSourceDefault() {
  if (switchingProvider.value || isBrowsingActiveSource.value || !window.desktop?.selectAgentProfile) return
  const targetProfileId = browsingProfileId.value
  switchingProvider.value = true
  previewError.value = ''
  try {
    await window.desktop.selectAgentProfile(props.agentId, targetProfileId)
    selection.value = null
    catalog.value = previewCatalog.value ?? []
    emit('profileChanged')
    open.value = false
  } catch (cause) {
    previewError.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('切换来源失败。')
  } finally {
    switchingProvider.value = false
  }
}

watch([cacheKey, () => props.disabled], ([key, disabled]) => {
  if (disabled) { open.value = false; return }
  if (!open.value) browsingProfileId.value = activeProfileId.value
  const cached = catalogCache.get(key)
  if (cached) catalog.value = cached
  void loadProviders()
  if (!cached) void loadModels()
}, { immediate: true })

watch(open, value => {
  if (!value) {
    query.value = ''
    previewGeneration++
    previewLoading.value = false
    previewError.value = ''
    browsingProfileId.value = activeProfileId.value
  } else {
    browsingProfileId.value = activeProfileId.value
    void loadProviders()
    if (!catalog.value) void loadModels(true)
  }
})
onBeforeUnmount(() => { generation++; previewGeneration++ })

function isOptionSelected(option: AgentModel): boolean {
  if (!isBrowsingActiveSource.value) return false
  if (modelId.value) return option.id === modelId.value
  return defaultOption.value?.id === option.id
}

async function chooseModel(option: AgentModel) {
  if (switchingProvider.value) return
  const targetProfileId = browsingProfileId.value
  if (targetProfileId !== activeProfileId.value) {
    if (!window.desktop?.selectAgentProfile) return
    switchingProvider.value = true
    previewError.value = ''
    try {
      await window.desktop.selectAgentProfile(props.agentId, targetProfileId)
      const nextCatalog = previewCatalog.value ?? [option]
      catalog.value = nextCatalog
      rememberCatalog(cacheKeyFor(targetProfileId), nextCatalog)
      emit('profileChanged')
    } catch (cause) {
      previewError.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('切换模型供应商失败。')
      return
    } finally {
      switchingProvider.value = false
    }
    const available = option.reasoning?.levels ?? []
    const nextEffort = option.reasoning?.defaultLevel ?? null
    selection.value = !props.sessionId && option.id === 'default'
      ? null
      : { model: option.id, effort: nextEffort }
    if (available.length <= 1) open.value = false
    return
  }
  if (!props.sessionId && option.id === 'default') {
    selection.value = null
    if (levels.value.length <= 1) open.value = false
    return
  }
  const availableEfforts = option.reasoning?.levels ?? []
  const currentEffort = effort.value
  const nextEffort = availableEfforts.length
    ? (currentEffort && availableEfforts.includes(currentEffort) ? currentEffort : (option.reasoning?.defaultLevel ?? null))
    : (props.agentId === 'codex' && currentEffort ? currentEffort : null)
  const availableCw = option.contextWindow?.options ?? []
  const currentCw = contextWindow.value
  const nextCw = availableCw.length
    ? (currentCw && availableCw.some(item => item.value === currentCw) ? currentCw : (option.contextWindow?.defaultValue ?? null))
    : null
  selection.value = {
    model: option.id,
    effort: nextEffort,
    ...(nextCw ? { contextWindow: nextCw } : {}),
  }
  if (availableEfforts.length <= 1 && availableCw.length <= 1) open.value = false
}

function chooseEffort(index: number) {
  const level = levels.value[index]
  const targetModel = effectiveModel.value?.id || modelId.value || catalog.value?.[0]?.id
  if (targetModel && level) {
    selection.value = {
      model: targetModel,
      effort: level,
      ...(contextWindow.value ? { contextWindow: contextWindow.value } : {}),
    }
  }
}

function chooseContextWindow(value: string) {
  const targetModel = effectiveModel.value?.id || modelId.value || catalog.value?.[0]?.id
  if (!targetModel || !value) return
  selection.value = {
    model: targetModel,
    effort: effort.value || null,
    contextWindow: value,
  }
}
</script>

<template>
  <div class="composer-agent composer-model-control">
    <BPopover v-model:open="open" :label="pickerLabel" side="top" align="end" :width="popoverWidth">
      <template #trigger>
        <BButton variant="ghost" size="sm" class="composer-model-trigger" :disabled="disabled" :aria-label="pickerLabel"
          :title="[sessionId ? agentName : '', selectedProfileName, modelName, effort && levels.length > 1 && effortLabel(effort), contextWindowLabel].filter(Boolean).join(' · ')">
          <AgentIcon v-if="sessionId" :agent="agentId" />
          <span v-if="!sessionId && activeProviderId && selectedProfileName && modelName !== selectedProfileName" class="composer-provider-tag">{{ selectedProfileName }}</span>
          <span class="composer-model">{{ modelName }}</span><span v-if="effort && (agentId === 'codex' || levels.length > 1)" class="composer-effort">{{ effortLabel(effort) }}</span><span v-if="contextWindowLabel && contextWindowOptions.length > 1" class="composer-effort">{{ contextWindowLabel }}</span>
        </BButton>
      </template>
      <div class="composer-model-shell">
      <div v-if="supportsProviders && compatibleProviders.length" class="composer-model-section composer-provider-section">
        <div class="composer-section-head">
          <span>{{ t('来源') }}</span>
          <button type="button" class="composer-provider-manage" @click="open = false; emit('openProviders')">{{ t('管理供应商') }}</button>
        </div>
        <div class="composer-provider-tabs" role="tablist" :aria-label="t('筛选模型来源')">
          <button
            type="button"
            role="tab"
            class="composer-provider-tab"
            :aria-selected="!parseProviderProfileId(browsingProfileId)"
            :data-active="!parseProviderProfileId(browsingProfileId) || undefined"
            :disabled="switchingProvider"
            @click="browseSource(activeProviderId ? '' : activeProfileId)"
          >
            <span>{{ t('本机配置') }}</span>
            <span v-if="!activeProviderId" class="composer-provider-tab-dot" :title="t('当前使用中')" aria-hidden="true" />
          </button>
          <button
            v-for="provider in compatibleProviders"
            :key="provider.id"
            type="button"
            role="tab"
            class="composer-provider-tab"
            :aria-selected="browsingProfileId === providerProfileId(provider.id, agentId)"
            :data-active="browsingProfileId === providerProfileId(provider.id, agentId) || undefined"
            :disabled="switchingProvider"
            @click="browseSource(providerProfileId(provider.id, agentId))"
          >
            <span class="composer-provider-tab-label">{{ provider.name }}</span>
            <span v-if="activeProviderId === provider.id" class="composer-provider-tab-dot" :title="t('当前使用中')" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div v-if="displayedLoading" class="composer-model-empty" role="status">
        <BSpinner size="sm" :label="t('正在读取模型')" />
        <span class="composer-model-empty-title">{{ t('正在读取模型…') }}</span>
      </div>
      <div v-else-if="displayedError" class="composer-model-empty" role="alert">
        <span class="composer-model-empty-icon is-error" aria-hidden="true"><CircleAlert /></span>
        <p class="composer-model-empty-text">{{ displayedError }}</p>
        <div class="composer-model-empty-actions">
          <BButton size="sm" @click="retryLoad"><RefreshCw aria-hidden="true" />{{ t('重试') }}</BButton>
          <BButton v-if="!isBrowsingActiveSource && !browsingProvider" size="sm" variant="ghost" @click="applyBrowsingSourceDefault">{{ t('切回本机配置') }}</BButton>
        </div>
      </div>
      <div v-else-if="catalogModels.length" class="composer-model-popover">
        <div class="composer-model-section">
          <div v-if="supportsProviders && !compatibleProviders.length" class="composer-section-head composer-section-head-end">
            <button type="button" class="composer-provider-manage" @click="open = false; emit('openProviders')">{{ t('自定义供应商') }}</button>
          </div>
          <BSearchField v-if="catalogModels.length > 8" v-model="query" :label="t('搜索模型')" hidden-label :placeholder="t('搜索模型')" />
          <BScrollArea v-if="models.length || !query.trim()" :label="t('可选模型')" class="composer-model-choices" :viewport-attrs="{ tabindex: -1 }">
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
                <span v-if="option.credits" class="composer-model-credit">{{ option.credits }}</span>
                <span v-if="option.external" class="composer-model-tag">{{ t('当前') }}</span>
                <span v-else-if="(option.isDefault || option.id === displayedDefaultOption?.id) && option.name !== '默认模型'" class="composer-model-tag">{{ t('默认') }}</span>
                <Check v-if="isOptionSelected(option)" class="composer-model-check" aria-hidden="true" />
              </button>
            </div>
          </BScrollArea>
          <div v-else class="composer-model-empty composer-model-empty-compact" role="status">
            <EmptyStateIllustration scene="searchEmpty" class="composer-model-empty-illustration" />
            <span class="composer-model-empty-title">{{ t('没有匹配的模型') }}</span>
            <BButton size="sm" variant="ghost" @click="query = ''">{{ t('清除搜索') }}</BButton>
          </div>
        </div>

        <div v-if="isBrowsingActiveSource && levels.length > 1" class="composer-model-section">
          <div class="composer-section-head">
            <span>{{ t('思考强度') }}</span>
            <strong v-if="effort" class="composer-effort-value">{{ effortLabel(effort) }}</strong>
          </div>
          <div class="composer-effort-scale">
            <BSlider :model-value="effortIndex" :label="t('思考等级')" :aria-label="t('思考等级')" :value-text="effortLabel(effort)" :max="levels.length - 1" @update:model-value="chooseEffort" />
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

        <div v-if="isBrowsingActiveSource && contextWindowOptions.length > 1" class="composer-model-section">
          <div class="composer-section-head">
            <span>{{ t('上下文窗口') }}</span>
            <strong v-if="contextWindowLabel" class="composer-effort-value">{{ contextWindowLabel }}</strong>
          </div>
          <div class="composer-context-pills" role="radiogroup" :aria-label="t('上下文窗口')">
            <button
              v-for="opt in contextWindowOptions"
              :key="opt.value"
              type="button"
              role="radio"
              class="composer-context-pill"
              :aria-checked="contextWindow === opt.value"
              :data-active="contextWindow === opt.value || undefined"
              @click="chooseContextWindow(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>
      </div>
      <div v-else class="composer-model-empty" role="status">
        <EmptyStateIllustration scene="capabilitiesEmpty" class="composer-model-empty-illustration" />
        <span class="composer-model-empty-title">
          {{ browsingProvider ? t('{0} 暂无已启用模型', { 0: browsingProvider.name }) : t('{0} 暂无可用模型', { 0: agentName || t('当前 Agent') }) }}
        </span>
        <div class="composer-model-empty-actions">
          <BButton v-if="browsingProvider" size="sm" @click="open = false; emit('openProviders')">{{ t('管理供应商') }}</BButton>
          <template v-else>
            <BButton size="sm" @click="retryLoad"><RefreshCw aria-hidden="true" />{{ t('重新读取') }}</BButton>
            <BButton v-if="!isBrowsingActiveSource" size="sm" variant="ghost" @click="applyBrowsingSourceDefault">{{ t('切回本机配置') }}</BButton>
            <BButton v-else-if="supportsProviders && !compatibleProviders.length" size="sm" variant="ghost" @click="open = false; emit('openProviders')">{{ t('添加供应商') }}</BButton>
          </template>
        </div>
      </div>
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
.composer-provider-section { gap: 4px; padding-bottom: 0; margin-bottom: 8px; border-bottom: 1px solid var(--au-line); }
.composer-provider-manage {
  border: 0; background: transparent; padding: 0; color: var(--au-accent); font-size: 11.5px; cursor: pointer;
}
.composer-provider-manage:hover { text-decoration: underline; }
.composer-provider-tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 4px; }
.composer-provider-tab {
  position: relative; display: inline-flex; align-items: center; gap: 5px; max-width: 100%; height: 28px; padding: 0 8px;
  border: 0; border-radius: 6px 6px 0 0; background: transparent;
  color: var(--au-text-secondary); font-size: 12px; font-weight: 450; cursor: pointer;
  transition: color 120ms ease, background-color 120ms ease;
}
.composer-provider-tab:hover:not(:disabled) {
  color: var(--au-text);
  background: color-mix(in srgb, var(--au-surface-muted) 65%, transparent);
}
.composer-provider-tab[data-active] {
  color: var(--au-text);
  font-weight: 600;
}
.composer-provider-tab[data-active]::after {
  content: '';
  position: absolute;
  inset-inline: 6px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--au-text);
}
.composer-provider-tab-label {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.composer-provider-tab-dot {
  width: 5px; height: 5px; border-radius: 999px; background: var(--au-accent); flex: none;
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
.composer-section-head-end {
  justify-content: flex-end;
}
.composer-context-pills {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
  gap: 6px;
}
.composer-context-pill {
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--au-line);
  border-radius: 7px;
  background: transparent;
  color: var(--au-text);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}
.composer-context-pill:hover {
  background: var(--au-item-hover);
}
.composer-context-pill[data-active] {
  border-color: color-mix(in srgb, var(--au-accent) 45%, var(--au-line));
  background: var(--au-selection-surface);
  color: var(--au-accent);
  font-weight: 600;
}
.composer-context-pill:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: -2px;
}
.composer-model-credit {
  flex: none;
  color: var(--au-text-secondary);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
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
.composer-model-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 14px 14px;
  text-align: center;
}
.composer-model-empty-compact {
  padding: 12px 12px 10px;
}
.composer-model-empty-illustration {
  --empty-state-illustration-width: 88px;
}
.composer-model-empty-icon {
  display: inline-grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid var(--au-line);
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
}
.composer-model-empty-icon :deep(svg) {
  width: 16px;
  height: 16px;
}
.composer-model-empty-icon.is-error {
  border-color: color-mix(in srgb, var(--au-danger) 28%, var(--au-line));
  background: color-mix(in srgb, var(--au-danger) 10%, transparent);
  color: var(--au-danger);
}
.composer-model-empty-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--au-text);
  line-height: 1.45;
}
.composer-model-empty-text {
  margin: 0;
  max-width: 280px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--au-text-secondary);
  overflow-wrap: anywhere;
}
.composer-model-empty-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 2px;
}
</style>
