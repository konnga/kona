<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onMounted, ref, useId } from 'vue'
import { BButton, BSwitch, BTooltip } from '@buddy-ui/vue'
import { ChevronDown } from '@lucide/vue'
import type { AgentId, AgentInfo } from '../../../shared/protocol'
import { INSTALLABLE_AGENTS } from '../../../shared/agent-install'
import { agentCanStart, agentSetupStep } from '../../../shared/agent-setup'
import { agentCapabilitySummary, diagnoseAgentHealth } from '../../../shared/platform-governance'
import AgentIcon from './AgentIcon.vue'
import AgentSetupContent from './AgentSetupContent.vue'
import SortableList from './SortableList.vue'
import { moveNavigationItem } from '../session-navigation'
import { platformSettingsSaving, platformSettingsState, refreshPlatformSettings, savePlatformSettings } from '../platform-governance'
import { useAppToast } from '../toast'
const props = defineProps<{ agents: AgentInfo[]; available: boolean; detectedCount: number | null }>()
const emit = defineEmits<{ changed: []; workbuddy: []; doubao: []; openProviders: []; reorderAgents: [ids: readonly AgentId[]] }>()
const toast = useAppToast()
const expanded = ref<AgentId>()
const contentId = useId()

onMounted(() => { void refreshPlatformSettings() })

function isAgentDisabled(id: AgentId): boolean {
  return platformSettingsState.value.disabledAgents.includes(id)
}

const hiddenInstalledCount = computed(() =>
  props.agents.filter(agent => agent.supported && agent.installed && isAgentDisabled(agent.id)).length,
)

async function setAgentVisible(agent: AgentInfo, visible: boolean) {
  const next = structuredClone(platformSettingsState.value)
  next.disabledAgents = visible
    ? next.disabledAgents.filter(id => id !== agent.id)
    : [...new Set([...next.disabledAgents, agent.id])]
  try {
    await savePlatformSettings(next)
    toast.notify({
      title: visible ? t('已恢复显示 {0}', { 0: agent.name }) : t('已隐藏 {0}（新建会话、新建任务与状态栏不再显示）', { 0: agent.name }),
      tone: 'success',
      duration: 2500,
    })
  } catch (cause) {
    toast.notify({ title: cause instanceof Error ? cause.message : t('更新失败'), tone: 'error', duration: 3000 })
  }
}

