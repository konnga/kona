<script setup lang="ts">
import { t } from '../i18n'
import { formatRelativeTime } from '../relative-time'
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import { AlertTriangle, Check, ChevronDown, ChevronRight, ChevronUp, Menu, X } from '@lucide/vue'
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSearchField, BSelectButton } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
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

const RECENT_LIMIT = 8
const toast = useAppToast()
const recentExpanded = ref(false)
const project = ref('all'), agent = ref('all'), query = ref('')
const busy = reactive(new Set<string>()), error = ref('')
const expanded = reactive<Record<string, boolean>>({})
const root = ref<HTMLElement>(), scroll = ref<InstanceType<typeof BScrollArea>>()
let returnPosition: { top: number; sessionId: string; action: string } | null = null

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
defineExpose({ restore })

const entries = computed(() => workEntries(props.snapshot).filter(entry => (project.value === 'all' || entry.session.projectId === project.value)
  && (agent.value === 'all' || entry.session.agentId === agent.value) && searchWork(entry, query.value)))
const groups = computed(() => [
  { key: 'attention', title: t('需要处理') }, { key: 'running', title: t('正在执行') },
  { key: 'queued', title: t('等待执行') }, { key: 'recent', title: t('最近工作') },
].map(group => ({ ...group, entries: entries.value.filter(entry => entry.group === group.key) })).filter(group => group.entries.length))
const hasFilters = computed(() => !!query.value.trim() || project.value !== 'all' || agent.value !== 'all')
const showEmptyIllustration = computed(() => props.available && !props.connectionError && !hasFilters.value && !groups.value.length)
const agents = computed(() => props.snapshot.agents.filter(agent => props.snapshot.sessions.some(session => !session.archived && session.agentId === agent.id)))

onMounted(() => { void refreshPlatformBudget() })

async function stop(id: string) {
  if (!props.available || busy.has(id) || !window.desktop) return
  busy.add(id); error.value = ''
  try { await window.desktop.stop(id); emit('changed') }
  catch (cause) { error.value = cause instanceof Error ? cause.message : t('暂时无法停止任务。') }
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
    toast.notify({ title: allowed ? t('已允许审批请求') : t('已拒绝审批请求'), tone: allowed ? 'success' : 'info', duration: 2500 })
    emit('changed')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('审批操作失败，请进入会话处理。')
  } finally {
    busy.delete(requestId)
  }
}

