<script setup lang="ts">
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import AgentBenchmarkPanel from './AgentBenchmarkPanel.vue'
import BlindReviewPanel from './BlindReviewPanel.vue'
import IssueInboxPanel from './IssueInboxPanel.vue'
import MultiAgentComparePanel from './MultiAgentComparePanel.vue'
import WorktreeManagerPanel from './WorktreeManagerPanel.vue'
import { AlertTriangle, Check, ChevronRight, Menu, Send, X } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSearchField, BSegmentedControl, BSelectButton, BTextField } from '@buddy-ui/vue'
import type { ChatItem, Snapshot } from '../../../shared/protocol'
import { sessionActive, type PendingWork } from '../../../shared/tasks'
import { canHandoff, searchWork, workEntries, type WorkEntry } from '../work-overview'
import { platformBudgetState, refreshPlatformBudget } from '../platform-governance'
import { useAppToast } from '../toast'
import EmptyStateIllustration from './EmptyStateIllustration.vue'

const props = defineProps<{ snapshot: Snapshot; available: boolean; connectionError: string }>()
const emit = defineEmits<{
  openSession: [id: string]; openTask: [id: string]; openPending: [item: PendingWork]
  openResult: [id: string, runId?: string]
  handoff: [id: string]
  create: [projectId: string]; navigation: []; changed: []
}>()

const toast = useAppToast()
const viewMode = ref<'cards' | 'monitor' | 'inbox' | 'blind-review' | 'compare' | 'worktrees' | 'benchmarks'>('cards')
const comparePrefill = ref<{ projectId: string; title: string; prompt: string } | null>(null)
function sendReviewToCompare(payload: { projectId: string; title: string; prompt: string }) {
  comparePrefill.value = payload
  viewMode.value = 'compare'
}
function openMode(mode: 'cards' | 'monitor' | 'inbox' | 'blind-review' | 'compare' | 'worktrees' | 'benchmarks') {
  viewMode.value = mode
}
const project = ref('all'), agent = ref('all'), query = ref('')
const busy = reactive(new Set<string>()), error = ref('')
const expanded = reactive<Record<string, boolean>>({})
const monitorFeeds = reactive<Record<string, ChatItem[]>>({})
const monitorDrafts = reactive<Record<string, string>>({})
const root = ref<HTMLElement>(), scroll = ref<InstanceType<typeof BScrollArea>>()
let returnPosition: { top: number; sessionId: string; action: string } | null = null
let monitorTimer: ReturnType<typeof setInterval> | undefined

function remember(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-overview-action]')
  const row = button?.closest<HTMLElement>('[data-session-id]')
  if (button && row) returnPosition = { top: scroll.value?.viewport?.scrollTop ?? 0, sessionId: row.dataset.sessionId!, action: button.dataset.overviewAction! }
}
async function restore() {
  await nextTick()
  if (!root.value?.getClientRects().length || !returnPosition) return
  const row = [...root.value.querySelectorAll<HTMLElement>('[data-session-id]')].find(row => row.dataset.sessionId === returnPosition!.sessionId)
  const button = [...(row?.querySelectorAll<HTMLButtonElement>('[data-overview-action]') ?? [])].find(button => button.dataset.overviewAction === returnPosition!.action && !button.disabled)
    ?? row?.querySelector<HTMLElement>('.overview-title')
  ;(button ?? root.value).focus({ preventScroll: true })
  scroll.value?.scrollTo({ top: returnPosition.top })
}
defineExpose({ restore, openMode })

const entries = computed(() => workEntries(props.snapshot).filter(entry => (project.value === 'all' || entry.session.projectId === project.value)
  && (agent.value === 'all' || entry.session.agentId === agent.value) && searchWork(entry, query.value)))
