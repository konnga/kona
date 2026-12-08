<script setup lang="ts">
import { Menu } from '@lucide/vue'
import type { PlanFeedback } from '../plan-feedback'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { BButton, BCheckbox, BDisclosureGroup, BScrollArea, BSearchField, BSelectButton, BSheet, BTextArea, BTextField } from '@buddy-ui/vue'
import type { AgentId, HistoryMode, Snapshot } from '../../../shared/protocol'
import type { PendingWork, Task } from '../../../shared/tasks'
import { pendingWork, sessionActive, TASK_LABELS, TASK_STATUSES } from '../../../shared/tasks'
import { reviewLocation } from '../../../shared/code-reviews'
import { NATIVE_HISTORY_AGENTS } from '../../../shared/native-history'
import ModelPicker from './ModelPicker.vue'
import AgentSetupPanel from './AgentSetupPanel.vue'
import { agentCanStart, agentSetupStep } from '../../../shared/agent-setup'
import TaskDetails from './TaskDetails.vue'
import AgentIcon from './AgentIcon.vue'
import TaskPresetPicker from './TaskPresetPicker.vue'
import TaskPresetLibrary from './TaskPresetLibrary.vue'
import type { PresetSelection, ExecutionDefaults, TaskTemplate } from '../../../shared/task-presets'
import type { AgentModel } from '../../../shared/agent-models'
import type { PendingListPosition } from '../pending-list'
const props = defineProps<{ snapshot: Snapshot; available: boolean; connectionError: string; initialTaskId: string; pendingPosition: PendingListPosition | null }>()
const emit = defineEmits<{ openSession: [id: string]; openPending: [item: PendingWork, position: PendingListPosition]; execute: [task: Task]; reviewFiles: [id: string]; planFeedback: [value: PlanFeedback]; navigation: []; taskFeedback: [value: { sessionId: string; text: string }] }>()
const tasks = computed(() => props.snapshot.tasks ?? [])
const query = ref(props.pendingPosition?.query ?? '')
const project = ref(props.pendingPosition?.project ?? 'all')
const pendingType = ref(props.pendingPosition?.type ?? 'all')
const view = ref('board'), pendingOnly = ref(!!props.pendingPosition)
const taskScroll = ref<InstanceType<typeof BScrollArea>>()
const pendingButton = ref<InstanceType<typeof BButton>>()
const matchingPending = computed(() => {
  const items = props.snapshot.pending ?? pendingWork(tasks.value, props.snapshot.sessions)
  const search = query.value.trim().toLowerCase()
  return items.filter(item => (project.value === 'all' || item.projectId === project.value) && `${item.title}\n${pendingTarget(item)}`.toLowerCase().includes(search))
})
const pending = computed(() => pendingType.value === 'all' ? matchingPending.value : matchingPending.value.filter(item => pendingKind(item) === pendingType.value))
const pendingTypes = [
  { value: 'all', label: '全部类型' },
  { value: 'approval', label: '审批' },
  { value: 'question', label: '待回答' },
  { value: 'code-review', label: '代码复审' },
  { value: 'review', label: '待验收' },
  { value: 'failure', label: '运行失败' },
]
const hasPendingFilters = computed(() => project.value !== 'all' || query.value.trim() !== '' || pendingType.value !== 'all')
watch(pendingType, () => taskScroll.value?.scrollTo({ top: 0 }))
const filtered = computed(() => tasks.value.filter(task => (project.value === 'all' || task.projectId === project.value) && `${task.title}\n${task.goal}`.toLowerCase().includes(query.value.toLowerCase())))
const presets = ref<PresetSelection>({ role: null, template: null }), libraryOpen = ref(false)
const createOpen = ref(false), title = ref(''), goal = ref(''), plan = ref(''), createProject = ref(''), agentId = ref<AgentId>('codex'), model = ref(''), isolated = ref(false), historyMode = ref<HistoryMode>('native')
const setupOpen = ref(false)
const readyAgents = computed(() => props.snapshot.agents.filter(agentCanStart))
const selectedAgent = computed(() => props.snapshot.agents.find(agent => agent.id === agentId.value))
const modelCatalog = ref<{ context: string; models: AgentModel[] } | null>(null), executionSettings = ref(false)
const selectedId = ref(''), error = ref(''), busy = ref(false)
const selected = computed(() => tasks.value.find(task => task.id === selectedId.value) ?? null)
const pendingLabels = { approval: '等待确认', question: '待回答', failure: '运行失败', review: '待验收', 'code-review': '待复审' }
function pendingKind(item: PendingWork) {
  return item.kind === 'approval' && item.request?.kind === 'question' ? 'question' : item.kind
}
function pendingLabel(item: PendingWork) {
  return pendingLabels[pendingKind(item)]
}
function pendingTarget(item: PendingWork) {
  if (item.kind === 'approval' && item.request) {
    const { title, target, occurrence } = item.request
    return [title, target, occurrence && '第 ' + occurrence + ' 条'].filter(Boolean).join(' · ')
  }
  if (item.kind === 'code-review') return `${item.review.path} · ${reviewLocation(item.review)}`
  return ''
}
function hasDistinctTarget(item: PendingWork) {
  return item.kind === 'approval' && Boolean(item.request?.target || item.request?.occurrence)
}
function pendingRows(viewport?: HTMLElement) {
  return Array.from(viewport?.querySelectorAll<HTMLButtonElement>('button[data-pending-key]') ?? [])
}
async function clearPendingFilters() {
  project.value = 'all'
  pendingType.value = 'all'
  query.value = ''
  await nextTick()
  taskScroll.value?.scrollTo({ top: 0 })
  pendingButton.value?.$el?.focus({ preventScroll: true })
}
function savePendingPosition(row: HTMLButtonElement): PendingListPosition {
  const viewport = taskScroll.value?.viewport
  const rows = pendingRows(viewport)
  return {
    project: project.value,
    query: query.value,
    type: pendingType.value,
    scrollTop: viewport?.scrollTop ?? 0,
    rowKeys: rows.map(button => button.dataset.pendingKey!),
    rowIndex: rows.indexOf(row),
    rowOffset: viewport ? row.getBoundingClientRect().top - viewport.getBoundingClientRect().top : 0,
  }
}
function restorePendingPosition(position: PendingListPosition) {
  const viewport = taskScroll.value?.viewport
  if (!viewport || !pendingOnly.value) return

  const rows = new Map(pendingRows(viewport).map(row => [row.dataset.pendingKey!, row]))
  const { rowKeys, rowIndex } = position
  // The opened row may have been handled. Prefer its next surviving neighbor.
  const key = rowKeys.slice(rowIndex).find(key => rows.has(key))
    ?? rowKeys.slice(0, rowIndex).reverse().find(key => rows.has(key))
  const row = key ? rows.get(key) : undefined
  if (!row) {
    taskScroll.value?.scrollTo({ top: position.scrollTop })
    pendingButton.value?.$el?.focus({ preventScroll: true })
    return
  }

  const offset = row.getBoundingClientRect().top - viewport.getBoundingClientRect().top
  const visibleOffset = Math.max(0, Math.min(position.rowOffset, viewport.clientHeight - row.offsetHeight))
  taskScroll.value?.scrollTo({ top: viewport.scrollTop + offset - visibleOffset })
  row.focus({ preventScroll: true })
}
onMounted(async () => {
  await nextTick()
  if (props.pendingPosition) restorePendingPosition(props.pendingPosition)
})
watch(pending, async items => {
  const viewport = taskScroll.value?.viewport
  const focused = document.activeElement
  if (!pendingOnly.value || !(focused instanceof HTMLButtonElement) || !viewport?.contains(focused)) return
  const key = focused.dataset.pendingKey
  if (!key || items.some(item => item.key === key)) return
  const position = savePendingPosition(focused)
  await nextTick()
  if (document.activeElement === document.body) restorePendingPosition(position)
})
function openPending(item: PendingWork, event: MouseEvent) {
  if (item.kind === 'review') {
    const task = tasks.value.find(task => task.id === item.taskId)
    if (task) open(task)
  } else if (event.currentTarget instanceof HTMLButtonElement) {
    emit('openPending', item, savePendingPosition(event.currentTarget))
  }
}
function api() { if (!window.desktop) throw new Error('请在桌面应用中操作任务。'); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '任务操作失败。' }
function projectName(id: string) { return props.snapshot.projects.find(project => project.id === id)?.name ?? '' }
function taskAgent(task: Task) { return props.snapshot.sessions.find(session => session.id === task.currentSessionId)?.agentId ?? 'codex' }
function activity(task: Task) {
  const sessions = props.snapshot.sessions.filter(session => task.sessionIds.includes(session.id))
  return sessions.some(session => session.state === 'awaiting') ? '等待确认' : sessions.some(session => sessionActive(session.state)) ? '正在执行' : task.latestRun?.status === 'failed' ? '运行失败' : task.latestRun?.status === 'cancelled' ? '已停止' : null
}
function beginCreate() {
  title.value = ''; goal.value = ''; plan.value = ''; error.value = ''; presets.value = { role: null, template: null }
  createProject.value = project.value !== 'all' ? project.value : props.snapshot.projects[0]?.id ?? ''
  agentId.value = readyAgents.value[0]?.id ?? 'codex'; model.value = ''; isolated.value = false; historyMode.value = 'native'; createOpen.value = true
}
watch([agentId, createProject], () => { model.value = '' })
async function applyDefaults(value: ExecutionDefaults) { agentId.value = value.agentId; historyMode.value = value.historyMode; await nextTick(); model.value = value.model }
async function applyTemplate(value: TaskTemplate) { title.value = value.title; goal.value = value.goal; plan.value = value.plan; isolated.value = value.isolated; await applyDefaults(value) }
function open(task: Task) { selectedId.value = task.id }
watch(() => props.initialTaskId, id => { const task = tasks.value.find(task => task.id === id); if (task) open(task) }, { immediate: true })
async function mutate(action: () => Promise<Task>) {
  if (busy.value || !props.available) return
  busy.value = true; error.value = ''
  try { return await action() }
  catch (value) { error.value = failure(value) }
  finally { busy.value = false }
}
const suggestedTitle = computed(() => goal.value.trim().split('\n')[0]?.slice(0, 80) ?? '')
async function create(execute = false) {
  const task = await mutate(() => api().createTask({ presets: { role: presets.value.role ? { ...presets.value.role } : null, template: presets.value.template ? { ...presets.value.template } : null }, projectId: createProject.value, agentId: agentId.value, title: title.value.trim() || suggestedTitle.value, goal: goal.value, plan: plan.value, model: model.value, isolated: isolated.value, historyMode: NATIVE_HISTORY_AGENTS.includes(agentId.value) ? historyMode.value : 'local' }))
  if (task) {
    createOpen.value = false; project.value = task.projectId; query.value = ''; pendingOnly.value = false
    if (execute) emit('execute', task)
    else open(task)
  }
}
</script>
<template>
  <section class="task-workspace" aria-label="任务工作区">
    <header class="task-heading"><BButton class="mobile-only" variant="ghost" aria-label="打开会话导航" @click="emit('navigation')"><Menu aria-hidden="true" /></BButton><h1>任务</h1><BButton :disabled="!available" @click="libraryOpen = true">角色与模板</BButton><BButton variant="primary" :disabled="!available || !snapshot.projects.length" @click="beginCreate">新建任务</BButton></header>
    <p v-if="connectionError" class="inspection-error" role="alert">{{ connectionError }}</p>
    <div class="task-toolbar">
      <BSelectButton v-model="project" label="任务项目" :options="[{ value: 'all', label: '所有项目' }, ...snapshot.projects.map(project => ({ value: project.id, label: project.name }))]" />
      <BSelectButton v-if="pendingOnly" v-model="pendingType" label="待处理类型" :options="pendingTypes" />
      <BSearchField v-model="query" label="搜索任务" hidden-label placeholder="搜索任务" />
      <div class="task-view-buttons" role="group" aria-label="任务视图">
        <BButton size="sm" :aria-pressed="!pendingOnly && view === 'list'" @click="view = 'list'; pendingOnly = false">列表</BButton>
        <BButton size="sm" :aria-pressed="!pendingOnly && view === 'board'" @click="view = 'board'; pendingOnly = false">看板</BButton>
        <BButton ref="pendingButton" size="sm" :aria-pressed="pendingOnly" @click="pendingOnly = true">待处理 {{ pendingOnly ? pending.length : matchingPending.length }}</BButton>
      </div>
    </div>
    <BScrollArea ref="taskScroll" :orientation="!pendingOnly && view === 'board' ? 'horizontal' : 'vertical'" :label="!pendingOnly && view === 'board' ? '任务泳道' : '任务列表'" class="task-scroll">
      <div v-if="pendingOnly" class="task-list">
        <div v-if="!pending.length" class="task-empty pending-empty">
          <p class="muted">{{ hasPendingFilters ? '没有符合筛选条件的待处理事项。' : '没有待处理事项。' }}</p>
          <BButton v-if="hasPendingFilters" size="sm" @click="clearPendingFilters">清除筛选</BButton>
        </div>
        <BButton v-for="item in pending" :key="item.key" variant="ghost" class="task-row pending-row" :data-pending-key="item.key" :aria-label="[pendingLabel(item), item.title, pendingTarget(item)].filter(Boolean).join(' ')" @click="openPending(item, $event)">
          <span v-if="hasDistinctTarget(item)"><strong>{{ pendingTarget(item) }}</strong><small>{{ item.title }}</small></span>
          <span v-else><strong>{{ item.title }}</strong><small>{{ pendingTarget(item) || projectName(item.projectId) }}</small></span>
          <span>{{ pendingLabel(item) }}</span>
        </BButton>
      </div>
      <div v-else-if="view === 'board'" class="task-board">
        <section v-for="status in TASK_STATUSES" :key="status" class="task-column" :data-status="status" :aria-label="TASK_LABELS[status]"><h2 class="task-column-title"><span>{{ TASK_LABELS[status] }}</span><span class="task-column-count">{{ filtered.filter(task => task.status === status).length }}</span></h2><BButton v-for="task in filtered.filter(task => task.status === status)" :key="task.id" variant="ghost" class="task-card" @click="open(task)"><strong>{{ task.title }}</strong><span v-if="activity(task)" class="task-card-activity">{{ activity(task) }}</span><span class="task-card-meta"><AgentIcon :agent="taskAgent(task)" /><small>{{ projectName(task.projectId) }}</small></span></BButton><p v-if="!filtered.some(task => task.status === status)" class="task-lane-empty">没有任务</p></section>
      </div>
      <div v-else class="task-list">
        <p v-if="!filtered.length" class="muted task-empty">{{ query ? '没有匹配的任务。' : '创建任务，关联执行会话与验收结果。' }}</p>
        <BButton v-for="task in filtered" :key="task.id" variant="ghost" class="task-row" :aria-label="`任务 ${task.title}`" @click="open(task)"><span><strong>{{ task.title }}</strong><small>{{ projectName(task.projectId) }}</small></span><span>{{ activity(task) || TASK_LABELS[task.status] }}</span></BButton>
      </div>
    </BScrollArea>
    <BSheet v-model:open="createOpen" title="新建任务" description="" side="right" class="task-sheet">
      <div class="task-form"><p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
        <TaskPresetPicker v-model="presets" :snapshot="snapshot" :project-id="createProject" :active="createOpen" :disabled="busy" @template="applyTemplate" @defaults="applyDefaults" />
        <BTextArea v-model="goal" label="目标与验收要求" :rows="4" :maxlength="20000" :disabled="busy" />
        <BTextField v-model="title" label="任务名称" :placeholder="suggestedTitle" :maxlength="200" :disabled="busy" />
        <BTextArea v-model="plan" label="计划" placeholder="可选，按步骤说明如何完成" :rows="3" :maxlength="20000" :disabled="busy" />
        <BSelectButton v-model="createProject" label="任务所属项目" :options="snapshot.projects.map(project => ({ value: project.id, label: project.name }))" :disabled="busy" />
        <BSelectButton v-model="agentId" label="执行 Agent" :options="snapshot.agents.filter(agent => agent.supported).map(agent => ({ value: agent.id, label: agent.name + (!agentCanStart(agent) ? ` · ${agentSetupStep(agent).label}` : '') }))" :disabled="busy" />
        <div v-if="selectedAgent" class="agent-setup-prompt"><span v-if="!agentCanStart(selectedAgent)">{{ agentSetupStep(selectedAgent).label }}</span><BButton size="sm" :disabled="busy" @click="setupOpen = true">{{ agentCanStart(selectedAgent) ? '连接与账号' : agentSetupStep(selectedAgent).action }}</BButton></div>
        <BDisclosureGroup label="执行设置" v-model:open="executionSettings"><div class="task-form"><ModelPicker v-model="model" v-model:catalog="modelCatalog" :agent="selectedAgent" :project-id="createProject" :disabled="busy" /><BSelectButton v-if="NATIVE_HISTORY_AGENTS.includes(agentId)" v-model="historyMode" label="历史保存" :disabled="busy" :options="[{ value: 'native', label: '由 Agent 保存' }, { value: 'local', label: '同时保留 Kona 运行记录' }]" /><BCheckbox v-model="isolated" label="使用独立工作副本" hint="从 Git 当前提交创建；不包含未提交改动。" :disabled="busy" /></div></BDisclosureGroup>
      </div>
      <template #footer><BButton :disabled="!available || busy || !goal.trim() || !createProject || !agentCanStart(selectedAgent)" @click="create()">创建任务</BButton><BButton variant="primary" :disabled="!available || busy || !goal.trim() || !createProject || !agentCanStart(selectedAgent)" @click="create(true)">开始执行</BButton></template>
    </BSheet>
    <AgentSetupPanel v-model:open="setupOpen" :agent="selectedAgent" :available="available" />
    <TaskPresetLibrary v-model:open="libraryOpen" :snapshot="snapshot" :project-id="project !== 'all' ? project : snapshot.projects[0]?.id || ''" :available="available" />
    <TaskDetails @task-feedback="emit('taskFeedback', $event)" @plan-feedback="emit('planFeedback', $event)" v-if="selected" :task="selected" :snapshot="snapshot" :available="available" @update:open="value => { if (!value) selectedId = '' }" @open-session="id => { selectedId = ''; emit('openSession', id) }" @execute="task => { selectedId = ''; emit('execute', task) }" @review-files="id => { selectedId = ''; emit('reviewFiles', id) }" />
  </section>
</template>