function pendingLabel(item: PendingWork) {
  return item.kind === 'code-review' ? t('复审批注') : item.kind === 'review' ? t('验收结果')
    : item.kind === 'approval' && item.request?.kind === 'question' ? t('回答问题') : item.kind === 'approval' ? t('处理确认') : t('查看失败')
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
function hasSecondaryRecentActions(entry: WorkEntry) {
  return Boolean((entry.run && !sessionActive(entry.session.state)) || entry.queue || entry.task)
}
function visibleGroupEntries(group: { key: string; entries: WorkEntry[] }) {
  if (group.key !== 'recent' || hasFilters.value || recentExpanded.value) return group.entries
  return group.entries.slice(0, RECENT_LIMIT)
}
function hasMoreRecent(group: { key: string; entries: WorkEntry[] }) {
  return group.key === 'recent' && !hasFilters.value && group.entries.length > RECENT_LIMIT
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
  <section ref="root" class="work-overview" :aria-label="t('工作总览')" tabindex="-1" @click.capture="remember">
    <header class="overview-heading">
      <ActionButton class="mobile-only" variant="ghost" :label="t('打开会话导航')" shortcut="toggleNavigation" @click="emit('navigation')"><Menu aria-hidden="true" /></ActionButton>
      <h1>{{ t('总览') }}</h1>
      <BButton @click="emit('create', project === 'all' ? '' : project)">{{ t('新会话') }}</BButton>
    </header>

    <div v-if="platformBudgetState && (platformBudgetState.dailyExceeded || platformBudgetState.monthlyExceeded)" class="overview-budget-alert" role="status">
      <AlertTriangle aria-hidden="true" />
      <span>
        {{ t('已触发费用预算预警：今日 $') }}{{ platformBudgetState.dailySpendUsd.toFixed(2) }}
        <template v-if="platformBudgetState.dailyLimitUsd !== null"> {{ t('/ 上限 $') }}{{ platformBudgetState.dailyLimitUsd }}</template>
        {{ t('· 近30日 $') }}{{ platformBudgetState.monthlySpendUsd.toFixed(2) }}
        <template v-if="platformBudgetState.monthlyLimitUsd !== null"> {{ t('/ 上限 $') }}{{ platformBudgetState.monthlyLimitUsd }}</template>
      </span>
    </div>

    <p v-if="connectionError || error" role="alert" class="inspection-error">{{ connectionError || error }}</p>

    <div class="overview-filters">
      <BSelectButton v-model="project" :label="t('总览项目')" :options="[{ value: 'all', label: t('所有项目') }, ...snapshot.projects.map(project => ({ value: project.id, label: project.name }))]" />
      <BSelectButton v-model="agent" :label="t('总览 Agent')" :options="[{ value: 'all', label: t('所有 Agent') }, ...agents.map(agent => ({ value: agent.id, label: agent.name }))]" />
      <BSearchField v-model="query" :label="t('搜索工作')" hidden-label :placeholder="t('搜索任务、会话或项目')" />
    </div>

    <BScrollArea ref="scroll" :label="t('各 Agent 的工作')" class="overview-scroll" :class="{ 'overview-scroll-illustrated': showEmptyIllustration }">
      <div v-if="!groups.length" :class="showEmptyIllustration ? 'illustrated-empty-state' : 'muted overview-empty'">
        <EmptyStateIllustration v-if="showEmptyIllustration" scene="workOverview" />
        <p>{{ hasFilters ? t('没有匹配的工作。') : t('选择项目和 Agent，开始第一项工作。') }}</p>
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
                <span v-if="entry.session.worktree" class="overview-tag">{{ t('独立副本') }}</span>
                <span v-if="entry.session.updatedAt" class="overview-time">{{ formatRelativeTime(entry.session.updatedAt) }}</span>
              </div>
              <BDisclosureGroup v-if="entry.pending.length > 1" :open="expanded[entry.session.id] ?? false" variant="plain" :label="t('其他待处理（{0}）', { 0: entry.pending.length - 1 })" @update:open="expanded[entry.session.id] = $event">
                <div v-for="item in entry.pending.slice(1)" :key="item.key" class="overview-request">
                  <span>{{ requestLabel(item) }}</span>
                  <template v-if="inlineApproval(item)">
                    <BButton size="sm" variant="ghost" :disabled="!available || busy.has(inlineApproval(item)!.requestId)" @click="answerInline(entry.session.id, inlineApproval(item)!.requestId, true)">{{ t('允许') }}</BButton>
                    <BButton size="sm" variant="ghost" :disabled="!available || busy.has(inlineApproval(item)!.requestId)" @click="answerInline(entry.session.id, inlineApproval(item)!.requestId, false)">{{ t('拒绝') }}</BButton>
                  </template>
                  <BButton size="sm" variant="ghost" :data-overview-action="item.key" @click="openPending(item)">{{ pendingLabel(item) }}</BButton>
                </div>
              </BDisclosureGroup>
            </div>
            <div class="overview-attention-actions">
              <template v-if="inlineApproval(entry.pending[0])">
                <BButton size="sm" variant="primary" :disabled="!available || busy.has(inlineApproval(entry.pending[0])!.requestId)" @click="answerInline(entry.session.id, inlineApproval(entry.pending[0])!.requestId, true)"><Check aria-hidden="true" />{{ t('允许') }}</BButton>
                <BButton size="sm" variant="ghost" :disabled="!available || busy.has(inlineApproval(entry.pending[0])!.requestId)" @click="answerInline(entry.session.id, inlineApproval(entry.pending[0])!.requestId, false)"><X aria-hidden="true" />{{ t('拒绝') }}</BButton>
              </template>
              <BButton v-if="entry.pending[0]" size="sm" :variant="inlineApproval(entry.pending[0]) ? 'ghost' : 'secondary'" data-overview-action="pending" @click="openPending(entry.pending[0])">{{ pendingLabel(entry.pending[0]) }}</BButton>
              <BButton v-else-if="entry.run && !sessionActive(entry.session.state)" size="sm" variant="secondary" data-overview-action="result" @click="emit('openResult', entry.session.id, entry.run.id)">{{ t('检查结果') }}</BButton>
              <BButton v-else size="sm" variant="secondary" data-overview-action="session" @click="emit('openSession', entry.session.id)">{{ t('查看会话') }}</BButton>
              <BButton v-if="entry.queue" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.queue.parentId)">{{ t('查看队列') }}</BButton>
              <BButton v-else-if="entry.task" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.task.id)">{{ t('任务详情') }}</BButton>
              <BButton v-if="canHandoff(snapshot, entry.session)" size="sm" variant="ghost" data-overview-action="handoff" :disabled="!available" @click="emit('handoff', entry.session.id)">{{ t('移交') }}</BButton>
              <BButton v-if="sessionActive(entry.session.state)" size="sm" variant="ghost" :disabled="!available || entry.session.state === 'stopping' || busy.has(entry.session.id)" @click="stop(entry.session.id)">{{ t('停止') }}</BButton>
            </div>
          </article>
        </div>

        <div v-else-if="group.key === 'running' || group.key === 'queued'" class="overview-attention-list">
          <article
            v-for="entry in group.entries"
            :key="entry.session.id"
            class="overview-card overview-active-card"
            :data-session-id="entry.session.id"
            :data-group="group.key"
            :aria-label="`${entry.project} · ${entry.title} · ${entry.agent}`"
            @click="onCardClick(entry, $event)"
          >
            <div class="overview-attention-main">
              <div class="overview-attention-head">
                <span class="overview-badge" :data-tone="group.key === 'running' ? 'accent' : 'neutral'">{{ entry.state }}</span>
                <button type="button" class="overview-title-btn overview-title" data-overview-action="session" :title="entry.title" @click="emit('openSession', entry.session.id)">{{ entry.title }}</button>
              </div>
              <p v-if="summary(entry)" class="overview-activity overview-activity-clamp" :data-kind="entry.activity?.kind">{{ summary(entry) }}</p>
              <div class="overview-meta">
                <span class="overview-meta-agent"><AgentIcon :agent="entry.session.agentId" /><span>{{ entry.project ? `${entry.project} · ${entry.agent}` : entry.agent }}</span></span>
                <span v-if="entry.session.worktree" class="overview-tag">{{ t('独立副本') }}</span>
                <span v-if="entry.session.updatedAt" class="overview-time">{{ formatRelativeTime(entry.session.updatedAt) }}</span>
              </div>
            </div>
            <div class="overview-attention-actions">
              <BButton v-if="entry.queue" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.queue.parentId)">{{ t('查看队列') }}</BButton>
              <BButton v-else-if="entry.task" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.task.id)">{{ t('任务详情') }}</BButton>
              <BButton v-if="sessionActive(entry.session.state)" size="sm" variant="ghost" :disabled="!available || entry.session.state === 'stopping' || busy.has(entry.session.id)" @click="stop(entry.session.id)">{{ t('停止') }}</BButton>
            </div>
          </article>
        </div>

        <div v-else class="overview-recent-list">
          <article
            v-for="entry in visibleGroupEntries(group)"
            :key="entry.session.id"
            class="overview-recent-row"
            :data-session-id="entry.session.id"
            :aria-label="`${entry.project} · ${entry.title} · ${entry.agent}`"
            @click="onCardClick(entry, $event)"
          >
            <div class="overview-recent-main">
              <AgentIcon :agent="entry.session.agentId" />
              <button type="button" class="overview-row-title overview-title" data-overview-action="session" :title="entry.title" @click="emit('openSession', entry.session.id)">{{ entry.title }}</button>
              <span v-if="entry.task?.status === 'accepted'" class="overview-badge" data-tone="success">{{ t('已接受') }}</span>
              <span v-if="entry.session.worktree" class="overview-tag">{{ t('独立副本') }}</span>
            </div>
            <div class="overview-recent-side">
              <div v-if="hasSecondaryRecentActions(entry)" class="overview-recent-actions">
                <BButton v-if="entry.run && !sessionActive(entry.session.state)" size="sm" variant="ghost" data-overview-action="result" @click="emit('openResult', entry.session.id, entry.run.id)">{{ t('检查结果') }}</BButton>
                <BButton v-if="entry.queue" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.queue.parentId)">{{ t('查看队列') }}</BButton>
                <BButton v-else-if="entry.task" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.task.id)">{{ t('任务详情') }}</BButton>
              </div>
              <span class="overview-row-meta">{{ entry.project ? `${entry.project} · ${entry.agent}` : entry.agent }}</span>
              <span v-if="entry.session.updatedAt" class="overview-time">{{ formatRelativeTime(entry.session.updatedAt) }}</span>
              <ChevronRight class="overview-row-chevron" aria-hidden="true" />
            </div>
          </article>
          <button
            v-if="hasMoreRecent(group)"
            type="button"
            class="overview-recent-toggle"
            :aria-expanded="recentExpanded"
            @click="recentExpanded = !recentExpanded"
          >
            <ChevronUp v-if="recentExpanded" aria-hidden="true" />
            <ChevronDown v-else aria-hidden="true" />
            <span>{{ recentExpanded ? t('收起') : t('显示其余 {0} 条', { 0: group.entries.length - RECENT_LIMIT }) }}</span>
          </button>
        </div>
      </section>
    </BScrollArea>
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
.overview-active-card {
  flex-direction: row; align-items: center; justify-content: space-between; gap: 18px;
}
.overview-active-card[data-group='running'] {
  border-left: 3px solid var(--au-accent);
}
.overview-attention-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 6px; }
.overview-attention-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.overview-attention-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; flex: none; }

