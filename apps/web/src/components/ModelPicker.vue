<script setup lang="ts">
import { t } from '../i18n'
import { getCachedCatalog, modelEnvironment, rememberCatalog } from '../model-catalog'
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { BButton, BPopover, BScrollArea, BSearchField, BSpinner, BTooltip } from '@buddy-ui/vue'
import { Check, ChevronDown, CircleAlert, RefreshCw } from '@lucide/vue'
import type { AgentId, AgentInfo } from '@kona/shared/protocol'
import { MODEL_CATALOG_AGENTS, type AgentModel, type CodexModelSelection } from '@kona/shared/agent-models'
import { agentCanStart, agentSetupStep } from '@kona/shared/agent-setup'
import {
  PROVIDER_CAPABLE_AGENTS,
  parseProviderProfileId,
  providerAppliesToAgent,
  providerProfileId,
  type ModelProvider,
} from '@kona/shared/model-providers'
import { isWorkbuddyAgent } from '@kona/shared/workbuddy-runtime'
import { SCRATCH_PROJECT_ID } from '@kona/shared/workspace'
import ModelEffortSlider from './ModelEffortSlider.vue'
import AgentIcon from './AgentIcon.vue'
import BrandIcon from './BrandIcon.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import ActionButton from './ActionButton.vue'
import { modelBrand } from '../brand-identity'

const DEFAULT_CODEX_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

const props = withDefaults(defineProps<{
  agentId: AgentId
  agentName?: string | undefined
  /** Fixed-agent forms only persist a model ID, without session or profile changes. */
  modelOnly?: boolean
  agent?: AgentInfo | undefined
  agents?: AgentInfo[] | undefined
  projectId: string
  sessionId?: string | undefined
  selectedProfileId?: string | undefined
  selectedProfileName?: string | undefined
  currentModel?: string | undefined
  currentEffort?: string | null | undefined
  currentContextWindow?: string | null | undefined
  disabled: boolean
  catalogDisabled?: boolean
  align?: 'start' | 'end'
  side?: 'top' | 'bottom'
}>(), {
  catalogDisabled: false,
  align: 'end',
  side: 'top',
})

const emit = defineEmits<{
  selectAgentModel: [agentId: AgentId, selection: CodexModelSelection | null]
  profileChanged: []
  openProviders: []
  openSetup: [agentId: AgentId]
}>()

const selection = defineModel<CodexModelSelection | null>({ required: true })
const open = ref(false)
const switchingProvider = ref(false)
const switchError = ref('')
const query = ref('')
const providers = ref<ModelProvider[]>([])
const loadingKeys = reactive(new Set<string>())
const nativeLoadingKeys = reactive(new Set<string>())
const errorsByKey = reactive(new Map<string, string>())
const railButtons = ref<Map<AgentId, HTMLButtonElement>>(new Map())
const hoveredAgentId = ref<AgentId | null>(null)

const unifiedMode = computed(() => !props.modelOnly && !props.sessionId && Array.isArray(props.agents))
const railAgents = computed(() => props.agents ?? [])
const hasAgentRail = computed(() => unifiedMode.value && railAgents.value.length > 1)
const agentInfoMap = computed(() => {
  const info = new Map(railAgents.value.map(agent => [agent.id, agent]))
  if (props.agent) info.set(props.agent.id, props.agent)
  return info
})

const browsedAgentId = ref<AgentId>(props.agentId)
const isViewingActiveAgent = computed(() => browsedAgentId.value === props.agentId)

function setRailButtonRef(id: AgentId, el: unknown) {
  if (el instanceof HTMLButtonElement) railButtons.value.set(id, el)
  else railButtons.value.delete(id)
}

function profileIdFor(targetAgentId: AgentId): string {
  if (targetAgentId === props.agentId && props.selectedProfileId !== undefined) {
    return props.selectedProfileId
  }
  return agentInfoMap.value.get(targetAgentId)?.selectedProfile?.id ?? ''
}

function cacheKeyFor(targetAgentId: AgentId, profileId: string): string {
  const envSig = modelEnvironment(agentInfoMap.value.get(targetAgentId))
  return props.sessionId
    ? `session:${props.sessionId}:${profileId}:${envSig}`
    : `agent:${targetAgentId}:${props.projectId}:${profileId}:${envSig}`
}

function nativeProfileIdFor(profileId: string): string {
  return parseProviderProfileId(profileId)?.providerId ? '' : profileId
}

// Active agent state (drives the trigger pill cleanly regardless of browsedAgentId)
const activeAgentInfo = computed(() => agentInfoMap.value.get(props.agentId) ?? null)
const activeProfileId = computed(() => profileIdFor(props.agentId))
const activeProviderId = computed(() => parseProviderProfileId(activeProfileId.value)?.providerId ?? '')
const activeProvider = computed(() =>
  providers.value.find(p => p.id === activeProviderId.value && providerAppliesToAgent(p, props.agentId)) ?? null,
)
const activeProviderDefaultName = computed(() => {
  const provider = activeProvider.value
  if (!provider) return ''
  const id = provider.defaultModel || provider.models.find(m => m.enabled)?.id || ''
  if (!id) return ''
  return provider.models.find(m => m.id === id)?.name || id
})
const activeCacheKey = computed(() => cacheKeyFor(props.agentId, activeProfileId.value))
const activeCatalog = computed<AgentModel[] | null>(() => getCachedCatalog(activeCacheKey.value) ?? null)
const activeLoading = computed(() => loadingKeys.has(activeCacheKey.value))
const activeModelId = computed(() => selection.value?.model || props.currentModel || '')
const activeDefaultOption = computed(() => activeCatalog.value?.find(option => option.isDefault) ?? activeCatalog.value?.[0] ?? null)
// Model IDs can contain an opaque provider prefix. The prefix is part of the
// identity and must never be discarded when updating effort or context.
const activeModel = computed(() => activeCatalog.value?.find(option => option.id === activeModelId.value))
const activeEffectiveModel = computed(() => activeModel.value ?? (!activeModelId.value ? activeDefaultOption.value : null))

const normalizeModelLabel = (value: string | undefined) => (value ?? '').trim().toLowerCase().replace(/[\s_:-]+/g, '')
const activeResolvedModelName = computed(() =>
  activeModel.value?.name
  || (activeModelId.value ? unwrapModelId(activeModelId.value) : '')
  || activeProviderDefaultName.value
  || activeDefaultOption.value?.name
  || '',
)

