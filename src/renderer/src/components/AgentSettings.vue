<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { BButton } from '@buddy-ui/vue'
import { ChevronDown } from '@lucide/vue'
import type { AgentId, AgentInfo } from '../../../shared/protocol'
import { INSTALLABLE_AGENTS } from '../../../shared/agent-install'
import { agentCanStart, agentSetupStep } from '../../../shared/agent-setup'
import { agentCapabilitySummary, diagnoseAgentHealth } from '../../../shared/platform-governance'
import AgentIcon from './AgentIcon.vue'
import AgentSetupContent from './AgentSetupContent.vue'
import SortableList from './SortableList.vue'
import { moveNavigationItem } from '../session-navigation'
const props = defineProps<{ agents: AgentInfo[]; available: boolean; detectedCount: number | null }>()
const emit = defineEmits<{ changed: []; workbuddy: []; doubao: []; reorderAgents: [ids: readonly AgentId[]] }>()
const expanded = ref<AgentId>()
const contentId = useId()
const entries = computed(() => {
  const groups = [
    { title: '已检测到', agents: props.agents.filter(agent => agent.supported && agent.installed) },
    { title: '未检测到', agents: props.agents.filter(agent => agent.supported && !agent.installed) },
    { title: '开放平台', agents: props.agents.filter(agent => !agent.supported && agent.id === 'doubao') },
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
    return agent.nativeAccount?.state === 'signed-in' || agent.accountConnected ? '已登录' : ''
  }
  return step.label
}
function setupAction(agent: AgentInfo) {
  const step = agentSetupStep(agent)
  if (step.kind === 'login' || step.kind === 'repair') return step.action
  if (agentCanStart(agent)) return '连接与账号'
  if (!agent.installed && agent.installation?.state !== 'installing' && INSTALLABLE_AGENTS.includes(agent.id)) return '安装或选择程序'
  return step.action
}
async function toggleSetup(id: AgentId, event: MouseEvent) {
  const trigger = event.currentTarget as HTMLButtonElement
  expanded.value = expanded.value === id ? undefined : id
  await nextTick()
  trigger.scrollIntoView({ block: 'nearest' })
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
    <div class="agent-detection-result muted" role="status"><template v-if="detectedCount !== null">{{ detectedCount === 0 ? '检测完成，未找到本机 Agent 程序' : `检测完成，找到 ${detectedCount} 个 Agent` }}</template></div>
    <template v-for="entry in entries" :key="entry.key">
      <h3 v-if="entry.kind === 'heading'">{{ entry.title }}</h3>
      <div v-else class="agent-setting" data-sort-item :data-group-first="entry.first || undefined" :data-group-last="entry.last || undefined" :data-sort-source="draggedId === entry.agent.id || undefined">
        <div class="agent-setting-summary">
          <div class="agent-setting-identity">
            <strong class="agent-brand" :data-sort-id="entry.sortable ? entry.agent.id : undefined"
              :data-sort-group="entry.sortable ? entry.group : undefined"><AgentIcon :agent="entry.agent.id" />{{ entry.agent.name }}</strong>
            <div v-if="entry.agent.installed || entry.status" class="agent-setting-meta">
              <span v-if="entry.agent.version" :title="entry.agent.command ?? undefined">{{ entry.agent.version }}</span>
              <span v-else-if="entry.agent.installed">版本未读取</span>
              <span v-if="entry.status" class="agent-availability" :data-ready="agentCanStart(entry.agent) && entry.agent.modelCheck?.status === 'passed' || undefined">{{ entry.status }}</span>
              <span
                class="agent-health-pill"
                :data-health="diagnoseAgentHealth(entry.agent).status"
                :title="diagnoseAgentHealth(entry.agent).hint"
              >{{ diagnoseAgentHealth(entry.agent).label }}</span>
            </div>
            <div v-if="entry.agent.supported" class="agent-capability-pills" aria-label="支持的能力">
              <span v-for="badge in agentCapabilitySummary(entry.agent).badges" :key="badge" class="agent-capability-pill">{{ badge }}</span>
            </div>
          </div>
          <div v-if="entry.agent.supported || entry.agent.id === 'doubao'" class="agent-setting-actions">
            <BButton v-if="entry.agent.supported" size="sm" :disabled="!available && expanded !== entry.agent.id" :aria-expanded="expanded === entry.agent.id" :aria-controls="`${contentId}-${entry.agent.id}`"
              :aria-keyshortcuts="entry.sortable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined" @click="toggleSetup(entry.agent.id, $event)">
              {{ setupAction(entry.agent) }}<ChevronDown aria-hidden="true" />
            </BButton>
            <BButton v-if="entry.agent.id === 'workbuddy'" variant="ghost" size="sm" @click="emit('workbuddy')">开放平台配置</BButton>
            <BButton v-if="entry.agent.id === 'doubao'" size="sm" @click="emit('doubao')">配置与连接</BButton>
          </div>
        </div>
        <div v-if="entry.agent.supported" v-show="expanded === entry.agent.id" :id="`${contentId}-${entry.agent.id}`" class="agent-settings-content" role="region" :aria-label="`${entry.agent.name} 设置`">
          <AgentSetupContent v-if="expanded === entry.agent.id" :agent="entry.agent" :available="available" open in-settings @changed="emit('changed')" />
        </div>
      </div>
    </template>
    </template>
    <template #preview="{ id }"><AgentIcon :agent="id" /><span>{{ agents.find(agent => agent.id === id)?.name }}</span></template>
  </SortableList>
</template>
