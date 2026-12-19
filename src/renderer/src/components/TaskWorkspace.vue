<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import ActionButton from './ActionButton.vue'
import { Menu } from '@lucide/vue'
import type { PlanFeedback } from '../plan-feedback'
import { computed, ref, watch } from 'vue'
import { BButton, BScrollArea, BSearchField, BSegmentedControl, BSelectButton } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { Task } from '../../../shared/tasks'
import { sessionActive, TASK_LABELS, TASK_STATUSES } from '../../../shared/tasks'
import TaskDetails from './TaskDetails.vue'
import TaskCreateDialog from './TaskCreateDialog.vue'
import AgentIcon from './AgentIcon.vue'
import TaskPresetLibrary from './TaskPresetLibrary.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import IssueInboxPanel from './IssueInboxPanel.vue'
import BlindReviewPanel from './BlindReviewPanel.vue'
import MultiAgentComparePanel from './MultiAgentComparePanel.vue'
import WorktreeManagerPanel from './WorktreeManagerPanel.vue'

type TaskWorkspaceSection = 'tasks' | 'inbox' | 'blind-review' | 'compare' | 'worktrees'

const props = defineProps<{ snapshot: Snapshot; available: boolean; connectionError: string; initialTaskId: string }>()
const emit = defineEmits<{ openSession: [id: string]; execute: [task: Task]; reviewFiles: [id: string]; planFeedback: [value: PlanFeedback]; navigation: []; taskFeedback: [value: { sessionId: string; text: string }]; changed: [] }>()

const section = ref<TaskWorkspaceSection>('tasks')
const sectionOptions = liveI18n(() => ([
  { value: 'tasks', label: t('任务') },
  { value: 'inbox', label: t('收件箱') },
  { value: 'blind-review', label: t('盲审讨论') },
  { value: 'compare', label: t('多 Agent 对比') },
  { value: 'worktrees', label: 'Worktree' },
]))
const comparePrefill = ref<{ projectId: string; title: string; prompt: string } | null>(null)
function sendReviewToCompare(payload: { projectId: string; title: string; prompt: string }) {
  comparePrefill.value = payload
  section.value = 'compare'
}
function openSection(next: TaskWorkspaceSection) {
  section.value = next
}

const tasks = computed(() => props.snapshot.tasks ?? [])
const query = ref('')
const project = ref('all')
const view = ref<'board' | 'list'>('board')
const viewOptions = liveI18n(() => ([
  { value: 'list', label: t('列表') },
  { value: 'board', label: t('看板') },
]))

const filtered = computed(() => tasks.value.filter(task => (project.value === 'all' || task.projectId === project.value) && `${task.title}\n${task.goal}`.toLowerCase().includes(query.value.toLowerCase())))
const showEmptyIllustration = computed(() => section.value === 'tasks' && props.available && !props.connectionError && !tasks.value.length && project.value === 'all' && !query.value)
const emptyTaskHint = t('创建任务，关联执行会话与验收结果。')
const createOpen = ref(false), libraryOpen = ref(false), selectedId = ref('')
const createPrefill = ref<{ title: string; goal: string; projectId: string | null; ideaId: string | null } | null>(null)
const inboxRefreshKey = ref(0)
const createButton = ref<InstanceType<typeof ActionButton>>()
function beginCreate() {
  if (props.available && props.snapshot.projects.length) {
    createPrefill.value = null
    section.value = 'tasks'
    createOpen.value = true
  }
}
function promoteIdeaToTask(payload: { id: string; title: string; body: string; projectId: string | null }) {
  if (!props.available || !props.snapshot.projects.length) return
  createPrefill.value = {
    title: payload.title,
    goal: payload.body.trim() || payload.title,
    projectId: payload.projectId,
    ideaId: payload.id,
  }
  createOpen.value = true
}
defineExpose({ beginCreate, openSection })
const selected = computed(() => tasks.value.find(task => task.id === selectedId.value) ?? null)

