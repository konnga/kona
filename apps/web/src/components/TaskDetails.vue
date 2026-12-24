<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import type { PlanDraftReference, PlanFeedback } from '../plan-feedback'
import { computed, onUnmounted, ref, watch } from 'vue'
import { ArrowUpRight, Check, Copy, Folder, GitCompare, GitPullRequest, MessageSquare, Pencil } from '@lucide/vue'
import { BButton, BDisclosureGroup, BSelectButton, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import type { Snapshot } from '@kona/shared/protocol'
import type { Task, TaskAction, TaskDetail, TaskEvent } from '@kona/shared/tasks'
import { sessionActive, TASK_LABELS } from '@kona/shared/tasks'
import AgentIcon from './AgentIcon.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import PanelFrame from './PanelFrame.vue'
import TaskPlan from './TaskPlan.vue'
import PullRequestPanel from './PullRequestPanel.vue'
import TaskDelegation from './TaskDelegation.vue'
const props = defineProps<{ task: Task | null; snapshot: Snapshot; available: boolean; embedded?: boolean; resultMode?: boolean; draftReference?: PlanDraftReference | null }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; openSession: [id: string]; continueSession: [id: string]; execute: [task: Task]; reviewFiles: [id: string]; planFeedback: [value: PlanFeedback]; returnToDraft: []; taskFeedback: [value: { sessionId: string; text: string }]; busyChange: [value: boolean] }>()
const tasks = computed(() => props.snapshot.tasks ?? [])
const linking = ref(false)
const prOpen = ref(false)
const roleOpen = ref(false)
const copiedCwd = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
const selectedId = computed(() => props.task?.id ?? ''), detail = ref<TaskDetail | null>(null), editing = ref(false)
const editTitle = ref(''), editGoal = ref(''), editPlan = ref(''), editRevision = ref(0), linkSessionId = ref(''), note = ref('')
const error = ref(''), busy = ref(false), loading = ref(false)
const selected = computed(() => { const current = props.task, loaded = detail.value?.task; return loaded?.id === selectedId.value && (!current || loaded.revision > current.revision) ? loaded : current ?? null })
const staleEdit = computed(() => editing.value && selected.value?.revision !== editRevision.value)
const taskBusy = computed(() => !!selected.value && props.snapshot.sessions.some(session => selected.value!.sessionIds.includes(session.id) && sessionActive(session.state)))
const currentSession = computed(() => props.snapshot.sessions.find(session => session.id === selected.value?.currentSessionId))
const projectName = computed(() => props.snapshot.projects.find(project => project.id === selected.value?.projectId)?.name ?? '')
const currentAgent = computed(() => {
  const id = currentSession.value?.agentId
  if (!id) return null
  const info = props.snapshot.agents.find(agent => agent.id === id)
  return { id, name: info?.name ?? id }
})
const canGiveFeedback = computed(() => props.available && !busy.value && selected.value?.status !== 'accepted' && !!currentSession.value && !currentSession.value.archived)
const editable = computed(() => props.available && !busy.value && !taskBusy.value)
const linkOptions = computed(() => props.snapshot.sessions.filter(session => session.projectId === selected.value?.projectId && session.cwd === currentSession.value?.cwd && !session.archived && !sessionActive(session.state) && session.id !== selected.value?.currentSessionId && !tasks.value.some(task => task.id !== selected.value?.id && task.sessionIds.includes(session.id))))
const events: Record<TaskEvent['kind'], string> = liveI18n(() => ({ created: t('创建任务'), edited: t('更新目标或计划'), file_saved: t('保存文件，需重新验收'), branch_switched: t('切换分支，需重新验收'), git_operation: t('Git 操作，需重新核对'), pull_request: t('关联或更新 PR'), delegated: t('分派子任务'), result_returned: t('子任务结果回传'), child_changed: t('子任务变化，需重新核对'), dependencies_changed: t('更新任务依赖'), linked: t('关联会话'), started: t('开始执行'), completed: t('本轮执行结束'), cancelled: t('已停止执行'), failed: t('执行失败或中断'), review: t('提交验收'), accept: t('接受结果'), reopen: t('继续修改') }))
let generation = 0
let mounted = true
watch(busy, value => emit('busyChange', value))
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中操作任务。')); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('任务操作失败。') }
function activity(task: Task): { label: string; tone: 'accent' | 'warning' | 'danger' | 'neutral' } | null {
  const sessions = props.snapshot.sessions.filter(session => task.sessionIds.includes(session.id))
  if (sessions.some(session => session.state === 'awaiting')) return { label: t('等待确认'), tone: 'warning' }
  if (sessions.some(session => sessionActive(session.state))) return { label: t('正在执行'), tone: 'accent' }
  if (task.latestRun?.status === 'failed') return { label: t('运行失败'), tone: 'danger' }
  if (task.latestRun?.status === 'cancelled') return { label: t('已停止'), tone: 'neutral' }
  return null
}
function formatEventTime(ts: number): string {
  const date = new Date(ts)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleString(intlLocale(), {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}
function eventTone(kind: TaskEvent['kind']): 'accent' | 'success' | 'warning' | 'danger' | 'neutral' {
  if (kind === 'accept' || kind === 'completed' || kind === 'result_returned') return 'success'
  if (kind === 'failed') return 'danger'
  if (kind === 'review' || kind === 'cancelled' || kind === 'file_saved' || kind === 'branch_switched' || kind === 'git_operation' || kind === 'child_changed') return 'warning'
  if (kind === 'created' || kind === 'started' || kind === 'reopen' || kind === 'delegated' || kind === 'pull_request') return 'accent'
  return 'neutral'
}
function sessionInfo(id: string) {
  const session = props.snapshot.sessions.find(item => item.id === id)
  const agentName = session ? (props.snapshot.agents.find(agent => agent.id === session.agentId)?.name ?? session.agentId) : ''
  return { session, agentName }
}
async function copyCwd() {
  const path = currentSession.value?.cwd
  if (!path) return
  try {
    await navigator.clipboard.writeText(path)
    copiedCwd.value = true
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copiedCwd.value = false }, 1600)
  } catch {}
}
async function loadDetail(id: string) {
  const seq = ++generation; loading.value = true
  try { const value = await api().task(id); if (seq === generation && id === selectedId.value) detail.value = value }
  catch (value) { if (seq === generation) error.value = failure(value) }
  finally { if (seq === generation) loading.value = false }
}
watch(() => selected.value?.revision, () => { if (selectedId.value) void loadDetail(selectedId.value) })
async function mutate(action: () => Promise<Task>) {
  if (busy.value || !props.available) return
  busy.value = true; error.value = ''
  try { const task = await action(); if (selectedId.value === task.id) await loadDetail(task.id); return task }
  catch (value) { error.value = failure(value) }
  finally { busy.value = false }
}
function beginEdit() { const task = selected.value; if (!task) return; editTitle.value = task.title; editGoal.value = task.goal; editPlan.value = task.plan; editRevision.value = task.revision; editing.value = true }
async function save() {
  if (!selected.value) return
  const task = await mutate(() => api().editTask(selected.value!.id, editRevision.value, { title: editTitle.value, goal: editGoal.value, plan: editPlan.value }))
  if (task) editing.value = false
}
async function transition(action: TaskAction) {
  const task = selected.value; if (!task) return
  const updated = await mutate(() => api().transitionTask(task.id, task.revision, action, note.value))
  if (updated && mounted && selectedId.value === task.id) {
    note.value = ''
    if (props.resultMode && action === 'reopen') emit('continueSession', updated.currentSessionId)
  }
}
async function link() {
  const task = selected.value; if (!task || !linkSessionId.value) return
  if (await mutate(() => api().linkTaskSession(task.id, task.revision, linkSessionId.value))) linkSessionId.value = ''
}
function leave(action: 'open' | 'execute' | 'review') {
  const task = selected.value; if (!task) return
  if (!props.embedded) emit('update:open', false)
  if (action === 'execute') emit('execute', task)
  else if (action === 'review') emit('reviewFiles', task.currentSessionId)
  else emit('openSession', task.currentSessionId)
}