// Grouped catalogs already include the provider in "Provider · Model".
function modelIncludesProvider(provider: string | undefined) {
  const key = normalizeModelLabel(provider)
  return !!key && activeResolvedModelName.value.split('·').some(part => normalizeModelLabel(part) === key)
}

const showSelectedProfileTag = computed(() =>
  !unifiedMode.value
    && !props.sessionId
    && !!activeProviderId.value
    && !!props.selectedProfileName
    && !modelIncludesProvider(props.selectedProfileName),
)
const activeModelRefProvider = computed(() => {
  const key = modelRefProviderKey(activeModelId.value)
  if (!key) return ''
  if (
    modelIncludesProvider(key)
    || normalizeModelLabel(key) === normalizeModelLabel(props.selectedProfileName)
    || normalizeModelLabel(key) === normalizeModelLabel(activeProvider.value?.name)
  ) return ''
  return key
})

const modelName = computed(() =>
  activeResolvedModelName.value
  || (activeLoading.value ? t('读取模型…') : t('选择模型')),
)

const unifiedTriggerLabel = computed(() => {
  if (!railAgents.value.length) return t('未检测到程序')
  const candidate = activeResolvedModelName.value
  if (candidate && candidate !== t('默认模型') && candidate !== '默认模型') {
    return candidate
  }
  return props.agentName || activeAgentInfo.value?.name || props.agentId
})

const activeLevels = computed(() => {
  if (props.modelOnly) return []
  const modelLevels = activeEffectiveModel.value?.reasoning?.levels
  if (modelLevels?.length) {
    const current = selection.value ? selection.value.effort : props.currentEffort
    return current && !modelLevels.includes(current) ? [...modelLevels, current] : modelLevels
  }
  const fallback = props.agentId === 'codex'
    ? (activeCatalog.value?.find(option => (option.reasoning?.levels.length ?? 0) > 1)?.reasoning?.levels
      ?? ((props.currentEffort || selection.value?.effort) ? [...DEFAULT_CODEX_EFFORT_LEVELS] : []))
    : []
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && fallback.length && !fallback.includes(current)) return [...fallback, current]
  return fallback
})

const activeEffort = computed(() => {
  if (props.modelOnly) return ''
  const current = selection.value ? selection.value.effort : props.currentEffort
  if (current && (!activeLevels.value.length || activeLevels.value.includes(current))) return current
  return activeEffectiveModel.value?.reasoning?.defaultLevel
    ?? (props.agentId === 'codex' ? activeCatalog.value?.find(option => option.reasoning?.defaultLevel)?.reasoning?.defaultLevel : undefined)
    ?? ''
})

const activeContextWindowOptions = computed(() => props.modelOnly ? [] : activeEffectiveModel.value?.contextWindow?.options ?? [])

const activeContextWindow = computed(() => {
  const options = activeContextWindowOptions.value
  if (!options.length) return ''
  const current = selection.value && selection.value.contextWindow !== undefined
    ? selection.value.contextWindow
    : props.currentContextWindow
  if (current && options.some(opt => opt.value === current)) return current
  return activeEffectiveModel.value?.contextWindow?.defaultValue ?? options[0]?.value ?? ''
})

const activeContextWindowLabel = computed(() =>
  activeContextWindowOptions.value.find(opt => opt.value === activeContextWindow.value)?.label ?? '',
)

const triggerHint = computed(() => {
  const parts: string[] = []
  const pushUnique = (value: string | undefined) => {
    const trimmed = value?.trim()
    if (!trimmed || parts.some(item => normalizeModelLabel(item) === normalizeModelLabel(trimmed))) return
    parts.push(trimmed)
  }
  pushUnique(activeAgentInfo.value?.name || props.agentName)
  const profile = props.selectedProfileName || activeAgentInfo.value?.selectedProfile?.name || activeProvider.value?.name
  if (activeProviderId.value && !modelIncludesProvider(profile)) pushUnique(profile)
  pushUnique(activeModelRefProvider.value)
  pushUnique(activeResolvedModelName.value)
  if (activeEffort.value && (props.agentId === 'codex' || activeLevels.value.length > 1)) pushUnique(effortLabel(activeEffort.value))
  if (activeContextWindowLabel.value && activeContextWindowOptions.value.length > 1) pushUnique(activeContextWindowLabel.value)
  return parts.join(' · ') || t('选择 Agent 与模型')
})

// Browsed agent state (drives the right pane of the popover)
const browsedAgentInfo = computed(() => agentInfoMap.value.get(browsedAgentId.value) ?? null)
const browsedAgentName = computed(() =>
  browsedAgentInfo.value?.name
  || (browsedAgentId.value === props.agentId ? props.agentName : undefined)
  || browsedAgentId.value,
)
const browsedSupportsCatalog = computed(() => MODEL_CATALOG_AGENTS.includes(browsedAgentId.value))
const browsedInstalled = computed(() => browsedAgentInfo.value ? browsedAgentInfo.value.installed : true)
const browsedProfileId = computed(() => profileIdFor(browsedAgentId.value))
const browsedActiveProviderId = computed(() => parseProviderProfileId(browsedProfileId.value)?.providerId ?? '')
const browsedNativeProfileId = computed(() => nativeProfileIdFor(browsedProfileId.value))
const browsedSupportsProviders = computed(() => !props.modelOnly && !props.sessionId && PROVIDER_CAPABLE_AGENTS.includes(browsedAgentId.value))
const browsedCompatibleProviders = computed(() =>
  providers.value.filter(provider => providerAppliesToAgent(provider, browsedAgentId.value)),
)
const browsedCacheKey = computed(() => cacheKeyFor(browsedAgentId.value, browsedProfileId.value))
const browsedNativeCacheKey = computed(() => cacheKeyFor(browsedAgentId.value, browsedNativeProfileId.value))
const browsedCatalog = computed<AgentModel[] | null>(() => getCachedCatalog(browsedCacheKey.value) ?? null)
const browsedNativeCatalog = computed<AgentModel[] | null>(() =>
  browsedActiveProviderId.value ? (getCachedCatalog(browsedNativeCacheKey.value) ?? null) : null,
)
const browsedLoading = computed(() => loadingKeys.has(browsedCacheKey.value))
const browsedNativeLoading = computed(() => browsedActiveProviderId.value !== '' && nativeLoadingKeys.has(browsedNativeCacheKey.value))
const browsedError = computed(() => errorsByKey.get(browsedCacheKey.value) ?? '')

const browsedDefaultOption = computed(() => browsedCatalog.value?.find(option => option.isDefault) ?? browsedCatalog.value?.[0] ?? null)

