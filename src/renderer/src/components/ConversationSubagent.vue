<script setup lang="ts">
import { t } from '../i18n'
import { computed, defineAsyncComponent, inject, onBeforeUnmount, provide, ref, watch, type InjectionKey } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSpinner } from '@buddy-ui/vue'
import { AlertCircle, ArrowUpRight, Bot, CheckCircle2, ChevronDown, CircleSlash, RefreshCw } from '@lucide/vue'
import type { ConversationAgent } from '../../../shared/conversation-details'
import type { ChatItem } from '../../../shared/protocol'
import { conversationDuration } from '../conversation-format'
import { useConversationDisclosure } from '../conversation-disclosure'
import { nativeImageContextKey } from '../native-image-context'
import { conversationWorkspaceKey } from '../conversation-workspace'
import { openSubagentViewKey } from '../subagent-view'
import MarkdownMessage from './MarkdownMessage.vue'

const subagentDepthKey: InjectionKey<number> = Symbol('subagent-depth')
const AsyncConversationTimeline = defineAsyncComponent(() => import('./ConversationTimeline.vue'))

const props = withDefaults(defineProps<{
  agent: ConversationAgent
  identity: string
  compact?: boolean
}>(), { compact: false })

const depth = inject(subagentDepthKey, 0)
provide(subagentDepthKey, depth + 1)

const nativeContext = inject(nativeImageContextKey, undefined)
const workspace = inject(conversationWorkspaceKey, undefined)
const openSubagentView = inject(openSubagentViewKey, undefined)

const expanded = useConversationDisclosure(() => `subagent:${props.identity}`)
const promptExpanded = ref(false)
const transcriptExpanded = useConversationDisclosure(() => `subagent-transcript:${props.identity}`)

const transcriptItems = ref<ChatItem[] | null>(null)
const transcriptAgent = ref<ConversationAgent | null>(null)
const loadingTranscript = ref(false)
const transcriptError = ref('')
let requestGeneration = 0

