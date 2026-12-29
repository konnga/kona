<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  BAlertDialog,
  BButton,
  BCheckbox,
  BDisclosureGroup,
  BScrollArea,
  BSegmentedControl,
  BSelectButton,
  BSheet,
  BSpinner,
  BSwitch,
  BTextField,
} from '@buddy-ui/vue'
import { Check, ExternalLink, FolderOpen, Plus, RefreshCw, Server, SlidersHorizontal, Sparkles, Star, Trash2, Wifi, X } from '@lucide/vue'
import {
  MODEL_PROVIDER_PRESETS,
  MODEL_PROVIDER_PROTOCOLS,
  MODEL_PROVIDER_PROTOCOL_META,
  compatibleAgentsForProtocol,
  isLocalProviderEndpoint,
  parseProviderProfileId,
  providerAppliesToAgent,
  providerProfileId,
  validateCustomEnvRows,
  validateProviderBaseUrl,
  validateProviderWebsiteUrl,
  type CcSwitchConflictStrategy,
  type CcSwitchImportCandidate,
  type CcSwitchImportPreview,
  type ClaudeModelMapping,
  type ModelProvider,
  type ModelProviderPreset,
  type ModelProviderProbeInput,
  type ModelProviderProtocol,
} from '@kona/shared/model-providers'
import type { AgentId, AgentInfo } from '@kona/shared/protocol'
import { modelBrand, modelVendor, providerBrand, type ModelVendorInfo } from '../brand-identity'
import AgentIcon from './AgentIcon.vue'
import BrandIcon from './BrandIcon.vue'
import { useAppMessage } from '../message'

const AGENT_NAMES: Readonly<Partial<Record<AgentId, string>>> = {
  codex: 'Codex',
  claude: 'Claude',
  pi: 'Pi',
  dsh: 'DSH',
  zcode: 'ZCode',
  workbuddy: 'WorkBuddy',
  'workbuddy-ai': 'WorkBuddy AI',
}

let nextDraftId = 0

function providerForm(provider?: ModelProvider, draftId = provider ? 0 : ++nextDraftId) {
  return {
    id: provider?.id ?? null,
    draftId,
    name: provider?.name ?? '',
    presetId: provider?.presetId,
    protocol: provider?.protocol ?? 'anthropic-messages',
    baseUrl: provider?.baseUrl ?? '',
    apiKey: '',
    savedApiKey: '',
    hasKey: provider?.hasApiKey ?? false,
    keyLoaded: !(provider?.hasApiKey ?? false),
    enabled: provider?.enabled ?? true,
    targetAgents: provider ? [...provider.targetAgents] : defaultTargetsForProtocol('anthropic-messages'),
    defaultModel: provider?.defaultModel ?? '',
    models: provider?.models.map(m => ({ ...m })) ?? [],
    mappingHaiku: provider?.modelMapping?.haiku ?? '',
    mappingSonnet: provider?.modelMapping?.sonnet ?? '',
    mappingOpus: provider?.modelMapping?.opus ?? '',
    mappingSmallFast: provider?.modelMapping?.smallFast ?? '',
    envRows: Object.entries(provider?.customEnv ?? {}).map(([key, value]) => ({ key, value })),
    websiteUrl: provider?.websiteUrl ?? '',
    notes: provider?.notes ?? '',
    newModelId: '',
    newModelName: '',
    advancedOpen: Boolean(provider?.customEnv),
  }
}

type ProviderForm = ReturnType<typeof providerForm>
type PendingSwitch = { kind: 'edit'; provider: ModelProvider } | { kind: 'draft'; draft: ProviderForm } | { kind: 'create' }