const browsedActiveCatalogModels = computed<Array<AgentModel & { external?: boolean }>>(() => {
  const list = browsedCatalog.value ?? []
  if (!isViewingActiveAgent.value || !activeModelId.value || list.some(option => option.id === activeModelId.value)) return list
  return [{ id: activeModelId.value, name: unwrapModelId(activeModelId.value), external: true }, ...list]
})

function splitModelGroup(name: string): { group: string; label: string } {
  const sep = name.indexOf(' · ')
  if (sep <= 0) return { group: '', label: name }
  const group = name.slice(0, sep).trim()
  const label = name.slice(sep + 3).trim()
  if (!group || !label) return { group: '', label: name }
  return { group, label }
}

function providerModelIdForAgent(targetAgentId: AgentId, providerId: string, rawModelId: string): string {
  if (targetAgentId === 'pi') return `kona/${rawModelId}`
  if (targetAgentId === 'dsh') return JSON.stringify([`kona-${providerId}`, rawModelId])
  if (targetAgentId === 'zcode') {
    const prefix = `kona-${providerId}/`
    return rawModelId.startsWith(prefix) ? rawModelId : `${prefix}${rawModelId}`
  }
  if (isWorkbuddyAgent(targetAgentId)) return `custom-local:${rawModelId}`
  return rawModelId
}

function providerModelsLocal(targetAgentId: AgentId, provider: ModelProvider): AgentModel[] {
  const enabled = provider.models.filter(m => m.enabled)
  const rawList = enabled.length
    ? enabled
    : (provider.defaultModel ? [{ id: provider.defaultModel, name: provider.defaultModel, enabled: true, reasoning: false }] : [])
  const defaultId = provider.defaultModel || rawList[0]?.id || ''
  return rawList.map(m => ({
    id: providerModelIdForAgent(targetAgentId, provider.id, m.id),
    name: m.name?.trim() || m.id,
    ...(m.id === defaultId ? { isDefault: true as const } : {}),
    ...(targetAgentId === 'codex' && m.reasoning ? { reasoning: { levels: ['low', 'medium', 'high'], defaultLevel: 'medium' } } : {}),
  }))
}

interface PickerModelItem {
  key: string
  profileId: string
  option: AgentModel & { external?: boolean }
  displayLabel: string
  searchText: string
  isDefault: boolean
}

interface ModelGroupSection {
  key: string
  label: string
  profileId: string
  items: PickerModelItem[]
}

const allModelSections = computed<ModelGroupSection[]>(() => {
  const sections: ModelGroupSection[] = []
  const seenModelIds = new Set<string>()

  const appendCatalog = (
    list: Array<AgentModel & { external?: boolean }>,
    profileId: string,
    fallbackGroupLabel: string,
    allowPrefixGrouping: boolean,
    keyPrefix: string,
  ) => {
    if (!list.length) return
    // Native and configured-provider catalogs can describe the same routed
    // model. Keep the first occurrence so the picker does not show duplicate
    // provider/model labels such as Magpie twice.
    const uniqueList = list.filter(option => {
      if (!option.id || seenModelIds.has(option.id)) return false
      seenModelIds.add(option.id)
      return true
    })
    if (!uniqueList.length) return
    const defaultItemId = (uniqueList.find(item => item.isDefault) ?? uniqueList[0])?.id
    const nonExternal = uniqueList.filter(item => !item.external)
    const groupedByPrefix = allowPrefixGrouping
      && nonExternal.length > 0
      && nonExternal.every(item => splitModelGroup(item.name).group !== '')

    if (!groupedByPrefix) {
      sections.push({
        key: `${keyPrefix}:${fallbackGroupLabel || 'all'}`,
        label: fallbackGroupLabel,
        profileId,
        items: uniqueList.map(option => ({
          key: `${browsedAgentId.value}\0${profileId}\0${option.id}`,
          profileId,
          option,
          displayLabel: option.name,
          searchText: `${fallbackGroupLabel} ${option.name} ${option.id}`,
          isDefault: Boolean(option.isDefault || option.id === defaultItemId),
        })),
      })
      return
    }

    const byKey = new Map<string, ModelGroupSection>()
    for (const option of uniqueList) {
      const { group, label } = option.external ? { group: '', label: option.name } : splitModelGroup(option.name)
      const sectionKey = group ? `${keyPrefix}:group:${group}` : `${keyPrefix}:ungrouped`
      let section = byKey.get(sectionKey)
      if (!section) {
        section = { key: sectionKey, label: group, profileId, items: [] }
        byKey.set(sectionKey, section)
        sections.push(section)
      }
      section.items.push({
        key: `${browsedAgentId.value}\0${profileId}\0${option.id}`,
        profileId,
        option,
        displayLabel: label,
        searchText: `${group} ${label} ${option.name} ${option.id}`,
        isDefault: Boolean(option.isDefault || option.id === defaultItemId),
      })
    }
  }

  if (!browsedSupportsProviders.value) {
    appendCatalog(browsedActiveCatalogModels.value, browsedProfileId.value, '', !browsedActiveProviderId.value, 'active')
    return sections
  }

  const nativeList = !browsedActiveProviderId.value ? browsedActiveCatalogModels.value : (browsedNativeCatalog.value ?? [])
  const customProviders = browsedCompatibleProviders.value
  const hasCustomProviders = customProviders.length > 0

  appendCatalog(
    nativeList,
    browsedNativeProfileId.value,
    hasCustomProviders ? t('本机配置') : '',
    true,
    'native',
  )

  for (const provider of customProviders) {
    const pid = providerProfileId(provider.id, browsedAgentId.value)
    const list = pid === browsedProfileId.value && browsedActiveCatalogModels.value.length
      ? browsedActiveCatalogModels.value
      : providerModelsLocal(browsedAgentId.value, provider)
    appendCatalog(list, pid, provider.name, false, `provider:${provider.id}`)
  }

  return sections
})

const totalModelCount = computed(() => allModelSections.value.reduce((sum, section) => sum + section.items.length, 0))

function unwrapModelId(rawId: string): string {
  if (rawId.startsWith('[')) {
    try {
      const parsed = JSON.parse(rawId)
      if (Array.isArray(parsed) && typeof parsed[1] === 'string') return parsed[1]
    } catch { /* ignore */ }
  }
  return rawId.replace(/^custom-local:/, '')
}