const activeAgent = computed<ConversationAgent>(() => {
  if (!transcriptAgent.value) return props.agent
  const description = props.agent.description || transcriptAgent.value.description
  const prompt = props.agent.prompt || transcriptAgent.value.prompt
  return {
    ...props.agent,
    ...transcriptAgent.value,
    ...(description ? { description } : {}),
    ...(prompt ? { prompt } : {}),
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
const statusIcon = computed(() => failed.value ? AlertCircle : interrupted.value ? CircleSlash : completed.value ? CheckCircle2 : Bot)
const statusText = computed(() => ({
  running: t('运行中'),
  unconfirmed: t('待确认'),
  completed: t('已完成'),
  errored: t('失败'),
  failed: t('失败'),
  interrupted: t('已停止'),
  shutdown: t('已关闭'),
  pendingInit: t('初始化中'),
}[activeAgent.value.status] ?? ''))

const canLoadTranscript = computed(() =>
  depth < 3
  && !!activeAgent.value.hasTranscript
  && !!nativeContext?.value?.nativeId
  && nativeContext.value.agentId === 'claude'
  && /^[a-zA-Z0-9_-]{1,128}$/.test(activeAgent.value.id),
)

const hasExpandableBody = computed(() =>
  canLoadTranscript.value || !!activeAgent.value.prompt || !!activeAgent.value.message || !!activeAgent.value.model,
)

async function loadTranscript(silent = false): Promise<void> {
  const ctx = nativeContext?.value
  if (!canLoadTranscript.value || !ctx) return
  if (silent && loadingTranscript.value) return
  const generation = ++requestGeneration
  if (!silent || !transcriptItems.value) loadingTranscript.value = true
  transcriptError.value = ''
  try {
    if (!window.desktop?.nativeSubagent) throw new Error(t('需重新载入桌面应用以查看子代理过程。'))
    const result = await window.desktop.nativeSubagent({ ...ctx, subagentId: activeAgent.value.id })
    if (generation !== requestGeneration) return
    transcriptAgent.value = result.agent
    transcriptItems.value = result.items
  } catch (cause) {
    if (generation === requestGeneration) {
      transcriptError.value = cause instanceof Error
        ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
        : t('读取子代理过程失败。')
    }
  } finally {
    if (generation === requestGeneration) loadingTranscript.value = false
  }
}

watch(transcriptExpanded, open => {
  if (open && !transcriptItems.value && canLoadTranscript.value) void loadTranscript()
}, { immediate: true })

watch([() => props.agent.id, () => props.agent.status, () => props.agent.toolUses, () => props.agent.tokens, () => props.agent.lastActivity], (next, prev) => {
  if (prev && next[0] !== prev[0]) {
    requestGeneration++
    loadingTranscript.value = false
    transcriptItems.value = null
    transcriptAgent.value = null
    transcriptError.value = ''
  }
  if (expanded.value && transcriptExpanded.value && canLoadTranscript.value) void loadTranscript(true)
})

function toggleExpanded() {
  if (!hasExpandableBody.value) return
  expanded.value = !expanded.value
  if (expanded.value && canLoadTranscript.value && !activeAgent.value.message && !transcriptExpanded.value) {
    transcriptExpanded.value = true
  }
}
</script>

<template>
  <section
    class="conversation-subagent"
    :data-state="activeAgent.status"
    :data-compact="compact || undefined"
    :data-expanded="expanded || undefined"
    :aria-label="t('子代理 {0}', { 0: title })"
  >
    <div class="subagent-header-row">
      <button
        type="button"
        class="subagent-header"
        :disabled="!hasExpandableBody"
        :aria-expanded="hasExpandableBody ? expanded : undefined"
        @click="toggleExpanded"
      >
        <span class="subagent-status-icon" :data-state="activeAgent.status" aria-hidden="true">
          <BSpinner v-if="running" :label="t('子代理运行中')" size="sm" />
          <component :is="statusIcon" v-else />
        </span>
        <span v-if="activeAgent.agentType" class="subagent-type">{{ activeAgent.agentType }}</span>
        <span class="subagent-title" :title="title">{{ title }}</span>
        <span class="subagent-metrics">
          <span v-if="activeAgent.background && running" class="subagent-tag">{{ t('后台') }}</span>
          <span v-if="activeAgent.toolUses">{{ activeAgent.toolUses }} {{ t('工具') }}</span>
          <span v-if="tokenLabel">{{ tokenLabel }}</span>
          <time v-if="durationLabel">{{ durationLabel }}</time>
          <span v-else-if="statusText && !completed">{{ statusText }}</span>
        </span>
        <ChevronDown v-if="hasExpandableBody" class="subagent-chevron" aria-hidden="true" />
      </button>
      <BButton
        v-if="openSubagentView && canLoadTranscript"
        variant="ghost"
        size="sm"
        icon-only
        class="subagent-open-full"
        :aria-label="t('在主视图查看该子代理')"
        :title="t('切换到子代理视图')"
        @click="openSubagentView(activeAgent.id)"
      >
        <ArrowUpRight aria-hidden="true" />
      </BButton>
    </div>

    <p v-if="running && activeAgent.lastActivity" class="subagent-activity">{{ activeAgent.lastActivity }}</p>

    <div v-if="expanded && hasExpandableBody" class="subagent-body">
      <div v-if="activeAgent.model || (activeAgent.spawnDepth && activeAgent.spawnDepth > 1)" class="subagent-meta">
        <span v-if="activeAgent.model">{{ activeAgent.model }}</span>
        <span v-if="activeAgent.spawnDepth && activeAgent.spawnDepth > 1">{{ t('层级') }} {{ activeAgent.spawnDepth }}</span>
      </div>

      <BDisclosureGroup v-if="activeAgent.prompt" v-model:open="promptExpanded" variant="plain" :label="t('委派任务')" class="subagent-prompt">
        <BScrollArea :label="t('委派任务内容')" class="subagent-prompt-scroll">
          <div class="subagent-prompt-text">{{ activeAgent.prompt }}</div>
        </BScrollArea>
      </BDisclosureGroup>

      <div v-if="activeAgent.message" class="subagent-result">
        <MarkdownMessage :text="activeAgent.message" />
      </div>

      <div v-if="canLoadTranscript" class="subagent-transcript-section">
        <div class="subagent-transcript-bar">
          <BDisclosureGroup
            v-model:open="transcriptExpanded"
            variant="plain"
            :label="transcriptItems ? t('子代理过程（{0} 条记录）', { 0: transcriptItems.length }) : t('查看子代理过程')"
            class="subagent-transcript-disclosure"
          >
            <div v-if="loadingTranscript && !transcriptItems" class="subagent-transcript-loading">
              <BSpinner :label="t('正在读取子代理过程')" size="sm" />
              <span>{{ t('正在读取子代理过程…') }}</span>
            </div>
            <p v-else-if="transcriptError" class="subagent-transcript-error" role="alert">
              {{ transcriptError }}
              <BButton variant="ghost" size="sm" @click="loadTranscript()">{{ t('重试') }}</BButton>
            </p>
            <BScrollArea v-else-if="transcriptItems?.length" :label="t('子代理对话过程')" class="subagent-transcript-scroll">
              <div class="subagent-transcript-inner">
                <AsyncConversationTimeline
                  :items="transcriptItems"
                  :scope="`${identity}:subagent:${activeAgent.id}`"
                  :agent-id="nativeContext?.agentId"
                  :native-context="nativeContext"
                  :workspace="workspace"
                />
              </div>
            </BScrollArea>
            <p v-else-if="transcriptItems" class="subagent-transcript-empty">{{ t('暂无子代理记录。') }}</p>
          </BDisclosureGroup>
          <BButton
            v-if="transcriptExpanded && (running || transcriptItems)"
            variant="ghost"
            size="sm"
            class="subagent-refresh"
            :disabled="loadingTranscript"
            :aria-label="t('刷新子代理过程')"
            @click="loadTranscript()"
          >
            <RefreshCw aria-hidden="true" />
          </BButton>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.conversation-subagent {
  min-width: 0;
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius-card);
  background: var(--au-surface);
  color: var(--au-text);
  font-size: 13px;
}
.conversation-subagent[data-state='running'] {
  border-color: color-mix(in srgb, var(--au-accent) 42%, var(--au-line));
}
.conversation-subagent[data-state='errored'],
.conversation-subagent[data-state='failed'] {
  border-color: color-mix(in srgb, var(--au-danger) 45%, var(--au-line));
}
.subagent-header-row {
  display: flex;
  align-items: center;
  min-width: 0;
}
.subagent-header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  padding: 9px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: var(--au-radius-card);
}
.subagent-open-full {
  flex: none;
  margin-inline-end: 6px;
  color: var(--au-text-secondary);
}
.subagent-open-full .lucide {
  width: 14px;
  height: 14px;
}
.subagent-header:disabled {
  cursor: default;
}
.subagent-header:not(:disabled):hover {
  background: color-mix(in srgb, var(--au-text) 4%, transparent);
}
.subagent-status-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--au-text-secondary);
}
.subagent-status-icon .lucide {
  width: 15px;
  height: 15px;
}
.subagent-status-icon[data-state='completed'] {
  color: var(--au-success, var(--au-accent));
}
.subagent-status-icon[data-state='errored'],
.subagent-status-icon[data-state='failed'] {
  color: var(--au-danger);
}
.subagent-type {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--au-surface-muted, color-mix(in srgb, var(--au-text) 7%, transparent));
  color: var(--au-text-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
}
.subagent-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}
.subagent-metrics {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 8px;
  color: var(--au-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.subagent-tag {
  padding: 0 5px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--au-accent) 12%, transparent);
  color: var(--au-accent);
  font-size: 12px;
  line-height: 18px;
}
.subagent-chevron {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--au-text-secondary);
  transition: transform 150ms ease;
}
.conversation-subagent[data-expanded] .subagent-chevron {
  transform: rotate(180deg);
}
.subagent-activity {
  margin: 0;
  padding: 0 12px 9px 36px;
  color: var(--au-text-secondary);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.subagent-body {
  display: grid;
  gap: 10px;
  padding: 10px 12px 12px;
  border-top: 1px solid var(--au-line);
  min-width: 0;
}
.subagent-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  color: var(--au-text-secondary);
  font-size: 12px;
}
.subagent-prompt-scroll {
  max-height: 220px;
}
.subagent-prompt-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--au-text-secondary);
  font-size: 12px;
  line-height: 1.55;
}
.subagent-result {
  min-width: 0;
  padding: 8px 10px;
  border-radius: var(--au-radius-small);
  background: var(--au-bg);
  font-size: 13px;
}
.subagent-transcript-bar {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
}
.subagent-transcript-disclosure {
  flex: 1;
  min-width: 0;
}
.subagent-refresh {
  flex: none;
  color: var(--au-text-secondary);
}
.subagent-refresh .lucide {
  width: 13px;
  height: 13px;
}
.subagent-transcript-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  color: var(--au-text-secondary);
  font-size: 12px;
}
.subagent-transcript-error {
  margin: 4px 0;
  color: var(--au-danger);
  font-size: 12px;
}
.subagent-transcript-empty {
  margin: 4px 0;
  color: var(--au-text-secondary);
  font-size: 12px;
}
.subagent-transcript-scroll {
  max-height: 460px;
  margin-top: 6px;
  border-left: 2px solid color-mix(in srgb, var(--au-accent) 35%, var(--au-line));
  padding-left: 12px;
}
.subagent-transcript-inner {
  padding-block: 4px;
  min-width: 0;
}
@media (max-width: 767px) {
  .subagent-header {
    flex-wrap: wrap;
    padding: 9px 10px;
    gap: 6px;
  }
  .subagent-metrics {
    width: 100%;
    padding-left: 24px;
  }
  .subagent-activity {
    padding: 0 10px 8px 32px;
  }
  .subagent-body {
    padding: 8px 10px 10px;
  }
}
</style>