function projectName(id: string) { return props.snapshot.projects.find(project => project.id === id)?.name ?? '' }
function taskAgent(task: Task) { return props.snapshot.sessions.find(session => session.id === task.currentSessionId)?.agentId ?? 'codex' }
function activity(task: Task) {
  const sessions = props.snapshot.sessions.filter(session => task.sessionIds.includes(session.id))
  return sessions.some(session => session.state === 'awaiting') ? t('等待确认') : sessions.some(session => sessionActive(session.state)) ? t('正在执行') : task.latestRun?.status === 'failed' ? t('运行失败') : task.latestRun?.status === 'cancelled' ? t('已停止') : null
}
function open(task: Task) { selectedId.value = task.id }
function openTaskById(id: string) {
  section.value = 'tasks'
  selectedId.value = id
}
watch(() => props.initialTaskId, id => {
  const task = tasks.value.find(task => task.id === id)
  if (task) {
    section.value = 'tasks'
    open(task)
  }
}, { immediate: true })
async function onTaskCreated(task: Task, execute: boolean) {
  const ideaId = createPrefill.value?.ideaId ?? null
  createPrefill.value = null
  if (ideaId && window.desktop?.inboxIdeaStatus) {
    try {
      await window.desktop.inboxIdeaStatus(ideaId, 'promoted', task.id)
      inboxRefreshKey.value++
    } catch {
      // Task is already created; keep navigation moving.
    }
  }
  section.value = 'tasks'
  project.value = task.projectId; query.value = ''
  if (execute) emit('execute', task)
  else open(task)
}
</script>
<template>
  <section class="task-workspace" :aria-label="t('任务工作区')">
    <header class="task-heading">
      <ActionButton class="mobile-only" variant="ghost" :label="t('打开会话导航')" shortcut="toggleNavigation" @click="emit('navigation')"><Menu aria-hidden="true" /></ActionButton>
      <h1>{{ t('任务') }}</h1>
      <BSegmentedControl v-model="section" :label="t('任务分区')" :options="sectionOptions" />
      <div v-if="section === 'tasks'" class="task-heading-actions">
        <BButton :disabled="!available" @click="libraryOpen = true">{{ t('角色与模板') }}</BButton>
        <ActionButton ref="createButton" variant="primary" :label="t('新建任务')" shortcut="newTask" :disabled="!available || !snapshot.projects.length" @click="beginCreate">{{ t('新建任务') }}</ActionButton>
      </div>
    </header>
    <p v-if="connectionError" class="inspection-error" role="alert">{{ connectionError }}</p>

    <template v-if="section === 'inbox'">
      <IssueInboxPanel :snapshot="snapshot" :available="available" :refresh-key="inboxRefreshKey" @open-task="openTaskById" @promote-idea="promoteIdeaToTask" @changed="emit('changed')" />
    </template>

    <template v-else-if="section === 'blind-review'">
      <BlindReviewPanel :snapshot="snapshot" :available="available" @open-session="emit('openSession', $event)" @open-task="openTaskById" @send-to-compare="sendReviewToCompare" @changed="emit('changed')" />
    </template>

    <template v-else-if="section === 'compare'">
      <MultiAgentComparePanel :snapshot="snapshot" :available="available" :prefill="comparePrefill" @open-session="emit('openSession', $event)" @changed="emit('changed')" />
    </template>

    <template v-else-if="section === 'worktrees'">
      <WorktreeManagerPanel :snapshot="snapshot" :available="available" @open-session="emit('openSession', $event)" @changed="emit('changed')" />
    </template>

    <template v-else>
      <div class="task-toolbar">
        <BSelectButton v-model="project" :label="t('任务项目')" :options="[{ value: 'all', label: t('所有项目') }, ...snapshot.projects.map(project => ({ value: project.id, label: project.name }))]" />
        <BSearchField v-model="query" :label="t('搜索任务')" hidden-label :placeholder="t('搜索任务')" />
        <BSegmentedControl v-model="view" :label="t('任务视图')" :options="viewOptions" />
      </div>
      <BScrollArea
        v-if="!showEmptyIllustration || view === 'board'"
        :orientation="view === 'board' ? 'horizontal' : 'vertical'"
        :label="view === 'board' ? t('任务泳道') : t('任务列表')"
        class="task-scroll"
        :class="{ 'task-scroll-empty-board': showEmptyIllustration }"
      >
        <div v-if="view === 'board'" class="task-board">
          <BScrollArea v-for="status in TASK_STATUSES" :key="status" class="task-column" :data-status="status" :label="TASK_LABELS[status]">
            <h2 class="task-column-title"><span>{{ TASK_LABELS[status] }}</span><span class="task-column-count">{{ filtered.filter(task => task.status === status).length }}</span></h2>
            <BButton v-for="task in filtered.filter(task => task.status === status)" :key="task.id" variant="ghost" class="task-card" @click="open(task)">
              <strong>{{ task.title }}</strong>
              <span v-if="activity(task)" class="task-card-activity">{{ activity(task) }}</span>
              <span class="task-card-meta"><AgentIcon :agent="taskAgent(task)" /><small>{{ projectName(task.projectId) }}</small></span>
            </BButton>
            <p v-if="!showEmptyIllustration && !filtered.some(task => task.status === status)" class="task-lane-empty">{{ t('没有任务') }}</p>
          </BScrollArea>
        </div>
        <div v-else class="task-list">
          <p v-if="!filtered.length" class="muted task-empty">{{ query ? t('没有匹配的任务。') : emptyTaskHint }}</p>
          <BButton v-for="task in filtered" :key="task.id" variant="ghost" class="task-row" :aria-label="t('任务 {0}', { 0: task.title })" @click="open(task)"><span><strong>{{ task.title }}</strong><small>{{ projectName(task.projectId) }}</small></span><span>{{ activity(task) || TASK_LABELS[task.status] }}</span></BButton>
        </div>
      </BScrollArea>
      <div v-if="showEmptyIllustration" class="illustrated-empty-state task-illustrated-empty">
        <EmptyStateIllustration scene="tasks" />
        <p>{{ emptyTaskHint }}</p>
      </div>
    </template>

    <TaskCreateDialog v-model:open="createOpen" :snapshot="snapshot" :available="available" :project-id="project" :prefill="createPrefill" @created="onTaskCreated" @dismissed="createPrefill = null; createButton?.focus({ preventScroll: true })" @changed="emit('changed')" />
    <TaskPresetLibrary v-model:open="libraryOpen" :snapshot="snapshot" :project-id="project !== 'all' ? project : snapshot.projects[0]?.id || ''" :available="available" />
    <TaskDetails @task-feedback="emit('taskFeedback', $event)" @plan-feedback="emit('planFeedback', $event)" v-if="selected" :task="selected" :snapshot="snapshot" :available="available" @update:open="value => { if (!value) selectedId = '' }" @open-session="id => { selectedId = ''; emit('openSession', id) }" @execute="task => { selectedId = ''; emit('execute', task) }" @review-files="id => { selectedId = ''; emit('reviewFiles', id) }" />
  </section>
</template>