// Extract the outer routing provider key from ["providerKey","modelId"] tuples for tooltips.
function modelRefProviderKey(rawId: string): string {
  if (!rawId.startsWith('[')) return ''
  try {
    const parsed = JSON.parse(rawId)
    return Array.isArray(parsed) && typeof parsed[0] === 'string' ? parsed[0] : ''
  } catch { return '' }
}

function modelBrandForItem(item: PickerModelItem) {
  return modelBrand(unwrapModelId(item.option.id))
    ?? modelBrand(item.displayLabel)
    ?? modelBrand(item.option.name)
}

const triggerModelBrand = computed(() => {
  if (activeModelId.value) {
    return modelBrand(unwrapModelId(activeModelId.value))
      ?? modelBrand(activeModel.value?.name ?? '')
  }
  return modelBrand(activeEffectiveModel.value?.id ? unwrapModelId(activeEffectiveModel.value.id) : '')
    ?? modelBrand(activeEffectiveModel.value?.name ?? '')
    ?? modelBrand(activeProviderDefaultName.value)
})

const popoverWidth = computed(() => {
  let maxUnits = 24
  for (const section of allModelSections.value) {
    for (const item of section.items) {
      let units = 0
      for (const ch of item.displayLabel) units += ch.charCodeAt(0) > 0x7f ? 1.75 : 1
      if (item.option.external || item.isDefault) units += 6
      if (units > maxUnits) maxUnits = units
    }
  }
  if (hasAgentRail.value) {
    return Math.min(520, Math.max(368, Math.ceil(maxUnits * 7.8 + 148)))
  }
  return Math.min(480, Math.max(320, Math.ceil(maxUnits * 7.8 + 100)))
})

const browsedLevels = computed(() => isViewingActiveAgent.value ? activeLevels.value : [])
const browsedEffort = computed(() => isViewingActiveAgent.value ? activeEffort.value : '')
const browsedContextWindowOptions = computed(() => isViewingActiveAgent.value ? activeContextWindowOptions.value : [])
const browsedContextWindow = computed(() => isViewingActiveAgent.value ? activeContextWindow.value : '')
const browsedContextWindowLabel = computed(() => isViewingActiveAgent.value ? activeContextWindowLabel.value : '')

const hasExtraConfig = computed(() => activeLevels.value.length > 1 || activeContextWindowOptions.value.length > 1)

const modelGroups = computed<ModelGroupSection[]>(() => {
  const term = query.value.trim().toLocaleLowerCase()
  if (!term) return allModelSections.value
  const filtered: ModelGroupSection[] = []
  for (const section of allModelSections.value) {
    const items = section.items.filter(item => item.searchText.toLocaleLowerCase().includes(term))
    if (items.length) filtered.push({ ...section, items })
  }
  return filtered
})

const hasFilteredModels = computed(() => modelGroups.value.some(section => section.items.length > 0))

const pickerLabel = computed(() => {
  if (props.modelOnly) return t('模型')
  if (unifiedMode.value) return t('选择 Agent 与模型')
  return props.agentId === 'codex' || hasExtraConfig.value ? t('模型和思考等级') : t('选择模型')
})

function effortLabel(level: string): string {
  if (level === 'disabled') return t('关闭')
  if (level === 'enabled') return t('开启')
  if (level === 'minimal') return 'Minimal'
  if (level === 'xhigh') return 'Extra High'
  if (level === 'max') return 'Max'
  return level.charAt(0).toUpperCase() + level.slice(1)
}

let railLoadTimer: ReturnType<typeof setTimeout> | undefined
const requestGeneration = new Map<string, number>()

function nextGeneration(key: string): number {
  const rev = (requestGeneration.get(key) ?? 0) + 1
  requestGeneration.set(key, rev)
  return rev
}

async function loadModelsFor(targetAgentId: AgentId, force = false) {
  if (props.disabled || props.catalogDisabled) return
  if (!props.sessionId && (!props.projectId || props.projectId === SCRATCH_PROJECT_ID)) return
  if (!props.sessionId && !MODEL_CATALOG_AGENTS.includes(targetAgentId)) return
  const info = agentInfoMap.value.get(targetAgentId)
  if (info && !info.installed) return
  const profileId = profileIdFor(targetAgentId)
  const key = cacheKeyFor(targetAgentId, profileId)
  if (loadingKeys.has(key)) return
  if (!force && getCachedCatalog(key)) return

  const revision = nextGeneration(key)
  loadingKeys.add(key)
  errorsByKey.delete(key)
  try {
    if (!window.desktop) throw new Error(t('请在桌面应用中读取模型。'))
    const result = props.sessionId
      ? await window.desktop.sessionModels(props.sessionId)
      : await window.desktop.agentModels(props.projectId, targetAgentId, profileId || undefined)
    if (requestGeneration.get(key) === revision) {
      rememberCatalog(key, result)
    }
  } catch (cause) {
    if (requestGeneration.get(key) === revision) {
      const message = cause instanceof Error
        ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        : t('模型列表读取失败。')
      errorsByKey.set(key, message)
    }
  } finally {
    if (requestGeneration.get(key) === revision) {
      loadingKeys.delete(key)
    }
  }
}

async function loadNativeCatalogFor(targetAgentId: AgentId, force = false) {
  if (props.modelOnly || props.sessionId || !PROVIDER_CAPABLE_AGENTS.includes(targetAgentId)) return
  const profileId = profileIdFor(targetAgentId)
  if (!parseProviderProfileId(profileId)?.providerId) return
  if (props.disabled || props.catalogDisabled || !props.projectId) return
  const info = agentInfoMap.value.get(targetAgentId)
  if (info && !info.installed) return
  const key = cacheKeyFor(targetAgentId, '')
  if (nativeLoadingKeys.has(key)) return
  if (!force && getCachedCatalog(key)) return

  const revision = nextGeneration(`native:${key}`)
  nativeLoadingKeys.add(key)
  try {
    if (!window.desktop) return
    const result = await window.desktop.agentModels(props.projectId, targetAgentId, '')
    if (requestGeneration.get(`native:${key}`) === revision) {
      rememberCatalog(key, result)
    }
  } catch {
    // Keep custom providers usable even if the native CLI is unconfigured.
  } finally {
    if (requestGeneration.get(`native:${key}`) === revision) {
      nativeLoadingKeys.delete(key)
    }
  }
}

async function loadProviders() {
  if (props.modelOnly || props.sessionId || !window.desktop?.modelProviders) return
  if (!unifiedMode.value && !PROVIDER_CAPABLE_AGENTS.includes(props.agentId)) return
  try {
    providers.value = await window.desktop.modelProviders()
  } catch { /* Non-fatal if provider list unavailable. */ }
}