watch(selectedId, id => {
  generation++; detail.value = null; editing.value = false; roleOpen.value = false; note.value = ''; error.value = ''; linkSessionId.value = ''; copiedCwd.value = false
  if (id) void loadDetail(id)
}, { immediate: true })
onUnmounted(() => { generation++; mounted = false; if (copiedTimer) clearTimeout(copiedTimer) })
</script>
<template>
  <PanelFrame :open="!!task" :title="t('任务详情')" :embedded="embedded" :inline="!!resultMode" class="task-detail-panel" @update:open="emit('update:open', $event)">
      <div v-if="selected" class="task-detail">
        <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>

        <header class="task-detail-hero">
          <div class="task-detail-heading">
            <h3 v-if="resultMode">{{ t('任务验收') }}</h3>
            <h2 v-else>{{ selected.title }}</h2>
            <span class="sheet-pill" :data-tone="selected.status === 'accepted' ? 'success' : selected.status === 'review' ? 'warning' : selected.status === 'in_progress' ? 'accent' : 'neutral'">{{ TASK_LABELS[selected.status] }}</span>
          </div>

          <div v-if="!resultMode && (projectName || currentAgent || activity(selected) || selected.presets?.template)" class="task-detail-meta">
            <span v-if="projectName" class="task-detail-meta-item"><Folder aria-hidden="true" />{{ projectName }}</span>
            <span v-if="currentAgent" class="task-detail-meta-item"><AgentIcon :agent="currentAgent.id" />{{ currentAgent.name }}</span>
            <span v-if="activity(selected)" role="status" class="sheet-pill" :data-tone="activity(selected)!.tone">{{ activity(selected)!.label }}</span>
            <span v-if="selected.presets?.template" class="task-detail-meta-item">{{ selected.presets.template.name }} · v{{ selected.presets.template.revision }}</span>
          </div>

          <div v-if="(!resultMode && !editing) || (resultMode && selected.status === 'accepted' && currentSession)" class="task-detail-toolbar">
            <div class="task-detail-toolbar-group">
              <BButton v-if="!embedded && !resultMode" size="sm" :disabled="busy" @click="leave('open')"><MessageSquare aria-hidden="true" />{{ t('打开会话') }}</BButton>
              <BButton v-if="!resultMode" size="sm" :disabled="busy" @click="leave('review')"><GitCompare aria-hidden="true" />{{ t('查看改动') }}</BButton>
              <BButton v-if="currentSession && (!resultMode || selected.status === 'accepted')" size="sm" :disabled="!editable || editing || currentSession.archived" @click="prOpen = true"><GitPullRequest aria-hidden="true" />Pull Request</BButton>
            </div>
            <BButton v-if="!resultMode && !editing && selected.status !== 'accepted'" variant="ghost" class="task-edit-button" size="sm" :disabled="!editable" @click="beginEdit"><Pencil aria-hidden="true" />{{ t('编辑任务') }}</BButton>
          </div>
        </header>

        <section v-if="editing" class="task-detail-card task-detail-editor">
          <BTextField v-model="editTitle" :label="t('任务名称')" :maxlength="200" :disabled="busy" />
          <BTextArea v-model="editGoal" :label="t('目标与验收要求')" :rows="6" :maxlength="20000" :disabled="busy" />
          <BTextArea v-model="editPlan" :label="t('计划')" :rows="4" :maxlength="20000" :disabled="busy" />
          <p v-if="staleEdit" role="alert" class="inspection-error">{{ t('任务已变化。草稿已保留，请取消编辑后重新读取。') }}</p>
          <div class="task-actions task-editor-actions">
            <BButton variant="ghost" :disabled="busy" @click="editing = false">{{ t('取消编辑') }}</BButton>
            <BButton variant="primary" :disabled="!editable || staleEdit || !editTitle.trim() || !editGoal.trim()" @click="save">{{ t('保存任务') }}</BButton>
          </div>
        </section>

        <BDisclosureGroup v-if="!resultMode && selected.presets?.role" v-model:open="roleOpen" variant="plain" class="task-detail-disclosure" :label="t('任务角色：{0}', { 0: selected.presets.role.name })">
          <div class="task-role-body">
            <pre class="preset-copy">{{ selected.presets.role.instructions }}</pre>
            <div v-if="selected.presets.role.capabilities?.skills.length" class="task-role-caps"><span class="task-role-caps-label">Skills</span><span v-for="skill in selected.presets.role.capabilities.skills" :key="skill" class="sheet-pill">{{ skill }}</span></div>
            <div v-if="selected.presets.role.capabilities?.mcp.length" class="task-role-caps"><span class="task-role-caps-label">MCP</span><span v-for="server in selected.presets.role.capabilities.mcp" :key="server" class="sheet-pill">{{ server }}</span></div>
          </div>
        </BDisclosureGroup>

        <section v-if="!editing" class="task-detail-card task-detail-goal">
          <h3 class="task-section-label">{{ t('目标与验收要求') }}</h3>
          <div class="task-detail-markdown">
            <MarkdownMessage :text="selected.goal" :session-id="currentSession?.id ?? ''" :cwd="currentSession?.cwd ?? ''" />
          </div>
        </section>

        <TaskPlan
          v-if="!resultMode"
          v-show="!editing || !!draftReference"
          :key="selected.id"
          :task="selected"
          :available="canGiveFeedback && !editing"
          :draft-reference="draftReference ?? null"
          @feedback="emit('planFeedback', $event)"
          @return-to-draft="emit('returnToDraft')"
        />

        <section v-if="detail?.pullRequests?.length" :aria-label="t('任务关联 PR')" class="task-detail-card task-pr-card">
          <h3 class="task-section-label">Pull Request</h3>
          <div class="pull-request-content">
            <BButton v-for="pr in detail.pullRequests" :key="pr.url" variant="ghost" size="sm" class="task-pr-row" @click="api().openExternal(pr.url).catch(cause => { error = failure(cause) })">
              <GitPullRequest aria-hidden="true" />
              <span class="task-pr-title">#{{ pr.number }} {{ pr.title }}</span>
              <span class="sheet-pill" :data-tone="pr.state === 'merged' ? 'accent' : pr.state === 'open' ? 'success' : 'neutral'">{{ pr.state }}</span>
              <ArrowUpRight class="task-row-arrow" aria-hidden="true" />
            </BButton>
          </div>
        </section>

        <TaskDelegation v-if="detail?.delegation && (!resultMode || detail.delegation.children.length)" :key="selected.id" :task="selected" :detail="detail.delegation" :snapshot="snapshot" :available="available && !busy && !editing" @changed="loadDetail(selectedId)" @open-session="emit('openSession', $event)" @execute="emit('execute', $event)" @feedback="emit('taskFeedback', $event)" />

        <section v-if="!resultMode" class="task-detail-card task-sessions-card">
          <h3 class="task-section-label">{{ t('执行会话') }}</h3>
          <div class="task-sessions">
            <BButton v-for="id in selected.sessionIds" :key="id" variant="ghost" class="task-session-row" @click="emit('openSession', id)">
              <AgentIcon v-if="sessionInfo(id).session?.agentId" :agent="sessionInfo(id).session!.agentId" />
              <span class="task-session-title">{{ sessionInfo(id).session?.title || id }}</span>
              <span v-if="id === selected.currentSessionId" class="sheet-pill" data-tone="accent">{{ t('当前') }}</span>
              <ArrowUpRight class="task-row-arrow" aria-hidden="true" />
            </BButton>
            <div v-if="currentSession?.cwd" class="task-session-cwd">
              <Folder aria-hidden="true" />
              <code :title="currentSession.cwd">{{ currentSession.cwd }}</code>
              <BButton variant="ghost" size="sm" icon-only class="task-cwd-copy" :aria-label="copiedCwd ? t('已复制') : t('复制路径')" :title="copiedCwd ? t('已复制') : t('复制路径')" @click="copyCwd">
                <Check v-if="copiedCwd" aria-hidden="true" />
                <Copy v-else aria-hidden="true" />
              </BButton>
            </div>
          </div>
        </section>

        <BDisclosureGroup variant="plain" class="task-detail-disclosure" v-if="!resultMode && selected.status !== 'accepted' && linkOptions.length" :label="t('关联已有会话')" v-model:open="linking">
          <div class="task-form">
            <BSelectButton v-model="linkSessionId" :label="t('同目录会话')" :options="linkOptions.map(session => ({ value: session.id, label: `${session.agentId} · ${session.title}` }))" />
            <BButton size="sm" :disabled="!editable || !linkSessionId || editing" @click="link">{{ t('关联并设为当前') }}</BButton>
          </div>
        </BDisclosureGroup>

        <section v-if="['review', 'accepted'].includes(selected.status)" class="task-detail-card">
          <BTextArea v-model="note" :label="t('验收备注')" :maxlength="4000" :rows="2" :placeholder="t('可选，记录接受或继续修改的原因')" :disabled="busy" />
        </section>

        <section v-if="detail?.events.length" class="task-detail-card task-timeline-card">
          <div class="task-timeline-header">
            <h3 class="task-section-label">{{ t('任务记录') }}</h3>
            <span v-if="detail.hasEarlierEvents" class="task-events-note">{{ t('显示最近 100 条记录。') }}</span>
          </div>
          <ol class="task-events">
            <li v-for="(event, index) in detail.events" :key="event.id" :data-tone="eventTone(event.kind)" :data-latest="index === detail.events.length - 1 || undefined">
              <time :title="new Date(event.createdAt).toLocaleString(intlLocale())">{{ formatEventTime(event.createdAt) }}</time>
              <span class="task-event-rail" aria-hidden="true"><span class="task-event-dot" /></span>
              <div class="task-event-body">
                <span class="task-event-kind">{{ events[event.kind] }}</span>
                <p v-if="event.note">{{ event.note }}</p>
              </div>
            </li>
          </ol>
        </section>

        <BSpinner v-if="loading && !detail" :label="t('读取任务记录')" />
      </div>
      <template #footer><template v-if="selected">
        <BButton v-if="selected.status === 'todo'" variant="primary" :disabled="!editable || editing || !!currentSession?.archived" @click="leave('execute')">{{ t('执行任务') }}</BButton>
        <BButton v-if="selected.status === 'in_progress'" variant="primary" :disabled="!editable || editing || selected.latestRun?.status !== 'completed' || selected.latestRun.sessionId !== selected.currentSessionId" @click="transition('review')">{{ t('提交验收') }}</BButton>
        <BButton v-if="selected.status === 'review'" variant="primary" :disabled="!editable || editing" @click="transition('accept')">{{ t('接受结果') }}</BButton>
        <BButton v-if="selected.status === 'review'" :disabled="!editable || editing" @click="transition('review')">{{ t('重新提交验收') }}</BButton>
        <BButton v-if="selected.status === 'review' || selected.status === 'accepted'" :disabled="!editable || editing" @click="transition('reopen')">{{ t('继续修改') }}</BButton>
      </template></template>
  </PanelFrame>
  <PullRequestPanel v-if="currentSession" v-model:open="prOpen" :session="currentSession" @changed="selectedId && loadDetail(selectedId)" />
</template>
