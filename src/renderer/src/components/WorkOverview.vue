<script setup lang="ts">
import ActionButton from './ActionButton.vue'
import { Menu } from '@lucide/vue'
import { computed, nextTick, reactive, ref } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSearchField, BSelectButton } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import { sessionActive, type PendingWork } from '../../../shared/tasks'
import { canHandoff, searchWork, workEntries, type WorkEntry } from '../work-overview'
import EmptyStateIllustration from './EmptyStateIllustration.vue'

const props = defineProps<{ snapshot: Snapshot; available: boolean; connectionError: string }>()
const emit = defineEmits<{
  openSession: [id: string]; openTask: [id: string]; openPending: [item: PendingWork]
  openResult: [id: string, runId?: string]
  handoff: [id: string]
  create: [projectId: string]; navigation: []; changed: []
}>()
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
  { key: 'attention', title: '需要处理' }, { key: 'running', title: '正在执行' },
  { key: 'queued', title: '等待执行' }, { key: 'recent', title: '最近工作' },
].map(group => ({ ...group, entries: entries.value.filter(entry => entry.group === group.key) })).filter(group => group.entries.length))
const hasFilters = computed(() => !!query.value.trim() || project.value !== 'all' || agent.value !== 'all')
const showEmptyIllustration = computed(() => props.available && !props.connectionError && !hasFilters.value && !groups.value.length)
const agents = computed(() => props.snapshot.agents.filter(agent => props.snapshot.sessions.some(session => !session.archived && session.agentId === agent.id)))
async function stop(id: string) {
  if (!props.available || busy.has(id) || !window.desktop) return
  busy.add(id); error.value = ''
  try { await window.desktop.stop(id); emit('changed') }
  catch (cause) { error.value = cause instanceof Error ? cause.message : '暂时无法停止任务。' }
  finally { busy.delete(id) }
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
</script>
<template>
  <section ref="root" class="work-overview" aria-label="工作总览" tabindex="-1" @click.capture="remember">
    <header class="overview-heading">
      <ActionButton class="mobile-only" variant="ghost" label="打开会话导航" shortcut="toggleNavigation" @click="emit('navigation')"><Menu aria-hidden="true" /></ActionButton>
      <h1>总览</h1>
      <BButton @click="emit('create', project === 'all' ? '' : project)">新会话</BButton>
    </header>
    <p v-if="connectionError || error" role="alert" class="inspection-error">{{ connectionError || error }}</p>
    <div class="overview-filters">
      <BSelectButton v-model="project" label="总览项目" :options="[{ value: 'all', label: '所有项目' }, ...snapshot.projects.map(project => ({ value: project.id, label: project.name }))]" />
      <BSelectButton v-model="agent" label="总览 Agent" :options="[{ value: 'all', label: '所有 Agent' }, ...agents.map(agent => ({ value: agent.id, label: agent.name }))]" />
      <BSearchField v-model="query" label="搜索工作" hidden-label placeholder="搜索任务、会话或项目" />
    </div>
    <BScrollArea ref="scroll" label="各 Agent 的工作" class="overview-scroll" :class="{ 'overview-scroll-illustrated': showEmptyIllustration }">
      <div v-if="!groups.length" :class="showEmptyIllustration ? 'illustrated-empty-state' : 'muted overview-empty'">
        <EmptyStateIllustration v-if="showEmptyIllustration" scene="workOverview" />
        <p>{{ hasFilters ? '没有匹配的工作。' : '选择项目和 Agent，开始第一项工作。' }}</p>
      </div>
      <section v-for="group in groups" :key="group.key" class="overview-group" :aria-label="group.title">
        <h2>{{ group.title }}<span>{{ group.entries.length }}</span></h2>
        <div class="overview-cards">
          <article v-for="entry in group.entries" :key="entry.session.id" class="overview-card" :data-session-id="entry.session.id" :aria-label="`${entry.project} · ${entry.title} · ${entry.agent}`">
            <div class="overview-card-heading">
              <BButton variant="ghost" class="overview-title" data-overview-action="session" @click="emit('openSession', entry.session.id)">{{ entry.title }}</BButton>
              <span class="overview-state" :data-attention="entry.group === 'attention' || undefined">{{ entry.state }}</span>
            </div>
            <p class="overview-context">{{ entry.project }} · {{ entry.agent }}<template v-if="entry.session.worktree"> · 独立副本</template></p>
            <p v-if="summary(entry)" class="overview-activity" :data-kind="entry.activity?.kind">{{ summary(entry) }}</p>
            <div class="overview-actions">
              <BButton v-if="entry.pending[0]" size="sm" data-overview-action="pending" @click="openPending(entry.pending[0])">{{ pendingLabel(entry.pending[0]) }}</BButton>
              <BButton v-else-if="entry.run && !sessionActive(entry.session.state)" size="sm" data-overview-action="result" @click="emit('openResult', entry.session.id, entry.run.id)">检查结果</BButton>
              <BButton v-else size="sm" data-overview-action="session" @click="emit('openSession', entry.session.id)">打开会话</BButton>
              <BButton v-if="entry.queue" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.queue.parentId)">查看队列</BButton>
              <BButton v-else-if="entry.task" size="sm" variant="ghost" data-overview-action="task" @click="emit('openTask', entry.task.id)">任务详情</BButton>
              <BButton v-if="entry.group === 'attention' && canHandoff(snapshot, entry.session)" size="sm" variant="ghost" data-overview-action="handoff" :disabled="!available" @click="emit('handoff', entry.session.id)">移交</BButton>
              <BButton v-if="sessionActive(entry.session.state)" size="sm" variant="ghost" :disabled="!available || entry.session.state === 'stopping' || busy.has(entry.session.id)" @click="stop(entry.session.id)">停止</BButton>
            </div>
            <BDisclosureGroup v-if="entry.pending.length > 1" :open="expanded[entry.session.id] ?? false" variant="plain" :label="`其他待处理（${entry.pending.length - 1}）`" @update:open="expanded[entry.session.id] = $event">
              <div v-for="item in entry.pending.slice(1)" :key="item.key" class="overview-request"><span>{{ requestLabel(item) }}</span><BButton size="sm" variant="ghost" :data-overview-action="item.key" @click="openPending(item)">{{ pendingLabel(item) }}</BButton></div>
            </BDisclosureGroup>
          </article>
        </div>
      </section>
    </BScrollArea>
  </section>