const groups = computed(() => [
  { key: 'attention', title: '需要处理' }, { key: 'running', title: '正在执行' },
  { key: 'queued', title: '等待执行' }, { key: 'recent', title: '最近工作' },
].map(group => ({ ...group, entries: entries.value.filter(entry => entry.group === group.key) })).filter(group => group.entries.length))
const monitorEntries = computed(() => {
  const active = entries.value.filter(entry => sessionActive(entry.session.state) || entry.group === 'attention')
  return (active.length ? active : entries.value).slice(0, 4)
})
const hasFilters = computed(() => !!query.value.trim() || project.value !== 'all' || agent.value !== 'all')
const showEmptyIllustration = computed(() => props.available && !props.connectionError && !hasFilters.value && !groups.value.length)
const agents = computed(() => props.snapshot.agents.filter(agent => props.snapshot.sessions.some(session => !session.archived && session.agentId === agent.id)))

async function refreshMonitorFeeds() {
  if (viewMode.value !== 'monitor' || !window.desktop) return
  for (const entry of monitorEntries.value) {
    try {
      const detail = await window.desktop.session(entry.session.id)
      monitorFeeds[entry.session.id] = detail.items.filter(i => i.kind !== 'thinking').slice(-6)
    } catch {}
  }
}

watch([viewMode, monitorEntries], () => {
  clearInterval(monitorTimer)
  if (viewMode.value === 'monitor') {
    void refreshMonitorFeeds()
    monitorTimer = setInterval(() => { void refreshMonitorFeeds() }, 2000)
  }
}, { immediate: true })

onMounted(() => { void refreshPlatformBudget() })
onUnmounted(() => { clearInterval(monitorTimer) })

async function stop(id: string) {
  if (!props.available || busy.has(id) || !window.desktop) return
  busy.add(id); error.value = ''
  try { await window.desktop.stop(id); emit('changed') }
  catch (cause) { error.value = cause instanceof Error ? cause.message : '暂时无法停止任务。' }
  finally { busy.delete(id) }
}

function inlineApproval(item: PendingWork | undefined) {
  if (!item || item.kind !== 'approval' || !item.request || item.request.kind !== 'approval' || !item.request.requestId) return null
  return item.request
}

async function answerInline(sessionId: string, requestId: string, allowed: boolean) {
  if (!props.available || !window.desktop || busy.has(requestId)) return
  busy.add(requestId); error.value = ''
  try {
    await window.desktop.answer({ sessionId, requestId, allowed })
    toast.notify({ title: allowed ? '已允许审批请求' : '已拒绝审批请求', tone: allowed ? 'success' : 'info', duration: 2500 })
    emit('changed')
    if (viewMode.value === 'monitor') void refreshMonitorFeeds()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '审批操作失败，请进入会话处理。'
  } finally {
    busy.delete(requestId)
  }
}

async function sendQuickFollowup(sessionId: string) {
  const text = (monitorDrafts[sessionId] ?? '').trim()
  if (!text || !props.available || !window.desktop || busy.has(`send:${sessionId}`)) return
  busy.add(`send:${sessionId}`); error.value = ''
  try {
    await window.desktop.send(sessionId, text)
    monitorDrafts[sessionId] = ''
    emit('changed')
    void refreshMonitorFeeds()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '发送失败。'
  } finally {
    busy.delete(`send:${sessionId}`)
  }
}

