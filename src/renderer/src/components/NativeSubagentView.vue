<script setup lang="ts">
import { t } from '../i18n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BSpinner } from '@buddy-ui/vue'
import { AlertCircle, CheckCircle2, ChevronLeft, CircleSlash, RefreshCw } from '@lucide/vue'
import type { ConversationAgent } from '../../../shared/conversation-details'
import type { NativeReadInput, NativeTurnActivity } from '../../../shared/native-history'
import type { ChatItem } from '../../../shared/protocol'
import type { ConversationWorkspace } from '../conversation-workspace'
import { conversationDuration } from '../conversation-format'
import ConversationTimeline from './ConversationTimeline.vue'
import NativeTurnStatus from './NativeTurnStatus.vue'

const props = defineProps<{
  agent: ConversationAgent
  nativeContext: Omit<NativeReadInput, 'cursor'>
  workspace?: ConversationWorkspace | undefined
  ungrouped?: boolean
}>()

const emit = defineEmits<{ back: []; reference: [text: string] }>()

const items = ref<ChatItem[] | null>(null)
const detailAgent = ref<ConversationAgent | null>(null)
const loading = ref(false)
const error = ref('')
let requestGeneration = 0

const activeAgent = computed<ConversationAgent>(() => {
  if (!detailAgent.value) return props.agent
  const description = props.agent.description || detailAgent.value.description
  return {
    ...props.agent,
    ...detailAgent.value,
    ...(description ? { description } : {}),
  }
})

const running = computed(() => activeAgent.value.status === 'running')
const failed = computed(() => ['errored', 'failed'].includes(activeAgent.value.status))
const interrupted = computed(() => ['interrupted', 'cancelled', 'shutdown'].includes(activeAgent.value.status))
const completed = computed(() => activeAgent.value.status === 'completed')

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
function syncTimer() {
  if (running.value && activeAgent.value.startedAt && !timer) {
    now.value = Date.now()
    timer = setInterval(() => { now.value = Date.now() }, 1000)
  } else if ((!running.value || !activeAgent.value.startedAt) && timer) {
    clearInterval(timer)
    timer = undefined
  }
}
watch([running, () => activeAgent.value.startedAt], syncTimer, { immediate: true })
onBeforeUnmount(() => {
  requestGeneration++
  if (timer) clearInterval(timer)
})