const props = defineProps<{
  agents: AgentInfo[]
  available: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const message = useAppMessage()
const providers = ref<ModelProvider[]>([])
const loading = ref(false)
const listError = ref('')
const testing = ref(false)
const togglingEnabled = ref(false)
const switchingAgent = ref('')
const pendingSwitch = ref<PendingSwitch | null>(null)

// Drafts may contain plaintext keys. Keep them local to this settings view.
const form = ref(providerForm())
const drafts = ref<ProviderForm[]>([])
const editingId = computed(() => form.value.id)
const mode = computed(() => editingId.value ? 'edit' : 'create')
const saving = ref(false)
const removing = ref(false)
const confirmRemoveOpen = ref(false)
const fetchingModels = ref(false)
const formError = ref('')
const formNotice = ref('')
const baselineSnapshot = ref(draftSignature())
const switchingLocked = computed(() => saving.value || removing.value || togglingEnabled.value || Boolean(switchingAgent.value))
const hasProviderList = computed(() => providers.value.length > 0 || drafts.value.length > 0)

const protocolOptions = MODEL_PROVIDER_PROTOCOLS.map(id => {
  const meta = MODEL_PROVIDER_PROTOCOL_META[id]
  const agents = meta.agents.map(agent => AGENT_NAMES[agent] ?? agent).join(' / ')
  return { value: id, label: `${meta.label}（${agents}）` }
})

const compatibleAgents = computed(() => compatibleAgentsForProtocol(form.value.protocol))
const isLocalForm = computed(() => isLocalProviderEndpoint(form.value.baseUrl))
const selectedProvider = computed(() =>
  editingId.value ? providers.value.find(item => item.id === editingId.value) ?? null : null,
)
const protocolLocked = computed(() => mode.value === 'edit' && (selectedProvider.value?.boundSessionCount ?? 0) > 0)
const showClaudeMapping = computed(() =>
  form.value.protocol === 'anthropic-messages' && form.value.targetAgents.includes('claude'),
)

const hasEffectiveKey = computed(() =>
  form.value.keyLoaded
    ? Boolean(form.value.apiKey.trim())
    : Boolean(form.value.apiKey.trim()) || form.value.hasKey,
)

const baseUrlError = computed(() =>
  form.value.baseUrl.trim() ? (validateProviderBaseUrl(form.value.baseUrl) ?? '') : '',
)
const websiteUrlError = computed(() => validateProviderWebsiteUrl(form.value.websiteUrl) ?? '')
const envRowsError = computed(() => validateCustomEnvRows(form.value.envRows) ?? '')
const selectedTargetAgents = computed(() =>
  form.value.targetAgents.filter(agentId => compatibleAgents.value.includes(agentId)),
)
const enabledModels = computed(() => form.value.models.filter(m => m.enabled))

const missingRequiredFields = computed(() => {
  const missing: string[] = []
  if (!form.value.name.trim()) missing.push(t('供应商名称'))
  if (!form.value.baseUrl.trim()) missing.push(t('服务地址'))
  else if (baseUrlError.value) missing.push(t('有效的服务地址'))
  if (!isLocalForm.value && !hasEffectiveKey.value) missing.push('API Key')
  if (!selectedTargetAgents.value.length) missing.push(t('至少一个适用 Agent'))
  if (!enabledModels.value.length) missing.push(t('至少一个启用模型'))
  if (websiteUrlError.value) missing.push(t('有效的官网链接'))
  if (envRowsError.value) missing.push(t('合法的环境变量'))
  return missing
})

const saveDisabledReason = computed(() =>
  missingRequiredFields.value.length ? t('请先完善：{0}', { 0: missingRequiredFields.value.join('、') }) : '',
)

const canProbe = computed(() => {
  if (!props.available || saving.value || !form.value.baseUrl.trim() || Boolean(baseUrlError.value)) return false
  return isLocalForm.value || hasEffectiveKey.value
})

const canSave = computed(() => {
  if (switchingLocked.value || loading.value || !props.available) return false
  return missingRequiredFields.value.length === 0
})

const canCreate = computed(() =>
  props.available && !loading.value && !switchingLocked.value && mode.value === 'edit' && drafts.value.length === 0,
)

const createDisabledReason = computed(() => {
  if (!props.available || loading.value || switchingLocked.value) return ''
  if (mode.value === 'create') return t('当前正在新建供应商，请先填写并保存或放弃草稿')
  if (drafts.value.length > 0) return t('已有未保存的新建供应商草稿，请先保存或放弃')
  return ''
})

function draftSignature(): string {
  const { advancedOpen, enabled, apiKey, savedApiKey, keyLoaded, ...fields } = form.value
  return JSON.stringify({ ...fields, targetAgents: [...fields.targetAgents].sort() })
}

const isKeyDirty = computed(() =>
  form.value.keyLoaded
    ? form.value.apiKey.trim() !== form.value.savedApiKey.trim()
    : Boolean(form.value.apiKey),
)

const isDirty = computed(() => isKeyDirty.value || draftSignature() !== baselineSnapshot.value)

function defaultTargetsForProtocol(protocol: ModelProviderProtocol): AgentId[] {
  if (protocol === 'anthropic-messages') return ['claude']
  return [...compatibleAgentsForProtocol(protocol)]
}

const configPreview = computed(() => {
  const baseUrl = form.value.baseUrl.trim().replace(/\/+$/, '') || protocolMeta(form.value.protocol).endpointPlaceholder
  const defaultModel = form.value.defaultModel.trim() || form.value.models.find(m => m.enabled)?.id || form.value.models[0]?.id || '<model>'
  const maskedKey = hasEffectiveKey.value ? '••••••••' : (isLocalForm.value ? 'local' : '<API_KEY>')
  const extraEnv = Object.fromEntries(
    form.value.envRows.filter(row => row.key.trim()).map(row => [row.key.trim(), row.value]),
  )

  if (form.value.protocol === 'openai-responses') {
    const lines = [
      t('# Codex config.toml（独立隔离目录）'),
      `model = ${JSON.stringify(defaultModel)}`,
      'model_provider = "kona"',
      '[model_providers.kona]',
      `name = ${JSON.stringify(form.value.name.trim() || 'Kona configured provider')}`,
      `base_url = ${JSON.stringify(baseUrl)}`,
      'env_key = "KONA_MODEL_KEY"',
      'wire_api = "responses"',
    ]
    if (Object.keys(extraEnv).length) {
      lines.push('', t('# 自定义环境变量'), ...Object.entries(extraEnv).map(([k, v]) => `${k}=${v}`))
    }
    return lines.join('\n')
  }

  if (form.value.protocol === 'openai-completions') {
    const enabledModels = form.value.models.filter(m => m.enabled)
    const list = (enabledModels.length ? enabledModels : [{ id: defaultModel, name: defaultModel, enabled: true }]).map(m => ({
      id: m.id,
      name: m.name || m.id,
      reasoning: Boolean(m.reasoning),
      contextWindow: m.contextWindow ?? 128000,
      maxTokens: m.maxTokens ?? 16384,
    }))
    const payload = {
      providers: {
        kona: {
          baseUrl,
          api: 'openai-completions',
          apiKey: '$KONA_MODEL_KEY',
          models: list,
        },
      },
      ...(Object.keys(extraEnv).length ? { env: extraEnv } : {}),
    }
    return JSON.stringify(payload, null, 2)
  }

  const env: Record<string, string> = {
    ...extraEnv,
    ANTHROPIC_BASE_URL: baseUrl,
    ANTHROPIC_API_KEY: maskedKey,
    ...(form.value.mappingHaiku.trim() ? { ANTHROPIC_DEFAULT_HAIKU_MODEL: form.value.mappingHaiku.trim() } : {}),
    ...(form.value.mappingSonnet.trim() ? { ANTHROPIC_DEFAULT_SONNET_MODEL: form.value.mappingSonnet.trim() } : {}),
    ...(form.value.mappingOpus.trim() ? { ANTHROPIC_DEFAULT_OPUS_MODEL: form.value.mappingOpus.trim() } : {}),
    ...(form.value.mappingSmallFast.trim() ? { ANTHROPIC_SMALL_FAST_MODEL: form.value.mappingSmallFast.trim() } : {}),
  }
  return JSON.stringify(env, null, 2)
})

function cleanError(cause: unknown): string {
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : t('操作失败，请重试。')
}

function protocolMeta(protocol: ModelProviderProtocol) {
  return MODEL_PROVIDER_PROTOCOL_META[protocol]
}

function agentInfo(id: AgentId): AgentInfo | undefined {
  return props.agents.find(agent => agent.id === id)
}

function agentName(id: AgentId): string {
  return agentInfo(id)?.name ?? AGENT_NAMES[id] ?? id
}

function isAgentUsingProvider(agentId: AgentId, providerId: string): boolean {
  const selected = agentInfo(agentId)?.selectedProfile?.id ?? ''
  return selected === providerProfileId(providerId, agentId)
}

function activeAgentsForProvider(provider: ModelProvider): AgentId[] {
  return provider.targetAgents.filter(agentId => isAgentUsingProvider(agentId, provider.id))
}

const removeConfirmDescription = computed(() => {
  const target = selectedProvider.value
  if (!target) return ''
  const active = activeAgentsForProvider(target)
  if (active.length) {
    return t('当前正被 {0} 使用。删除后将同时清除已加密保存的 API Key，并恢复对应 Agent 的默认配置。', { 0: active.map(agentName).join('、') })
  }
  return t('删除后将同时清除已加密保存的 API Key，此操作无法撤销。')
})

const apiKeyRevealed = ref(false)
let keyLoadRevision = 0
let hydratingKey = false

async function hydrateProviderKey(target: ProviderForm) {
  const revision = ++keyLoadRevision
  if (!target.id || !target.hasKey || target.keyLoaded || !window.desktop?.modelProviderApiKey) {
    if (!target.hasKey && form.value.id === target.id && form.value.draftId === target.draftId) {
      form.value.keyLoaded = true
    }
    return
  }
  const targetId = target.id
  try {
    const { apiKey } = await window.desktop.modelProviderApiKey(targetId)
    if (revision !== keyLoadRevision || form.value.id !== targetId) return
    const userAlreadyTyped = form.value.apiKey.length > 0
    hydratingKey = true
    try {
      form.value.savedApiKey = apiKey
      if (!userAlreadyTyped) form.value.apiKey = apiKey
      form.value.keyLoaded = true
    } finally {
      hydratingKey = false
    }
  } catch {
    // Keep hasKey fallback if reading the stored credential fails.
  }
}

function showForm(next: ProviderForm) {
  pendingSwitch.value = null
  confirmRemoveOpen.value = false
  apiKeyRevealed.value = false
  form.value = next
  formError.value = ''
  formNotice.value = ''
  baselineSnapshot.value = draftSignature()
  void hydrateProviderKey(next)
}

function isBlankDraft(draft: ProviderForm): boolean {
  return !draft.id
    && !draft.presetId
    && !draft.name.trim()
    && !draft.baseUrl.trim()
    && !draft.apiKey.trim()
    && !draft.models.length
    && !draft.defaultModel.trim()
    && !draft.websiteUrl.trim()
    && !draft.notes.trim()
    && !draft.envRows.length
}

function switchProvider(next: PendingSwitch) {
  if (next.kind === 'edit') {
    if (!form.value.id && isBlankDraft(form.value)) {
      drafts.value = drafts.value.filter(item => item !== form.value)
    }
    return showForm(providerForm(next.provider))
  }
  if (next.kind === 'draft') return showForm(next.draft)
  if (mode.value === 'create' || drafts.value.length > 0) return
  const draft = providerForm()
  drafts.value.push(draft)
  showForm(draft)
}

function requestSwitch(next: PendingSwitch) {
  if (switchingLocked.value) return
  if (next.kind === 'create' && !canCreate.value) return
  if (next.kind === 'edit' && next.provider.id === editingId.value) return
  if (next.kind === 'draft' && next.draft === form.value) return
  if (editingId.value && isDirty.value) {
    pendingSwitch.value = next
    return
  }
  switchProvider(next)
}

function openCreate() {
  if (!canCreate.value) return
  requestSwitch({ kind: 'create' })
}

function discardDraft() {
  const index = drafts.value.indexOf(form.value)
  if (index < 0) return
  drafts.value.splice(index, 1)
  showForm(drafts.value[index] ?? drafts.value.at(-1) ?? providerForm(providers.value[0]))
}

function revertDraft() {
  if (!selectedProvider.value) return
  const next = providerForm(selectedProvider.value)
  if (form.value.id === selectedProvider.value.id && form.value.keyLoaded) {
    next.apiKey = form.value.savedApiKey
    next.savedApiKey = form.value.savedApiKey
    next.keyLoaded = true
  }
  showForm(next)
}

function applyPreset(preset?: ModelProviderPreset) {
  if (form.value.presetId === preset?.id) return
  if (!preset) {
    Object.assign(form.value, providerForm(undefined, form.value.draftId))
    showForm(form.value)
    return
  }
  const names = new Set([...providers.value, ...drafts.value].filter(item => item !== form.value).map(item => item.name.trim()))
  let name = preset.name
  for (let suffix = 2; names.has(name); suffix++) name = `${preset.name} ${suffix}`
  form.value.name = name
  form.value.apiKey = ''
  form.value.presetId = preset.id
  form.value.protocol = preset.protocol
  form.value.baseUrl = preset.baseUrl
  form.value.targetAgents = preset.defaultTargetAgents
    ? [...preset.defaultTargetAgents]
    : defaultTargetsForProtocol(preset.protocol)
  form.value.defaultModel = preset.defaultModel
  form.value.models = preset.models.map(m => ({ ...m, enabled: true }))
  form.value.mappingHaiku = preset.modelMapping?.haiku ?? ''
  form.value.mappingSonnet = preset.modelMapping?.sonnet ?? ''
  form.value.mappingOpus = preset.modelMapping?.opus ?? ''
  form.value.mappingSmallFast = preset.modelMapping?.smallFast ?? ''
  form.value.envRows = Object.entries(preset.customEnv ?? {}).map(([key, value]) => ({ key, value }))
  form.value.websiteUrl = preset.websiteUrl ?? ''
  formError.value = ''
  formNotice.value = ''
}

watch([form, () => form.value.protocol], ([current, next], [previous, prev]) => {
  if (current !== previous || next === prev) return
  const allowed = compatibleAgentsForProtocol(next)
  const kept = form.value.targetAgents.filter(agent => allowed.includes(agent))
  form.value.targetAgents = kept.length ? kept : defaultTargetsForProtocol(next)
})

const PROVIDER_TEST_MESSAGE_ID = 'model-provider-test'
let probeRevision = 0
let testMessageOpen = false
function clearActiveTestMessage() {
  if (!testMessageOpen) return
  message.dismiss(PROVIDER_TEST_MESSAGE_ID)
  testMessageOpen = false
}
watch([form, () => form.value.protocol, () => form.value.baseUrl, () => form.value.apiKey], () => {
  if (hydratingKey) return
  probeRevision++
  testing.value = false
  fetchingModels.value = false
  clearActiveTestMessage()
})
onBeforeUnmount(() => {
  clearActiveTestMessage()
})

function toggleTargetAgent(agentId: AgentId, checked: boolean) {
  if (saving.value) return
  if (checked) {
    if (!form.value.targetAgents.includes(agentId)) form.value.targetAgents = [...form.value.targetAgents, agentId]
  } else {
    form.value.targetAgents = form.value.targetAgents.filter(id => id !== agentId)
  }
}

const currentBrand = computed(() => providerBrand(form.value.presetId))

interface ModelVendorGroup extends ModelVendorInfo {
  models: ProviderForm['models']
  enabledCount: number
}

const groupedModels = computed<ModelVendorGroup[]>(() => {
  const map = new Map<string, ModelVendorGroup>()
  for (const item of form.value.models) {
    const vendor = modelVendor(item.id)
    let group = map.get(vendor.key)
    if (!group) {
      group = { ...vendor, models: [], enabledCount: 0 }
      map.set(vendor.key, group)
    }
    group.models.push(item)
    if (item.enabled) group.enabledCount++
  }
  const list = [...map.values()]
  const otherIndex = list.findIndex(g => g.key === 'other')
  if (otherIndex !== -1 && otherIndex !== list.length - 1) {
    const [other] = list.splice(otherIndex, 1)
    if (other) list.push(other)
  }
  return list
})

function toggleVendorGroup(group: ModelVendorGroup) {
  if (saving.value) return
  const enableAll = group.enabledCount < group.models.length
  for (const item of group.models) {
    item.enabled = enableAll
  }
  if (!enableAll && !form.value.models.some(m => m.id === form.value.defaultModel && m.enabled)) {
    form.value.defaultModel = form.value.models.find(m => m.enabled)?.id ?? form.value.defaultModel
  } else if (enableAll && !form.value.defaultModel && group.models[0]) {
    form.value.defaultModel = group.models[0].id
  }
}

const sourceHostLabel = computed(() => {
  const raw = form.value.baseUrl.trim()
  if (raw) {
    try {
      return new URL(raw).host
    } catch {
      return raw.replace(/^https?:\/\//, '').split('/')[0] || protocolMeta(form.value.protocol).shortLabel
    }
  }
  return protocolMeta(form.value.protocol).shortLabel
})

interface RouteLine {
  agentId: AgentId
  d: string
  lit: boolean
  active: boolean
}

const routeCanvasRef = ref<HTMLElement | null>(null)
const sourcePortRef = ref<HTMLElement | null>(null)
const targetPortEls = new Map<AgentId, HTMLElement>()
const routeLines = ref<RouteLine[]>([])
let routeResizeObserver: ResizeObserver | null = null

function setTargetPortRef(agentId: AgentId, el: unknown) {
  if (el instanceof HTMLElement) targetPortEls.set(agentId, el)
  else targetPortEls.delete(agentId)
}

function updateRouteLines() {
  const canvas = routeCanvasRef.value
  const sourcePort = sourcePortRef.value
  if (!canvas || !sourcePort) {
    routeLines.value = []
    return
  }
  const cRect = canvas.getBoundingClientRect()
  if (cRect.width <= 0 || cRect.height <= 0) return
  const sRect = sourcePort.getBoundingClientRect()
  const x1 = sRect.left + sRect.width / 2 - cRect.left
  const y1 = sRect.top + sRect.height / 2 - cRect.top

  const next: RouteLine[] = []
  for (const agentId of compatibleAgents.value) {
    const port = targetPortEls.get(agentId)
    if (!port) continue
    const tRect = port.getBoundingClientRect()
    const x2 = tRect.left + tRect.width / 2 - cRect.left
    const y2 = tRect.top + tRect.height / 2 - cRect.top
    if (x2 <= x1 + 8) continue
    const dx = x2 - x1
    const cx1 = x1 + dx * 0.52
    const cx2 = x2 - dx * 0.48
    const lit = form.value.targetAgents.includes(agentId)
    const active = Boolean(lit && editingId.value && isAgentUsingProvider(agentId, editingId.value))
    next.push({
      agentId,
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${y1.toFixed(1)}, ${cx2.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      lit,
      active,
    })
  }
  routeLines.value = next
}

function scheduleRouteLines() {
  void nextTick(updateRouteLines)
}

watch(
  [
    compatibleAgents,
    () => form.value.targetAgents,
    () => form.value.name,
    () => form.value.baseUrl,
    () => form.value.enabled,
    editingId,
    () => props.agents,
  ],
  scheduleRouteLines,
  { deep: true },
)

watch(routeCanvasRef, (canvas) => {
  routeResizeObserver?.disconnect()
  routeResizeObserver = null
  if (!canvas || typeof ResizeObserver === 'undefined') return
  routeResizeObserver = new ResizeObserver(() => updateRouteLines())
  routeResizeObserver.observe(canvas)
  scheduleRouteLines()
})

onBeforeUnmount(() => {
  routeResizeObserver?.disconnect()
  routeResizeObserver = null
})

function addManualModel() {
  const id = form.value.newModelId.trim()
  if (!id) return
  if (form.value.models.some(m => m.id === id)) {
    formError.value = t('模型「{0}」已在列表中。', { 0: id })
    return
  }
  formError.value = ''
  form.value.models.push({
    id,
    name: form.value.newModelName.trim() || id,
    enabled: true,
  })
  if (!form.value.defaultModel) form.value.defaultModel = id
  form.value.newModelId = ''
  form.value.newModelName = ''
}

function removeFormModel(id: string) {
  form.value.models = form.value.models.filter(m => m.id !== id)
  if (form.value.defaultModel === id) {
    form.value.defaultModel = form.value.models.find(m => m.enabled)?.id ?? ''
  }
}

function toggleFormModel(id: string, enabled: boolean) {
  const item = form.value.models.find(m => m.id === id)
  if (!item) return
  item.enabled = enabled
  if (!enabled && form.value.defaultModel === id) {
    form.value.defaultModel = form.value.models.find(m => m.enabled)?.id ?? ''
  } else if (enabled && !form.value.defaultModel) {
    form.value.defaultModel = id
  }
}

function toggleReasoning(id: string) {
  const item = form.value.models.find(m => m.id === id)
  if (item) item.reasoning = !item.reasoning
}

function setDefaultModel(id: string) {
  form.value.defaultModel = id
  const item = form.value.models.find(m => m.id === id)
  if (item && !item.enabled) item.enabled = true
}

function addEnvRow(key = '', value = '') {
  if (key && form.value.envRows.some(row => row.key === key)) return
  form.value.envRows.push({ key, value })
  form.value.advancedOpen = true
}

function removeEnvRow(index: number) {
  form.value.envRows.splice(index, 1)
}

function openWebsite() {
  if (!form.value.websiteUrl.trim() || !window.desktop?.openExternal) return
  void window.desktop.openExternal(form.value.websiteUrl.trim())
}

function buildProbeInput(): ModelProviderProbeInput {
  const trimmedKey = form.value.apiKey.trim()
  const shouldClearKey = form.value.keyLoaded && !trimmedKey && Boolean(form.value.savedApiKey)
  return {
    ...(editingId.value ? { id: editingId.value } : {}),
    protocol: form.value.protocol,
    baseUrl: form.value.baseUrl.trim(),
    ...(trimmedKey ? { apiKey: trimmedKey } : {}),
    ...(shouldClearKey ? { clearApiKey: true } : {}),
  }
}

async function load() {
  if (!window.desktop?.modelProviders || loading.value) return
  loading.value = true
  listError.value = ''
  try {
    const list = await window.desktop.modelProviders()
    if (!editingId.value && (isDirty.value || drafts.value.length) && !drafts.value.includes(form.value)) {
      drafts.value.push(form.value)
    }
    providers.value = list
    if (drafts.value.includes(form.value) || isDirty.value) return
    if (list.length || editingId.value) showForm(providerForm(selectedProvider.value ?? list[0]))
  } catch (cause) {
    listError.value = cleanError(cause)
  } finally {
    loading.value = false
  }
}

async function handleEnabledToggle(enabled: boolean) {
  form.value.enabled = enabled
  if (mode.value !== 'edit' || !editingId.value || !window.desktop?.toggleModelProvider) return
  togglingEnabled.value = true
  formError.value = ''
  try {
    const updated = await window.desktop.toggleModelProvider(editingId.value, enabled)
    providers.value = providers.value.map(item => item.id === updated.id ? updated : item)
    emit('changed')
  } catch (cause) {
    form.value.enabled = !enabled
    formError.value = cleanError(cause)
  } finally {
    togglingEnabled.value = false
  }
}

async function save() {
  if (!canSave.value || !window.desktop?.saveModelProvider) return
  saving.value = true
  formError.value = ''
  formNotice.value = ''
  try {
    const models = form.value.models.map(m => ({
      id: m.id,
      name: m.name || m.id,
      enabled: m.enabled,
      ...(m.reasoning !== undefined ? { reasoning: m.reasoning } : {}),
      ...(m.contextWindow !== undefined ? { contextWindow: m.contextWindow } : {}),
      ...(m.maxTokens !== undefined ? { maxTokens: m.maxTokens } : {}),
    }))
    const defaultModel = models.find(m => m.id === form.value.defaultModel.trim() && m.enabled)?.id
      || models.find(m => m.enabled)?.id
      || ''
    const mapping: ClaudeModelMapping = {}
    if (form.value.protocol === 'anthropic-messages') {
      if (form.value.mappingHaiku.trim()) mapping.haiku = form.value.mappingHaiku.trim()
      if (form.value.mappingSonnet.trim()) mapping.sonnet = form.value.mappingSonnet.trim()
      if (form.value.mappingOpus.trim()) mapping.opus = form.value.mappingOpus.trim()
      if (form.value.mappingSmallFast.trim()) mapping.smallFast = form.value.mappingSmallFast.trim()
    }
    const customEnv: Record<string, string> = {}
    for (const row of form.value.envRows) {
      const k = row.key.trim()
      if (k) customEnv[k] = row.value
    }

    const wasEdit = Boolean(editingId.value)
    const trimmedKey = form.value.apiKey.trim()
    const shouldClearKey = form.value.keyLoaded && !trimmedKey && Boolean(form.value.savedApiKey)
    const saved = await window.desktop.saveModelProvider({
      ...(editingId.value ? { id: editingId.value } : {}),
      name: form.value.name.trim(),
      ...(form.value.presetId ? { presetId: form.value.presetId } : {}),
      protocol: form.value.protocol,
      baseUrl: form.value.baseUrl.trim(),
      enabled: form.value.enabled,
      targetAgents: [...selectedTargetAgents.value],
      ...(trimmedKey ? { apiKey: trimmedKey } : {}),
      ...(shouldClearKey ? { clearApiKey: true } : {}),
      defaultModel,
      models,
      ...(Object.keys(mapping).length ? { modelMapping: mapping } : {}),
      ...(Object.keys(customEnv).length ? { customEnv } : {}),
      ...(form.value.websiteUrl.trim() ? { websiteUrl: form.value.websiteUrl.trim() } : {}),
      ...(form.value.notes.trim() ? { notes: form.value.notes.trim() } : {}),
    })
    const index = providers.value.findIndex(item => item.id === saved.id)
    if (index === -1) providers.value.push(saved)
    else providers.value[index] = saved
    drafts.value = drafts.value.filter(item => item !== form.value)
    const nextKey = trimmedKey || (shouldClearKey ? '' : form.value.savedApiKey)
    const nextKeyLoaded = Boolean(trimmedKey) || shouldClearKey || form.value.keyLoaded || !saved.hasApiKey
    const synced: ProviderForm = {
      ...providerForm(saved),
      apiKey: nextKey,
      savedApiKey: nextKey,
      keyLoaded: nextKeyLoaded,
    }
    if (wasEdit) {
      pendingSwitch.value = null
      confirmRemoveOpen.value = false
      hydratingKey = true
      try {
        Object.assign(form.value, {
          ...synced,
          advancedOpen: form.value.advancedOpen,
          newModelId: form.value.newModelId,
          newModelName: form.value.newModelName,
        })
      } finally {
        hydratingKey = false
      }
      formError.value = ''
      formNotice.value = ''
      baselineSnapshot.value = draftSignature()
      if (saved.hasApiKey && !form.value.keyLoaded) void hydrateProviderKey(form.value)
    } else {
      showForm(synced)
    }
    emit('changed')
    message.success(wasEdit ? t('已保存供应商配置') : t('已添加模型供应商'), { id: 'provider:save', duration: 2400 })
  } catch (cause) {
    const detail = cleanError(cause)
    formError.value = detail
    message.error(detail, { id: 'provider:save', duration: 4500, closable: true })
  } finally {
    saving.value = false
  }
}

async function removeCurrent() {
  const target = selectedProvider.value
  if (!target || removing.value || !window.desktop?.removeModelProvider) return
  confirmRemoveOpen.value = false
  removing.value = true
  formError.value = ''
  try {
    await window.desktop.removeModelProvider(target.id)
    providers.value = providers.value.filter(item => item.id !== target.id)
    showForm(drafts.value[0] ?? providerForm(providers.value[0]))
    emit('changed')
    message.success(t('已移除「{0}」', { 0: target.name }), { duration: 2400 })
  } catch (cause) {
    const detail = cleanError(cause)
    formError.value = detail
    message.error(detail, { duration: 4500, closable: true })
  } finally {
    removing.value = false
  }
}

async function testCurrent() {
  if (!canProbe.value || testing.value || !window.desktop?.testModelProvider) return
  const revision = probeRevision
  testing.value = true
  formError.value = ''
  message.loading(t('正在测试连接…'), { id: PROVIDER_TEST_MESSAGE_ID })
  testMessageOpen = true
  try {
    const result = await window.desktop.testModelProvider(buildProbeInput())
    if (revision !== probeRevision) {
      clearActiveTestMessage()
      return
    }
    if (result.ok) {
      message.success(result.detail, { id: PROVIDER_TEST_MESSAGE_ID, duration: 3500 })
    } else {
      message.error(result.detail, { id: PROVIDER_TEST_MESSAGE_ID, duration: 5000, closable: true })
    }
  } catch (cause) {
    if (revision !== probeRevision) {
      clearActiveTestMessage()
      return
    }
    message.error(cleanError(cause), { id: PROVIDER_TEST_MESSAGE_ID, duration: 5000, closable: true })
  } finally {
    if (revision === probeRevision) testing.value = false
  }
}

async function fetchModelsForCurrent() {
  if (!canProbe.value || fetchingModels.value || !window.desktop?.fetchModelProviderModels) return
  const revision = probeRevision
  fetchingModels.value = true
  formError.value = ''
  formNotice.value = ''
  const msgId = 'provider:fetch-models'
  message.loading(t('正在从接口拉取模型列表…'), { id: msgId })
  try {
    const { models } = await window.desktop.fetchModelProviderModels(buildProbeInput())
    if (revision !== probeRevision) { message.dismiss(msgId); return }
    const existing = new Set(form.value.models.map(m => m.id))
    let added = 0
    for (const item of models) {
      if (existing.has(item.id)) continue
      form.value.models.push({ id: item.id, name: item.name || item.id, enabled: form.value.models.length < 12 })
      existing.add(item.id)
      added++
    }
    if (!form.value.defaultModel && form.value.models.length) {
      form.value.defaultModel = form.value.models[0]!.id
    }
    const summary = added > 0
      ? t('已拉取 {0} 个模型，新增 {1} 个（保存后生效）。', { 0: models.length, 1: added })
      : t('共返回 {0} 个模型，均已在列表中。', { 0: models.length })
    formNotice.value = summary
    message.success(summary, { id: msgId, duration: 3500 })
  } catch (cause) {
    if (revision === probeRevision) {
      const detail = cleanError(cause)
      formError.value = detail
      message.error(t('拉取模型失败：{0}', { 0: detail }), { id: msgId, duration: 5000, closable: true })
    } else {
      message.dismiss(msgId)
    }
  } finally {
    if (revision === probeRevision) fetchingModels.value = false
  }
}

async function applyToAgent(agentId: AgentId, useThisProvider: boolean) {
  const provider = selectedProvider.value
  if (!provider || switchingAgent.value || !window.desktop?.selectAgentProfile) return
  switchingAgent.value = agentId
  formError.value = ''
  try {
    const nextProfileId = useThisProvider ? providerProfileId(provider.id, agentId) : ''
    await window.desktop.selectAgentProfile(agentId, nextProfileId)
    emit('changed')
    message.success(
      useThisProvider
        ? t('{0} 已切换为「{1}」', { 0: agentName(agentId), 1: provider.name })
        : t('{0} 已恢复本机配置', { 0: agentName(agentId) }),
      { duration: 2400 },
    )
  } catch (cause) {
    const detail = cleanError(cause)
    formError.value = detail
    message.error(detail, { duration: 4500, closable: true })
  } finally {
    switchingAgent.value = ''
  }
}

function canApplyDirectly(agentId: AgentId): boolean {
  const provider = selectedProvider.value
  if (!provider || !props.available || !form.value.targetAgents.includes(agentId)) return false
  return providerAppliesToAgent(provider, agentId)
}

function needsSaveToApply(agentId: AgentId): boolean {
  if (mode.value !== 'edit' || !selectedProvider.value) return false
  if (!form.value.enabled || !form.value.targetAgents.includes(agentId)) return false
  return !providerAppliesToAgent(selectedProvider.value, agentId)
}

function otherSelectedProviderName(agentId: AgentId): string {
  const selected = agentInfo(agentId)?.selectedProfile
  if (!selected) return ''
  if (editingId.value && isAgentUsingProvider(agentId, editingId.value)) return ''
  const parsed = parseProviderProfileId(selected.id)
  if (parsed && parsed.providerId === editingId.value) return ''
  return selected.name
}

const importOpen = ref(false)
const importLoading = ref(false)
const importing = ref(false)
const importError = ref('')
const importPreview = ref<CcSwitchImportPreview | null>(null)
const importSelectedKeys = ref<string[]>([])
const importAppFilter = ref('all')
const importConflictStrategy = ref<CcSwitchConflictStrategy>('skip')

const conflictStrategyOptions: Array<{ value: CcSwitchConflictStrategy; label: string }> = liveI18n(() => ([
  { value: 'skip', label: t('跳过已有') },
  { value: 'overwrite', label: t('覆盖已有') },
  { value: 'copy', label: t('保留副本') },
]))

const importAppTypes = computed(() => {
  const seen = new Set<string>()
  const list: string[] = []
  for (const item of importPreview.value?.candidates ?? []) {
    if (!seen.has(item.appType)) {
      seen.add(item.appType)
      list.push(item.appType)
    }
  }
  return list
})

const filteredImportCandidates = computed(() => {
  const list = importPreview.value?.candidates ?? []
  if (importAppFilter.value === 'all') return list
  return list.filter(item => item.appType === importAppFilter.value)
})

const importableCandidates = computed(() =>
  (importPreview.value?.candidates ?? []).filter(item => item.importable),
)

const importSelectedSet = computed(() => new Set(importSelectedKeys.value))

const visibleImportableCandidates = computed(() =>
  filteredImportCandidates.value.filter(item => item.importable),
)

const visibleSelectedCount = computed(() =>
  visibleImportableCandidates.value.filter(item => importSelectedSet.value.has(item.sourceKey)).length,
)

function appTypeCount(appType: string): number {
  return (importPreview.value?.candidates ?? []).filter(item => item.appType === appType).length
}

function appTypeSelectedCount(appType: string): number {
  return (importPreview.value?.candidates ?? []).filter(
    item => item.appType === appType && importSelectedSet.value.has(item.sourceKey),
  ).length
}

const hasSelectedConflict = computed(() => {
  const selected = importSelectedSet.value
  return (importPreview.value?.candidates ?? []).some(item => selected.has(item.sourceKey) && item.alreadyExists)
})

function appTypeLabel(appType: string): string {
  const map: Record<string, string> = {
    claude: 'Claude',
    codex: 'Codex',
    dsh: 'DSH',
    pi: 'Pi',
    opencode: 'OpenCode',
    gemini: 'Gemini',
    agy: 'Antigravity',
  }
  return map[appType] ?? appType
}

function appTypeAgentId(appType: string): AgentId | null {
  const map: Record<string, AgentId> = {
    claude: 'claude',
    codex: 'codex',
    dsh: 'dsh',
    pi: 'pi',
    opencode: 'opencode',
    gemini: 'gemini',
    agy: 'antigravity',
  }
  return map[appType] ?? null
}

function onImportRowClick(item: CcSwitchImportCandidate) {
  if (!item.importable || importing.value) return
  toggleImportCandidate(item.sourceKey, !importSelectedKeys.value.includes(item.sourceKey))
}

async function loadCcSwitchPreview(pickFile = false) {
  if (!window.desktop?.previewCcSwitchImport || importLoading.value || importing.value) return
  importLoading.value = true
  importError.value = ''
  try {
    const preview = await window.desktop.previewCcSwitchImport(pickFile)
    if (preview.cancelled) return
    importPreview.value = preview
    importAppFilter.value = 'all'
    importSelectedKeys.value = preview.candidates
      .filter(item => item.importable && !item.alreadyExists)
      .map(item => item.sourceKey)
  } catch (cause) {
    importError.value = cleanError(cause)
  } finally {
    importLoading.value = false
  }
}

function openImport() {
  if (!props.available) return
  importOpen.value = true
  void loadCcSwitchPreview(false)
}

function toggleImportCandidate(key: string, checked: boolean) {
  if (checked) {
    if (!importSelectedKeys.value.includes(key)) importSelectedKeys.value = [...importSelectedKeys.value, key]
  } else {
    importSelectedKeys.value = importSelectedKeys.value.filter(item => item !== key)
  }
}

function selectAllImportable() {
  const visible = filteredImportCandidates.value.filter(item => item.importable).map(item => item.sourceKey)
  importSelectedKeys.value = [...new Set([...importSelectedKeys.value, ...visible])]
}

function clearImportSelection() {
  if (importAppFilter.value === 'all') {
    importSelectedKeys.value = []
    return
  }
  const visible = new Set(filteredImportCandidates.value.map(item => item.sourceKey))
  importSelectedKeys.value = importSelectedKeys.value.filter(key => !visible.has(key))
}

async function runCcSwitchImport() {
  const preview = importPreview.value
  if (!preview?.found || !preview.sourceToken || !importSelectedKeys.value.length || importing.value || !window.desktop?.importCcSwitchProviders) return
  importing.value = true
  importError.value = ''
  try {
    const result = await window.desktop.importCcSwitchProviders({
      sourceToken: preview.sourceToken,
      selectedKeys: [...importSelectedKeys.value],
      conflictStrategy: importConflictStrategy.value,
    })
    await load()
    emit('changed')
    const parts: string[] = []
    if (result.imported > 0) parts.push(t('新增 {0} 个', { 0: result.imported }))
    if (result.overwritten > 0) parts.push(t('覆盖 {0} 个', { 0: result.overwritten }))
    if (result.skipped > 0) parts.push(t('跳过 {0} 个', { 0: result.skipped }))
    if (result.failed.length > 0) {
      importError.value = result.failed.map(item => `${item.name}：${item.reason}`).join('；')
      if (parts.length) message.info(t('已导入（{0}）', { 0: parts.join('，') }), { duration: 3000 })
      await loadCcSwitchPreview(false)
    } else {
      importOpen.value = false
      const summary = parts.length ? t('已从 cc-switch 导入：{0}', { 0: parts.join('，') }) : t('没有需要导入的供应商')
      if (result.imported + result.overwritten > 0) message.success(summary, { duration: 2800 })
      else message.info(summary, { duration: 2800 })
    }
  } catch (cause) {
    importError.value = cleanError(cause)
  } finally {
    importing.value = false
  }
}

defineExpose({ openCreate, openImport, load, canCreate, createDisabledReason })

watch(() => props.available, ok => { if (ok) void load() })
onMounted(() => { if (props.available) void load() })
</script>

<template>
  <div class="provider-workspace">
    <p v-if="listError" role="alert" class="inspection-error">{{ listError }}</p>

    <div v-if="loading && !providers.length" class="provider-loading">
      <BSpinner size="sm" :label="t('正在加载模型供应商')" />
      <span>{{ t('正在加载…') }}</span>
    </div>

    <!-- Top selector grid: pick any configured provider to edit inline below -->
    <section v-if="hasProviderList" class="provider-selector-grid" :aria-label="t('模型供应商列表')">
      <button
        v-for="provider in providers"
        :key="provider.id"
        type="button"
        class="provider-tile"
        :data-selected="mode === 'edit' && editingId === provider.id || undefined"
        :aria-pressed="editingId === provider.id"
        :data-disabled="!provider.enabled || undefined"
        @click="requestSwitch({ kind: 'edit', provider })"
      >
        <div class="provider-tile-head">
          <BrandIcon v-if="providerBrand(provider.presetId)" :brand="providerBrand(provider.presetId)" />
          <Server v-else aria-hidden="true" />
          <strong class="provider-tile-name">{{ provider.name }}</strong>
          <span class="provider-status-dot" :data-active="provider.enabled || undefined" aria-hidden="true" />
          <span class="provider-badge">{{ protocolMeta(provider.protocol).shortLabel }}</span>
        </div>
        <div class="provider-tile-foot">
          <div class="provider-tile-agents">
            <span
              v-for="agentId in provider.targetAgents"
              :key="agentId"
              class="provider-tile-agent"
              :data-in-use="isAgentUsingProvider(agentId, provider.id) || undefined"
              :aria-description="isAgentUsingProvider(agentId, provider.id) ? t('{0} 当前使用中', { 0: agentName(agentId) }) : agentName(agentId)"
            >
              <AgentIcon :agent="agentId" />
              <span>{{ agentName(agentId) }}</span>
            </span>
            <span v-if="!provider.targetAgents.length" class="provider-tile-unassigned">{{ t('未分配 Agent') }}</span>
          </div>
          <div class="provider-tile-meta">
            <span v-if="activeAgentsForProvider(provider).length" class="provider-badge provider-badge-active">{{ t('使用中') }}</span>
            <span class="provider-tile-count">{{ provider.models.filter(m => m.enabled).length }} {{ t('模型') }}</span>
          </div>
        </div>
      </button>
      <button
        v-for="(draft, index) in drafts"
        :key="draft.draftId"
        type="button"
        class="provider-tile provider-draft"
        :data-selected="form === draft || undefined"
        :aria-pressed="form === draft"
        @click="requestSwitch({ kind: 'draft', draft })"
      >
        <span class="provider-tile-head">
          <BrandIcon v-if="draft.presetId" :brand="providerBrand(draft.presetId)" />
          <Server v-else aria-hidden="true" />
          <strong class="provider-tile-name">{{ draft.name.trim() || t('新供应商 {0}', { 0: index + 1 }) }}</strong>
          <span class="provider-badge provider-badge-dirty">{{ t('未保存') }}</span>
        </span>
      </button>
    </section>

    <!-- Unsaved changes guard when switching away -->
    <div v-if="pendingSwitch" class="provider-dirty-guard" role="alert">
      <span>{{ t('当前供应商配置尚未保存，切换将放弃未保存修改。') }}</span>
      <div class="provider-dirty-guard-actions">
        <BButton variant="ghost" size="sm" @click="pendingSwitch = null">{{ t('继续编辑') }}</BButton>
        <BButton size="sm" :disabled="switchingLocked" @click="switchProvider(pendingSwitch)">{{ t('放弃并切换') }}</BButton>
      </div>
    </div>

    <!-- Full inline editor directly below the selected provider -->
    <section class="provider-detail" :data-with-list="hasProviderList || undefined" :aria-label="mode === 'edit' ? t('编辑模型供应商') : t('新建模型供应商')">
      <header class="provider-detail-bar">
        <div class="provider-detail-title">
          <h2>{{ mode === 'edit' ? (form.name.trim() || t('编辑模型供应商')) : t('新建模型供应商') }}</h2>
          <label
            v-if="mode === 'edit'"
            class="provider-enable-toggle"
            :data-disabled="togglingEnabled || undefined"
            :aria-description="form.enabled ? t('停用后保留配置，不作为可选模型来源') : t('启用后可在模型来源中选择此供应商')"
          >
            <BSwitch
              :model-value="form.enabled"
              :label="t('启用此供应商')"
              :disabled="togglingEnabled"
              @update:model-value="handleEnabledToggle"
            />
            <span>{{ form.enabled ? t('已启用') : t('已停用') }}</span>
          </label>
          <span v-if="isDirty && mode === 'edit'" class="provider-badge provider-badge-dirty">{{ t('未保存') }}</span>
        </div>
        <div class="provider-detail-actions">
          <BButton
            variant="ghost"
            size="sm"
            :loading="testing"
            :disabled="!canProbe"
            @click="testCurrent"
          >
            <Wifi v-if="!testing" aria-hidden="true" />
            {{ testing ? t('测试中…') : t('测试连接') }}
          </BButton>
          <BButton
            v-if="isDirty && mode === 'edit'"
            variant="ghost"
            size="sm"
            :disabled="saving"
            @click="revertDraft"
          >
            {{ t('还原') }}
          </BButton>
          <BButton
            v-if="mode === 'edit' && editingId"
            variant="ghost"
            size="sm"
            :loading="removing"
            :disabled="!available || saving"
            @click="confirmRemoveOpen = true"
          >
            <Trash2 v-if="!removing" aria-hidden="true" />{{ t('删除') }}
          </BButton>
          <BButton v-else-if="drafts.length" variant="ghost" size="sm" :disabled="saving" @click="discardDraft">
            <X aria-hidden="true" />{{ t('放弃草稿') }}
          </BButton>
          <BButton variant="primary" size="sm" :loading="saving" :disabled="!canSave" :aria-description="saveDisabledReason || undefined" @click="save">
            {{ saving ? t('保存中…') : t('保存配置') }}
          </BButton>
        </div>
      </header>

      <p v-if="formError" role="alert" class="inspection-error">{{ formError }}</p>
      <p v-if="formNotice" role="status" class="provider-inline-notice">{{ formNotice }}</p>

      <!-- Preset quick-fill strip when creating -->
      <div v-if="mode === 'create'" class="provider-presets-strip" role="group" :aria-label="t('选择供应商预设')">
        <button
          type="button"
          class="provider-preset-chip"
          :aria-pressed="!form.presetId"
          :disabled="saving"
          @click="applyPreset()"
        >
          <SlidersHorizontal aria-hidden="true" />
          {{ t('自定义') }}
        </button>
        <button
          v-for="preset in MODEL_PROVIDER_PRESETS"
          :key="preset.id"
          type="button"
          class="provider-preset-chip"
          :aria-pressed="form.presetId === preset.id"
          :disabled="saving"
          @click="applyPreset(preset)"
        >
          <BrandIcon :brand="providerBrand(preset.id)" />
          {{ preset.name }}
        </button>
      </div>

      <!-- 1. Connection & auth -->
      <div class="settings-card provider-card">
        <div class="provider-form-grid">
          <BTextField v-model="form.name" :label="t('供应商名称')" :placeholder="t('例如 DeepSeek / 自建中转 / 公司网关')" :maxlength="80" required />
          <div class="au-field provider-select-field">
            <span class="au-label">
              {{ t('接口协议') }}
              <span v-if="protocolLocked" class="provider-label-hint">{{ t('（已有会话使用，已锁定）') }}</span>
            </span>
            <BSelectButton v-model="form.protocol" :label="t('接口协议')" :options="protocolOptions" :disabled="protocolLocked" />
          </div>
        </div>

        <BTextField
          v-model="form.baseUrl"
          :label="t('服务地址（Base URL）')"
          :placeholder="protocolMeta(form.protocol).endpointPlaceholder"
          :maxlength="2000"
          :error="baseUrlError"
          required
        />

        <BTextField
          v-model="form.apiKey"
          v-model:revealed="apiKeyRevealed"
          label="API Key"
          type="password"
          revealable
          autocomplete="off"
          spellcheck="false"
          :placeholder="isLocalForm ? t('本机服务可留空') : 'sk-...'"
          :maxlength="32768"
          :required="!isLocalForm"
        />

        <div class="provider-form-grid">
          <div class="provider-website-field">
            <BTextField v-model="form.websiteUrl" :label="t('控制台 / 官网（可选）')" placeholder="https://..." :maxlength="2000" :error="websiteUrlError" />
            <BButton
              v-if="form.websiteUrl.trim()"
              variant="ghost"
              size="sm"
              icon-only
              :aria-label="t('打开官网链接')"
              class="provider-website-open"
              @click="openWebsite"
            >
              <ExternalLink aria-hidden="true" />
            </BButton>
          </div>
          <BTextField v-model="form.notes" :label="t('备注（可选）')" :placeholder="t('记录用途、计费或限额说明')" :maxlength="500" />
        </div>
      </div>

      <!-- 2. Target Agents interactive routing diagram -->
      <section class="provider-section">
        <div class="provider-section-head">
          <h3>{{ t('应用于哪些 Agent') }}</h3>
          <span class="provider-section-meta">{{ protocolMeta(form.protocol).label }}</span>
        </div>
        <div
          ref="routeCanvasRef"
          class="provider-routing"
          :data-has-lit="selectedTargetAgents.length > 0 || undefined"
        >
          <svg
            v-if="routeLines.length"
            class="provider-route-svg"
            aria-hidden="true"
            focusable="false"
          >
            <g v-for="line in routeLines" :key="line.agentId">
              <path
                v-if="line.active"
                class="provider-route-glow"
                :d="line.d"
              />
              <path
                class="provider-route-path"
                :data-lit="line.lit || undefined"
                :data-active="line.active || undefined"
                :d="line.d"
              />
            </g>
          </svg>

          <div
            class="provider-route-source"
            :data-lit="(selectedTargetAgents.length > 0 && form.enabled) || undefined"
          >
            <div class="provider-route-source-head">
              <BrandIcon v-if="currentBrand" :brand="currentBrand" />
              <Server v-else class="provider-route-source-icon" aria-hidden="true" />
              <strong>{{ form.name.trim() || t('当前供应商') }}</strong>
            </div>
            <span class="provider-route-source-sub">{{ sourceHostLabel }}</span>
            <span
              ref="sourcePortRef"
              class="provider-route-port provider-route-port-out"
              :data-lit="(selectedTargetAgents.length > 0 && form.enabled) || undefined"
              aria-hidden="true"
            />
          </div>

          <div class="provider-route-spacer" aria-hidden="true" />

          <div class="provider-route-targets" role="group" :aria-label="t('选择适用 Agent')">
            <div
              v-for="agentId in compatibleAgents"
              :key="agentId"
              class="provider-route-target"
              role="switch"
              tabindex="0"
              :aria-checked="form.targetAgents.includes(agentId)"
              :aria-label="t('允许 {0} 使用此供应商', { 0: agentName(agentId) })"
              :data-lit="form.targetAgents.includes(agentId) || undefined"
              :data-active="(form.targetAgents.includes(agentId) && editingId && isAgentUsingProvider(agentId, editingId)) || undefined"
              @click="toggleTargetAgent(agentId, !form.targetAgents.includes(agentId))"
              @keydown.enter.prevent="toggleTargetAgent(agentId, !form.targetAgents.includes(agentId))"
              @keydown.space.prevent="toggleTargetAgent(agentId, !form.targetAgents.includes(agentId))"
            >
              <span
                :ref="el => setTargetPortRef(agentId, el)"
                class="provider-route-port provider-route-port-in"
                :data-lit="form.targetAgents.includes(agentId) || undefined"
                :data-active="(form.targetAgents.includes(agentId) && editingId && isAgentUsingProvider(agentId, editingId)) || undefined"
                aria-hidden="true"
              />
              <div class="provider-route-agent">
                <AgentIcon :agent="agentId" />
                <div class="provider-agent-copy">
                  <div class="provider-agent-title">
                    <strong>{{ agentName(agentId) }}</strong>
                    <span v-if="agentInfo(agentId) && !agentInfo(agentId)!.installed" class="provider-badge">{{ t('未安装') }}</span>
                  </div>
                  <span v-if="otherSelectedProviderName(agentId)" class="provider-agent-sub">
                    {{ t('当前：') }}{{ otherSelectedProviderName(agentId) }}
                  </span>
                </div>
              </div>
              <div class="provider-route-actions" @click.stop @keydown.stop>
                <template v-if="mode === 'edit' && editingId && canApplyDirectly(agentId)">
                  <button
                    v-if="isAgentUsingProvider(agentId, editingId)"
                    type="button"
                    class="provider-route-default-pill"
                    data-active
                    :disabled="switchingAgent === agentId"
                    :aria-description="t('点击切回本机配置')"
                    @click="applyToAgent(agentId, false)"
                  >
                    <Check aria-hidden="true" />
                    {{ t('当前使用') }}
                  </button>
                  <button
                    v-else
                    type="button"
                    class="provider-route-default-pill"
                    :disabled="switchingAgent === agentId"
                    @click="applyToAgent(agentId, true)"
                  >
                    {{ t('设为当前') }}
                  </button>
                </template>
                <span v-else-if="needsSaveToApply(agentId)" class="provider-agent-sub">{{ t('保存后可设为当前') }}</span>
              </div>
            </div>
          </div>
        </div>
        <p v-if="!selectedTargetAgents.length" role="alert" class="inspection-error">{{ t('请至少选择一个适用 Agent。') }}</p>
      </section>

      <!-- 3. Models list + Claude slot mapping (cc-switch style) -->
      <section class="provider-section">
        <div class="provider-section-head">
          <h3>{{ t('模型列表') }}</h3>
          <BButton
            variant="ghost"
            size="sm"
            :loading="fetchingModels"
            :disabled="!canProbe"
            @click="fetchModelsForCurrent"
          >
            <RefreshCw v-if="!fetchingModels" aria-hidden="true" />
            {{ fetchingModels ? t('拉取中…') : t('从接口拉取模型') }}
          </BButton>
        </div>

        <div class="settings-card provider-card">
          <div class="provider-model-add" @keydown.enter.prevent="!saving && addManualModel()">
            <BTextField v-model="form.newModelId" :label="t('模型 ID')" hidden-label :placeholder="t('模型 ID，如 claude-sonnet-4-6 / deepseek-chat')" :maxlength="200" />
            <BTextField v-model="form.newModelName" :label="t('显示名（可选）')" hidden-label :placeholder="t('显示名（可选）')" :maxlength="200" />
            <BButton size="sm" :disabled="!form.newModelId.trim()" @click="!saving && addManualModel()">
              <Plus aria-hidden="true" />{{ t('添加模型') }}
            </BButton>
          </div>

          <BScrollArea v-if="form.models.length" :label="t('供应商模型列表')" class="provider-models-scroll">
            <div class="provider-models-list">
              <div v-for="group in groupedModels" :key="group.key" class="provider-model-group">
                <div class="provider-model-group-head">
                  <div class="provider-model-group-title">
                    <BrandIcon :brand="group.brand" />
                    <strong>{{ group.label }}</strong>
                    <span class="provider-model-group-count">
                      {{ group.enabledCount === group.models.length ? group.models.length : `${group.enabledCount}/${group.models.length}` }}
                    </span>
                  </div>
                  <button
                    v-if="group.models.length > 1"
                    type="button"
                    class="provider-group-toggle"
                    @click="!saving && toggleVendorGroup(group)"
                  >
                    {{ group.enabledCount < group.models.length ? t('全选') : t('全不选') }}
                  </button>
                </div>

                <div
                  v-for="item in group.models"
                  :key="item.id"
                  class="provider-model-item"
                  :data-disabled-model="!item.enabled || undefined"
                >
                  <div class="provider-model-main" @click="!saving && toggleFormModel(item.id, !item.enabled)">
                    <span class="provider-model-check" @click.stop>
                      <BCheckbox
                        :model-value="item.enabled"
                        :label="t('启用 {0}', { 0: item.name })"
                        size="sm"
                        @update:model-value="!saving && toggleFormModel(item.id, Boolean($event))"
                      />
                    </span>
                    <BrandIcon :brand="modelBrand(item.id)" />
                    <div class="provider-model-copy">
                      <span class="provider-model-name">{{ item.name }}</span>
                      <span v-if="item.name !== item.id" class="provider-model-id">{{ item.id }}</span>
                    </div>
                  </div>
                  <div class="provider-model-item-actions">
                    <button
                      type="button"
                      class="provider-pill-toggle"
                      :data-active="item.reasoning || undefined"
                      :aria-description="t('标记为支持推理 / 思考')"
                      @click="!saving && toggleReasoning(item.id)"
                    >
                      <Sparkles aria-hidden="true" />{{ t('推理') }}
                    </button>
                    <button
                      type="button"
                      class="provider-pill-toggle"
                      :data-active="form.defaultModel === item.id || undefined"
                      :aria-description="form.defaultModel === item.id ? t('当前默认模型') : t('设为默认模型')"
                      @click="!saving && setDefaultModel(item.id)"
                    >
                      <Check v-if="form.defaultModel === item.id" aria-hidden="true" />
                      <Star v-else aria-hidden="true" />
                      {{ form.defaultModel === item.id ? t('默认') : t('设默认') }}
                    </button>
                    <BButton
                      variant="ghost"
                      size="sm"
                      icon-only
                      :aria-label="t('移除 {0}', { 0: item.id })"
                      @click="!saving && removeFormModel(item.id)"
                    >
                      <X aria-hidden="true" />
                    </BButton>
                  </div>
                </div>
              </div>
            </div>
          </BScrollArea>
          <p v-else class="provider-empty-hint">{{ t('填完服务地址和密钥后可直接点击右上角「从接口拉取模型」，或在此手动添加。') }}</p>
          <p v-if="form.models.length && !enabledModels.length" role="alert" class="inspection-error">{{ t('请至少启用一个模型。') }}</p>

          <div v-if="showClaudeMapping" class="provider-mapping-block">
            <h4>{{ t('Claude 模型槽位映射（可选）') }}</h4>
            <datalist id="provider-model-id-suggestions">
              <option v-for="item in form.models" :key="item.id" :value="item.id" />
            </datalist>
            <div class="provider-mapping-grid">
              <BTextField v-model="form.mappingSonnet" list="provider-model-id-suggestions" :label="t('Sonnet 模型')" placeholder="ANTHROPIC_DEFAULT_SONNET_MODEL" :maxlength="200" />
              <BTextField v-model="form.mappingOpus" list="provider-model-id-suggestions" :label="t('Opus 模型')" placeholder="ANTHROPIC_DEFAULT_OPUS_MODEL" :maxlength="200" />
              <BTextField v-model="form.mappingHaiku" list="provider-model-id-suggestions" :label="t('Haiku 模型')" placeholder="ANTHROPIC_DEFAULT_HAIKU_MODEL" :maxlength="200" />
              <BTextField v-model="form.mappingSmallFast" list="provider-model-id-suggestions" :label="t('快速轻量模型')" placeholder="ANTHROPIC_SMALL_FAST_MODEL" :maxlength="200" />
            </div>
          </div>
        </div>
      </section>

      <!-- 4. Advanced custom env & config preview (cc-switch style) -->
      <div class="settings-card provider-advanced-card">
        <BDisclosureGroup v-model:open="form.advancedOpen" :label="t('自定义环境变量与配置预览')" variant="plain">
          <div class="provider-advanced-body">
            <div class="provider-env-head">
              <span>{{ t('自定义环境变量') }}</span>
              <div class="provider-env-shortcuts">
                <button
                  v-if="form.protocol === 'anthropic-messages'"
                  type="button"
                  class="provider-mini-chip"
                  @click="addEnvRow('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', '1')"
                >
                  {{ t('+ 禁用遥测流量') }}
                </button>
                <button
                  v-if="form.protocol === 'anthropic-messages'"
                  type="button"
                  class="provider-mini-chip"
                  @click="addEnvRow('API_TIMEOUT_MS', '300000')"
                >
                  {{ t('+ 超时 300s') }}
                </button>
                <BButton variant="ghost" size="sm" :disabled="form.envRows.length >= 32" @click="!saving && addEnvRow()">
                  <Plus aria-hidden="true" />{{ t('新增变量') }}
                </BButton>
              </div>
            </div>

            <div v-if="form.envRows.length" class="provider-env-list">
              <div v-for="(row, index) in form.envRows" :key="index" class="provider-env-row">
                <BTextField v-model="row.key" :label="t('变量名')" hidden-label :placeholder="t('如 API_TIMEOUT_MS')" :maxlength="64" />
                <BTextField v-model="row.value" :label="t('变量值')" hidden-label :placeholder="t('变量值')" :maxlength="2000" />
                <BButton variant="ghost" size="sm" icon-only :aria-label="t('移除环境变量')" @click="!saving && removeEnvRow(index)">
                  <X aria-hidden="true" />
                </BButton>
              </div>
            </div>
            <p v-if="envRowsError" role="alert" class="inspection-error">{{ envRowsError }}</p>

            <div class="provider-preview">
              <span class="provider-preview-label">{{ t('运行时注入预览（密钥已脱敏）') }}</span>
              <pre><code>{{ configPreview }}</code></pre>
            </div>
          </div>
        </BDisclosureGroup>
      </div>
    </section>

    <BSheet
      :open="importOpen"
      :title="t('从 cc-switch 导入')"
      description=""
      side="right"
      class="provider-import-sheet"
      :close-on-outside="!importing"
      @update:open="value => { if (!importing) importOpen = value }"
    >
      <div class="provider-import-body">
        <div class="provider-import-source">
          <span class="provider-import-path" :aria-description="importPreview?.sourceLabel">
            {{ importPreview?.sourceLabel || '~/.cc-switch/cc-switch.db' }}
          </span>
          <div class="provider-import-source-actions">
            <BButton variant="ghost" size="sm" :disabled="importLoading || importing" @click="loadCcSwitchPreview(true)">
              <FolderOpen aria-hidden="true" />{{ t('选择文件') }}
            </BButton>
            <BButton variant="ghost" size="sm" :disabled="importLoading || importing" @click="loadCcSwitchPreview(false)">
              <RefreshCw aria-hidden="true" />{{ t('重新扫描') }}
            </BButton>
          </div>
        </div>

        <p v-if="importError" role="alert" class="inspection-error">{{ importError }}</p>

        <div v-if="importLoading" class="provider-loading">
          <BSpinner size="sm" :label="t('正在读取 cc-switch 配置')" />
          <span>{{ t('正在读取配置…') }}</span>
        </div>

        <div v-else-if="importPreview && !importPreview.found" class="provider-import-empty">
          <p>{{ t('未在本机找到默认配置（') }}{{ importPreview.sourceLabel }}）。</p>
          <BButton size="sm" :disabled="importing" @click="loadCcSwitchPreview(true)">
            <FolderOpen aria-hidden="true" />{{ t('选择 .db / .json 文件') }}
          </BButton>
        </div>

        <template v-else-if="importPreview && importPreview.candidates.length">
          <div v-if="importAppTypes.length > 1" class="provider-import-filters" role="tablist" :aria-label="t('按来源筛选')">
            <button
              type="button"
              role="tab"
              class="provider-import-tab"
              :aria-selected="importAppFilter === 'all'"
              :data-active="importAppFilter === 'all' || undefined"
              @click="importAppFilter = 'all'"
            >
              <span>{{ t('全部') }}</span>
              <span class="provider-import-tab-count">{{ importPreview.candidates.length }}</span>
            </button>
            <button
              v-for="appType in importAppTypes"
              :key="appType"
              type="button"
              role="tab"
              class="provider-import-tab"
              :aria-selected="importAppFilter === appType"
              :data-active="importAppFilter === appType || undefined"
              :aria-description="t('{0}：已选 {1} / {2}', { 0: appTypeLabel(appType), 1: appTypeSelectedCount(appType), 2: appTypeCount(appType) })"
              @click="importAppFilter = appType"
            >
              <AgentIcon v-if="appTypeAgentId(appType)" :agent="appTypeAgentId(appType)!" />
              <span>{{ appTypeLabel(appType) }}</span>
              <span class="provider-import-tab-count">{{ appTypeCount(appType) }}</span>
              <span v-if="appTypeSelectedCount(appType) > 0" class="provider-import-tab-dot" aria-hidden="true" />
            </button>
          </div>

          <div class="provider-import-toolbar">
            <span class="provider-import-count">
              <template v-if="importAppFilter === 'all'">
                {{ t('已选') }} {{ importSelectedKeys.length }} / {{ importableCandidates.length }}
              </template>
              <template v-else>
                {{ t('当前已选') }} {{ visibleSelectedCount }} / {{ visibleImportableCandidates.length }} {{ t('· 共') }} {{ importSelectedKeys.length }} {{ t('项') }}
              </template>
            </span>
            <div class="provider-import-source-actions">
              <BButton
                variant="ghost"
                size="sm"
                :disabled="importing || !visibleImportableCandidates.length || visibleSelectedCount === visibleImportableCandidates.length"
                @click="selectAllImportable"
              >
                {{ importAppFilter === 'all' ? t('全选') : t('全选当前') }}
              </BButton>
              <BButton
                variant="ghost"
                size="sm"
                :disabled="importing || !visibleSelectedCount"
                @click="clearImportSelection"
              >
                {{ importAppFilter === 'all' ? t('清空') : t('清空当前') }}
              </BButton>
            </div>
          </div>

          <div v-if="hasSelectedConflict" class="provider-import-conflict">
            <span>{{ t('同名或同地址处理') }}</span>
            <BSegmentedControl v-model="importConflictStrategy" :label="t('冲突处理策略')" :options="conflictStrategyOptions" :disabled="importing" />
          </div>

          <div class="provider-import-list">
            <div
              v-for="item in filteredImportCandidates"
              :key="item.sourceKey"
              class="provider-import-item"
              :data-selected="importSelectedKeys.includes(item.sourceKey) || undefined"
              :data-disabled="!item.importable || undefined"
              @click="onImportRowClick(item)"
            >
              <BCheckbox
                class="provider-import-check"
                :model-value="importSelectedKeys.includes(item.sourceKey)"
                :label="item.name"
                :disabled="!item.importable || importing"
                size="sm"
                @click.stop
                @update:model-value="toggleImportCandidate(item.sourceKey, Boolean($event))"
              />
              <div class="provider-import-item-meta">
                <div class="provider-import-badges">
                  <span class="provider-badge provider-badge-agent">
                    <AgentIcon v-if="appTypeAgentId(item.appType)" :agent="appTypeAgentId(item.appType)!" />
                    <span>{{ appTypeLabel(item.appType) }}</span>
                  </span>
                  <span v-if="item.protocol" class="provider-badge">{{ protocolMeta(item.protocol).shortLabel }}</span>
                  <span v-if="item.isCurrent" class="provider-badge provider-badge-active">{{ t('当前') }}</span>
                  <span v-if="item.alreadyExists" class="provider-badge provider-badge-dirty">{{ t('已存在') }}</span>
                </div>
                <p v-if="item.importable" class="provider-import-sub" :aria-description="item.baseUrl">
                  {{ item.baseUrl }} · {{ item.modelCount }} {{ t('模型') }}
                </p>
                <p v-else class="provider-import-sub">{{ item.skipReason }}</p>
              </div>
            </div>
          </div>
        </template>

        <div v-else-if="importPreview" class="provider-import-empty">
          <p>{{ t('该配置中没有可导入的供应商。') }}</p>
        </div>
      </div>

      <template #footer>
        <BButton variant="ghost" size="sm" :disabled="importing" @click="importOpen = false">{{ t('取消') }}</BButton>
        <BButton
          variant="primary"
          size="sm"
          :disabled="importing || importLoading || !importSelectedKeys.length"
          @click="runCcSwitchImport"
        >
          {{ importing ? t('导入中…') : t('导入已选（{0}）', { 0: importSelectedKeys.length }) }}
        </BButton>
      </template>
    </BSheet>
    <BAlertDialog
      v-model:open="confirmRemoveOpen"
      :title="t('删除供应商「{0}」？', { 0: selectedProvider?.name ?? '' })"
      :description="removeConfirmDescription"
      :confirm-label="t('确认删除')"
      :cancel-label="t('取消')"
      danger
      :confirm-disabled="removing"
      @confirm="removeCurrent"
    />
  </div>
</template>

<style scoped>
.provider-workspace { display: flex; flex-direction: column; gap: 20px; }
.provider-loading { display: flex; align-items: center; gap: 8px; color: var(--au-text-secondary); font-size: 13px; padding: 8px 0; }

/* Top selectable cards */
.provider-selector-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 8px;
}
.provider-tile {
  display: flex; flex-direction: column; justify-content: space-between; gap: 10px;
  padding: 12px 14px; border: 1px solid var(--au-line); border-radius: 12px;
  background: var(--au-surface); color: var(--au-text); text-align: left; min-width: 0;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.provider-tile:hover:not(:disabled) {
  border-color: var(--au-control-hover-border, var(--au-line));
  background: color-mix(in srgb, var(--au-selection-surface) 45%, var(--au-surface));
}
.provider-tile[data-selected] {
  border-color: var(--au-accent);
  background: var(--au-selection-surface);
}
.provider-tile[data-disabled] { opacity: 0.58; }
.provider-draft { justify-content: center; }
.provider-tile-head { display: flex; align-items: center; gap: 6px; min-width: 0; }
.provider-status-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--au-text-tertiary, var(--au-line)); flex: none; }
.provider-status-dot[data-active] { background: var(--au-success-text, #2ea043); }
.provider-tile-name { font-size: 13.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
.provider-tile-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.provider-tile-agents { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0; }
.provider-tile-agent {
  display: inline-flex; align-items: center; gap: 3px; font-size: 11px; color: var(--au-text-secondary);
  --au-icon-size: 13px;
}
.provider-tile-agent[data-in-use] { color: var(--au-text); font-weight: 550; }
.provider-tile-unassigned { font-size: 11px; color: var(--au-text-secondary); }
.provider-tile-meta { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.provider-tile-count { font-size: 11px; color: var(--au-text-secondary); flex: none; font-variant-numeric: tabular-nums; }

.provider-badge {
  display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 6px;
  background: var(--au-surface-muted); color: var(--au-text-secondary); font-size: 11px; font-weight: 500; flex: none;
}
.provider-badge-active {
  background: color-mix(in srgb, var(--au-accent) 14%, transparent);
  color: var(--au-accent);
}
.provider-badge-dirty {
  background: color-mix(in srgb, var(--au-warning) 16%, transparent);
  color: color-mix(in srgb, var(--au-warning) 85%, var(--au-text));
}

.provider-dirty-guard {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px;
  padding: 10px 14px; border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--au-warning) 35%, var(--au-line));
  background: color-mix(in srgb, var(--au-warning) 8%, var(--au-surface));
  font-size: 12.5px; color: var(--au-text);
}
.provider-dirty-guard-actions { display: flex; align-items: center; gap: 6px; flex: none; }

/* Inline detail panel */
.provider-detail { display: flex; flex-direction: column; gap: 16px; }
.provider-detail[data-with-list] { padding-top: 4px; border-top: 1px solid var(--au-line); }
.provider-detail-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding-top: 8px; }
.provider-detail-title { display: flex; align-items: center; gap: 10px; min-width: 0; flex-wrap: wrap; }
.provider-detail-title h2 { margin: 0; font-size: 17px; font-weight: 600; color: var(--au-text); }
.provider-enable-toggle {
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 12.5px; color: var(--au-text-secondary);
  cursor: pointer; user-select: none;
}
.provider-enable-toggle[data-disabled] { cursor: default; opacity: 0.6; }
.provider-detail-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.provider-inline-notice { margin: 0; font-size: 12.5px; color: var(--au-text-secondary); }
.provider-label-hint { font-weight: 400; color: var(--au-text-secondary); font-size: 11.5px; }

.provider-presets-strip { display: flex; flex-wrap: wrap; gap: 6px; }
.provider-preset-chip {
  --au-icon-size: 16px;
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 11px;
  border: 1px solid var(--au-line); border-radius: 999px;
  background: var(--au-surface); color: var(--au-text); font-size: 12.5px;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.provider-preset-chip:hover:not(:disabled),
.provider-preset-chip[aria-pressed='true'] {
  border-color: var(--au-accent);
  background: var(--au-selection-surface);
}

.provider-card { display: flex; flex-direction: column; gap: 14px; padding: 16px; }
.provider-form-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 12px; align-items: start; }
.provider-select-field :deep(.au-select-button) { width: 100%; }
.provider-website-field { display: flex; align-items: flex-end; gap: 6px; min-width: 0; }
.provider-website-field > :first-child { flex: 1; min-width: 0; }
.provider-website-open { flex: none; margin-bottom: 1px; }

.provider-section { display: flex; flex-direction: column; gap: 8px; }
.provider-section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.provider-section-head h3 { margin: 0; font-size: 13px; font-weight: 600; color: var(--au-text-secondary); }
.provider-section-meta { font-size: 12px; color: var(--au-text-secondary); }

/* Target Agents interactive routing diagram */
.provider-routing {
  position: relative;
  display: grid;
  grid-template-columns: minmax(148px, 196px) 58px minmax(0, 1fr);
  align-items: center;
  padding: 16px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-card, 12px);
  background-color: var(--au-surface);
  background-image: radial-gradient(color-mix(in srgb, var(--au-text) 9%, transparent) 1px, transparent 1px);
  background-size: 14px 14px;
  overflow: hidden;
}
.provider-route-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
}
.provider-route-glow {
  fill: none;
  stroke: var(--au-accent);
  stroke-width: 6;
  stroke-linecap: round;
  opacity: 0.14;
}
.provider-route-path {
  fill: none;
  stroke: var(--au-line);
  stroke-width: 1.5;
  stroke-linecap: round;
  transition: stroke 180ms ease, stroke-width 180ms ease, opacity 180ms ease;
}
.provider-route-path[data-lit] {
  stroke: color-mix(in srgb, var(--au-accent) 68%, var(--au-line));
  stroke-width: 1.75;
}
.provider-route-path[data-active] {
  stroke: var(--au-accent);
  stroke-width: 2;
  stroke-dasharray: 5 5;
  animation: provider-route-flow 0.9s linear infinite;
}
@keyframes provider-route-flow {
  to { stroke-dashoffset: -20; }
}
@media (prefers-reduced-motion: reduce) {
  .provider-route-path[data-active] { animation: none; }
}