function pendingLabel(item: PendingWork) {
  return item.kind === 'code-review' ? '复审批注' : item.kind === 'review' ? '验收结果'
    : item.kind === 'approval' && item.request?.kind === 'question' ? '回答问题' : item.kind === 'approval' ? '处理确认' : '查看失败'
}
function openPending(item: PendingWork) {
  if (item.kind === 'review') emit('openResult', item.sessionId, props.snapshot.latestRuns?.find(run => run.sessionId === item.sessionId)?.id)
  else emit('openPending', item)
}
function requestLabel(item: PendingWork) {
  return item.kind === 'approval' && item.request ? [item.request.title, item.request.target].filter(Boolean).join(' · ') : pendingLabel(item)
}
function summary(entry: WorkEntry) {
  if (entry.activity) return entry.activity.label
  const request = entry.pending.find(item => item.kind === 'approval' && item.request)
  if (request) return requestLabel(request)
  return entry.queue && ['queued', 'blocked', 'interrupted', 'failed'].includes(entry.queue.state) ? entry.queue.reason : ''
}
function isFailure(entry: WorkEntry) {
  return entry.session.state === 'error' || entry.run?.status === 'failed' || entry.queue?.state === 'failed'
}
function formatRelativeTime(timestamp: number) {
  if (!timestamp) return ''
  const diffMs = Math.max(0, Date.now() - timestamp)
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days === 1) return '昨天'
  if (days < 7) return `${days} 天前`
  const date = new Date(timestamp)
  return `${date.getMonth() + 1}/${date.getDate()}`
}
function hasSecondaryRecentActions(entry: WorkEntry) {
  return Boolean((entry.run && !sessionActive(entry.session.state)) || entry.queue || entry.task)
}
function onCardClick(entry: WorkEntry, event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('button, a, input, textarea, details, summary, [role="button"]')) return
  if (window.getSelection()?.toString()) return
  if (entry.group === 'attention' && entry.pending[0]) openPending(entry.pending[0])
  else emit('openSession', entry.session.id)
}
</script>
<template>
  <section ref="root" class="work-overview" aria-label="工作总览" tabindex="-1" @click.capture="remember">
    <header class="overview-heading">
      <ActionButton class="mobile-only" variant="ghost" label="打开会话导航" shortcut="toggleNavigation" @click="emit('navigation')"><Menu aria-hidden="true" /></ActionButton>
      <h1>总览</h1>
      <BSegmentedControl
        v-model="viewMode"
        label="总览视图"
        :options="[
          { value: 'cards', label: '工作卡片' },
          { value: 'monitor', label: '并行监控' },
          { value: 'inbox', label: '收件箱' },
          { value: 'blind-review', label: '盲审讨论' },
          { value: 'compare', label: '多 Agent 对比' },
          { value: 'worktrees', label: 'Worktree' },
          { value: 'benchmarks', label: '效能基准' },
        ]"
      />
      <BButton @click="emit('create', project === 'all' ? '' : project)">新会话</BButton>
    </header>

    <div v-if="platformBudgetState && (platformBudgetState.dailyExceeded || platformBudgetState.monthlyExceeded)" class="overview-budget-alert" role="status">
      <AlertTriangle aria-hidden="true" />
      <span>
        已触发费用预算预警：今日 ${{ platformBudgetState.dailySpendUsd.toFixed(2) }}
        <template v-if="platformBudgetState.dailyLimitUsd !== null"> / 上限 ${{ platformBudgetState.dailyLimitUsd }}</template>
        · 近30日 ${{ platformBudgetState.monthlySpendUsd.toFixed(2) }}
        <template v-if="platformBudgetState.monthlyLimitUsd !== null"> / 上限 ${{ platformBudgetState.monthlyLimitUsd }}</template>
      </span>
    </div>

    <p v-if="connectionError || error" role="alert" class="inspection-error">{{ connectionError || error }}</p>

    <template v-if="viewMode === 'inbox'">
      <IssueInboxPanel :snapshot="snapshot" :available="available" @open-task="emit('openTask', $event)" @changed="emit('changed')" />
    </template>

    <template v-else-if="viewMode === 'blind-review'">
      <BlindReviewPanel :snapshot="snapshot" :available="available" @open-session="emit('openSession', $event)" @open-task="emit('openTask', $event)" @send-to-compare="sendReviewToCompare" @changed="emit('changed')" />
    </template>

    <template v-else-if="viewMode === 'compare'">
      <MultiAgentComparePanel :snapshot="snapshot" :available="available" :prefill="comparePrefill" @open-session="emit('openSession', $event)" @changed="emit('changed')" />
    </template>

    <template v-else-if="viewMode === 'worktrees'">
      <WorktreeManagerPanel :snapshot="snapshot" :available="available" @open-session="emit('openSession', $event)" @changed="emit('changed')" />
    </template>

    <template v-else-if="viewMode === 'benchmarks'">
      <AgentBenchmarkPanel :snapshot="snapshot" />
    </template>

    <template v-else>
      <div class="overview-filters">
        <BSelectButton v-model="project" label="总览项目" :options="[{ value: 'all', label: '所有项目' }, ...snapshot.projects.map(project => ({ value: project.id, label: project.name }))]" />
        <BSelectButton v-model="agent" label="总览 Agent" :options="[{ value: 'all', label: '所有 Agent' }, ...agents.map(agent => ({ value: agent.id, label: agent.name }))]" />
        <BSearchField v-model="query" label="搜索工作" hidden-label placeholder="搜索任务、会话或项目" />
      </div>

      <BScrollArea v-if="viewMode === 'monitor'" label="并行监控流" class="overview-scroll">
        <p v-if="!monitorEntries.length" class="muted overview-empty">当前没有可监控的会话。</p>
        <div v-else class="monitor-grid">
          <article v-for="entry in monitorEntries" :key="entry.session.id" class="monitor-pane settings-card" :data-session-id="entry.session.id">
            <header class="monitor-pane-head">
              <div>
                <BButton variant="ghost" class="overview-title" @click="emit('openSession', entry.session.id)">{{ entry.title }}</BButton>
                <span class="overview-meta-inline muted"><AgentIcon :agent="entry.session.agentId" /><span>{{ entry.project }} · {{ entry.agent }}</span></span>
              </div>
              <span class="overview-state" :data-attention="entry.group === 'attention' || undefined" :data-failure="isFailure(entry) || undefined">{{ entry.state }}</span>
            </header>
            <div class="monitor-feed">
              <p v-if="summary(entry)" class="overview-activity" :data-kind="entry.activity?.kind">{{ summary(entry) }}</p>
              <div v-for="item in monitorFeeds[entry.session.id] ?? []" :key="item.id" class="monitor-item" :data-kind="item.kind">
                <span class="monitor-item-role">{{ item.kind === 'user' ? '用户' : item.kind === 'assistant' ? entry.agent : item.title || item.kind }}</span>
                <p>{{ (item.text || item.tool?.summary || item.title || '').slice(0, 220) }}</p>
              </div>
            </div>
            <div v-if="inlineApproval(entry.pending[0])" class="monitor-inline-approval">
              <span>{{ requestLabel(entry.pending[0]!) }}</span>
              <div>
                <BButton size="sm" variant="primary" :disabled="!available || busy.has(inlineApproval(entry.pending[0])!.requestId)" @click="answerInline(entry.session.id, inlineApproval(entry.pending[0])!.requestId, true)"><Check aria-hidden="true" />允许</BButton>
                <BButton size="sm" variant="ghost" :disabled="!available || busy.has(inlineApproval(entry.pending[0])!.requestId)" @click="answerInline(entry.session.id, inlineApproval(entry.pending[0])!.requestId, false)"><X aria-hidden="true" />拒绝</BButton>
              </div>
            </div>
            <form class="monitor-followup" @submit.prevent="sendQuickFollowup(entry.session.id)">
              <BTextField
                :model-value="monitorDrafts[entry.session.id] ?? ''"
                label="快捷追问"
                hidden-label
                :placeholder="sessionActive(entry.session.state) ? '运行中…' : '输入快捷追问或下一步指令'"
                :disabled="!available || sessionActive(entry.session.state)"
                @update:model-value="monitorDrafts[entry.session.id] = $event"
              />
              <BButton v-if="sessionActive(entry.session.state)" size="sm" variant="ghost" type="button" :disabled="busy.has(entry.session.id)" @click="stop(entry.session.id)">停止</BButton>
              <BButton v-else size="sm" type="submit" :disabled="!available || !(monitorDrafts[entry.session.id] ?? '').trim()"><Send aria-hidden="true" /></BButton>
            </form>
          </article>
        </div>
      </BScrollArea>

      <BScrollArea v-else ref="scroll" label="各 Agent 的工作" class="overview-scroll" :class="{ 'overview-scroll-illustrated': showEmptyIllustration }">
        <div v-if="!groups.length" :class="showEmptyIllustration ? 'illustrated-empty-state' : 'muted overview-empty'">
          <EmptyStateIllustration v-if="showEmptyIllustration" scene="workOverview" />
          <p>{{ hasFilters ? '没有匹配的工作。' : '选择项目和 Agent，开始第一项工作。' }}</p>
        </div>
        <section v-for="group in groups" :key="group.key" class="overview-group" :data-group="group.key" :aria-label="group.title">
          <h2 class="overview-group-title">
            <span v-if="group.key === 'attention' || group.key === 'running'" class="overview-group-dot" :data-group="group.key" aria-hidden="true" />
            <span>{{ group.title }}</span>
            <span class="overview-group-count">{{ group.entries.length }}</span>
          </h2>

          <div v-if="group.key === 'attention'" class="overview-attention-list">
            <article
              v-for="entry in group.entries"
              :key="entry.session.id"
              class="overview-card overview-attention-card"
              :data-session-id="entry.session.id"
              :data-severity="isFailure(entry) ? 'danger' : 'warning'"
              :aria-label="`${entry.project} · ${entry.title} · ${entry.agent}`"
              @click="onCardClick(entry, $event)"
            >
              <div class="overview-attention-main">
                <div class="overview-attention-head">
                  <span class="overview-badge" :data-tone="isFailure(entry) ? 'danger' : 'warning'">{{ entry.state }}</span>
                  <button type="button" class="overview-title-btn overview-title" data-overview-action="session" :title="entry.title" @click="emit('openSession', entry.session.id)">{{ entry.title }}</button>
                </div>
                <p v-if="summary(entry)" class="overview-activity" :data-kind="entry.activity?.kind">{{ summary(entry) }}</p>
                <div class="overview-meta">
                  <span class="overview-meta-agent"><AgentIcon :agent="entry.session.agentId" /><span>{{ entry.project ? `${entry.project} · ${entry.agent}` : entry.agent }}</span></span>
                  <span v-if="entry.session.worktree" class="overview-tag">独立副本</span>
                  <span v-if="entry.session.updatedAt" class="overview-time">{{ formatRelativeTime(entry.session.updatedAt) }}</span>
                </div>
                <BDisclosureGroup v-if="entry.pending.length > 1" :open="expanded[entry.session.id] ?? false" variant="plain" :label="`其他待处理（${entry.pending.length - 1}）`" @update:open="expanded[entry.session.id] = $event">
                  <div v-for="item in entry.pending.slice(1)" :key="item.key" class="overview-request">
                    <span>{{ requestLabel(item) }}</span>
                    <template v-if="inlineApproval(item)">
                      <BButton size="sm" variant="ghost" :disabled="!available || busy.has(inlineApproval(item)!.requestId)" @click="answerInline(entry.session.id, inlineApproval(item)!.requestId, true)">允许</BButton>
                      <BButton size="sm" variant="ghost" :disabled="!available || busy.has(inlineApproval(item)!.requestId)" @click="answerInline(entry.session.id, inlineApproval(item)!.requestId, false)">拒绝</BButton>
                    </template>
                    <BButton size="sm" variant="ghost" :data-overview-action="item.key" @click="openPending(item)">{{ pendingLabel(item) }}</BButton>
                  </div>
                </BDisclosureGroup>
              </div>
              <div class="overview-attention-actions">
                <template v-if="inlineApproval(entry.pending[0])">
                  <BButton size="sm" variant="primary" :disabled="!available || busy.has(inlineApproval(entry.pending[0])!.requestId)" @click="answerInline(entry.session.id, inlineApproval(entry.pending[0])!.requestId, true)"><Check aria-hidden="true" />允许</BButton>
                  <BButton size="sm" variant="ghost" :disabled="!available || busy.has(inlineApproval(entry.pending[0])!.requestId)" @click="answerInline(entry.session.id, inlineApproval(entry.pending[0])!.requestId, false)"><X aria-hidden="true" />拒绝</BButton>
                </template>
                <BButton v-if="entry.pending[0]" size="sm" :variant="inlineApproval(entry.pending[0]) ? 'ghost' : 'secondary'" data-overview-action="pending" @click="openPending(entry.pending[0])">{{ pendingLabel(entry.pending[0]) }}</BButton>
                <BButton v-else-if="entry.run && !sessionActive(entry.session.state)" size="sm" variant="secondary" data-overview-action="result" @click="emit('openResult', entry.session.id, entry.run.id)">检查结果</BButton>
                <BButton v-else size="sm" variant="secondary" data-overview-action="session" @click="emit('openSession', entry.session.id)">查看会话</BButton>
                <BButton v-if="entry.queue" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.queue.parentId)">查看队列</BButton>
                <BButton v-else-if="entry.task" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.task.id)">任务详情</BButton>
                <BButton v-if="canHandoff(snapshot, entry.session)" size="sm" variant="ghost" data-overview-action="handoff" :disabled="!available" @click="emit('handoff', entry.session.id)">移交</BButton>
                <BButton v-if="sessionActive(entry.session.state)" size="sm" variant="ghost" :disabled="!available || entry.session.state === 'stopping' || busy.has(entry.session.id)" @click="stop(entry.session.id)">停止</BButton>
              </div>
            </article>
          </div>

          <div v-else class="overview-cards" :data-kind="group.key">
            <article
              v-for="entry in group.entries"
              :key="entry.session.id"
              class="overview-card overview-session-card"
              :data-session-id="entry.session.id"
              :data-group="group.key"
              :aria-label="`${entry.project} · ${entry.title} · ${entry.agent}`"
              @click="onCardClick(entry, $event)"
            >
              <div class="overview-session-head">
                <button type="button" class="overview-title-btn overview-title" data-overview-action="session" :title="entry.title" @click="emit('openSession', entry.session.id)">{{ entry.title }}</button>
                <span v-if="group.key === 'running' || group.key === 'queued'" class="overview-badge" :data-tone="group.key === 'running' ? 'accent' : 'neutral'">{{ entry.state }}</span>
                <span v-else-if="entry.task?.status === 'accepted'" class="overview-badge" data-tone="success">已接受</span>
                <ChevronRight v-else class="overview-card-chevron" aria-hidden="true" />
              </div>
              <p v-if="summary(entry)" class="overview-activity overview-activity-clamp" :data-kind="entry.activity?.kind">{{ summary(entry) }}</p>
              <footer class="overview-session-foot">
                <div class="overview-meta">
                  <span class="overview-meta-agent"><AgentIcon :agent="entry.session.agentId" /><span>{{ entry.project ? `${entry.project} · ${entry.agent}` : entry.agent }}</span></span>
                  <span v-if="entry.session.worktree" class="overview-tag">独立副本</span>
                </div>
                <span v-if="entry.session.updatedAt" class="overview-time">{{ formatRelativeTime(entry.session.updatedAt) }}</span>
              </footer>
              <div v-if="group.key !== 'recent' || hasSecondaryRecentActions(entry)" class="overview-actions">
                <BButton v-if="entry.run && !sessionActive(entry.session.state)" size="sm" variant="ghost" data-overview-action="result" @click="emit('openResult', entry.session.id, entry.run.id)">检查结果</BButton>
                <BButton v-if="entry.queue" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.queue.parentId)">查看队列</BButton>
                <BButton v-else-if="entry.task" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.task.id)">任务详情</BButton>
                <BButton v-if="sessionActive(entry.session.state)" size="sm" variant="ghost" :disabled="!available || entry.session.state === 'stopping' || busy.has(entry.session.id)" @click="stop(entry.session.id)">停止</BButton>
              </div>
            </article>
          </div>
        </section>
      </BScrollArea>
    </template>
  </section>