async function toggleIsolateNativeMemory(enabled: boolean) {
  const next = structuredClone(platformSettingsState.value)
  next.isolateNativeMemory = enabled
  try {
    await savePlatformSettings(next)
    toast.notify({
      title: enabled ? t('已开启外部 CLI 自动记忆隔离') : t('已关闭外部 CLI 自动记忆隔离'),
      tone: 'success',
      duration: 2500,
    })
  } catch (cause) {
    toast.notify({ title: cause instanceof Error ? cause.message : t('保存失败'), tone: 'error', duration: 3000 })
  }
}
const entries = computed(() => {
  const groups = [
    { title: t('已检测到'), agents: props.agents.filter(agent => agent.supported && agent.installed) },
    { title: t('未检测到'), agents: props.agents.filter(agent => agent.supported && !agent.installed) },
    { title: t('开放平台'), agents: props.agents.filter(agent => !agent.supported && agent.id === 'doubao') },
  ]
  // Keep the keyed row mounted when a scan or install moves it to another group.
  return groups.filter(group => group.agents.length).flatMap(({ title, agents }) => [
    { key: title, kind: 'heading' as const, title },
    ...agents.map((agent, index) => ({ key: agent.id, kind: 'agent' as const, agent, status: setupStatus(agent), group: title, sortable: agents.length > 1, first: index === 0, last: index === agents.length - 1 })),
  ])
})
function setupStatus(agent: AgentInfo) {
  if (agent.id === 'doubao') return ''
  const step = agentSetupStep(agent)
  if (step.kind === 'install' && agent.installation?.state !== 'installing') return ''
  if (step.kind === 'ready' && agent.modelCheck?.status !== 'passed') {
    if (agent.selectedProfile?.kind === 'api') return agent.selectedProfile.name
    return agent.nativeAccount?.state === 'signed-in' || agent.accountConnected ? t('已登录') : ''
  }
  return step.label
}
function needsSetupAction(agent: AgentInfo) {
  return agent.supported && !agentCanStart(agent)
}
function setupAction(agent: AgentInfo) {
  const step = agentSetupStep(agent)
  if (step.kind === 'login' || step.kind === 'repair') return step.action
  if (!agent.installed && agent.installation?.state !== 'installing' && INSTALLABLE_AGENTS.includes(agent.id)) return t('安装或选择程序')
  return step.action
}
async function toggleSetup(id: AgentId, event?: MouseEvent) {
  const trigger = (event?.currentTarget as HTMLElement | null) ?? null
  expanded.value = expanded.value === id ? undefined : id
  await nextTick()
  trigger?.scrollIntoView({ block: 'nearest' })
}
function onSummaryClick(agent: AgentInfo, event: MouseEvent) {
  if (!agent.supported) return
  if (!props.available && expanded.value !== agent.id) return
  if ((event.target as HTMLElement | null)?.closest('button, a, input, [role="switch"]')) return
  void toggleSetup(agent.id, event)
}
function reorder(source: string, target: string, after: boolean) {
  const from = entries.value.find(entry => entry.kind === 'agent' && entry.agent.id === source)
  const to = entries.value.find(entry => entry.kind === 'agent' && entry.agent.id === target)
  if (from?.kind !== 'agent' || to?.kind !== 'agent' || from.group !== to.group) return
  const ids = entries.value.flatMap(entry => entry.kind === 'agent' && entry.group === from.group ? [entry.agent.id] : [])
  const next = moveNavigationItem(ids, from.agent.id, to.agent.id, after)
  if (next.some((id, index) => id !== ids[index])) emit('reorderAgents', next)
}
</script>
<template>
  <SortableList class="agent-settings" keyboard @reorder="reorder">
    <template #default="{ draggedId }">
    <div class="agent-detection-result muted" role="status"><template v-if="detectedCount !== null">{{ detectedCount === 0 ? t('检测完成，未找到本机 Agent 程序') : t('检测完成，找到 {0} 个 Agent', { 0: detectedCount }) }}</template></div>
    <div class="settings-card agent-global-card" data-setting-id="agents-isolate-memory">
      <div class="settings-row">
        <div class="settings-row-copy">
          <span>{{ t('隔离外部 CLI 自动记忆') }}</span>
          <p class="muted">{{ t('启动 Claude Code / Codex 时跳过全局自动记忆写入与读取，避免跨项目上下文串味') }}</p>
        </div>
        <BSwitch
          :model-value="platformSettingsState.isolateNativeMemory"
          :label="t('隔离外部 CLI 自动记忆')"
          :disabled="!available || platformSettingsSaving"
          @update:model-value="toggleIsolateNativeMemory"
        />
      </div>
    </div>
    <template v-for="entry in entries" :key="entry.key">
      <h3 v-if="entry.kind === 'heading'" class="agent-settings-heading">
        <span>{{ entry.title }}</span>
        <span v-if="entry.title === '已检测到' && hiddenInstalledCount" class="agent-settings-heading-meta">{{ hiddenInstalledCount }} {{ t('个已隐藏') }}</span>
      </h3>
      <div
        v-else
        class="agent-setting"
        data-sort-item
        :data-expanded="expanded === entry.agent.id || undefined"
        :data-hidden="(entry.agent.supported && entry.agent.installed && isAgentDisabled(entry.agent.id)) || undefined"
        :data-group-first="entry.first || undefined"
        :data-group-last="entry.last || undefined"
        :data-sort-source="draggedId === entry.agent.id || undefined"
      >
        <div
          class="agent-setting-summary"
          :data-expandable="(entry.agent.supported && (available || expanded === entry.agent.id)) || undefined"
          @click="onSummaryClick(entry.agent, $event)"
        >
          <div class="agent-setting-identity">
            <strong class="agent-brand" :data-sort-id="entry.sortable ? entry.agent.id : undefined"
              :data-sort-group="entry.sortable ? entry.group : undefined"><AgentIcon :agent="entry.agent.id" />{{ entry.agent.name }}</strong>
            <div v-if="entry.agent.installed || entry.status" class="agent-setting-meta">
              <span v-if="entry.agent.version" :title="entry.agent.command ?? undefined">{{ entry.agent.version }}</span>
              <span v-else-if="entry.agent.installed">{{ t('版本未读取') }}</span>
              <span v-if="entry.status" class="agent-availability" :data-ready="agentCanStart(entry.agent) && entry.agent.modelCheck?.status === 'passed' || undefined">{{ entry.status }}</span>
              <span
                class="agent-health-pill"
                :data-health="diagnoseAgentHealth(entry.agent).status"
                :title="diagnoseAgentHealth(entry.agent).hint"
              >{{ diagnoseAgentHealth(entry.agent).label }}</span>
              <span v-if="entry.agent.supported && entry.agent.installed && isAgentDisabled(entry.agent.id)" class="agent-hidden-pill">{{ t('已隐藏') }}</span>
            </div>
            <div v-if="entry.agent.supported" class="agent-capability-pills" :aria-label="t('支持的能力')">
              <span v-for="badge in agentCapabilitySummary(entry.agent).badges" :key="badge" class="agent-capability-pill">{{ badge }}</span>
            </div>
          </div>
          <div v-if="entry.agent.supported || entry.agent.id === 'doubao'" class="agent-setting-actions">
            <BButton v-if="entry.agent.id === 'workbuddy'" variant="ghost" size="sm" @click.stop="emit('workbuddy')">{{ t('开放平台配置') }}</BButton>
            <BButton v-if="entry.agent.id === 'doubao'" size="sm" @click.stop="emit('doubao')">{{ t('配置与连接') }}</BButton>
            <BButton
              v-if="needsSetupAction(entry.agent)"
              size="sm"
              :disabled="!available && expanded !== entry.agent.id"
              :aria-expanded="expanded === entry.agent.id"
              :aria-controls="`${contentId}-${entry.agent.id}`"
              @click.stop="toggleSetup(entry.agent.id, $event)"
            >
              {{ setupAction(entry.agent) }}
            </BButton>
            <BTooltip
              v-if="entry.agent.supported && entry.agent.installed"
              :text="isAgentDisabled(entry.agent.id) ? t('已隐藏，开启后在新建会话、新建任务与状态栏显示') : t('在新建会话、新建任务与状态栏中显示')"
              side="top"
            >
              <span class="agent-visibility-switch" @click.stop>
                <BSwitch
                  :model-value="!isAgentDisabled(entry.agent.id)"
                  :label="t('在工作台显示 {0}', { 0: entry.agent.name })"
                  :disabled="!available || platformSettingsSaving"
                  @update:model-value="setAgentVisible(entry.agent, $event)"
                />
              </span>
            </BTooltip>
            <BButton
              v-if="entry.agent.supported"
              variant="ghost"
              size="sm"
              icon-only
              class="agent-expand-toggle"
              :aria-label="expanded === entry.agent.id ? t('收起 {0} 配置', { 0: entry.agent.name }) : t('展开 {0} 配置', { 0: entry.agent.name })"
              :title="expanded === entry.agent.id ? t('收起配置') : t('配置连接与账号')"
              :disabled="!available && expanded !== entry.agent.id"
              :aria-expanded="expanded === entry.agent.id"
              :aria-controls="`${contentId}-${entry.agent.id}`"
              :aria-keyshortcuts="entry.sortable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined"
              @click.stop="toggleSetup(entry.agent.id, $event)"
            >
              <ChevronDown aria-hidden="true" />
            </BButton>
          </div>
        </div>
        <div
          v-if="entry.agent.supported"
          :id="`${contentId}-${entry.agent.id}`"
          class="agent-settings-drawer"
          :data-open="expanded === entry.agent.id || undefined"
          :aria-hidden="expanded !== entry.agent.id || undefined"
          role="region"
          :aria-label="t('{0} 设置', { 0: entry.agent.name })"
        >
          <div class="agent-settings-content">
            <AgentSetupContent v-if="expanded === entry.agent.id" :agent="entry.agent" :available="available" open in-settings @changed="emit('changed')" @open-providers="emit('openProviders')" />
          </div>
        </div>
      </div>
    </template>
    </template>
    <template #preview="{ id }"><AgentIcon :agent="id" /><span>{{ agents.find(agent => agent.id === id)?.name }}</span></template>
  </SortableList>
</template>