function scheduleBrowsedLoad(targetAgentId: AgentId) {
  clearTimeout(railLoadTimer)
  railLoadTimer = undefined
  if (!open.value || props.disabled || props.catalogDisabled) return
  const profileId = profileIdFor(targetAgentId)
  const key = cacheKeyFor(targetAgentId, profileId)
  const needsMain = !getCachedCatalog(key)
  const needsNative = !props.modelOnly && !props.sessionId
    && PROVIDER_CAPABLE_AGENTS.includes(targetAgentId)
    && Boolean(parseProviderProfileId(profileId)?.providerId)
    && !getCachedCatalog(cacheKeyFor(targetAgentId, ''))
  if (!needsMain && !needsNative) return
  railLoadTimer = setTimeout(() => {
    railLoadTimer = undefined
    if (!open.value || browsedAgentId.value !== targetAgentId) return
    if (needsMain) void loadModelsFor(targetAgentId)
    if (needsNative) void loadNativeCatalogFor(targetAgentId)
  }, 80)
}

function browseAgent(id: AgentId) {
  if (browsedAgentId.value === id) return
  browsedAgentId.value = id
  query.value = ''
  switchError.value = ''
  scheduleBrowsedLoad(id)
}

function onRailKeydown(event: KeyboardEvent, index: number) {
  const list = railAgents.value
  if (!list.length) return
  let nextIndex = -1
  if (event.key === 'ArrowDown') nextIndex = (index + 1) % list.length
  else if (event.key === 'ArrowUp') nextIndex = (index - 1 + list.length) % list.length
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = list.length - 1
  if (nextIndex < 0) return
  event.preventDefault()
  const target = list[nextIndex]
  if (!target) return
  browseAgent(target.id)
  void nextTick(() => railButtons.value.get(target.id)?.focus())
}

function retryLoad() {
  switchError.value = ''
  const targetId = browsedAgentId.value
  void loadModelsFor(targetId, true)
  if (browsedActiveProviderId.value) void loadNativeCatalogFor(targetId, true)
}

watch(
  [activeCacheKey, () => props.disabled, () => props.catalogDisabled],
  ([, disabled, catalogDisabled]) => {
    if (disabled) { open.value = false; return }
    if (catalogDisabled) return
    if (props.modelOnly) {
      open.value = false
      return
    }
    void loadProviders()
  },
  { immediate: true },
)

watch(() => props.agentId, id => {
  if (!open.value || !unifiedMode.value) browsedAgentId.value = id
})

watch(() => props.sessionId, () => {
  browsedAgentId.value = props.agentId
})

watch(open, value => {
  clearTimeout(railLoadTimer)
  railLoadTimer = undefined
  if (!value) {
    hoveredAgentId.value = null
    query.value = ''
    switchError.value = ''
    browsedAgentId.value = props.agentId
  } else {
    switchError.value = ''
    browsedAgentId.value = props.agentId
    void loadProviders()
    if (!props.catalogDisabled) {
      if (!getCachedCatalog(browsedCacheKey.value)) void loadModelsFor(browsedAgentId.value, true)
      if (browsedActiveProviderId.value) void loadNativeCatalogFor(browsedAgentId.value)
    }
  }
})

onBeforeUnmount(() => {
  clearTimeout(railLoadTimer)
  requestGeneration.clear()
})

function isItemSelected(item: PickerModelItem): boolean {
  if (!isViewingActiveAgent.value) return false
  if (item.profileId !== browsedProfileId.value) return false
  if (activeModelId.value) return item.option.id === activeModelId.value
  return props.modelOnly ? item.option.isDefault === true : browsedDefaultOption.value?.id === item.option.id
}

async function chooseModel(item: PickerModelItem) {
  if (switchingProvider.value) return
  const targetAgentId = browsedAgentId.value
  const currentProfileId = browsedProfileId.value
  const { option, profileId: targetProfileId } = item
  if (props.modelOnly) {
    selection.value = option.id === 'default' ? null : { model: option.id, effort: null }
    open.value = false
    return
  }
  switchError.value = ''

  if (targetProfileId !== currentProfileId) {
    if (!window.desktop?.selectAgentProfile) return
    switchingProvider.value = true
    try {
      await window.desktop.selectAgentProfile(targetAgentId, targetProfileId)
      const parsed = parseProviderProfileId(targetProfileId)
      const targetProvider = parsed
        ? browsedCompatibleProviders.value.find(p => p.id === parsed.providerId)
        : null
      const nextCatalog = targetProvider
        ? providerModelsLocal(targetAgentId, targetProvider)
        : (browsedNativeCatalog.value ?? [option])
      rememberCatalog(cacheKeyFor(targetAgentId, targetProfileId), nextCatalog)
      emit('profileChanged')
    } catch (cause) {
      switchError.value = cause instanceof Error
        ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        : t('切换模型供应商失败。')
      return
    } finally {
      switchingProvider.value = false
    }
    const available = option.reasoning?.levels ?? []
    const nextEffort = option.reasoning?.defaultLevel ?? null
    const nextSelection: CodexModelSelection | null = !props.sessionId && option.id === 'default'
      ? null
      : { model: option.id, effort: nextEffort }
    if (unifiedMode.value) emit('selectAgentModel', targetAgentId, nextSelection)
    else selection.value = nextSelection
    if (available.length <= 1) open.value = false
    return
  }

  if (!props.sessionId && option.id === 'default') {
    if (unifiedMode.value) emit('selectAgentModel', targetAgentId, null)
    else selection.value = null
    if (!isViewingActiveAgent.value || activeLevels.value.length <= 1) open.value = false
    return
  }

  const availableEfforts = option.reasoning?.levels ?? []
  const currentEffort = isViewingActiveAgent.value ? activeEffort.value : ''
  const nextEffort = availableEfforts.length
    ? (currentEffort && availableEfforts.includes(currentEffort) ? currentEffort : (option.reasoning?.defaultLevel ?? null))
    : (targetAgentId === 'codex' && currentEffort ? currentEffort : null)
  const availableCw = option.contextWindow?.options ?? []
  const currentCw = isViewingActiveAgent.value ? activeContextWindow.value : ''
  const nextCw = availableCw.length
    ? (currentCw && availableCw.some(entry => entry.value === currentCw) ? currentCw : (option.contextWindow?.defaultValue ?? null))
    : null
  const nextSelection: CodexModelSelection = {
    model: option.id,
    effort: nextEffort,
    ...(nextCw ? { contextWindow: nextCw } : {}),
  }
  if (unifiedMode.value) emit('selectAgentModel', targetAgentId, nextSelection)
  else selection.value = nextSelection
  if (availableEfforts.length <= 1 && availableCw.length <= 1) open.value = false
}