</template>
<style>
.work-overview { display: flex; flex-direction: column; min-width: 0; min-height: 0; gap: 18px; padding: 26px; }
.overview-heading { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.overview-heading h1 { flex: 1; margin: 0; font-size: 24px; }
.overview-budget-alert {
  display: flex; align-items: center; gap: 8px; padding: 9px 12px;
  border: 1px solid color-mix(in srgb, var(--au-warning) 42%, var(--au-line));
  border-radius: 10px;
  background: color-mix(in srgb, var(--au-warning) 10%, var(--au-surface));
  font-size: 12px;
}
.overview-budget-alert svg { width: 15px; height: 15px; color: var(--au-warning); flex: none; }
.overview-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.overview-filters .au-search-field { flex: 1; min-width: 180px; }
.overview-scroll { flex: 1; min-height: 0; }
.overview-scroll-illustrated > .au-scroll-area-viewport { height: 100%; }
.overview-scroll-illustrated > .au-scroll-area-viewport > .au-scroll-area-content { display: grid; min-height: 100%; }
.overview-group { margin-bottom: 28px; }
.overview-group:last-child { margin-bottom: 8px; }
.overview-group-title {
  display: flex; align-items: center; gap: 8px;
  margin: 0 0 12px; font-size: 13px; font-weight: 600; color: var(--au-text);
}
.overview-group-dot {
  width: 7px; height: 7px; border-radius: 999px; flex: none;
  background: var(--au-warning);
}
.overview-group-dot[data-group='running'] {
  background: var(--au-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--au-accent) 20%, transparent);
}
.overview-group-count {
  font-size: 12px; font-weight: 500; color: var(--au-text-tertiary);
  font-variant-numeric: tabular-nums;
}