.overview-title-btn {
  appearance: none; border: 0; background: transparent; padding: 0; margin: 0;
  color: var(--au-text); font: inherit; font-size: 14px; font-weight: 550; line-height: 1.45;
  text-align: left; cursor: pointer; min-width: 0;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  overflow: hidden; overflow-wrap: anywhere;
}
.overview-title-btn:focus-visible { outline: none; }
.overview-attention-head .overview-title-btn { -webkit-line-clamp: 1; }

.overview-recent-list {
  display: flex; flex-direction: column;
  border: 1px solid var(--au-line); border-radius: var(--au-radius-card);
  background: var(--au-surface); overflow: hidden;
}
.overview-recent-row {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  min-width: 0; padding: 11px 16px; cursor: pointer;
  transition: background-color 120ms ease;
}
.overview-recent-row + .overview-recent-row {
  border-top: 1px solid var(--au-line);
}
.overview-recent-row:hover {
  background: color-mix(in srgb, var(--au-text) 3.5%, transparent);
}
.overview-recent-row:has(.overview-row-title:focus-visible) {
  background: color-mix(in srgb, var(--au-accent) 7%, transparent);
  box-shadow: inset 2px 0 0 var(--au-accent);
}
.overview-recent-main {
  display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1;
}
.overview-recent-main .agent-icon,
.overview-recent-main .agent-icon-fallback {
  --au-icon-size: 16px; flex: none;
}
.overview-row-title {
  appearance: none; border: 0; background: transparent; padding: 0; margin: 0;
  color: var(--au-text); font: inherit; font-size: 13.5px; font-weight: 500; line-height: 1.4;
  text-align: left; cursor: pointer; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.overview-row-title:focus-visible { outline: none; }
.overview-recent-side {
  display: flex; align-items: center; gap: 12px; flex: none;
}
.overview-recent-actions {
  display: flex; align-items: center; gap: 4px;
}
.overview-row-meta {
  font-size: 12px; color: var(--au-text-secondary); white-space: nowrap;
}
.overview-row-chevron {
  width: 14px; height: 14px; flex: none;
  color: var(--au-text-tertiary); opacity: 0.45;
  transition: opacity 120ms ease, transform 120ms ease;
}
.overview-recent-row:hover .overview-row-chevron,
.overview-recent-row:focus-within .overview-row-chevron {
  opacity: 0.9; transform: translateX(2px);
}
.overview-recent-toggle {
  appearance: none; border: 0; border-top: 1px solid var(--au-line);
  background: transparent; padding: 10px 16px;
  display: flex; align-items: center; justify-content: center; gap: 6px;
  color: var(--au-text-secondary); font: inherit; font-size: 12.5px; cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.overview-recent-toggle:hover {
  background: color-mix(in srgb, var(--au-text) 3.5%, transparent);
  color: var(--au-text);
}
.overview-recent-toggle:focus-visible {
  outline: 2px solid var(--au-accent); outline-offset: -2px;
}
.overview-recent-toggle svg { width: 14px; height: 14px; }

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

.overview-meta {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
  min-width: 0; font-size: 12px; color: var(--au-text-secondary);
}
.overview-meta-agent {
  display: inline-flex; align-items: center; gap: 6px; min-width: 0;
}
.overview-meta-agent > span {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.overview-meta-agent .agent-icon,
.overview-meta-agent .agent-icon-fallback {
  --au-icon-size: 15px; flex: none;
}
.overview-tag {
  display: inline-flex; align-items: center; flex: none; padding: 1px 6px; border-radius: 5px;
  background: var(--au-surface-muted); color: var(--au-text-secondary); font-size: 12px;
}
.overview-time {
  flex: none; font-size: 12px; color: var(--au-text-tertiary);
  font-variant-numeric: tabular-nums; white-space: nowrap;
}
.overview-activity { margin: 0; font-size: 13px; color: var(--au-text-secondary); line-height: 1.5; overflow-wrap: anywhere; }
.overview-activity-clamp {
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
}
.overview-activity[data-kind="failure"] { color: var(--au-danger); }
.overview-request { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-block: 6px; }
.overview-request > span { flex: 1; min-width: 140px; font-size: 13px; overflow-wrap: anywhere; }
.overview-empty { padding: 24px 0; }
.overview-empty p { margin: 0; }

@media (max-width: 767px) {
  .work-overview { padding: 18px 14px; gap: 16px; }
  .overview-heading .au-segmented { max-width: 100%; overflow-x: auto; scrollbar-width: none; }
  .overview-heading .au-segmented::-webkit-scrollbar { display: none; }
  .overview-card { padding: 14px; }
  .overview-attention-card, .overview-active-card { flex-direction: column; align-items: stretch; gap: 12px; }
  .overview-attention-head { flex-wrap: wrap; }
  .overview-attention-actions { justify-content: flex-start; }
  .overview-recent-row { flex-direction: column; align-items: stretch; gap: 6px; padding: 11px 14px; }
  .overview-recent-side { justify-content: space-between; padding-left: 26px; }
  .overview-row-chevron { display: none; }
}
</style>