.provider-route-source {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--au-text) 5%, transparent);
  transition: border-color 180ms ease, box-shadow 180ms ease;
}
.provider-route-source[data-lit] {
  border-color: color-mix(in srgb, var(--au-accent) 44%, var(--au-line));
  box-shadow: 0 2px 8px color-mix(in srgb, var(--au-accent) 9%, transparent);
}
.provider-route-source-head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  --au-icon-size: 16px;
}
.provider-route-source-head strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--au-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.provider-route-source-icon { width: 15px; height: 15px; flex: none; color: var(--au-text-secondary); }
.provider-route-source-sub {
  font: 11.5px/1.3 var(--au-font-mono);
  color: var(--au-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.provider-route-port {
  position: relative;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  box-sizing: border-box;
  border: 1.5px solid var(--au-line);
  background: var(--au-surface);
  flex: none;
  transition: background-color 180ms ease, border-color 180ms ease, box-shadow 180ms ease;
}
.provider-route-port-out {
  position: absolute;
  inset-inline-end: -5px;
  top: 50%;
  transform: translateY(-50%);
}
.provider-route-port[data-lit] {
  border-color: var(--au-accent);
  background: var(--au-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--au-accent) 18%, transparent);
}
.provider-route-port[data-active] {
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--au-accent) 26%, transparent);
}