function chooseEffort(index: number) {
  const level = activeLevels.value[index]
  const targetModel = activeModelId.value || activeDefaultOption.value?.id
  if (targetModel && level) {
    selection.value = {
      model: targetModel,
      effort: level,
      ...(activeContextWindow.value ? { contextWindow: activeContextWindow.value } : {}),
    }
  }
}

function chooseContextWindow(value: string) {
  const targetModel = activeModelId.value || activeDefaultOption.value?.id
  if (!targetModel || !value) return
  selection.value = {
    model: targetModel,
    effort: activeEffort.value || null,
    contextWindow: value,
  }
}
</script>

<template>
  <div :class="modelOnly ? 'model-picker-control' : unifiedMode ? 'composer-model-control-inline' : 'composer-agent composer-model-control'">
    <BPopover v-model:open="open" :label="pickerLabel" :side="side" :align="align" :width="popoverWidth">
      <template #trigger>
        <BButton v-if="modelOnly" class="model-picker-trigger au-select-button" :disabled="disabled" :aria-label="pickerLabel">
          <span>{{ activeModelId ? modelName : t('默认模型') }}</span>
          <ChevronDown aria-hidden="true" />
        </BButton>
        <BButton
          v-else
          variant="ghost"
          size="sm"
          class="composer-model-trigger"
          :class="{ 'composer-model-trigger-unified': unifiedMode }"
          :data-open="open || undefined"
          :data-composer-hint="triggerHint"
          :disabled="disabled"
          :aria-label="pickerLabel"
        >
          <AgentIcon v-if="unifiedMode && railAgents.length" :agent="agentId" class="composer-trigger-agent-icon" />
          <BrandIcon v-else-if="sessionId && triggerModelBrand" :brand="triggerModelBrand" />
          <AgentIcon v-else-if="sessionId" :agent="agentId" />
          <span v-if="showSelectedProfileTag" class="composer-provider-tag">{{ selectedProfileName }}</span>
          <span v-if="!unifiedMode && activeModelRefProvider" class="composer-provider-tag">{{ activeModelRefProvider }}</span>
          <span class="composer-model">{{ unifiedMode ? unifiedTriggerLabel : modelName }}</span>
          <span v-if="activeEffort && (agentId === 'codex' || activeLevels.length > 1)" class="composer-effort">{{ effortLabel(activeEffort) }}</span>
          <span v-if="activeContextWindowLabel && activeContextWindowOptions.length > 1" class="composer-effort">{{ activeContextWindowLabel }}</span>
          <ChevronDown v-if="unifiedMode" class="composer-trigger-chevron" aria-hidden="true" />
        </BButton>
      </template>

      <div class="composer-model-shell" :class="{ 'has-rail': hasAgentRail, 'model-only': modelOnly }">
        <div v-if="hasAgentRail" class="composer-agent-rail">
          <BScrollArea :label="t('可用 Agent')" class="composer-agent-rail-scroll" :viewport-attrs="{ tabindex: -1 }">
            <div class="composer-rail-list" role="tablist" aria-orientation="vertical" :aria-label="t('可用 Agent')">
              <div
                v-for="(agent, index) in railAgents"
                :key="agent.id"
                class="composer-rail-item"
                :data-selected="agent.id === agentId || undefined"
              >
                <span class="composer-rail-indicator" aria-hidden="true" />
                <BTooltip
                  class="composer-rail-tooltip"
                  side="left"
                  :open="hoveredAgentId === agent.id"
                  :text="agentCanStart(agent) ? agent.name : `${agent.name} · ${agentSetupStep(agent).label}`"
                  @update:open="value => { if (!value && hoveredAgentId === agent.id) hoveredAgentId = null }"
                >
                  <button
                    :ref="(el: unknown) => setRailButtonRef(agent.id, el)"
                    type="button"
                    role="tab"
                    class="composer-rail-btn"
                    :aria-selected="agent.id === browsedAgentId"
                    :aria-label="agent.name"
                    :data-browsing="agent.id === browsedAgentId || undefined"
                    :data-selected="agent.id === agentId || undefined"
                    @pointerenter="!$event.buttons && $event.pointerType !== 'touch' && (hoveredAgentId = agent.id)"
                    @pointerleave="hoveredAgentId = null"
                    @pointerdown="hoveredAgentId = null"
                    @click="browseAgent(agent.id)"
                    @keydown="onRailKeydown($event, index)"
                  >
                    <AgentIcon :agent="agent.id" class="composer-rail-icon" />
                    <span v-if="!agentCanStart(agent)" class="composer-rail-dot" aria-hidden="true" />
                  </button>
                </BTooltip>
              </div>
            </div>
          </BScrollArea>
        </div>

        <div class="composer-model-pane" :role="hasAgentRail ? 'tabpanel' : undefined" :aria-label="hasAgentRail ? browsedAgentName : undefined">
          <div v-if="unifiedMode" class="composer-pane-head">
            <span class="composer-pane-agent-name">{{ browsedAgentName }}</span>
            <div class="composer-pane-head-actions">
              <button
                v-if="browsedAgentInfo && !agentCanStart(browsedAgentInfo)"
                type="button"
                class="composer-pane-setup-badge"
                @click="open = false; emit('openSetup', browsedAgentId)"
              >
                {{ agentSetupStep(browsedAgentInfo).label }}
              </button>
              <template v-if="totalModelCount && browsedInstalled && browsedSupportsCatalog">
                <button v-if="browsedSupportsProviders" type="button" class="composer-provider-manage" @click="open = false; emit('openProviders')">
                  {{ browsedCompatibleProviders.length ? t('管理供应商') : t('自定义供应商') }}
                </button>
                <ActionButton class="composer-pane-refresh" size="sm" variant="ghost" icon-only :label="t('刷新模型')" :loading="browsedLoading || browsedNativeLoading" @click="retryLoad">
                  <RefreshCw v-if="!browsedLoading && !browsedNativeLoading" aria-hidden="true" />
                </ActionButton>
              </template>
            </div>
          </div>

          <div v-if="!browsedSupportsCatalog" class="composer-model-empty composer-model-empty-compact" role="status">
            <AgentIcon :agent="browsedAgentId" class="composer-pane-empty-agent-icon" />
            <span class="composer-model-empty-title">{{ browsedAgentName }}</span>
          </div>

          <div v-else-if="browsedAgentInfo && !browsedInstalled" class="composer-model-empty composer-model-empty-compact" role="status">
            <EmptyStateIllustration scene="capabilitiesEmpty" class="composer-model-empty-illustration" />
            <span class="composer-model-empty-title">{{ agentSetupStep(browsedAgentInfo).label }}</span>
            <div class="composer-model-empty-actions">
              <BButton size="sm" @click="open = false; emit('openSetup', browsedAgentId)">{{ t('前往配置') }}</BButton>
            </div>
          </div>

          <div v-else-if="(browsedLoading || switchingProvider) && !totalModelCount" class="composer-model-empty" role="status">
            <BSpinner size="sm" :label="t('正在读取模型')" />
            <span class="composer-model-empty-title">{{ t('正在读取模型…') }}</span>
          </div>

          <div v-else-if="browsedError && !totalModelCount" class="composer-model-empty" role="alert">
            <span class="composer-model-empty-icon is-error" aria-hidden="true"><CircleAlert /></span>
            <p class="composer-model-empty-text">{{ browsedError }}</p>
            <div class="composer-model-empty-actions">
              <BButton size="sm" @click="retryLoad"><RefreshCw aria-hidden="true" />{{ t('重试') }}</BButton>
              <BButton v-if="browsedSupportsProviders" size="sm" variant="ghost" @click="open = false; emit('openProviders')">{{ t('配置供应商') }}</BButton>
            </div>
          </div>

          <div v-else-if="totalModelCount" class="composer-model-popover">
            <div class="composer-model-section">
              <BSearchField v-if="totalModelCount > 8" v-model="query" :label="t('搜索模型')" hidden-label :placeholder="t('搜索模型')" />
              <p v-if="switchError" class="composer-model-inline-error" role="alert">{{ switchError }}</p>
              <BScrollArea v-if="hasFilteredModels || !query.trim()" :label="t('可选模型')" class="composer-model-choices" :viewport-attrs="{ tabindex: -1 }">
                <div class="composer-model-rows">
                  <div
                    v-for="group in modelGroups"
                    :key="group.key"
                    class="composer-model-group"
                    :role="group.label ? 'group' : undefined"
                    :aria-label="group.label || undefined"
                  >
                    <div
                      v-if="group.label && !(group.items.length === 1 && group.items[0]?.displayLabel.trim().toLocaleLowerCase() === group.label.trim().toLocaleLowerCase())"
                      class="composer-model-group-label"
                    >{{ group.label }}</div>
                    <button
                      v-for="item in group.items"
                      :key="item.key"
                      type="button"
                      class="composer-model-option"
                      :disabled="switchingProvider || item.option.disabled"
                      :aria-pressed="isItemSelected(item)"
                      @click="chooseModel(item)"
                    >
                      <BrandIcon :brand="modelBrandForItem(item)" class="composer-model-icon" />
                      <span class="composer-model-option-label">{{ item.displayLabel }}</span>
                      <span v-if="item.option.credits" class="composer-model-credit">{{ item.option.credits.replace(/\s+credits?$/i, '') }}</span>
                      <span v-if="item.option.external" class="composer-model-tag">{{ t('当前') }}</span>
                      <span v-else-if="isViewingActiveAgent && item.profileId === browsedProfileId && item.isDefault && item.option.name !== '默认模型'" class="composer-model-tag">{{ t('默认') }}</span>
                      <span class="composer-model-check-slot" aria-hidden="true"><Check v-if="isItemSelected(item)" class="composer-model-check" /></span>
                    </button>
                  </div>
                  <div v-if="browsedLoading || browsedNativeLoading" class="composer-model-loading-row" role="status">
                    <BSpinner size="sm" :label="t('正在读取模型')" />
                    <span>{{ t('正在读取模型…') }}</span>
                  </div>
                </div>
              </BScrollArea>
              <div v-else class="composer-model-empty composer-model-empty-compact" role="status">
                <EmptyStateIllustration scene="searchEmpty" class="composer-model-empty-illustration" />
                <span class="composer-model-empty-title">{{ t('没有匹配的模型') }}</span>
                <BButton size="sm" variant="ghost" @click="query = ''">{{ t('清除搜索') }}</BButton>
              </div>
            </div>

            <div v-if="isViewingActiveAgent && browsedLevels.length > 1" class="composer-model-section">
              <div class="composer-section-head">
                <span>{{ t('思考强度') }}</span>
                <strong v-if="browsedEffort" class="composer-effort-value">{{ effortLabel(browsedEffort) }}</strong>
              </div>
              <ModelEffortSlider :levels="browsedLevels" :effort="browsedEffort" :value-text="effortLabel(browsedEffort)" @select="chooseEffort" />
            </div>

            <div v-if="isViewingActiveAgent && browsedContextWindowOptions.length > 1" class="composer-model-section">
              <div class="composer-section-head">
                <span>{{ t('上下文窗口') }}</span>
                <strong v-if="browsedContextWindowLabel" class="composer-effort-value">{{ browsedContextWindowLabel }}</strong>
              </div>
              <div class="composer-context-pills" role="radiogroup" :aria-label="t('上下文窗口')">
                <button
                  v-for="opt in browsedContextWindowOptions"
                  :key="opt.value"
                  type="button"
                  role="radio"
                  class="composer-context-pill"
                  :aria-checked="browsedContextWindow === opt.value"
                  :data-active="browsedContextWindow === opt.value || undefined"
                  @click="chooseContextWindow(opt.value)"
                >
                  {{ opt.label }}
                </button>
              </div>
            </div>

            <div v-if="!unifiedMode" class="composer-model-footer">
              <ActionButton size="sm" variant="ghost" icon-only :label="t('刷新模型')" :loading="browsedLoading || browsedNativeLoading" @click="retryLoad">
                <RefreshCw aria-hidden="true" />
              </ActionButton>
            </div>
          </div>

          <div v-else class="composer-model-empty" role="status">
            <EmptyStateIllustration scene="capabilitiesEmpty" class="composer-model-empty-illustration" />
            <span class="composer-model-empty-title">
              {{ t('{0} 暂无可用模型', { 0: browsedAgentName || t('当前 Agent') }) }}
            </span>
            <div class="composer-model-empty-actions">
              <BButton size="sm" @click="retryLoad"><RefreshCw aria-hidden="true" />{{ t('重新读取') }}</BButton>
              <BButton v-if="browsedSupportsProviders" size="sm" variant="ghost" @click="open = false; emit('openProviders')">{{ t('添加供应商') }}</BButton>
            </div>
          </div>
        </div>
      </div>
    </BPopover>
  </div>
