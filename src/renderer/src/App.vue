<script setup lang="ts">
import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue'
import { BButton, BCheckbox, BDisclosureGroup, BMenu, BProvider, BScrollArea, BSearchField, BSelectButton, BSheet, BSplitView, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import { AgentComposer } from '@buddy-ui/agent'
import ConversationItem from './components/ConversationItem.vue'
import { useWorkbench } from './use-workbench'
import type { PlanDraftReference, PlanFeedback } from './plan-feedback'
import { reviewLocation, type ReviewDraftReference, type ReviewFeedback } from './diff-review'
import SessionWorkspace from './components/SessionWorkspace.vue'
import ConversationProcess from './components/ConversationProcess.vue'
import TaskWorkspace from './components/TaskWorkspace.vue'
import WorkOverview from './components/WorkOverview.vue'
import { canHandoff, handoffTargets } from './work-overview'
import SessionNavigation from './components/SessionNavigation.vue'
import TerminalPanel from './components/TerminalPanel.vue'
import { dirtyFiles, invalidateWorkspaceFiles } from './file-drafts'
import { pendingWork, TASK_LABELS, taskPrompt } from '../../shared/tasks'
import type { PendingRequest, PendingWork, Task } from '../../shared/tasks'
import WorkBuddyPanel from './components/WorkBuddyPanel.vue'
import DoubaoPanel from './components/DoubaoPanel.vue'
import NativeSessionsPanel from './components/NativeSessionsPanel.vue'
import AgentCapabilitiesPanel from './components/AgentCapabilitiesPanel.vue'
import ModelPicker from './components/ModelPicker.vue'
import WorkbuddyAccountPanel from './components/WorkbuddyAccountPanel.vue'
import type { WorkbuddyAgent } from '../../shared/workbuddy-account'
import type { AgentId, ChatItem, Session } from '../../shared/protocol'
import { NATIVE_HISTORY_AGENTS } from '../../shared/native-history'
import type { AgentModel } from '../../shared/agent-models'
import type { PendingListPosition } from './pending-list'

const work = useWorkbench()
const { planReferences, reviewReferences } = work
const { snapshot, detail, transcript, historyMode, nativeHistoryAvailable, activeId, projectId, agentId, model, isolated, attachments, attaching, draft, error, connectionError, connected, loading, sending, session, running, readyAgents, probing, runtime } = work
const savedTheme = localStorage.getItem('kona.theme')
const theme = ref<'system' | 'light' | 'dark'>(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : 'system')
watch(theme, value => localStorage.setItem('kona.theme', value))
const settings = ref(false), sidebarOpen = ref(false), showArchived = ref(false), renameOpen = ref(false)
const workbuddyOpen = ref(false)
const workbuddyAccountOpen = ref(false), workbuddyAccountId = ref<WorkbuddyAgent>('workbuddy')
const doubaoOpen = ref(false)
const capabilitiesOpen = ref(false)
watch(activeId, () => { capabilitiesOpen.value = false })
const nativeOpen = ref(false), nativeTarget = ref<Session | null>(null)
const query = ref(''), newTitle = ref('')
const paths = reactive<Record<string, string>>({})
const agentExpanded = reactive<Record<string, boolean>>({})
const checkingModel = reactive<Record<string, boolean>>({})
const scroll = ref<InstanceType<typeof BScrollArea>>()
const composer = ref<InstanceType<typeof AgentComposer>>()
const followOutput = ref(true), modelSettings = ref(false)
const modelCatalog = ref<{ context: string; models: AgentModel[] } | null>(null)
const handoffOpen = ref(false), handoffInstruction = ref(''), handoffTarget = ref<AgentId>('codex')
const handoffSourceId = ref(''), overview = ref<InstanceType<typeof WorkOverview>>()
watch(activeId, id => { if (handoffOpen.value && id !== handoffSourceId.value) handoffOpen.value = false })
const savedWorkspace = localStorage.getItem('kona.workspaceOpen')
const workspaceOpen = ref(savedWorkspace === null ? localStorage.getItem('kona.filesDocked') === 'true' : savedWorkspace === 'true'), terminalOpen = ref(false)
const workspaceView = ref('files')
const resultTarget = ref<import('../../shared/run-results').RunResultTarget | null>(null)
const splitWidth = ref(Number(localStorage.getItem('kona.fileSplit')) || 55)
watch(workspaceOpen, value => localStorage.setItem('kona.workspaceOpen', String(value)))
watch(splitWidth, value => localStorage.setItem('kona.fileSplit', String(value)))
function openWorkspace(view = workspaceView.value) { workspaceView.value = view; workspaceOpen.value = true }
function openResults(runId?: string) {
  const id = session.value?.id
  const selected = runId ?? snapshot.value.latestRuns?.find(run => run.sessionId === id)?.id
  resultTarget.value = id && selected ? { sessionId: id, runId: selected } : null
  openWorkspace('results')
}
const messageSearchOpen = ref(false), messageQuery = ref('')
const tasksOpen = ref(localStorage.getItem('kona.activeView') === 'tasks'), taskTargetId = ref('')
const overviewOpen = ref(localStorage.getItem('kona.activeView') === 'overview')
const overviewReturn = ref('')
watch([overviewOpen, tasksOpen], ([overview, tasks]) => {
  localStorage.setItem('kona.activeView', overview ? 'overview' : tasks ? 'tasks' : 'conversation')
})
const pendingReturn = shallowRef<{ sessionId: string; position: PendingListPosition } | null>(null)
const pendingPosition = shallowRef<PendingListPosition | null>(null)
const taskCount = computed(() => (snapshot.value.pending ?? pendingWork(snapshot.value.tasks ?? [], snapshot.value.sessions)).length)
const sessionTask = computed(() => snapshot.value.tasks?.find(task => task.sessionIds.includes(activeId.value)))
const draftReference = ref<PlanDraftReference | null>(null)
const reviewReference = ref<ReviewDraftReference | null>(null)
const sentReviewTarget = ref<{ id: string } | null>(null)
watch([workspaceOpen, workspaceView, sessionTask, tasksOpen, planReferences], () => {
  const source = draftReference.value
  if (source && (!workspaceOpen.value || workspaceView.value !== 'task' || tasksOpen.value || source.taskId !== sessionTask.value?.id || !planReferences.value.some(reference => reference.quote === source.quote))) {
    draftReference.value = null
  }
})
watch([workspaceOpen, workspaceView, tasksOpen, reviewReferences], () => {
  const source = reviewReference.value
  if (source && (!workspaceOpen.value || workspaceView.value !== 'changes' || tasksOpen.value || !reviewReferences.value.some(reference => reference.note.id === source.note.id))) {
    reviewReference.value = null
  }
  if (!workspaceOpen.value || !['changes', 'files'].includes(workspaceView.value) || tasksOpen.value) sentReviewTarget.value = null
})
const handoffAgents = computed(() => session.value ? handoffTargets(snapshot.value, session.value) : [])
const handoffAvailable = computed(() => !!session.value && connected.value && runtime.value.state === 'connected' && canHandoff(snapshot.value, session.value))
const activeProject = computed(() => snapshot.value.projects.find(p => p.id === (session.value?.projectId ?? projectId.value)))
const activeAgent = computed(() => snapshot.value.agents.find(a => a.id === (session.value?.agentId ?? agentId.value)))
const displayedItems = computed(() => transcript.source === 'native' ? transcript.items : detail.value?.items ?? [])
const filteredItems = computed(() => !messageSearchOpen.value || !messageQuery.value.trim() ? displayedItems.value : displayedItems.value.filter(item => `${item.title}\n${item.text}`.toLowerCase().includes(messageQuery.value.trim().toLowerCase())))
type TranscriptEntry = { id: string; item: ChatItem } | { id: string; process: ChatItem[] }
const transcriptEntries = computed(() => {
  const entries: TranscriptEntry[] = []
  for (const item of filteredItems.value) {
    const completedStep = !messageSearchOpen.value && ['tool', 'thinking'].includes(item.kind) && item.state === 'done'
    const previous = entries[entries.length - 1]
    if (completedStep && previous && 'process' in previous) previous.process.push(item)
    else if (completedStep) entries.push({ id: item.id, process: [item] })
    else entries.push({ id: item.id, item })
  }
  return entries
})
watch(sessionTask, task => { if (!task && workspaceView.value === 'task') workspaceView.value = 'files' })
const states = { idle: '就绪', starting: '启动中', running: '正在处理', awaiting: '等待确认', stopping: '正在停止', error: '运行失败' }
const menuItems = computed(() => [{ id: 'history-source', label: transcript.source === 'native' ? (session.value?.historyMode === 'native' ? '查看临时记录' : '查看运行记录') : '查看原生历史', disabled: running.value || !session.value?.nativeId || !NATIVE_HISTORY_AGENTS.includes(session.value.agentId) }, { id: 'search', label: '搜索已加载消息' }, { id: 'capabilities', label: 'Skills 与 MCP' }, { id: 'rename', label: '重命名' }, { id: 'handoff', label: '移交给其他 Agent', disabled: !handoffAvailable.value }, { id: 'archive', label: session.value?.archived ? '恢复会话' : '归档会话', disabled: running.value }])
const canCompose = computed(() => connected.value && (runtime.value.state === 'connected' || running.value) && !attaching.value && !session.value?.archived && sessionTask.value?.status !== 'accepted' && (activeId.value ? !!session.value : !!projectId.value && !!activeAgent.value?.installed && !!activeAgent.value.supported))
watch(() => snapshot.value.agents, agents => { for (const agent of agents) if (!(agent.id in paths)) paths[agent.id] = agent.command ?? '' })
watch(displayedItems, async () => { if (followOutput.value) { await nextTick(); scroll.value?.scrollTo({ top: scroll.value.viewport?.scrollHeight ?? 0 }) } })
function onScroll(): void { const element = scroll.value?.viewport; if (element) followOutput.value = element.scrollHeight - element.scrollTop - element.clientHeight < 120 }
async function select(id: string, follow = true, reload = false): Promise<void> {
  overviewOpen.value = false; overviewReturn.value = ''
  pendingReturn.value = null
  pendingPosition.value = null
  tasksOpen.value = false; sidebarOpen.value = false; followOutput.value = follow
  if (!reload && id && id === activeId.value && session.value) {
    try { await work.refresh() }
    catch (cause) { connectionError.value = cause instanceof Error ? cause.message : '暂时无法读取会话。' }
  }
  else await work.select(id)
}
function openOverview() {
  overviewOpen.value = true; tasksOpen.value = false; sidebarOpen.value = false
  overviewReturn.value = ''; pendingReturn.value = null
  void overview.value?.restore()
}
async function openOverviewSession(id: string) {
  const selection = select(id)
  overviewReturn.value = id
  await selection
}
async function openOverviewHandoff(id: string) {
  await openOverviewSession(id)
  if (session.value?.id !== id || overviewOpen.value || tasksOpen.value) return
  openHandoff()
}
async function openOverviewResult(id: string, runId?: string) {
  await openOverviewSession(id)
  if (session.value?.id !== id || overviewOpen.value || tasksOpen.value) return
  openResults(runId)
  await nextTick()
  document.querySelector<HTMLElement>('.session-results')?.focus()
}
async function openOverviewPending(item: PendingWork) {
  workspaceOpen.value = false
  const selection = select(item.sessionId, false, item.kind === 'approval')
  overviewReturn.value = item.sessionId
  await selection
  if (session.value?.id !== item.sessionId || overviewReturn.value !== item.sessionId || tasksOpen.value || overviewOpen.value) return
  if (item.kind === 'approval') await focusRequest(item.request)
  else if (item.kind === 'failure') await work.showRuntime()
  else if (item.kind === 'code-review') {
    reviewReference.value = null
    sentReviewTarget.value = { id: item.review.id }
    openWorkspace('changes')
  }
}
async function newProjectSession(id: string) {
  await select('')
  if (snapshot.value.projects.some(project => project.id === id)) projectId.value = id
  query.value = ''
  await nextTick()
  composer.value?.focus()
}
async function focusRequest(request?: PendingRequest | null) {
  const id = activeId.value
  workspaceOpen.value = false
  followOutput.value = false
  messageSearchOpen.value = false
  messageQuery.value = ''
  await nextTick()
  if (activeId.value !== id || workspaceOpen.value || tasksOpen.value || overviewOpen.value) return
  const cards = [...(scroll.value?.viewport?.querySelectorAll<HTMLElement>('[data-pending-item]') ?? [])]
  const card = request ? cards.find(card => card.dataset.pendingItem === request.itemId && card.dataset.requestId === request.requestId) : cards[0]
  if (!card) {
    if (request) error.value = '此请求已处理或过期。'
    return
  }
  card.scrollIntoView({ block: 'start', inline: 'nearest' })
  card.focus({ preventScroll: true })
}
async function openPending(item: PendingWork, position: PendingListPosition) {
  if (item.kind === 'approval') workspaceOpen.value = false
  const selection = select(item.sessionId, item.kind === 'failure', item.kind === 'approval')
  const destination = { sessionId: item.sessionId, position }
  pendingReturn.value = destination
  await selection
  if (pendingReturn.value !== destination || session.value?.id !== item.sessionId || tasksOpen.value) return
  if (item.kind === 'approval') await focusRequest(item.request)
  else if (item.kind === 'code-review') {
    reviewReference.value = null
    sentReviewTarget.value = { id: item.review.id }
    openWorkspace('changes')
  }
}
function openTasks(id = '') {
  overviewOpen.value = false; overviewReturn.value = ''
  pendingReturn.value = null
  pendingPosition.value = null
  taskTargetId.value = id
  tasksOpen.value = true
  sidebarOpen.value = false
}
function returnToPending() {
  const position = pendingReturn.value?.position
  if (!position) return
  openTasks()
  pendingPosition.value = position
}
async function executeTask(task: Task) {
  await select(task.currentSessionId)
  if (session.value?.id !== task.currentSessionId) return
  openWorkspace('task')
  const prompt = taskPrompt(task)
  if (draft.value.trim() && draft.value !== prompt) { error.value = '会话已有草稿，请核对后发送。'; return }
  if (!draft.value.trim()) work.appendFeedback(task.currentSessionId, prompt)
  await work.send(prompt)
}
async function reviewTaskFiles(id: string) { await select(id); if (session.value?.id === id) openWorkspace('changes') }
function toggleTheme(): void { theme.value = (theme.value === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme.value === 'dark') ? 'light' : 'dark' }
async function menu(id: string): Promise<void> {
  if (id === 'history-source') { if (transcript.source === 'native') await work.showRuntime(); else await work.showNative() }
  else if (id === 'capabilities') capabilitiesOpen.value = true
  else if (id === 'search') { messageSearchOpen.value = true; messageQuery.value = ''; followOutput.value = false }
  else if (id === 'archive') await work.archive()
  else if (id === 'handoff') openHandoff()
  else { newTitle.value = session.value?.title ?? ''; renameOpen.value = true }
}
function openHandoff() {
  if (!handoffAvailable.value || !session.value) { error.value = '此会话现在无法移交，请核对执行状态与可用 Agent。'; return }
  handoffSourceId.value = session.value.id
  handoffTarget.value = handoffAgents.value[0]!.id; handoffInstruction.value = ''; error.value = ''; handoffOpen.value = true
}
async function handoff(): Promise<void> {
  if (!handoffAvailable.value || handoffSourceId.value !== activeId.value || !handoffAgents.value.some(agent => agent.id === handoffTarget.value)) return
  const returning = !!overviewReturn.value
  if (await work.handoff(handoffTarget.value, handoffInstruction.value, handoffSourceId.value)) {
    handoffOpen.value = false
    if (returning) overviewReturn.value = activeId.value
  }
}
function feedback(value: { sessionId: string; text: string }): void { work.appendFeedback(value.sessionId, value.text) }
async function reviewFeedback(value: ReviewFeedback) {
  work.appendReviewFeedback(value)
  await nextTick()
  if (activeId.value === value.sessionId && !tasksOpen.value) composer.value?.focus()
}
async function taskFeedback(value: { sessionId: string; text: string }) {
  work.appendFeedback(value.sessionId, value.text)
  workspaceOpen.value = false
  await select(value.sessionId)
  await nextTick()
  if (activeId.value === value.sessionId) composer.value?.focus()
}
async function continueSession(id: string) {
  workspaceOpen.value = false
  await select(id)
  await nextTick()
  if (activeId.value === id) composer.value?.focus()
}
async function planFeedback(value: PlanFeedback) {
  work.appendPlanFeedback(value)
  workspaceOpen.value = false
  await select(value.sessionId)
  await nextTick()
  if (activeId.value === value.sessionId && !tasksOpen.value) composer.value?.focus()
}
function openPlanReference(reference: PlanDraftReference) {
  if (reference.taskId !== sessionTask.value?.id) return
  draftReference.value = { ...reference }
  openWorkspace('task')
}
function openReviewReference(reference: ReviewDraftReference) {
  if (session.value?.id !== activeId.value) return
  sentReviewTarget.value = null
  reviewReference.value = { ...reference }
  openWorkspace('changes')
}
async function returnToDraft() {
  workspaceOpen.value = false
  await nextTick()
  composer.value?.focus()
}
function referenceMessage(text: string) { if (activeId.value) work.appendFeedback(activeId.value, `关于以下消息：\n${text.split('\n').map(line => `> ${line}`).join('\n')}\n\n`) }
watch(activeId, id => {
  resultTarget.value = null
  messageSearchOpen.value = false; messageQuery.value = ''; draftReference.value = null; reviewReference.value = null; sentReviewTarget.value = null
  if (pendingReturn.value?.sessionId !== id) pendingReturn.value = null
})
async function rename(): Promise<void> { await work.rename(newTitle.value); if (!error.value) renameOpen.value = false }
async function checkModel(id: AgentId, cancel = false): Promise<void> {
  if (!window.desktop || checkingModel[id]) return
  checkingModel[id] = true; error.value = ''
  try { if (cancel) await window.desktop.cancelAgentModelCheck(id); else await window.desktop.checkAgentModel(id); await work.refresh() }
  catch (value) { error.value = value instanceof Error ? value.message : '无法开始模型验证。' }
  finally { checkingModel[id] = false }
}
function openNative(target: Session | null = null): void { nativeTarget.value = target; nativeOpen.value = true; sidebarOpen.value = false }
async function selectNative(session: Session): Promise<void> {
  try { await work.refresh(); await select(session.id) }
  catch (value) { error.value = value instanceof Error ? value.message : '读取关联会话失败' }
}
async function earlierNative(): Promise<void> {
  const element = scroll.value?.viewport, oldHeight = element?.scrollHeight ?? 0, oldTop = element?.scrollTop ?? 0
  followOutput.value = false
  await work.earlierNative(); await nextTick()
  if (element) element.scrollTop = oldTop + element.scrollHeight - oldHeight
}
</script>

<template>
  <BProvider :theme="theme" material="solid" class="workspace">
    <aside class="navigation" aria-label="会话导航">
      <header class="navigation-brand"><span class="brand-mark" aria-hidden="true">K</span><strong>Kona</strong><BButton class="mobile-only" variant="ghost" size="sm" aria-label="关闭会话导航" @click="sidebarOpen = false">×</BButton></header>
      <BButton class="new-conversation" @click="select('')"><span aria-hidden="true">＋</span> 新会话</BButton>
      <BButton variant="ghost" class="nav-action overview-nav" :aria-current="overviewOpen ? 'page' : undefined" @click="openOverview">总览</BButton>
      <BButton variant="ghost" class="nav-action task-nav" :aria-current="tasksOpen ? 'page' : undefined" @click="openTasks()">任务<span v-if="taskCount" class="nav-count">{{ taskCount }}</span></BButton>
      <div class="session-search"><BSearchField v-model="query" label="搜索会话" hidden-label placeholder="搜索会话" /></div>
      <BScrollArea label="会话列表" class="sessions-scroll">
        <SessionNavigation :snapshot="snapshot" :active-id="activeId" :archived="showArchived" :query="query" @select="select" @create="newProjectSession" />
      </BScrollArea>
      <footer class="navigation-footer">
        <BButton variant="ghost" class="nav-action" @click="openNative()">原生会话</BButton>
        <BButton variant="ghost" class="nav-action" @click="showArchived = !showArchived">{{ showArchived ? '返回会话' : '归档' }}</BButton>
        <BButton variant="ghost" class="nav-action" @click="settings = true; sidebarOpen = false">Agent <span class="nav-count">{{ readyAgents.length }}</span></BButton>
        <BButton variant="ghost" class="nav-action" @click="toggleTheme">切换外观</BButton>
        <span v-if="dirtyFiles.length" class="muted editor-draft-count">{{ dirtyFiles.length }} 个文件未保存</span>
      </footer>
    </aside>
    <WorkOverview ref="overview" v-show="overviewOpen" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')"
      @navigation="sidebarOpen = true" @create="newProjectSession" @open-session="openOverviewSession" @handoff="openOverviewHandoff" @open-result="openOverviewResult" @open-task="openTasks" @open-pending="openOverviewPending" @changed="work.refresh" />
    <TaskWorkspace @task-feedback="taskFeedback" @plan-feedback="planFeedback" v-if="tasksOpen" :snapshot="snapshot" :initial-task-id="taskTargetId" :pending-position="pendingPosition" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')" @navigation="sidebarOpen = true" @open-session="select" @open-pending="openPending" @execute="executeTask" @review-files="reviewTaskFiles" />
    <section v-show="!tasksOpen && !overviewOpen" class="conversation" :data-history-source="transcript.source">
      <header class="conversation-header">
        <BButton variant="ghost" size="sm" class="mobile-only" aria-label="打开会话导航" @click="sidebarOpen = true">☰</BButton>
        <div v-if="pendingReturn" class="pending-return">
          <BButton variant="ghost" size="sm" @click="returnToPending"><span aria-hidden="true">‹</span> 返回待处理</BButton>
        </div>
        <div v-else-if="overviewReturn" class="pending-return">
          <BButton variant="ghost" size="sm" @click="openOverview"><span aria-hidden="true">‹</span> 返回总览</BButton>
        </div>
        <div class="conversation-heading"><h1>{{ session?.title ?? '新会话' }}</h1><span v-if="activeProject" :title="activeProject.path" class="project-name">{{ activeProject.name }}</span></div>
        <BButton v-if="session?.state === 'awaiting'" variant="ghost" size="sm" class="awaiting-action" @click="focusRequest()">等待确认</BButton>
        <span v-else-if="session && session.state !== 'idle'" class="run-status" role="status"><BSpinner v-if="running" label="正在运行" size="sm" />{{ states[session.state] }}</span>
        <span v-if="!connected" class="connection-status">{{ loading ? '连接后台…' : '后台未连接' }}</span>
        <BButton v-if="session" variant="ghost" size="sm" :aria-pressed="workspaceOpen" @click="workspaceOpen ? workspaceOpen = false : openWorkspace()">工作区</BButton>
        <BButton v-if="session" variant="ghost" size="sm" :aria-pressed="terminalOpen" @click="terminalOpen = !terminalOpen">终端</BButton>
        <BMenu v-if="session" :items="menuItems" @select="menu"><BButton variant="ghost" size="sm" aria-label="会话操作">···</BButton></BMenu>
      </header>
      <BSplitView v-model="splitWidth" label="对话与工作区分屏" primary-label="对话工作区" secondary-label="任务与文件工作区" :min="30" :max="75" :disabled="!workspaceOpen || !session" class="conversation-split" :class="{ 'with-workspace': workspaceOpen && session }">
      <template #primary><div class="conversation-primary">
      <div v-if="error || connectionError" class="error-banner" role="alert"><span>{{ error || connectionError }}</span><BButton variant="ghost" size="sm" aria-label="关闭错误提示" @click="error = ''; connectionError = ''">×</BButton></div>
      <div v-if="runtime.detail && runtime.state !== 'connected'" class="runtime-banner" role="status"><span>{{ runtime.detail }}</span><BButton v-if="runtime.state !== 'updating'" size="sm" :disabled="runtime.state === 'update-pending' && !runtime.canRestart" @click="work.reconnect">重新连接</BButton></div>
      <div v-if="sessionTask" class="task-session-bar"><BButton variant="ghost" size="sm" @click="openWorkspace('task')">目标与计划</BButton><BButton v-if="!running && sessionTask.latestRun" variant="ghost" size="sm" @click="openResults()">检查结果</BButton><span>{{ TASK_LABELS[sessionTask.status] }}</span></div>
      <div v-if="messageSearchOpen" class="message-search"><BSearchField v-model="messageQuery" label="搜索已加载消息" hidden-label placeholder="搜索已加载消息" /><span>{{ filteredItems.length }} 条</span><BButton variant="ghost" size="sm" aria-label="关闭消息搜索" @click="messageSearchOpen = false">×</BButton></div>
      <BScrollArea ref="scroll" label="会话内容" class="conversation-scroll" @scroll="onScroll">
        <div v-if="transcript.source === 'native'" class="native-transcript-actions">
          <BButton v-if="transcript.cursor" size="sm" :disabled="transcript.loading" @click="earlierNative">加载更早记录</BButton>
          <BButton variant="ghost" size="sm" :disabled="transcript.loading" @click="work.refreshNative">刷新历史</BButton>
          <BSpinner v-if="transcript.loading" label="正在读取原生历史" size="sm" />
        </div>
        <div v-if="transcript.source === 'native' && transcript.error" class="native-transcript-error" role="alert"><p>{{ transcript.error }}</p><p v-if="transcript.hasSnapshot" class="muted">下方保留上次读取的历史。</p><BButton size="sm" @click="work.showRuntime">{{ session?.historyMode === 'native' ? '查看临时运行记录' : '查看 Kona 运行记录' }}</BButton></div>
        <div v-if="!displayedItems.length && !(transcript.source === 'native' && (transcript.loading || transcript.error))" class="welcome">
          <div class="welcome-mark" aria-hidden="true">K</div><h2>{{ session?.nativeLinked ? '继续原来的任务' : '今天想完成什么？' }}</h2>
          <template v-if="session?.nativeLinked"><p>{{ transcript.source === 'native' ? '原生会话尚无可显示的消息。' : `继续使用 ${activeAgent?.name} 的原生上下文。` }}</p><BButton v-if="transcript.source !== 'native'" @click="work.showNative">查看原生历史</BButton></template>
          <p v-if="!snapshot.projects.length">选择项目，与熟悉的 Agent 一起工作。</p>
          <BButton v-if="!snapshot.projects.length" :disabled="!connected" @click="work.addProject">选择项目</BButton>
        </div>
        <div v-if="displayedItems.length" class="transcript">
          <p v-if="!filteredItems.length" class="muted">已加载消息中没有匹配结果。</p>
          <template v-for="entry in transcriptEntries" :key="entry.id">
            <ConversationProcess v-if="'process' in entry" :items="entry.process" />
            <section v-else-if="entry.item.state === 'pending' && entry.item.requestId && (entry.item.kind === 'approval' || entry.item.kind === 'question')"
              class="pending-request" :data-pending-item="entry.item.id" :data-request-id="entry.item.requestId"
              :aria-label="entry.item.title || (entry.item.kind === 'approval' ? '等待确认' : '待回答')" tabindex="-1">
              <ConversationItem :item="entry.item" @answer="work.answer" />
            </section>
            <ConversationItem v-else :item="entry.item" @answer="work.answer" @reference="referenceMessage" />
          </template>
        </div>
      </BScrollArea>
      <footer class="composer-area"><div class="composer-container">
        <div v-if="!session?.archived && planReferences.length" class="composer-plan-references" role="group" aria-label="草稿中的计划引用">
          <BButton v-for="reference in planReferences" :key="reference.quote" variant="ghost" size="sm" :title="reference.excerpt" @click="openPlanReference(reference)">计划第 {{ reference.line + 1 }} 行 <span aria-hidden="true">↗</span></BButton>
        </div>
        <div v-if="!session?.archived && reviewReferences.length" class="composer-plan-references" role="group" aria-label="草稿中的代码批注">
          <BButton v-for="reference in reviewReferences" :key="reference.note.id" variant="ghost" size="sm" :title="`${reference.note.path} · ${reviewLocation(reference.note)}`" @click="openReviewReference(reference)">
            <span class="composer-reference-path">{{ reference.note.path }}</span>
            <span>{{ reviewLocation(reference.note) }}</span><span aria-hidden="true">↗</span>
          </BButton>
        </div>
        <div v-if="session?.archived" class="archived-message">已归档 <BButton size="sm" @click="work.archive">恢复会话</BButton></div>
        <AgentComposer v-else ref="composer" v-model="draft" :attachments="attachments" editable-while-busy :busy="running || sending" :disabled="!canCompose" :placeholder="attaching ? '正在添加附件…' : projectId || session ? '描述你的任务…' : '先选择项目，再开始对话'" @send="work.send" @stop="work.stop" @attach="work.attach" @remove-attachment="work.removeAttachment">
          <template #tools><template v-if="!session">
            <BSelectButton v-model="agentId" label="Agent" placeholder="选择 Agent" :options="readyAgents.map(agent => ({ value: agent.id, label: agent.name }))" :disabled="sending" />
            <BSelectButton v-if="snapshot.projects.length" v-model="projectId" label="项目" placeholder="选择项目" :options="snapshot.projects.map(project => ({ value: project.id, label: project.name }))" :disabled="sending" />
            <BButton variant="ghost" size="sm" @click="work.addProject">添加项目</BButton>
            <BButton variant="ghost" size="sm" aria-label="会话设置" @click="modelSettings = true">{{ isolated ? '独立副本' : '设置' }}</BButton>
          </template><span v-else class="composer-agent">{{ activeAgent?.name }}<span v-if="session.model"> · {{ session.model }}</span></span></template>
        </AgentComposer>
      </div></footer>
      <TerminalPanel v-if="terminalOpen && session" :key="session.id" :session="session" :available="connected && runtime.state === 'connected'" @hide="terminalOpen = false" />
      </div></template>
      <template #secondary><SessionWorkspace @task-feedback="taskFeedback" v-if="session" v-show="workspaceOpen" :open="workspaceOpen && !tasksOpen && !overviewOpen" v-model:view="workspaceView" :draft-reference="draftReference" :review-reference="reviewReference" :sent-review-target="sentReviewTarget" @clear-review-reference="reviewReference = null" @review-feedback="reviewFeedback" @return-to-draft="returnToDraft" @plan-feedback="planFeedback" @update:open="workspaceOpen = $event" :session="session" :task="sessionTask ?? null" :snapshot="snapshot" :items="displayedItems" :result-target="resultTarget" :available="connected && runtime.state === 'connected'" @feedback="feedback" @workspace-changed="invalidateWorkspaceFiles($event, snapshot.sessions)" @open-session="select" @continue-session="continueSession" @execute="executeTask" @review-files="reviewTaskFiles" /></template>
      </BSplitView>
    </section>
    <BSheet v-model:open="sidebarOpen" title="会话" description="" side="left">
      <BButton class="new-conversation" @click="select('')">＋ 新会话</BButton>
      <BButton variant="ghost" class="nav-action" @click="openOverview">总览</BButton>
      <BButton variant="ghost" class="nav-action" @click="openTasks()">任务 {{ taskCount || '' }}</BButton>
      <div class="session-search"><BSearchField v-model="query" label="搜索会话" hidden-label placeholder="搜索会话" /></div>
      <SessionNavigation :snapshot="snapshot" :active-id="activeId" :archived="showArchived" :query="query" @select="select" @create="newProjectSession" />
      <template #footer><BButton variant="ghost" @click="openNative()">原生会话</BButton><BButton variant="ghost" @click="showArchived = !showArchived">{{ showArchived ? '返回会话' : '归档' }}</BButton><BButton variant="ghost" @click="settings = true; sidebarOpen = false">Agent</BButton><BButton variant="ghost" @click="toggleTheme">外观</BButton></template>
    </BSheet>
    <BSheet v-model:open="settings" title="Agent" description="" side="right"><div class="agent-settings">
      <div class="settings-actions"><BButton size="sm" @click="work.detect">重新检测</BButton></div>
      <section v-for="agent in snapshot.agents" :key="agent.id" class="agent-setting">
        <div class="agent-setting-heading"><strong>{{ agent.name }}</strong><span class="agent-availability" :data-ready="agent.supported && agent.installed && agent.accountConnected !== false || undefined">{{ agent.id === 'doubao' ? '开放平台' : !agent.supported ? '待接入' : agent.accountConnected === false ? '待登录' : agent.installed ? '已安装' : '未安装' }}</span></div>
        <p class="muted">{{ agent.id === 'doubao' ? '豆包工作原生会话与消息' : agent.detail }}<template v-if="agent.version"> · {{ agent.version }}</template></p>
        <BButton v-if="agent.id === 'workbuddy' || agent.id === 'workbuddy-ai'" size="sm" @click="workbuddyAccountId = agent.id; settings = false; workbuddyAccountOpen = true">账号登录</BButton>
        <BButton v-if="agent.id === 'workbuddy'" size="sm" @click="settings = false; workbuddyOpen = true">配置与连接</BButton>
        <BButton v-if="agent.id === 'doubao'" size="sm" @click="settings = false; doubaoOpen = true">配置与连接</BButton>
        <div v-if="agent.supported && agent.installed && agent.accountConnected !== false" class="model-picker-actions">
          <BButton size="sm" :disabled="Boolean(probing[agent.id])" @click="work.probeAgent(agent.id)">{{ probing[agent.id] ? '正在连接…' : '检查连接' }}</BButton>
          <BButton v-if="agent.modelCheckRunning" size="sm" :disabled="Boolean(checkingModel[agent.id])" @click="checkModel(agent.id, true)">取消模型验证</BButton>
          <BButton v-else size="sm" title="发送一条测试消息，可能消耗模型额度" :disabled="Boolean(checkingModel[agent.id]) || runtime.state !== 'connected'" @click="checkModel(agent.id)">验证默认模型</BButton>
          <BSpinner v-if="agent.modelCheckRunning" size="sm" label="正在验证模型" />
        </div>
        <p v-if="agent.probe" :class="agent.probe.status === 'failed' ? 'inspection-error' : 'muted'" role="status">{{ agent.probe.detail }}</p>
        <p v-if="agent.supported && agent.installed && agent.accountConnected !== false && !agent.modelCheckRunning && !agent.modelCheck" class="muted">发送一条测试消息，可能消耗模型额度。</p>
        <p v-if="agent.modelCheck && !agent.modelCheckRunning" :class="agent.modelCheck.status === 'failed' ? 'inspection-error' : 'muted'" role="status">{{ agent.modelCheck.detail }} <time>{{ new Date(agent.modelCheck.checkedAt).toLocaleString() }}</time></p>
        <BDisclosureGroup v-if="agent.supported" :open="agentExpanded[agent.id] ?? false" label="执行路径" @update:open="agentExpanded[agent.id] = $event">
          <BTextField :model-value="paths[agent.id] ?? ''" :label="`${agent.name} 可执行路径`" hidden-label placeholder="留空自动检测" @update:model-value="paths[agent.id] = $event" />
          <BButton size="sm" class="path-save" :disabled="Boolean(probing[agent.id])" @click="work.configure(agent.id, paths[agent.id] ?? '')">保存</BButton>
        </BDisclosureGroup>
      </section>
    </div></BSheet>
    <WorkBuddyPanel v-model:open="workbuddyOpen" />
    <WorkbuddyAccountPanel v-model:open="workbuddyAccountOpen" :agent-id="workbuddyAccountId" />
    <DoubaoPanel v-model:open="doubaoOpen" />
    <NativeSessionsPanel v-model:open="nativeOpen" :projects="snapshot.projects" :agents="snapshot.agents" :target="nativeTarget" :project-id="projectId" @select="selectNative" />
    <AgentCapabilitiesPanel v-model:open="capabilitiesOpen" :session="session ?? null" :sessions="snapshot.sessions" />
    <BSheet v-model:open="renameOpen" title="重命名会话" description=""><BTextField v-model="newTitle" label="会话名称" /><template #footer><BButton variant="primary" :disabled="!newTitle.trim()" @click="rename">保存</BButton></template></BSheet>
    <BSheet v-model:open="modelSettings" title="会话设置" description=""><div class="session-options"><ModelPicker v-model="model" v-model:catalog="modelCatalog" :agent="activeAgent" :project-id="projectId" :disabled="sending || runtime.state !== 'connected'" /><BSelectButton v-if="nativeHistoryAvailable" v-model="historyMode" label="历史保存" :options="[{ value: 'native', label: '由 Agent 保存' }, { value: 'local', label: '同时保留 Kona 运行记录' }]" /><p v-if="nativeHistoryAvailable && historyMode === 'native'" class="muted">Kona 保存关联与运行记录，正文只作临时显示。后台退出后从 Agent 读取历史；上传附件和结果文件快照保留在本机。</p><p v-else-if="!nativeHistoryAvailable" class="muted">此 Agent 暂不支持读取原生历史，Kona 会保留运行记录。</p><BCheckbox v-model="isolated" label="使用独立工作副本" hint="从 Git 当前提交创建 worktree；未提交的改动不会复制。归档会话会保留文件。" /></div><template #footer><BButton @click="modelSettings = false">完成</BButton></template></BSheet>
    <BSheet v-model:open="handoffOpen" title="移交任务" description="新会话将接收可见历史，并在同一个工作目录中继续。原会话保留。"><div class="session-options"><BSelectButton v-model="handoffTarget" label="接手 Agent" :options="handoffAgents.map(agent => ({ value: agent.id, label: agent.name }))" :disabled="sending" /><BTextArea v-model="handoffInstruction" label="补充要求" placeholder="说明下一步要完成什么" :disabled="sending" /><p v-if="error" role="alert" class="inspection-error">{{ error }}</p></div><template #footer><BButton variant="primary" :disabled="sending || !handoffAvailable || handoffSourceId !== activeId || !handoffAgents.some(agent => agent.id === handoffTarget)" @click="handoff">移交并继续</BButton></template></BSheet>
  </BProvider>
</template>