</template>
<style>
.work-overview { display: flex; flex-direction: column; min-width: 0; min-height: 0; gap: 22px; padding: 26px; }
.overview-heading { display: flex; align-items: center; gap: 14px; }
.overview-heading h1 { flex: 1; margin: 0; font-size: 24px; }
.overview-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.overview-filters .au-search-field { flex: 1; min-width: 180px; }
.overview-scroll { flex: 1; min-height: 0; }
.overview-scroll-illustrated > .au-scroll-area-viewport { height: 100%; }
.overview-scroll-illustrated > .au-scroll-area-viewport > .au-scroll-area-content { display: grid; min-height: 100%; }
.overview-group { margin-bottom: 26px; }
.overview-group h2 { font-size: 14px; display: flex; gap: 10px; align-items: baseline; margin: 0 0 12px; }
.overview-group h2 span { font-size: 12px; font-weight: 400; color: var(--au-text-secondary); }
.overview-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 12px; }
.overview-card { min-width: 0; display: flex; flex-direction: column; gap: 12px; border: 1px solid var(--au-line); border-radius: var(--au-radius-card); padding: 16px; }
.overview-card-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
.overview-card .overview-title { padding: 0; height: auto; min-height: 0; text-align: left; justify-content: flex-start; white-space: normal; overflow-wrap: anywhere; font-size: 14px; }
.overview-state { flex: none; font-size: 12px; color: var(--au-text-secondary); line-height: 1.6; }
.overview-state[data-attention] { color: var(--au-warning); }
.overview-context { margin: 0; font-size: 12px; color: var(--au-text-secondary); line-height: 1.6; overflow-wrap: anywhere; }
.overview-activity { margin: 0; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.overview-activity[data-kind="failure"] { color: var(--au-danger); }
.overview-request { display: flex; align-items: center; gap: 12px; padding-block: 6px; }
.overview-request > span { flex: 1; min-width: 0; font-size: 13px; overflow-wrap: anywhere; }
.overview-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; }
.overview-empty { padding: 24px 0; }
.overview-empty p { margin: 0; }
@media (max-width: 767px) {
  .work-overview { padding: 18px 14px; gap: 18px; }
  .overview-card { padding: 14px; }
}
</style>