.overview-attention-list { display: flex; flex-direction: column; gap: 10px; }
.overview-card {
  min-width: 0; display: flex; flex-direction: column; gap: 10px;
  border: 1px solid var(--au-line); border-radius: var(--au-radius-card);
  padding: 14px 16px; background: var(--au-surface);
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}
.overview-card:hover {
  border-color: var(--au-control-border-hover, color-mix(in srgb, var(--au-text) 22%, var(--au-line)));
  box-shadow: 0 2px 10px color-mix(in srgb, #000 5%, transparent);
}
.overview-card:has(.overview-title-btn:focus-visible) {
  outline: 2px solid var(--au-accent);
  outline-offset: 2px;
}

.overview-attention-card {
  flex-direction: row; align-items: center; justify-content: space-between; gap: 18px;
  border-left: 3px solid var(--au-warning);
  background: color-mix(in srgb, var(--au-warning) 4%, var(--au-surface));
}
.overview-attention-card[data-severity='danger'] {
  border-left-color: var(--au-danger);
  background: color-mix(in srgb, var(--au-danger) 4%, var(--au-surface));
}
.overview-attention-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 6px; }
.overview-attention-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.overview-attention-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; flex: none; }

.overview-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: 12px;
}
.overview-session-card {
  justify-content: space-between;
  min-height: 98px;
}
.overview-session-head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; min-width: 0;
}
.overview-title-btn {
  appearance: none; border: 0; background: transparent; padding: 0; margin: 0;
  color: var(--au-text); font: inherit; font-size: 14px; font-weight: 550; line-height: 1.45;
  text-align: left; cursor: pointer; min-width: 0;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  overflow: hidden; overflow-wrap: anywhere;
}
.overview-title-btn:focus-visible { outline: none; }
.overview-attention-head .overview-title-btn { -webkit-line-clamp: 1; }
.overview-card-chevron {
  width: 15px; height: 15px; flex: none; margin-top: 3px;
  color: var(--au-text-tertiary); opacity: 0; transform: translateX(-3px);
  transition: opacity 140ms ease, transform 140ms ease;
}
.overview-session-card:hover .overview-card-chevron,
.overview-session-card:focus-within .overview-card-chevron {
  opacity: 0.9; transform: translateX(0);
}