</template>

<style scoped>
.model-picker-control { min-width: 0; }
.model-picker-trigger.au-button { width: 100%; justify-content: space-between; font-weight: 400; }
.model-picker-trigger span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.model-picker-trigger svg { color: var(--au-text-secondary); --au-icon-size: 14px; }

.composer-model-trigger.au-button {
  max-width: 100%; min-width: 0; min-height: 28px; border-radius: 999px; padding: 3px 9px;
  font-size: 12px; gap: 5px; background: color-mix(in srgb, var(--au-text) 6%, transparent);
}
.composer-model-trigger-unified.au-button {
  background: transparent;
  padding: 3px 8px;
  gap: 6px;
}
.composer-model-trigger-unified.au-button:hover:not(:disabled),
.composer-model-trigger-unified.au-button[data-open] {
  background: var(--au-item-hover);
}
.composer-trigger-agent-icon {
  --au-icon-size: 16px;
  flex: none;
}
.composer-trigger-chevron {
  width: 14px;
  height: 14px;
  color: var(--au-text-secondary);
  opacity: 0.75;
  flex: none;
  transition: transform var(--au-duration) var(--au-ease);
}
.composer-model-trigger-unified[data-open] .composer-trigger-chevron {
  transform: rotate(180deg);
}
.composer-model-trigger-unified :is(.composer-model, .composer-effort) {
  translate: 0 -1px;
}
.composer-model-trigger .composer-model {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.composer-model-trigger .composer-effort { flex: none; color: var(--au-text-secondary); }
.composer-provider-tag { flex: none; color: var(--au-text-secondary); }

.composer-model-shell {
  margin: -6px;
}
.composer-model-shell.model-only .composer-model-pane {
  max-height: calc(var(--reka-popper-available-height, 100dvh) - 24px);
}
.composer-model-shell.has-rail {
  margin: -16px;
  display: flex;
  min-height: 240px;
  max-height: min(440px, 66dvh);
}

.composer-agent-rail {
  width: 52px;
  flex: none;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--au-line);
  background: color-mix(in srgb, var(--au-surface-muted) 45%, transparent);
}
.composer-agent-rail-scroll {
  flex: 1;
  min-height: 0;
}
.composer-agent-rail-scroll :deep(.au-scroll-area-viewport) {
  padding: 10px 0;
}
.composer-rail-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.composer-rail-item {
  position: relative;
  display: flex;
  justify-content: center;
}
.composer-rail-indicator {
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 18px;
  border-radius: 0 3px 3px 0;
  background: var(--au-accent);
  opacity: 0;
  transition: opacity 120ms ease;
}
.composer-rail-item[data-selected] .composer-rail-indicator {
  opacity: 1;
}
.composer-rail-btn {
  position: relative;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--au-text);
  cursor: pointer;
  transition: background-color 120ms ease;
}
.composer-rail-btn:hover {
  background: var(--au-item-hover);
}
.composer-rail-btn[data-browsing] {
  background: var(--au-selection-surface);
}
.composer-rail-btn:focus-visible {
  outline: 2px solid var(--au-focus);
  outline-offset: -2px;
}
.composer-rail-icon {
  --au-icon-size: 20px;
}
.composer-rail-dot {
  position: absolute;
  right: 5px;
  bottom: 5px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--au-warning, #d97706);
  box-shadow: 0 0 0 1.5px var(--au-surface);
}
:global(.composer-rail-tooltip[data-side='left']) {
  margin-right: 8px;
}
:global(.composer-rail-tooltip[data-side='right']) {
  margin-left: 8px;
}

