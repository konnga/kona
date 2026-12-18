<script setup lang="ts">
import { t, liveI18n, intlLocale } from '../i18n'
import type { PlanDraftReference, PlanFeedback } from '../plan-feedback'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSelectButton, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import type { Snapshot } from '../../../shared/protocol'
import type { Task, TaskAction, TaskDetail, TaskEvent } from '../../../shared/tasks'
import { sessionActive, TASK_LABELS } from '../../../shared/tasks'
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
const sessionsOpen = ref(false), eventsOpen = ref(false)
const selectedId = computed(() => props.task?.id ?? ''), detail = ref<TaskDetail | null>(null), editing = ref(false)
const editTitle = ref(''), editGoal = ref(''), editPlan = ref(''), editRevision = ref(0), linkSessionId = ref(''), note = ref('')
const error = ref(''), busy = ref(false), loading = ref(false)
const selected = computed(() => { const current = props.task, loaded = detail.value?.task; return loaded?.id === selectedId.value && (!current || loaded.revision > current.revision) ? loaded : current ?? null })
const staleEdit = computed(() => editing.value && selected.value?.revision !== editRevision.value)
const taskBusy = computed(() => !!selected.value && props.snapshot.sessions.some(session => selected.value!.sessionIds.includes(session.id) && sessionActive(session.state)))
const currentSession = computed(() => props.snapshot.sessions.find(session => session.id === selected.value?.currentSessionId))
const canGiveFeedback = computed(() => props.available && !busy.value && selected.value?.status !== 'accepted' && !!currentSession.value && !currentSession.value.archived)
const editable = computed(() => props.available && !busy.value && !taskBusy.value)
const linkOptions = computed(() => props.snapshot.sessions.filter(session => session.projectId === selected.value?.projectId && session.cwd === currentSession.value?.cwd && !session.archived && !sessionActive(session.state) && session.id !== selected.value?.currentSessionId && !tasks.value.some(task => task.id !== selected.value?.id && task.sessionIds.includes(session.id))))
const events: Record<TaskEvent['kind'], string> = liveI18n(() => ({ created: t('创建任务'), edited: t('更新目标或计划'), file_saved: t('保存文件，需重新验收'), branch_switched: t('切换分支，需重新验收'), git_operation: t('Git 操作，需重新核对'), pull_request: t('关联或更新 PR'), delegated: t('分派子任务'), result_returned: t('子任务结果回传'), child_changed: t('子任务变化，需重新核对'), dependencies_changed: t('更新任务依赖'), linked: t('关联会话'), started: t('开始执行'), completed: t('本轮执行结束'), cancelled: t('已停止执行'), failed: t('执行失败或中断'), review: t('提交验收'), accept: t('接受结果'), reopen: t('继续修改') }))
let generation = 0
let mounted = true
watch(busy, value => emit('busyChange', value))
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中操作任务。')); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('任务操作失败。') }
function activity(task: Task) {
  const sessions = props.snapshot.sessions.filter(session => task.sessionIds.includes(session.id))
  return sessions.some(session => session.state === 'awaiting') ? t('等待确认') : sessions.some(session => sessionActive(session.state)) ? t('正在执行') : task.latestRun?.status === 'failed' ? t('运行失败') : task.latestRun?.status === 'cancelled' ? t('已停止') : null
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
  generation++; detail.value = null; editing.value = false; roleOpen.value = false; note.value = ''; error.value = ''; linkSessionId.value = ''
  if (id) void loadDetail(id)
}, { immediate: true })
onUnmounted(() => { generation++; mounted = false })
</script>
<template>
  <PanelFrame :open="!!task" :title="t('任务详情')" :embedded="embedded" :inline="!!resultMode" @update:open="emit('update:open', $event)">
      <div v-if="selected" class="task-detail">
        <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
        <div class="task-detail-heading">
          <h3 v-if="resultMode">{{ t('任务验收') }}</h3>
          <h2 v-else>{{ selected.title }}</h2>
          <span class="sheet-pill" :data-tone="selected.status === 'accepted' ? 'success' : selected.status === 'review' ? 'warning' : selected.status === 'in_progress' ? 'accent' : 'neutral'">{{ TASK_LABELS[selected.status] }}</span>
        </div>
        <p v-if="!resultMode && activity(selected)" role="status" class="muted">{{ activity(selected) }}</p>
        <template v-if="editing"><BTextField v-model="editTitle" :label="t('任务名称')" :maxlength="200" :disabled="busy" /><BTextArea v-model="editGoal" :label="t('目标与验收要求')" :maxlength="20000" :disabled="busy" /><BTextArea v-model="editPlan" :label="t('计划')" :maxlength="20000" :disabled="busy" /><p v-if="staleEdit" role="alert" class="inspection-error">{{ t('任务已变化。草稿已保留，请取消编辑后重新读取。') }}</p><div class="task-actions"><BButton :disabled="!editable || staleEdit || !editTitle.trim() || !editGoal.trim()" @click="save">{{ t('保存任务') }}</BButton><BButton variant="ghost" :disabled="busy" @click="editing = false">{{ t('取消编辑') }}</BButton></div></template>
        <BDisclosureGroup v-if="!resultMode && selected.presets?.role" v-model:open="roleOpen" variant="plain" :label="t('任务角色：{0}', { 0: selected.presets.role.name })"><pre class="preset-copy">{{ selected.presets.role.instructions }}</pre><p v-if="selected.presets.role.capabilities?.skills.length">Skills：{{ selected.presets.role.capabilities.skills.join('、') }}</p><p v-if="selected.presets.role.capabilities?.mcp.length">MCP：{{ selected.presets.role.capabilities.mcp.join('、') }}</p></BDisclosureGroup>
        <p v-if="!resultMode && selected.presets?.template" class="muted">{{ t('模板来源：') }}{{ selected.presets.template.name }} · v{{ selected.presets.template.revision }}</p>
        <section v-if="!editing"><h3>{{ t('目标与验收要求') }}</h3><p class="task-copy">{{ selected.goal }}</p></section>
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
        <BButton v-if="!resultMode && !editing && selected.status !== 'accepted'" variant="ghost" class="task-edit-button" size="sm" :disabled="!editable" @click="beginEdit">{{ t('编辑任务') }}</BButton>
        <TaskDelegation v-if="detail?.delegation && (!resultMode || detail.delegation.children.length)" :key="selected.id" :task="selected" :detail="detail.delegation" :snapshot="snapshot" :available="available && !busy && !editing" @changed="loadDetail(selectedId)" @open-session="emit('openSession', $event)" @execute="emit('execute', $event)" @feedback="emit('taskFeedback', $event)" />
        <BDisclosureGroup v-if="!resultMode" v-model:open="sessionsOpen" variant="plain" :label="t('执行会话')"><section class="task-sessions"><BButton v-for="id in selected.sessionIds" :key="id" variant="ghost" @click="emit('openSession', id)">{{ snapshot.sessions.find(session => session.id === id)?.agentId }} · {{ snapshot.sessions.find(session => session.id === id)?.title }}{{ id === selected.currentSessionId ? t(' · 当前') : '' }}</BButton><code>{{ currentSession?.cwd }}</code></section></BDisclosureGroup>
        <BDisclosureGroup variant="plain" v-if="!resultMode && selected.status !== 'accepted' && linkOptions.length" :label="t('关联已有会话')" v-model:open="linking"><div class="task-form"><BSelectButton v-model="linkSessionId" :label="t('同目录会话')" :options="linkOptions.map(session => ({ value: session.id, label: `${session.agentId} · ${session.title}` }))" /><BButton size="sm" :disabled="!editable || !linkSessionId || editing" @click="link">{{ t('关联并设为当前') }}</BButton></div></BDisclosureGroup>
        <div v-if="!resultMode || selected.status === 'accepted'" class="task-actions"><BButton v-if="!embedded" :disabled="busy" @click="leave('open')">{{ t('打开会话') }}</BButton><BButton v-if="!resultMode" :disabled="busy" @click="leave('review')">{{ t('查看改动') }}</BButton><BButton v-if="currentSession" :disabled="!editable || editing || currentSession.archived" @click="prOpen = true">Pull Request</BButton></div>
        <div v-if="detail?.pullRequests?.length" :aria-label="t('任务关联 PR')" class="pull-request-content"><BButton v-for="pr in detail.pullRequests" :key="pr.url" variant="ghost" @click="api().openExternal(pr.url).catch(cause => { error = failure(cause) })">#{{ pr.number }} {{ pr.title }} · {{ pr.state }}</BButton></div>
        <BTextArea v-if="['review', 'accepted'].includes(selected.status)" v-model="note" :label="t('验收备注')" :maxlength="4000" :rows="2" :placeholder="t('可选，记录接受或继续修改的原因')" :disabled="busy" />
        <BDisclosureGroup v-model:open="eventsOpen" variant="plain" v-if="detail?.events.length" :label="t('任务记录')"><p v-if="detail.hasEarlierEvents" class="muted">{{ t('显示最近 100 条记录。') }}</p><ol class="task-events"><li v-for="event in detail.events" :key="event.id"><span>{{ events[event.kind] }}</span><time>{{ new Date(event.createdAt).toLocaleString(intlLocale()) }}</time><p v-if="event.note">{{ event.note }}</p></li></ol></BDisclosureGroup>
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