.overview-badge {
  display: inline-flex; align-items: center; flex: none;
  padding: 2px 8px; border-radius: 6px;
  font-size: 12px; font-weight: 500; line-height: 1.35; white-space: nowrap;
  background: var(--au-surface-muted); color: var(--au-text-secondary);
}
.overview-badge[data-tone='danger'] {
  background: color-mix(in srgb, var(--au-danger) 13%, transparent);
  color: var(--au-danger);
}
.overview-badge[data-tone='warning'] {
  background: color-mix(in srgb, var(--au-warning) 15%, transparent);
  color: color-mix(in srgb, var(--au-warning) 82%, var(--au-text));
}
.overview-badge[data-tone='accent'] {
  background: color-mix(in srgb, var(--au-accent) 13%, transparent);
  color: var(--au-accent);
}
.overview-badge[data-tone='success'] {
  background: color-mix(in srgb, var(--au-success-text) 12%, transparent);
  color: var(--au-success-text);
}

.overview-session-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  margin-top: auto; padding-top: 4px; min-width: 0;
}
.overview-meta {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
  min-width: 0; font-size: 12px; color: var(--au-text-secondary);
}
.overview-meta-agent, .overview-meta-inline {
  display: inline-flex; align-items: center; gap: 6px; min-width: 0;
}
.overview-meta-agent > span {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.overview-meta-agent .agent-icon,
.overview-meta-agent .agent-icon-fallback,
.overview-meta-inline .agent-icon,
.overview-meta-inline .agent-icon-fallback {
  --au-icon-size: 15px; flex: none;
}
.overview-tag {
  display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 5px;
  background: var(--au-surface-muted); color: var(--au-text-secondary); font-size: 12px;
}
.overview-time {
  flex: none; font-size: 12px; color: var(--au-text-tertiary);
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.overview-state { flex: none; font-size: 12px; color: var(--au-text-secondary); line-height: 1.6; }
.overview-state[data-attention] { color: var(--au-warning); }
.overview-state[data-failure] { color: var(--au-danger); }
.overview-activity { margin: 0; font-size: 13px; color: var(--au-text-secondary); line-height: 1.5; overflow-wrap: anywhere; }
.overview-activity-clamp {
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
}
.overview-activity[data-kind="failure"] { color: var(--au-danger); }
.overview-request { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-block: 6px; }
.overview-request > span { flex: 1; min-width: 140px; font-size: 13px; overflow-wrap: anywhere; }
.overview-actions {
  display: flex; flex-wrap: wrap; gap: 6px;
  padding-top: 8px; border-top: 1px solid var(--au-line);
}
.overview-empty { padding: 24px 0; }
.overview-empty p { margin: 0; }

.monitor-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); gap: 12px; }
.monitor-pane { display: flex; flex-direction: column; gap: 10px; min-height: 300px; max-height: 460px; padding: 14px; }
.monitor-pane-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; border-bottom: 1px solid var(--au-line); padding-bottom: 8px; }
.monitor-pane-head .muted { display: block; font-size: 12px; margin-top: 2px; }
.monitor-feed { flex: 1; min-height: 0; overflow-y: auto; display: grid; gap: 8px; align-content: start; }
.monitor-item { padding: 7px 9px; border-radius: 8px; background: var(--au-bg); font-size: 12px; }
.monitor-item-role { display: block; font-size: 12px; color: var(--au-text-secondary); margin-bottom: 2px; }
.monitor-item p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.45; }
.monitor-inline-approval { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: 8px; background: color-mix(in srgb, var(--au-warning) 12%, var(--au-bg)); font-size: 12px; }
.monitor-inline-approval > div { display: flex; gap: 4px; flex: none; }
.monitor-followup { display: flex; align-items: center; gap: 6px; }
.monitor-followup > :first-child { flex: 1; min-width: 0; }
@media (max-width: 767px) {
  .work-overview { padding: 18px 14px; gap: 16px; }
  .overview-heading .au-segmented { max-width: 100%; overflow-x: auto; scrollbar-width: none; }
  .overview-heading .au-segmented::-webkit-scrollbar { display: none; }
  .overview-card { padding: 14px; }
  .overview-attention-card { flex-direction: column; align-items: stretch; gap: 12px; }
  .overview-attention-head { flex-wrap: wrap; }
  .overview-attention-actions { justify-content: flex-start; }
}
</style>