const title = computed(() => activeAgent.value.description || activeAgent.value.path || activeAgent.value.id)
const tokenLabel = computed(() => {
  const value = activeAgent.value.tokens
  if (value === undefined) return ''
  return value >= 1e6 ? `${(value / 1e6).toFixed(1)}M tok` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k tok` : `${value} tok`
})
const durationLabel = computed(() => {
  const agent = activeAgent.value
  if (running.value && agent.startedAt) return conversationDuration(Math.max(0, now.value - agent.startedAt))
  if (agent.durationMs !== undefined) return conversationDuration(agent.durationMs)
  if (agent.startedAt && agent.completedAt) return conversationDuration(Math.max(0, agent.completedAt - agent.startedAt))
  return ''
})

const liveTurnId = computed(() => running.value ? items.value?.at(-1)?.turnId : undefined)
const liveActivity = computed<NativeTurnActivity | null>(() => {
  if (!running.value) return null
  const startedAt = activeAgent.value.startedAt ?? Date.now()
  return {
    turnId: liveTurnId.value ?? activeAgent.value.id,
    state: 'running',
    startedAt,
    updatedAt: Date.now(),
    observedAt: Date.now(),
  }
})
const liveProgress = computed(() => activeAgent.value.lastActivity
  ? { itemId: activeAgent.value.id, kind: 'tool' as const, text: activeAgent.value.lastActivity, active: true }
  : undefined)

async function load(silent = false): Promise<void> {
  if (silent && loading.value) return
  const generation = ++requestGeneration
  if (!silent || !items.value) loading.value = true
  error.value = ''
  try {
    if (!window.desktop?.nativeSubagent) throw new Error(t('需重新载入桌面应用以查看子代理过程。'))
    const result = await window.desktop.nativeSubagent({
      ...props.nativeContext,
      subagentId: props.agent.id,
    })
    if (generation !== requestGeneration) return
    detailAgent.value = result.agent
    items.value = result.items
  } catch (cause) {
    if (generation === requestGeneration) {
      error.value = cause instanceof Error
        ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        : t('读取子代理会话失败。')
    }
  } finally {
    if (generation === requestGeneration) loading.value = false
  }
}

watch([() => props.nativeContext.nativeId, () => props.agent.id], () => {
  requestGeneration++
  loading.value = false
  items.value = null
  detailAgent.value = null
  error.value = ''
  void load()
}, { immediate: true })

watch([() => props.agent.status, () => props.agent.toolUses, () => props.agent.tokens, () => props.agent.lastActivity], () => {
  if (items.value !== null) void load(true)
})
</script>

<template>
  <div class="transcript subagent-view">
    <header class="subagent-view-header">
      <BButton variant="ghost" size="sm" class="subagent-view-back" :aria-label="t('返回主会话')" @click="emit('back')">
        <ChevronLeft aria-hidden="true" />
        <span>{{ t('主会话') }}</span>
      </BButton>
      <span class="subagent-view-divider" aria-hidden="true" />
      <span class="subagent-view-status" :data-state="activeAgent.status" aria-hidden="true">
        <BSpinner v-if="running" :label="t('子代理运行中')" size="sm" />
        <CheckCircle2 v-else-if="completed" />
        <AlertCircle v-else-if="failed" />
        <CircleSlash v-else-if="interrupted" />
      </span>
      <span v-if="activeAgent.agentType" class="subagent-view-type">{{ activeAgent.agentType }}</span>
      <h2 class="subagent-view-title" :title="[title, activeAgent.model].filter(Boolean).join(' · ')">{{ title }}</h2>
      <div class="subagent-view-meta" :title="activeAgent.model || undefined">
        <span v-if="activeAgent.toolUses">{{ activeAgent.toolUses }} {{ t('工具') }}</span>
        <span v-if="tokenLabel">{{ tokenLabel }}</span>
        <time v-if="durationLabel">{{ durationLabel }}</time>
      </div>
      <BButton variant="ghost" size="sm" icon-only class="subagent-view-refresh" :disabled="loading" :aria-label="t('刷新子代理会话')" :title="t('刷新')" @click="load()">
        <RefreshCw aria-hidden="true" />
      </BButton>
    </header>

    <div v-if="loading && !items" class="subagent-view-loading">
      <BSpinner :label="t('正在读取子代理对话')" size="sm" />
      <span>{{ t('正在读取子代理对话…') }}</span>
    </div>
    <div v-else-if="error" class="subagent-view-error" role="alert">
      <p>{{ error }}</p>
      <BButton size="sm" @click="load()">{{ t('重试') }}</BButton>
    </div>
    <template v-else-if="items?.length">
      <ConversationTimeline
        :items="items"
        :scope="`subagent-view:${nativeContext.nativeId}:${agent.id}`"
        :agent-id="nativeContext.agentId"
        :live-turn-id="liveTurnId"
        :native-context="nativeContext"
        :workspace="workspace"
        :ungrouped="ungrouped"
        @reference="emit('reference', $event)"
      />
      <NativeTurnStatus
        v-if="liveActivity"
        :activity="liveActivity"
        :progress="liveProgress"
        :agent-name="activeAgent.agentType || t('子代理')"
      />
    </template>
    <p v-else class="muted">{{ t('该子代理暂无可显示的对话记录。') }}</p>
  </div>
</template>

<style scoped>
.subagent-view-header {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 5px 8px;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-card);
  background: var(--au-surface);
}
.subagent-view-back {
  flex: none;
  padding-inline: 6px;
}
.subagent-view-divider {
  width: 1px;
  height: 16px;
  flex: none;
  background: var(--au-line);
}
.subagent-view-refresh {
  flex: none;
  color: var(--au-text-secondary);
}
.subagent-view-refresh .lucide {
  width: 14px;
  height: 14px;
}
.subagent-view-status {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--au-text-secondary);
}
.subagent-view-status .lucide {
  width: 15px;
  height: 15px;
}
.subagent-view-status[data-state='completed'] {
  color: var(--au-success, var(--au-accent));
}
.subagent-view-status[data-state='errored'],
.subagent-view-status[data-state='failed'] {
  color: var(--au-danger);
}
.subagent-view-type {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
}
.subagent-view-title {
  margin: 0;
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 550;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.subagent-view-meta {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 8px;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
@media (max-width: 767px) {
  .subagent-view-header {
    flex-wrap: wrap;
  }
  .subagent-view-meta {
    width: 100%;
    padding-inline-start: 6px;
  }
}
.subagent-view-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--au-text-secondary);
  font-size: 13px;
  padding: 12px 0;
}
.subagent-view-error {
  color: var(--au-danger);
  font-size: 13px;
}
.subagent-view-error p {
  margin: 0 0 8px;
}
</style>