.provider-route-targets {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-width: 0;
}
.provider-route-target {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 50px;
  padding: 9px 12px 9px 14px;
  border: 1px solid var(--au-line);
  border-radius: 11px;
  background: color-mix(in srgb, var(--au-bg) 68%, var(--au-surface));
  cursor: pointer;
  user-select: none;
  opacity: 0.72;
  transition: background-color 160ms ease, border-color 160ms ease, box-shadow 160ms ease, opacity 160ms ease;
}
.provider-route-target:hover:not([aria-disabled]) {
  opacity: 1;
  border-color: var(--au-control-hover-border, var(--au-line));
}
.provider-route-target:focus-visible {
  outline: 3px solid var(--au-focus);
  outline-offset: 2px;
}
.provider-route-target[aria-disabled] { cursor: default; pointer-events: none; }
.provider-route-target[data-lit] {
  opacity: 1;
  background: color-mix(in srgb, var(--au-accent) 5%, var(--au-surface));
  border-color: color-mix(in srgb, var(--au-accent) 46%, var(--au-line));
  box-shadow: 0 1px 4px color-mix(in srgb, var(--au-accent) 9%, transparent);
}
.provider-route-target[data-active] {
  background: color-mix(in srgb, var(--au-accent) 9%, var(--au-surface));
  border-color: var(--au-accent);
  box-shadow: 0 2px 10px color-mix(in srgb, var(--au-accent) 14%, transparent);
}
.provider-route-port-in {
  margin-inline-start: -19px;
  margin-inline-end: 2px;
}
.provider-route-agent {
  display: flex;
  align-items: center;
  gap: 9px;
  flex: 1;
  min-width: 0;
  --au-icon-size: 19px;
}
.provider-agent-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.provider-agent-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.provider-agent-title strong { font-size: 13.5px; font-weight: 550; color: var(--au-text); }
.provider-agent-sub { font-size: 11.5px; color: var(--au-text-secondary); }
.provider-route-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.provider-route-default-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--au-line);
  border-radius: 999px;
  background: var(--au-surface);
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.provider-route-default-pill .lucide { width: 12px; height: 12px; }
.provider-route-default-pill:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--au-accent) 45%, var(--au-line));
  color: var(--au-text);
}
.provider-route-default-pill[data-active] {
  border-color: var(--au-accent);
  background: var(--au-accent);
  color: var(--au-action-foreground, #fff);
}
.provider-route-default-pill[data-active]:hover:not(:disabled) {
  filter: brightness(0.92);
  color: var(--au-action-foreground, #fff);
}
.provider-route-default-pill:disabled { opacity: 0.55; cursor: not-allowed; }
.provider-route-default-pill:focus-visible { outline: 3px solid var(--au-focus); outline-offset: 2px; }

@media (max-width: 600px) {
  .provider-routing {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    padding: 12px;
  }
  .provider-route-svg,
  .provider-route-spacer,
  .provider-route-port-out { display: none; }
  .provider-route-source {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
  }
  .provider-route-port-in { margin-inline-start: 0; margin-inline-end: 0; }
}

/* Models & Claude slot mapping */
.provider-model-add { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) auto; gap: 8px; align-items: center; }
.provider-models-scroll { max-height: 340px; border: 1px solid var(--au-line); border-radius: var(--au-radius-control, 10px); background: var(--au-bg); }
.provider-models-list { display: flex; flex-direction: column; }
.provider-model-group { display: flex; flex-direction: column; }
.provider-model-group + .provider-model-group { border-top: 1px solid var(--au-line); }
.provider-model-group-head {
  position: sticky; top: 0; z-index: 1;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--au-line);
  background: color-mix(in srgb, var(--au-surface) 75%, var(--au-bg));
}
.provider-model-group-title {
  display: inline-flex; align-items: center; gap: 6px; min-width: 0;
  --au-icon-size: 14px;
}
.provider-model-group-title strong { font-size: 12px; font-weight: 600; color: var(--au-text-secondary); }
.provider-model-group-count {
  font-size: 11px; color: var(--au-text-secondary); opacity: 0.8;
  font-variant-numeric: tabular-nums;
}
.provider-group-toggle {
  padding: 1px 6px; border: 0; border-radius: 5px; background: transparent;
  color: var(--au-text-secondary); font-size: 11.5px; cursor: pointer;
}
.provider-group-toggle:hover:not(:disabled) { background: var(--au-item-hover); color: var(--au-text); }
.provider-group-toggle:disabled { opacity: 0.45; cursor: not-allowed; }
.provider-model-item {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 7px 8px 7px 12px; border-bottom: 1px solid color-mix(in srgb, var(--au-line) 70%, transparent); min-width: 0;
}
.provider-model-item:last-child { border-bottom: 0; }
.provider-model-item[data-disabled-model] .provider-model-copy { opacity: 0.62; }
.provider-model-main {
  display: flex; align-items: center; gap: 9px; flex: 1; min-width: 0;
  cursor: pointer; --au-icon-size: 16px;
}
.provider-model-check { display: inline-flex; align-items: center; flex: none; }
.provider-model-check :deep(.au-field) { width: auto; }
.provider-model-check :deep(.au-choice) { gap: 0; min-height: 24px; padding: 0; }
.provider-model-check :deep(.au-choice-text) {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
.provider-model-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.provider-model-name {
  font-size: 13px; font-weight: 450; color: var(--au-text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.provider-model-id {
  font-family: var(--au-font-mono); font-size: 11px; color: var(--au-text-secondary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.provider-model-item-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.provider-pill-toggle {
  display: inline-flex; align-items: center; gap: 3px; height: 26px; padding: 0 7px;
  border: 1px solid var(--au-line); border-radius: 6px; background: var(--au-surface);
  color: var(--au-text-secondary); font-size: 11px;
}
.provider-pill-toggle .lucide { width: 12px; height: 12px; }
.provider-pill-toggle[data-active] {
  border-color: color-mix(in srgb, var(--au-accent) 45%, var(--au-line));
  background: var(--au-selection-surface); color: var(--au-text);
}
.provider-empty-hint { margin: 0; font-size: 12px; color: var(--au-text-secondary); }

.provider-mapping-block { display: flex; flex-direction: column; gap: 10px; padding-top: 12px; border-top: 1px solid var(--au-line); }
.provider-mapping-block h4 { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--au-text-secondary); }
.provider-mapping-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }

/* Advanced env & preview */
.provider-advanced-card { padding: 10px 14px; }
.provider-advanced-body { display: flex; flex-direction: column; gap: 12px; padding-top: 10px; }
.provider-env-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-size: 12.5px; font-weight: 550; color: var(--au-text); }
.provider-env-shortcuts { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.provider-mini-chip {
  height: 26px; padding: 0 8px; border: 1px solid var(--au-line); border-radius: 6px;
  background: var(--au-bg); color: var(--au-text-secondary); font-size: 11.5px;
}
.provider-mini-chip:hover { color: var(--au-text); border-color: var(--au-control-hover-border, var(--au-line)); }
.provider-mini-chip[data-active] {
  border-color: var(--au-accent);
  background: var(--au-selection-surface);
  color: var(--au-text);
}

/* cc-switch import sheet */
.provider-import-body { display: flex; flex-direction: column; gap: 12px; }
.provider-import-source {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  padding: 8px 10px; border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-surface);
}
.provider-import-path {
  font: 12px/1.4 var(--au-font-mono); color: var(--au-text-secondary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0;
}
.provider-import-source-actions { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.provider-import-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 4px;
  border-bottom: 1px solid var(--au-line);
}
.provider-import-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 9px;
  border: 0;
  border-radius: 6px 6px 0 0;
  background: transparent;
  color: var(--au-text-secondary);
  font-size: 12.5px;
  font-weight: 450;
  cursor: pointer;
  --au-icon-size: 13px;
  transition: color 120ms ease, background-color 120ms ease;
}
.provider-import-tab:hover {
  color: var(--au-text);
  background: color-mix(in srgb, var(--au-surface-muted) 65%, transparent);
}
.provider-import-tab[data-active] {
  color: var(--au-text);
  font-weight: 600;
}
.provider-import-tab[data-active]::after {
  content: '';
  position: absolute;
  inset-inline: 8px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--au-text);
}
.provider-import-tab-count {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}
.provider-import-tab-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--au-accent);
  flex: none;
}
.provider-badge-agent { gap: 4px; --au-icon-size: 12px; }
.provider-import-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.provider-import-count { font-size: 12px; color: var(--au-text-secondary); font-variant-numeric: tabular-nums; }
.provider-import-conflict {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  font-size: 12px; color: var(--au-text-secondary);
}
.provider-import-list {
  display: flex; flex-direction: column;
  border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-surface);
  overflow: hidden;
}
.provider-import-item {
  display: flex; flex-direction: column; gap: 4px;
  padding: 10px 12px; border-bottom: 1px solid var(--au-line); min-width: 0;
  cursor: pointer; user-select: none;
  transition: background-color 120ms ease;
}
.provider-import-item:not([data-disabled]):hover { background: var(--au-item-hover); }
.provider-import-item[data-selected] { background: color-mix(in srgb, var(--au-selection-surface) 55%, transparent); }
.provider-import-item:last-child { border-bottom: 0; }
.provider-import-item[data-disabled] { opacity: 0.56; cursor: not-allowed; }
.provider-import-check :deep(.au-choice-label) { font-weight: 550; }
.provider-import-item-meta { display: flex; flex-direction: column; gap: 4px; padding-left: 24px; min-width: 0; }
.provider-import-badges { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.provider-import-sub {
  margin: 0; font-size: 11.5px; color: var(--au-text-secondary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.provider-import-empty {
  display: flex; flex-direction: column; align-items: flex-start; gap: 10px;
  padding: 16px; border: 1px solid var(--au-line); border-radius: 10px; background: var(--au-surface);
  font-size: 13px; color: var(--au-text-secondary);
}
.provider-import-empty p { margin: 0; }
.provider-env-list { display: flex; flex-direction: column; gap: 6px; }
.provider-env-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr) auto; gap: 6px; align-items: center; }
.provider-preview { display: flex; flex-direction: column; gap: 6px; }
.provider-preview-label { font-size: 12px; color: var(--au-text-secondary); }
.provider-preview pre {
  margin: 0; padding: 10px 12px; border: 1px solid var(--au-line); border-radius: 8px;
  background: var(--au-bg); color: var(--au-text-secondary);
  font: 12px/1.55 var(--au-font-mono); white-space: pre-wrap; overflow-wrap: anywhere;
}

@media (max-width: 767px) {
  .provider-selector-grid { grid-template-columns: minmax(0, 1fr); }
  .provider-form-grid,
  .provider-model-add,
  .provider-mapping-grid,
  .provider-env-row { grid-template-columns: minmax(0, 1fr); }
  .provider-agent-row { flex-direction: column; align-items: flex-start; gap: 10px; }
  .provider-agent-controls { width: 100%; justify-content: flex-end; }
}
</style>