.composer-model-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.composer-model-shell.has-rail .composer-model-pane {
  padding: 10px 12px;
  min-height: 0;
}
.composer-pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 32px;
  padding: 0 0 4px 4px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--au-line);
  flex: none;
}
.composer-pane-agent-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--au-text);
}
.composer-pane-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.composer-pane-setup-badge {
  border: 0;
  border-radius: 999px;
  padding: 2px 7px;
  background: color-mix(in srgb, var(--au-warning, #d97706) 14%, transparent);
  color: var(--au-warning, #b45309);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}
.composer-pane-setup-badge:hover {
  background: color-mix(in srgb, var(--au-warning, #d97706) 22%, transparent);
}
.composer-pane-head-actions :deep(.composer-pane-refresh.au-button) {
  width: 28px;
  min-width: 28px;
  height: 28px;
  min-height: 28px;
  padding: 0;
  --au-icon-size: 16px;
  color: var(--au-text-secondary);
}
.composer-pane-empty-agent-icon {
  --au-icon-size: 28px;
}

.composer-provider-manage {
  border: 0; background: transparent; padding: 0; color: var(--au-accent); font-size: 11.5px; cursor: pointer;
}
.composer-provider-manage:hover { text-decoration: underline; }
.composer-model-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: flex-end;
  padding-top: 8px;
  border-top: 1px solid var(--au-line);
  flex: none;
}
.composer-model-inline-error {
  margin: 0;
  padding: 0 2px;
  color: var(--au-danger, #e5484d);
  font-size: 12px;
  line-height: 1.4;
}
.composer-model-loading-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  color: var(--au-text-secondary);
  font-size: 12px;
}

.composer-model-popover {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  flex: 1;
}
.composer-model-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  min-height: 0;
}
.composer-model-section:first-child {
  flex: 1;
}
.composer-model-section + .composer-model-section {
  flex: none;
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
.composer-model-choices {
  max-height: min(300px, 46dvh);
  min-height: 0;
  flex: 1;
}
.composer-model-rows { display: grid; gap: 2px; }
.composer-model-group { display: grid; gap: 2px; min-width: 0; }
.composer-model-group + .composer-model-group {
  margin-top: 8px;
}
.composer-model-group-label {
  padding: 4px 8px 3px;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.composer-model-option {
  display: flex;
  align-items: center;
  gap: 8px;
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
}
.composer-model-icon {
  --au-icon-size: 16px;
  flex: none;
}
.composer-model-icon.agent-icon-fallback {
  color: var(--au-text-secondary);
}
.composer-model-option:hover:not(:disabled) {
  background: var(--au-item-hover);
}
.composer-model-option:disabled { cursor: default; opacity: 0.48; }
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
.composer-model-check-slot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  flex: none;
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
  flex: 1;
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
  max-height: 140px;
  overflow-y: auto;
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
