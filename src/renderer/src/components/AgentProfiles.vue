<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSelectButton, BTextField } from '@buddy-ui/vue'
import type { AgentInfo } from '../../../shared/protocol'
import type { AgentProfileView } from '../../../shared/agent-profiles'
import {
  PROVIDER_CAPABLE_AGENTS,
  parseProviderProfileId,
  providerAppliesToAgent,
  providerProfileId,
  type ModelProvider,
} from '../../../shared/model-providers'
import { useAppMessage } from '../message'

const props = defineProps<{ agent: AgentInfo; available: boolean }>()
const emit = defineEmits<{ changed: []; openProviders: [] }>()
const message = useAppMessage()
const data = ref<AgentProfileView>({ profiles: [], selectedId: '' })
const providers = ref<ModelProvider[]>([])
const expanded = ref(false), pendingAction = ref<'' | 'select' | 'create' | 'remove'>(''), error = ref('')
const busy = computed(() => pendingAction.value !== '')
const name = ref('')
let generation = 0

const supportsNativeAccount = computed(() => ['codex', 'claude', 'workbuddy', 'workbuddy-ai'].includes(props.agent.id))
const supportsModelProvider = computed(() => PROVIDER_CAPABLE_AGENTS.includes(props.agent.id))
const compatibleProviders = computed(() =>
  providers.value.filter(provider => providerAppliesToAgent(provider, props.agent.id)),
)
const isProviderSelected = computed(() => Boolean(parseProviderProfileId(data.value.selectedId)))
const options = computed(() => {
  const list: Array<{ value: string; label: string }> = [{ value: 'default', label: t('本机配置') }]
  for (const provider of compatibleProviders.value) {
    list.push({ value: providerProfileId(provider.id, props.agent.id), label: t('供应商 · {0}', { 0: provider.name }) })
  }
  for (const profile of data.value.profiles) {
    list.push({ value: profile.id, label: profile.name })
  }
  if (data.value.selectedId && !list.some(item => item.value === data.value.selectedId)) {
    const parsed = parseProviderProfileId(data.value.selectedId)
    const inactive = parsed ? providers.value.find(p => p.id === parsed.providerId) : null
    if (inactive) list.push({ value: data.value.selectedId, label: t('供应商 · {0}（已停用）', { 0: inactive.name }) })
  }
  return list
})

async function load() {
  const seq = ++generation
  try {
    const [profileView, providerList] = await Promise.all([
      window.desktop!.agentProfiles(props.agent.id),
      window.desktop?.modelProviders ? window.desktop.modelProviders().catch(() => [] as ModelProvider[]) : Promise.resolve([] as ModelProvider[]),
    ])
    if (seq === generation) {
      data.value = profileView
      providers.value = providerList
    }
  } catch {
    if (seq === generation) error.value = t('账号配置读取失败。')
  }
}

watch(() => [props.agent.id, props.agent.accountRevision], () => { expanded.value = false; void load() }, { immediate: true })
onUnmounted(() => { generation++ })

async function mutate(kind: 'select' | 'create' | 'remove', action: () => Promise<unknown>, successText: string) {
  if (busy.value || !props.available) return
  pendingAction.value = kind; error.value = ''
  try {
    await action()
    await load()
    emit('changed')
    message.success(successText, { duration: 2600 })
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('操作失败。')
    error.value = detail
    message.error(detail, { duration: 4500, closable: true })
  } finally {
    pendingAction.value = ''
  }
}

function remove() {
  if (isProviderSelected.value) return
  return mutate('remove', () => window.desktop!.removeAgentProfile(props.agent.id, data.value.selectedId), t('已移除该账号配置'))
}

function select(id: string) {
  const label = options.value.find(item => item.value === id)?.label ?? t('所选配置')
  return mutate('select', () => window.desktop!.selectAgentProfile(props.agent.id, id === 'default' ? '' : id), t('已切换至「{0}」', { 0: label }))
}

function createNativeAccount() {
  const accountName = name.value.trim()
  return mutate('create', async () => {
    const profile = await window.desktop!.createAgentProfile({
      agentId: props.agent.id,
      name: accountName,
      kind: 'native',
      endpoint: '',
      model: '',
    })
    await window.desktop!.selectAgentProfile(props.agent.id, profile.id)
    expanded.value = false
    name.value = ''
  }, t('已添加并切换至「{0}」', { 0: accountName }))
}
</script>

<template>
  <section class="agent-profiles" :aria-label="t('账号与模型来源')">
    <div class="agent-profiles-header">
      <div class="agent-setup-copy">
        <h4>{{ t('账号与模型来源') }}</h4>
        <p v-if="data.selectedId" class="agent-setup-hint">{{ t('新会话使用此配置，已有会话继续使用原配置。') }}</p>
      </div>
      <div class="agent-profiles-controls">
        <BSelectButton size="sm" :model-value="data.selectedId || 'default'" :label="t('账号与模型来源')" :options="options" :disabled="busy || !available" @update:model-value="select" />
        <BButton v-if="data.selectedId && !isProviderSelected" variant="ghost" size="sm" :loading="pendingAction === 'remove'" :disabled="busy || !available" @click="remove">{{ t('移除此账号') }}</BButton>
        <BButton v-if="supportsModelProvider" size="sm" :disabled="!available" @click="emit('openProviders')">{{ t('管理供应商') }}</BButton>
      </div>
    </div>
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
    <BDisclosureGroup v-if="supportsNativeAccount" v-model:open="expanded" :label="t('添加独立登录账号')" variant="plain">
      <div class="profile-form">
        <div class="profile-form-grid">
          <BTextField v-model="name" :label="t('账号名称')" :placeholder="t('例如 个人账号 / 公司账号')" :maxlength="80" :disabled="busy" />
        </div>
        <div class="profile-form-actions">
          <BButton variant="primary" size="sm" :loading="pendingAction === 'create'" :disabled="busy || !available || !name.trim()" @click="createNativeAccount">{{ t('保存并切换') }}</BButton>
        </div>
      </div>
    </BDisclosureGroup>
  </section>
</template>

<style>
.agent-profiles { display: flex; flex-direction: column; gap: 8px; }
.agent-profiles-header { display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; }
.agent-profiles-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.agent-profiles .au-disclosure-trigger { min-height: 26px; padding: 2px 0; gap: 6px; font-size: 12.5px; color: var(--au-text-secondary); }
.agent-profiles .au-disclosure-content { padding: 6px 0 2px; }
.profile-form { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; padding: 12px 14px; border: 1px solid var(--au-line); border-radius: 8px; background: var(--au-surface); }
.profile-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; align-items: end; }
.profile-form-actions { display: flex; justify-content: flex-end; margin-top: 2px; }
.agent-profiles p { margin: 0; }
</style>
