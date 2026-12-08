<script setup lang="ts">
import { ArrowUpRight, ChevronLeft, ChevronUp, ChevronDown, Plus, X, Ellipsis, PanelLeft, FolderOpen, Globe, Terminal, LayoutDashboard, ListTodo } from '@lucide/vue'
import { computed, nextTick, provide, reactive, ref, shallowRef, watch } from 'vue'
import { BButton, BCheckbox, BMenu, BProvider, BScrollArea, BSearchField, BSelectButton, BSheet, BSplitView, BSpinner, BTextArea, BTextField } from '@buddy-ui/vue'
import { AgentComposer } from '@buddy-ui/agent'
import ConversationTimeline from './components/ConversationTimeline.vue'
import { conversationSearchText } from './conversation-presentation'
import { captureConversationScroll, restoreConversationScroll, type ConversationScrollPosition } from './conversation-scroll'
import { useWorkbench } from './use-workbench'
import { useWorkspaceLayout } from './use-workspace-layout'
import type { ConversationWorkspace } from './conversation-workspace'
import { openBrowserKey } from './browser-context'
import type { PlanDraftReference, PlanFeedback } from './plan-feedback'
import { reviewLocation, type ReviewDraftReference, type ReviewFeedback } from './diff-review'
import SessionWorkspace from './components/SessionWorkspace.vue'
import WorkspaceToggle from './components/WorkspaceToggle.vue'
import TaskWorkspace from './components/TaskWorkspace.vue'
import WorkOverview from './components/WorkOverview.vue'
import SessionCollaboration from './components/SessionCollaboration.vue'
import type { CollaborationPosition, CollaborationTarget } from './task-collaboration'
import { canHandoff, handoffTargets } from './work-overview'
import { useNativeDiscovery } from './use-native-discovery'
import { discoveryKey } from './native-discovery'
import type { NativeThread } from '../../shared/native-history'
import SessionNavigation from './components/SessionNavigation.vue'
import NavigationActions from './components/NavigationActions.vue'
import NavigationResize from './components/NavigationResize.vue'
import SettingsPage from './components/SettingsPage.vue'
import AgentSettings from './components/AgentSettings.vue'
import AgentIcon from './components/AgentIcon.vue'
import AgentStatusBar from './components/AgentStatusBar.vue'
import SessionStatusBar from './components/SessionStatusBar.vue'
import { sessionStatusReadable } from './session-status-read'
import { dirtyFiles, invalidateWorkspaceFiles } from './file-drafts'
import { pendingWork, TASK_LABELS, taskPrompt } from '../../shared/tasks'
import type { PendingRequest, PendingWork, Task } from '../../shared/tasks'
import WorkBuddyPanel from './components/WorkBuddyPanel.vue'
import DoubaoPanel from './components/DoubaoPanel.vue'
import NativeSessionsPanel from './components/NativeSessionsPanel.vue'
import AgentCapabilitiesPanel from './components/AgentCapabilitiesPanel.vue'
import ModelPicker from './components/ModelPicker.vue'
import AgentSetupPanel from './components/AgentSetupPanel.vue'
import { agentCanStart, agentSetupStep, nativeAccountAgent } from '../../shared/agent-setup'
import type { AgentId, Session } from '../../shared/protocol'
import { NATIVE_HISTORY_AGENTS } from '../../shared/native-history'
import type { AgentModel } from '../../shared/agent-models'
import type { PendingListPosition } from './pending-list'

const work = useWorkbench()
const { planReferences, reviewReferences } = work
const discoveryAvailable = computed(() => work.connected.value && work.runtime.value.state === 'connected')
const discovery = useNativeDiscovery(work.snapshot, discoveryAvailable)
const collapsedAgents = reactive<Record<string, boolean>>({})
try { const saved = JSON.parse(localStorage.getItem('kona.navigation.collapsedAgents') ?? '{}'); if (saved && typeof saved === 'object' && !Array.isArray(saved)) for (const [key, value] of Object.entries(saved).slice(-500)) if (value === true) collapsedAgents[key] = true } catch {}
function toggleAgent(key: string) { if (query.value.trim()) return; if (collapsedAgents[key]) delete collapsedAgents[key]; else collapsedAgents[key] = true; try { localStorage.setItem('kona.navigation.collapsedAgents', JSON.stringify(collapsedAgents)) } catch {} }
const openingNative = ref(''), nativeOpenError = ref<{ key: string; message: string } | null>(null)
let navigationRevision = 0
async function openDiscovered(projectId: string, thread: NativeThread) {
  const revision = ++navigationRevision, group = discovery.state[discoveryKey(projectId, thread.agentId)]
  if (!group || !window.desktop) return
  const key = `native:${group.profileId}:${thread.agentId}:${thread.id}`
  openingNative.value = key; nativeOpenError.value = null
  try {
    const linked = await window.desktop.linkNativeSession({ projectId, agentId: thread.agentId, nativeId: thread.id })
    await work.refresh()
    if (revision === navigationRevision && discovery.state[discoveryKey(projectId, thread.agentId)]?.stamp === group.stamp) await select(linked.id)
  } catch (cause) { if (revision === navigationRevision) nativeOpenError.value = { key: discoveryKey(projectId, thread.agentId), message: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '无法打开原生会话。' } }
  finally { if (openingNative.value === key) openingNative.value = '' }
}
const { snapshot, detail, transcript, historyMode, nativeHistoryAvailable, activeId, projectId, agentId, model, isolated, attachments, attaching, draft, error, connectionError, connected, loading, sending, session, running, readyAgents, runtime } = work
const savedTheme = localStorage.getItem('kona.theme')
const theme = ref<'system' | 'light' | 'dark'>(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : 'system')
watch(theme, value => localStorage.setItem('kona.theme', value))
const setupOpen = ref(false), setupAgentId = ref<AgentId>('codex')
const setupAgent = computed(() => snapshot.value.agents.find(agent => agent.id === setupAgentId.value))
function openAgentSetup(id: AgentId) { setupAgentId.value = id; settings.value = false; setupOpen.value = true }
async function sendWithSetup(text: string) { if (!currentAgentCanStart.value) { openAgentSetup(activeAgent.value?.id ?? agentId.value); return }; await work.send(text) }
async function setupReady() { await work.refresh(); await nextTick(); if (!tasksOpen.value && !overviewOpen.value && !preferencesOpen.value) composer.value?.focus() }
const settings = ref(false), sidebarOpen = ref(false), showArchived = ref(false), renameOpen = ref(false)
const preferencesOpen = ref(false), preferencesSection = ref('general')
let preferencesReturn: HTMLElement | null = null
function openPreferences() { preferencesReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null; sidebarOpen.value = false; preferencesOpen.value = true }
async function closePreferences() {
  preferencesOpen.value = false
  await nextTick()
  if (preferencesReturn?.getClientRects().length) preferencesReturn.focus()
  else if (!tasksOpen.value && !overviewOpen.value && (!compact.value || !workspaceOpen.value)) composer.value?.focus()
  else [...document.querySelectorAll<HTMLElement>('.conversation .workspace-toggle, [aria-label="打开会话导航"]')].find(element => element.getClientRects().length)?.focus()
}
const workbuddyOpen = ref(false)
const doubaoOpen = ref(false)
const capabilitiesOpen = ref(false)
watch(activeId, () => { capabilitiesOpen.value = false })
const nativeOpen = ref(false), nativeTarget = ref<Session | null>(null)
const nativeProjectId = ref(''), nativeAgentId = ref<AgentId>('codex')
const query = ref(''), newTitle = ref('')
const scroll = ref<InstanceType<typeof BScrollArea>>()
const composer = ref<InstanceType<typeof AgentComposer>>()
const followOutput = ref(true), modelSettings = ref(false)
const modelCatalog = ref<{ context: string; models: AgentModel[] } | null>(null)
const handoffOpen = ref(false), handoffInstruction = ref(''), handoffTarget = ref<AgentId>('codex')
const handoffSourceId = ref(''), overview = ref<InstanceType<typeof WorkOverview>>()
watch(activeId, id => { if (handoffOpen.value && id !== handoffSourceId.value) handoffOpen.value = false })
const { root: conversationRoot, compact, navigationCollapsed, navigationWidth, navigationDisplayWidth, navigationMax, navigationDesktop, workspaceOpen, desktopOpen, preferredSplit, splitWidth, splitMin, splitMax, revealConversation: revealConversationLayout } = useWorkspaceLayout()
const workspaceView = ref('new')
const workspace = ref<InstanceType<typeof SessionWorkspace>>()
const workspaceExpanded = ref(false)
function revealConversation() { workspaceExpanded.value = false; revealConversationLayout() }
const terminalOpen = computed(() => workspaceOpen.value && workspaceView.value === 'terminal')
async function openBrowser(url?: string) {
  tasksOpen.value = false; overviewOpen.value = false; sidebarOpen.value = false
  workspaceOpen.value = true
  await nextTick()
  if (url) await workspace.value?.openBrowser(url)
  else workspace.value?.openView('browser')
}
provide(openBrowserKey, openBrowser)
const conversationWorkspace = computed<ConversationWorkspace | undefined>(() => {
  const current = session.value
  if (!current) return undefined
  return { sessionId: current.id, cwd: current.cwd,
    openFile: file => { if (session.value?.id !== current.id) return; workspaceOpen.value = true; void nextTick(() => workspace.value?.openFile(file.path, undefined, file.line)) },
    openChanges: path => { if (session.value?.id !== current.id) return; workspaceOpen.value = true; void nextTick(() => workspace.value?.openChanges(path)) },
  }
})
async function browserReference(text: string) {
  if (activeId.value) work.appendFeedback(activeId.value, text)
  else draft.value += `${draft.value ? '\n\n' : ''}${text}`
  revealConversation(); await nextTick(); composer.value?.focus()
}
const resultTarget = ref<import('../../shared/run-results').RunResultTarget | null>(null)
function openWorkspace(view = workspaceView.value) { workspaceView.value = view; workspaceOpen.value = true; void nextTick(() => workspace.value?.openView(view)) }
async function setWorkspaceOpen(open: boolean) {
  const restoreToggleFocus = document.activeElement?.classList.contains('workspace-toggle')
  workspaceOpen.value = open
  if (!open) workspaceExpanded.value = false
  if (!restoreToggleFocus) return
  await nextTick()
  const toggle = [...document.querySelectorAll<HTMLButtonElement>('.conversation .workspace-toggle')].find(button => button.getClientRects().length)
  toggle?.focus()
}
function reopenNavigation() { navigationCollapsed.value = false; sidebarOpen.value = matchMedia('(max-width: 1050px)').matches }
function openResults(runId?: string) {
  const id = session.value?.id
  const selected = runId ?? snapshot.value.latestRuns?.find(run => run.sessionId === id)?.id
  resultTarget.value = id && selected ? { sessionId: id, runId: selected } : null
  openWorkspace('results')
}
const messageSearchOpen = ref(false), messageQuery = ref('')
const recordView = ref(false)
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
const collaboration = ref<InstanceType<typeof SessionCollaboration>>()
const hasCollaboration = ref(false)
interface CollaborationReturn {
  sessionId: string; parentId: string; childId: string; top: number; follow: boolean
  workspace: boolean; view: string; result: typeof resultTarget.value; terminal: boolean
  searchOpen: boolean; query: string; source: 'native' | 'runtime'; overview: string
  position: CollaborationPosition | null
  nativeView: ReturnType<typeof work.captureNativeView>
}
const collaborationReturn = shallowRef<CollaborationReturn | null>(null)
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
const usesOtherProfile = computed(() => !!session.value && (session.value.profileId ?? '') !== (activeAgent.value?.selectedProfile?.id ?? ''))
const currentAgentCanStart = computed(() => usesOtherProfile.value ? !!activeAgent.value?.installed : agentCanStart(activeAgent.value))
watch([() => activeAgent.value?.id, () => activeAgent.value?.command, () => runtime.value.state], async () => {
  const agent = activeAgent.value
  if (runtime.value.state !== 'connected' || !window.desktop || !agent?.installed || !nativeAccountAgent(agent.id) || agent.selectedProfile?.kind === 'api' || running.value || Date.now() - (agent.nativeAccount?.checkedAt ?? 0) < 60000) return
  try { await window.desktop.nativeAccountStatus(agent.id); await work.refresh() } catch { /* Existing native configuration can still be tried. */ }
})
const displayedItems = computed(() => transcript.source === 'native' ? transcript.items : [...transcript.runtimePrefix, ...(detail.value?.items ?? [])])
const filteredItems = computed(() => !messageSearchOpen.value || !messageQuery.value.trim() ? displayedItems.value : displayedItems.value.filter(item => conversationSearchText(item).toLowerCase().includes(messageQuery.value.trim().toLowerCase())))
const timeline = ref<InstanceType<typeof ConversationTimeline>>()
const searchIndex = ref(0)
const searchCurrent = computed(() => messageSearchOpen.value && messageQuery.value.trim() ? filteredItems.value[searchIndex.value]?.id ?? '' : '')
let searchPosition: ConversationScrollPosition | undefined, searchFollow = false
watch(messageSearchOpen, async open => {
  if (open) { searchPosition = scroll.value?.viewport ? captureConversationScroll(scroll.value.viewport) : undefined; searchFollow = followOutput.value; followOutput.value = false }
  else { await nextTick(); if (searchPosition && scroll.value?.viewport) restoreConversationScroll(scroll.value.viewport, searchPosition); followOutput.value = searchFollow }
})
watch([messageQuery, activeId], () => { searchIndex.value = 0 })
watch(() => filteredItems.value.length, length => { searchIndex.value = Math.min(searchIndex.value, Math.max(0, length - 1)) })
watch(searchCurrent, async id => { if (id) { await nextTick(); await timeline.value?.reveal(id) } })
function moveSearch(direction: number) { if (filteredItems.value.length) searchIndex.value = (searchIndex.value + direction + filteredItems.value.length) % filteredItems.value.length }
watch(sessionTask, task => { if (!task && workspaceView.value === 'task') workspaceView.value = 'new' })
const states = { idle: '就绪', starting: '启动中', running: '正在处理', awaiting: '等待确认', stopping: '正在停止', error: '运行失败' }
const menuItems = computed(() => [{ id: 'history-source', label: transcript.source === 'native' ? (session.value?.historyMode === 'native' ? '查看临时记录' : '查看运行记录') : '查看原生历史', disabled: running.value || !session.value?.nativeId || !NATIVE_HISTORY_AGENTS.includes(session.value.agentId) }, { id: 'records', label: recordView.value ? '返回精简会话' : '查看逐条记录' }, { id: 'search', label: '搜索已加载消息' }, { id: 'capabilities', label: 'Skills 与 MCP' }, { id: 'rename', label: '重命名' }, { id: 'handoff', label: '移交给其他 Agent', disabled: !handoffAvailable.value }, { id: 'archive', label: session.value?.archived ? '恢复会话' : '归档会话', disabled: running.value }])
const canCompose = computed(() => connected.value && (runtime.value.state === 'connected' || running.value) && !attaching.value && !session.value?.archived && sessionTask.value?.status !== 'accepted' && (activeId.value ? !!session.value : !!projectId.value && !!activeAgent.value?.supported))
let scrollRevision = 0, scrollView = '', scrollSession = ''
const sourceScroll = new Map<string, { position: ConversationScrollPosition; follow: boolean }>()
watch([displayedItems, () => transcript.source], async () => {
  const revision = ++scrollRevision, viewport = scroll.value?.viewport
  const key = `${activeId.value}:${transcript.source}`, sameSession = scrollSession === activeId.value
  const position = viewport && sameSession ? captureConversationScroll(viewport) : undefined
  if (sameSession && key !== scrollView && position) sourceScroll.set(scrollView, { position, follow: followOutput.value })
  const saved = sameSession && key !== scrollView ? sourceScroll.get(key) : undefined
  scrollView = key; scrollSession = activeId.value
  if (sourceScroll.size > 100) sourceScroll.delete(sourceScroll.keys().next().value!)
  const follow = saved?.follow ?? followOutput.value
  await nextTick()
  if (revision !== scrollRevision || !scroll.value?.viewport) return
  if (follow) scroll.value.scrollTo({ top: scroll.value.viewport.scrollHeight })
  else if (saved?.position || position) restoreConversationScroll(scroll.value.viewport, saved?.position ?? position!)
  followOutput.value = follow
})
function onScroll(): void { const element = scroll.value?.viewport; if (element) followOutput.value = element.scrollHeight - element.scrollTop - element.clientHeight < 120 }
async function select(id: string, follow = true, reload = false): Promise<void> {
  navigationRevision++; nativeOpenError.value = null
  if (collaborationReturn.value && !snapshot.value.tasks?.find(task => task.id === collaborationReturn.value!.childId)?.sessionIds.includes(id)) collaborationReturn.value = null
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
  collaborationReturn.value = null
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
  revealConversation()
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
async function newProjectSession(id: string, agent?: AgentId) {
  await select('')
  if (snapshot.value.projects.some(project => project.id === id)) projectId.value = id
  if (agent) agentId.value = agent
  query.value = ''
  await nextTick()
  composer.value?.focus()
}
async function focusRequest(request?: PendingRequest | null) {
  const id = activeId.value
  revealConversation()
  followOutput.value = false
  messageSearchOpen.value = false
  messageQuery.value = ''
  await nextTick()
  if (activeId.value !== id || (compact.value && workspaceOpen.value) || tasksOpen.value || overviewOpen.value) return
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
  if (item.kind === 'approval') revealConversation()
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
  collaborationReturn.value = null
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
  await sendWithSetup(prompt)
}
async function reviewTaskFiles(id: string) { await select(id); if (session.value?.id === id) openWorkspace('changes') }
async function openCollaboration(target: CollaborationTarget) {
  const parent = sessionTask.value, sourceId = activeId.value
  if (!parent || !sourceId) return
  const current = snapshot.value.tasks?.find(task => task.id === target.task.id)
  const child = current && current.revision >= target.task.revision ? current : target.task
  const origin: CollaborationReturn = {
    sessionId: sourceId, parentId: parent.id, childId: child.id, top: scroll.value?.viewport?.scrollTop ?? 0, follow: followOutput.value,
    workspace: workspaceOpen.value, view: workspaceView.value, result: resultTarget.value, terminal: terminalOpen.value,
    searchOpen: messageSearchOpen.value, query: messageQuery.value, source: transcript.source, overview: overviewReturn.value,
    position: collaboration.value?.capture() ?? null,
    nativeView: work.captureNativeView(),
  }
  const id = target.pending?.sessionId ?? child.currentSessionId
  revealConversation(); messageSearchOpen.value = false; messageQuery.value = ''
  const selection = target.view === 'execute' ? executeTask(child) : select(id, target.view !== 'request', target.view === 'request')
  collaborationReturn.value = origin
  await selection
  if (collaborationReturn.value !== origin || session.value?.id !== id || overviewOpen.value || tasksOpen.value) return
  const runId = child.latestRun?.sessionId === id ? child.latestRun.id : undefined
  if (target.view === 'results') openResults(runId)
  else if (target.view === 'task') openWorkspace('task')
  else if (target.view === 'request' && target.pending) {
    const item = target.pending
    if (item.kind === 'approval') await focusRequest(item.request)
    else if (item.kind === 'failure') await work.showRuntime()
    else if (item.kind === 'review') openResults(runId)
    else if (item.kind === 'code-review') { reviewReference.value = null; sentReviewTarget.value = { id: item.review.id }; openWorkspace('changes') }
  }
}
async function returnToParent(parent?: Task) {
  const origin = collaborationReturn.value
  if (!origin || parent && parent.id !== origin.parentId) { if (parent) await select(parent.currentSessionId, false); return }
  await select(origin.sessionId, false)
  if (activeId.value !== origin.sessionId || overviewOpen.value || tasksOpen.value) return
  workspaceOpen.value = origin.workspace; workspaceView.value = origin.view; resultTarget.value = origin.result
  messageSearchOpen.value = origin.searchOpen; messageQuery.value = origin.query; overviewReturn.value = origin.overview
  if (origin.source === 'native') { if (!work.restoreNativeView(origin.nativeView)) await work.showNative() }
  else work.showRuntime()
  if (activeId.value !== origin.sessionId || overviewOpen.value || tasksOpen.value) return
  await collaboration.value?.restore(origin.position)
  await nextTick()
  if (activeId.value !== origin.sessionId || overviewOpen.value || tasksOpen.value) return
  scroll.value?.scrollTo({ top: origin.top }); followOutput.value = origin.follow
}
async function collaborationFeedback(value: { sessionId: string; text: string }) {
  work.appendFeedback(value.sessionId, value.text)
  await nextTick()
  if (activeId.value === value.sessionId && !overviewOpen.value && !tasksOpen.value) composer.value?.focus()
}
async function openRelatedSession(id: string) {
  const origin = collaborationReturn.value
  if (origin && snapshot.value.tasks?.find(task => task.id === origin.parentId)?.sessionIds.includes(id)) await returnToParent()
  else await select(id)
}
function toggleTheme(): void { theme.value = (theme.value === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme.value === 'dark') ? 'light' : 'dark' }
async function menu(id: string): Promise<void> {
  if (id === 'history-source') { if (transcript.source === 'native') await work.showRuntime(); else await work.showNative() }
  else if (id === 'records') recordView.value = !recordView.value
  else if (id === 'capabilities') capabilitiesOpen.value = true
  else if (id === 'search') { messageSearchOpen.value = true; messageQuery.value = '' }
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
  revealConversation()
  await select(value.sessionId)
  await nextTick()
  if (activeId.value === value.sessionId) composer.value?.focus()
}
async function continueSession(id: string) {
  revealConversation()
  await select(id)
  await nextTick()
  if (activeId.value === id) composer.value?.focus()
}
async function planFeedback(value: PlanFeedback) {
  work.appendPlanFeedback(value)
  revealConversation()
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
  revealConversation()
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
function openNative(target: Session | null = null, id = target?.projectId ?? session.value?.projectId ?? projectId.value): void {
  nativeTarget.value = target; nativeProjectId.value = id
  nativeAgentId.value = target?.agentId ?? snapshot.value.sessions.filter(entry => entry.projectId === id && NATIVE_HISTORY_AGENTS.includes(entry.agentId)).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.agentId ?? agentId.value
  nativeOpen.value = true; sidebarOpen.value = false
}
async function selectNative(session: Session): Promise<void> {
  try { await work.refresh(); preferencesOpen.value = false; await select(session.id) }
  catch (value) { error.value = value instanceof Error ? value.message : '读取关联会话失败' }
}
async function earlierNative(): Promise<void> {
  const element = scroll.value?.viewport, position = element && captureConversationScroll(element)
  followOutput.value = false
  await work.earlierNative(); await nextTick(); await timeline.value?.showEarlier(50)
  if (element && position) restoreConversationScroll(element, position)
}
</script>

<template>
  <BProvider :theme="theme" material="solid" class="workspace" :style="{ '--kona-navigation-width': `${navigationDisplayWidth}px` }" :data-settings="preferencesOpen || undefined" :data-navigation-collapsed="navigationCollapsed || undefined" :data-workspace-layout="compact ? 'compact' : 'columns'">
    <aside v-show="!preferencesOpen" id="session-navigation" class="navigation" aria-label="会话导航">
      <header class="navigation-brand"><span class="brand-mark" aria-hidden="true">K</span><strong>Kona</strong><BButton class="navigation-collapse" variant="ghost" size="sm" icon-only aria-label="收起会话导航" title="收起会话导航" @click="navigationCollapsed = true"><PanelLeft aria-hidden="true" /></BButton></header>
      <BButton variant="ghost" class="new-conversation" :aria-current="!activeId && !tasksOpen && !overviewOpen ? 'page' : undefined" @click="select('')"><Plus aria-hidden="true" /> 新会话</BButton>
      <BButton variant="ghost" class="nav-action overview-nav" :aria-current="overviewOpen ? 'page' : undefined" @click="openOverview"><LayoutDashboard aria-hidden="true" />总览</BButton>
      <BButton variant="ghost" class="nav-action task-nav" :aria-current="tasksOpen ? 'page' : undefined" @click="openTasks()"><ListTodo aria-hidden="true" />任务<span v-if="taskCount" class="nav-count">{{ taskCount }}</span></BButton>
      <div class="session-search"><BSearchField v-model="query" label="搜索会话" hidden-label placeholder="搜索会话" /></div>
      <BScrollArea label="会话列表" class="sessions-scroll">
        <SessionNavigation :snapshot="snapshot" :discovery="discovery.state" :collapsed="collapsedAgents" :opening="openingNative" :open-error="nativeOpenError" :available="discoveryAvailable" @toggle="toggleAgent" @open-native="openDiscovered" @refresh="discovery.refresh" @more="discovery.more" :active-id="overviewOpen || tasksOpen ? '' : activeId" :archived="showArchived" :query="query" @select="select" @create="newProjectSession" />
      </BScrollArea>
      <footer class="navigation-footer">
        <NavigationActions :archived="showArchived" :ready-agents="readyAgents.length" @archive="showArchived = !showArchived" @agent="settings = true; sidebarOpen = false" @appearance="toggleTheme" @settings="openPreferences" />
        <span v-if="dirtyFiles.length" class="muted editor-draft-count">{{ dirtyFiles.length }} 个文件未保存</span>
      </footer>
      <NavigationResize v-if="navigationDesktop && !navigationCollapsed && !preferencesOpen" v-model="navigationDisplayWidth" :min="232" :max="navigationMax" @reset="navigationWidth = 232" />
    </aside>
    <SettingsPage v-if="preferencesOpen" v-model:theme="theme" v-model:workspace-open="desktopOpen" v-model:navigation-collapsed="navigationCollapsed" v-model:navigation-width="navigationWidth" v-model:split="preferredSplit" v-model:history-mode="historyMode" v-model:isolated="isolated" v-model:section="preferencesSection" :agents="snapshot.agents" :projects="snapshot.projects" :runtime="runtime" :available="connected && runtime.state === 'connected'" :error="error || connectionError" @close="closePreferences" @detect="work.detect" @setup="openAgentSetup" @workbuddy="workbuddyOpen = true" @doubao="doubaoOpen = true" @add-project="work.addProject" @native="openNative(null, $event)" @reconnect="work.reconnect" />
    <WorkOverview ref="overview" v-show="overviewOpen && !preferencesOpen" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')"
      @navigation="sidebarOpen = true" @create="newProjectSession" @open-session="openOverviewSession" @handoff="openOverviewHandoff" @open-result="openOverviewResult" @open-task="openTasks" @open-pending="openOverviewPending" @changed="work.refresh" />
    <TaskWorkspace v-show="!preferencesOpen" @task-feedback="taskFeedback" @plan-feedback="planFeedback" v-if="tasksOpen" :snapshot="snapshot" :initial-task-id="taskTargetId" :pending-position="pendingPosition" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')" @navigation="sidebarOpen = true" @open-session="select" @open-pending="openPending" @execute="executeTask" @review-files="reviewTaskFiles" />
    <section v-show="!tasksOpen && !overviewOpen && !preferencesOpen" ref="conversationRoot" class="conversation" :data-history-source="transcript.source" :data-workspace="workspaceOpen || undefined" :data-expanded-workspace="workspaceExpanded && workspaceOpen || undefined">
      <BSplitView v-model="splitWidth" label="对话与工作区分屏" primary-label="对话工作区" secondary-label="任务与文件工作区" :min="splitMin" :max="splitMax" :disabled="!workspaceOpen" class="conversation-split" :class="{ 'with-workspace': workspaceOpen }">
      <template #primary><div class="conversation-primary" :class="{ 'conversation-start': !session && !displayedItems.length && !hasCollaboration }">
      <header class="conversation-header">
        <BButton variant="ghost" size="sm" icon-only class="navigation-reopen" aria-label="打开会话导航" title="打开会话导航" @click="reopenNavigation"><PanelLeft aria-hidden="true" /></BButton>
        <div v-if="collaborationReturn" class="pending-return">
          <BButton variant="ghost" size="sm" @click="returnToParent()"><ChevronLeft aria-hidden="true" /> 返回父任务</BButton>
        </div>
        <div v-else-if="pendingReturn" class="pending-return">
          <BButton variant="ghost" size="sm" @click="returnToPending"><ChevronLeft aria-hidden="true" /> 返回待处理</BButton>
        </div>
        <div v-else-if="overviewReturn" class="pending-return">
          <BButton variant="ghost" size="sm" @click="openOverview"><ChevronLeft aria-hidden="true" /> 返回总览</BButton>
        </div>
        <div class="conversation-heading"><h1>{{ session?.title ?? '新会话' }}</h1><span v-if="activeProject" :title="activeProject.path" class="project-name">{{ activeProject.name }}</span></div>
        <BButton v-if="session?.state === 'awaiting'" variant="ghost" size="sm" class="awaiting-action" @click="focusRequest()">等待确认</BButton>
        <span v-else-if="session && session.state !== 'idle'" class="run-status" role="status"><BSpinner v-if="running" label="正在运行" size="sm" />{{ states[session.state] }}</span>
        <span v-if="!connected" class="connection-status">{{ loading ? '连接后台…' : '后台未连接' }}</span>
        <BButton variant="ghost" size="sm" icon-only aria-label="浏览器" title="浏览器" :aria-pressed="workspaceOpen && workspaceView === 'browser'" @click="openBrowser()"><Globe aria-hidden="true" /></BButton>
        <BButton v-if="session" variant="ghost" size="sm" icon-only aria-label="终端" title="终端" :aria-pressed="terminalOpen" @click="openWorkspace('terminal')"><Terminal aria-hidden="true" /></BButton>
        <BMenu v-if="session" :items="menuItems" @select="menu"><BButton variant="ghost" size="sm" aria-label="会话操作"><Ellipsis aria-hidden="true" /></BButton></BMenu>
        <WorkspaceToggle v-if="!workspaceOpen" :open="false" @toggle="setWorkspaceOpen(true)" />
      </header>
      <div v-if="error || connectionError" class="error-banner" role="alert"><span>{{ error || connectionError }}</span><BButton variant="ghost" size="sm" aria-label="关闭错误提示" @click="error = ''; connectionError = ''"><X aria-hidden="true" /></BButton></div>
      <div v-if="runtime.detail && runtime.state !== 'connected'" class="runtime-banner" role="status"><span>{{ runtime.detail }}</span><BButton v-if="runtime.state !== 'updating'" size="sm" :disabled="runtime.state === 'update-pending' && !runtime.canRestart" @click="work.reconnect">重新连接</BButton></div>
      <div v-if="sessionTask" class="task-session-bar"><BButton variant="ghost" size="sm" @click="openWorkspace('task')">目标与计划</BButton><BButton v-if="!running && sessionTask.latestRun" variant="ghost" size="sm" @click="openResults()">检查结果</BButton><span>{{ TASK_LABELS[sessionTask.status] }}</span></div>
      <SessionCollaboration ref="collaboration" :task="sessionTask ?? null" :session-id="activeId" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :active="!overviewOpen && !tasksOpen && !preferencesOpen" :draft="draft" :has-return="!!collaborationReturn || workspaceOpen && workspaceView === 'task'"
        @presence="hasCollaboration = $event" @open="openCollaboration" @parent="returnToParent" @manage="openWorkspace('task')" @feedback="collaborationFeedback" @changed="work.refresh" />
      <div v-if="messageSearchOpen" class="message-search" @keydown.enter.prevent="moveSearch($event.shiftKey ? -1 : 1)"><BSearchField v-model="messageQuery" label="搜索已加载消息" hidden-label placeholder="搜索已加载消息" /><span aria-live="polite">{{ searchCurrent ? searchIndex + 1 : 0 }} / {{ filteredItems.length }}</span><BButton variant="ghost" size="sm" icon-only aria-label="上一个匹配" :disabled="!searchCurrent" @click="moveSearch(-1)"><ChevronUp aria-hidden="true" /></BButton><BButton variant="ghost" size="sm" icon-only aria-label="下一个匹配" :disabled="!searchCurrent" @click="moveSearch(1)"><ChevronDown aria-hidden="true" /></BButton><BButton variant="ghost" size="sm" aria-label="关闭消息搜索" @click="messageSearchOpen = false"><X aria-hidden="true" /></BButton></div>
      <BScrollArea ref="scroll" label="会话内容" class="conversation-scroll" @scroll="onScroll">
        <div v-if="transcript.source === 'native'" class="native-transcript-actions">
          <BButton v-if="transcript.cursor" size="sm" :disabled="transcript.loading" @click="earlierNative">加载更早记录</BButton>
          <BButton variant="ghost" size="sm" :disabled="transcript.loading || transcript.waitingForRuntime" @click="work.refreshNative">刷新历史</BButton>
          <BSpinner v-if="transcript.loading" label="正在读取原生历史" size="sm" />
        </div>
        <div v-if="transcript.source === 'runtime' && !running && session?.nativeId && nativeHistoryAvailable" class="native-transcript-actions"><BButton variant="ghost" size="sm" :disabled="transcript.loading" @click="work.showNative">查看原生历史</BButton><BSpinner v-if="transcript.loading" label="正在读取原生历史" size="sm" /></div>
        <div v-if="transcript.error" class="native-transcript-error" role="alert"><p>{{ transcript.error }}</p><p v-if="transcript.hasSnapshot && transcript.source === 'native'" class="muted">下方保留上次读取的历史。</p><BButton v-if="transcript.source === 'native'" size="sm" @click="work.showRuntime">{{ session?.historyMode === 'native' ? '查看临时运行记录' : '查看 Kona 运行记录' }}</BButton><BButton v-else size="sm" @click="work.showNative">重试读取历史</BButton></div>
        <div v-if="!hasCollaboration && !displayedItems.length && !(transcript.source === 'native' && (transcript.loading || transcript.error || transcript.waitingForRuntime))" class="welcome">
          <h2>{{ session?.nativeLinked ? '继续原来的任务' : '今天想完成什么？' }}</h2>
          <template v-if="session?.nativeLinked"><p>{{ transcript.source === 'native' ? '原生会话尚无可显示的消息。' : `继续使用 ${activeAgent?.name} 的原生上下文。` }}</p><BButton v-if="transcript.source !== 'native'" @click="work.showNative">查看原生历史</BButton></template>
          <p v-if="!snapshot.projects.length">选择项目，与熟悉的 Agent 一起工作。</p>
          <BButton v-if="!snapshot.projects.length" :disabled="!connected" @click="work.addProject">选择项目</BButton>
        </div>
        <div v-if="displayedItems.length" class="transcript">
          <p v-if="!filteredItems.length" class="muted">已加载消息中没有匹配结果。</p>
          <ConversationTimeline ref="timeline" :workspace="conversationWorkspace" :highlight-id="searchCurrent" :items="filteredItems" :scope="activeId" :ungrouped="recordView || messageSearchOpen" @answer="work.answer" @reference="referenceMessage" />
        </div>
      </BScrollArea>
      <div v-if="activeAgent && !running && (!currentAgentCanStart || session?.state === 'error' || !usesOtherProfile && (activeAgent.modelCheck?.status === 'failed' || activeAgent.probe?.status === 'failed'))" class="agent-setup-prompt" role="status"><span>{{ session?.state === 'error' && agentCanStart(activeAgent) ? '本轮执行失败' : agentSetupStep(activeAgent).label }}</span><BButton size="sm" :disabled="!connected" @click="openAgentSetup(activeAgent.id)">{{ session?.state === 'error' && agentCanStart(activeAgent) ? '检查与修复' : agentSetupStep(activeAgent).action }}</BButton></div>
      <footer class="composer-area"><div class="composer-container">
        <SessionStatusBar v-if="session" :session="session" :agent="activeAgent" :available="sessionStatusReadable(connected, runtime.state)" :runtime="runtime" :active="!tasksOpen && !overviewOpen && !preferencesOpen && (!compact || !workspaceOpen) && !workspaceExpanded" :latest-run="snapshot.latestRuns?.find(run => run.sessionId === session!.id)" @changes="openWorkspace('commit')" />
        <div v-if="!session?.archived && planReferences.length" class="composer-plan-references" role="group" aria-label="草稿中的计划引用">
          <BButton v-for="reference in planReferences" :key="reference.quote" variant="ghost" size="sm" :title="reference.excerpt" @click="openPlanReference(reference)">计划第 {{ reference.line + 1 }} 行 <ArrowUpRight aria-hidden="true" /></BButton>
        </div>
        <div v-if="!session?.archived && reviewReferences.length" class="composer-plan-references" role="group" aria-label="草稿中的代码批注">
          <BButton v-for="reference in reviewReferences" :key="reference.note.id" variant="ghost" size="sm" :title="`${reference.note.path} · ${reviewLocation(reference.note)}`" @click="openReviewReference(reference)">
            <span class="composer-reference-path">{{ reference.note.path }}</span>
            <span>{{ reviewLocation(reference.note) }}</span><ArrowUpRight aria-hidden="true" />
          </BButton>
        </div>
        <div v-if="session?.archived" class="archived-message">已归档 <BButton size="sm" @click="work.archive">恢复会话</BButton></div>
        <AgentComposer v-else ref="composer" v-model="draft" :attachments="attachments" editable-while-busy :busy="running || sending" :disabled="!canCompose" :placeholder="attaching ? '正在添加附件…' : projectId || session ? '描述你的任务…' : '先选择项目，再开始对话'" @send="sendWithSetup" @stop="work.stop" @attach="work.attach" @remove-attachment="work.removeAttachment">
          <template #tools><template v-if="!session">
            <BSelectButton v-model="agentId" label="Agent" placeholder="选择 Agent" :options="snapshot.agents.filter(agent => agent.supported).map(agent => ({ value: agent.id, label: agent.name + (!agentCanStart(agent) ? ` · ${agentSetupStep(agent).label}` : '') }))" :disabled="sending" />
            <BSelectButton v-if="snapshot.projects.length" v-model="projectId" label="项目" placeholder="选择项目" :options="snapshot.projects.map(project => ({ value: project.id, label: project.name }))" :disabled="sending" />
            <BButton variant="ghost" size="sm" @click="work.addProject">添加项目</BButton>
            <BButton variant="ghost" size="sm" aria-label="会话设置" @click="modelSettings = true">{{ isolated ? '独立副本' : '设置' }}</BButton>
          </template><span v-else class="composer-agent"><AgentIcon v-if="activeAgent" :agent="activeAgent.id" />{{ activeAgent?.name }}<span v-if="session.profileName"> · {{ session.profileName }}</span><span v-if="session.model"> · {{ session.model }}</span></span></template>
        </AgentComposer>
      </div></footer>
      </div></template>
      <template #secondary>
        <div v-if="compact && workspaceOpen && (collaborationReturn || pendingReturn || overviewReturn || session?.state === 'awaiting')" class="workspace-return">
          <BButton v-if="collaborationReturn" variant="ghost" size="sm" @click="returnToParent()"><ChevronLeft aria-hidden="true" />返回父任务</BButton>
          <BButton v-else-if="pendingReturn" variant="ghost" size="sm" @click="returnToPending"><ChevronLeft aria-hidden="true" />返回待处理</BButton>
          <BButton v-else-if="overviewReturn" variant="ghost" size="sm" @click="openOverview"><ChevronLeft aria-hidden="true" />返回总览</BButton>
          <BButton v-if="session?.state === 'awaiting'" variant="ghost" size="sm" @click="focusRequest()">等待确认</BButton>
        </div>
        <SessionWorkspace @task-feedback="taskFeedback" ref="workspace" v-show="workspaceOpen" v-model:expanded="workspaceExpanded" @browser-reference="browserReference" :open="workspaceOpen && !tasksOpen && !overviewOpen && !preferencesOpen" v-model:view="workspaceView" :draft-reference="draftReference" :review-reference="reviewReference" :sent-review-target="sentReviewTarget" @clear-review-reference="reviewReference = null" @review-feedback="reviewFeedback" @return-to-draft="returnToDraft" @plan-feedback="planFeedback" @update:open="setWorkspaceOpen($event)" :session="session" :task="sessionTask ?? null" :snapshot="snapshot" :items="displayedItems" :result-target="resultTarget" :terminal-available="connected && ['connected', 'update-pending', 'legacy'].includes(runtime.state)" :available="connected && runtime.state === 'connected'" @feedback="feedback" @workspace-changed="invalidateWorkspaceFiles($event, snapshot.sessions)" @open-session="openRelatedSession" @continue-session="continueSession" @execute="executeTask" @review-files="reviewTaskFiles" />
      </template>
      </BSplitView>
    </section>
    <AgentStatusBar :agents="snapshot.agents" :active-agent-id="activeAgent?.id" :session="session" :sessions="snapshot.sessions" :runtime="runtime" :available="connected && runtime.state === 'connected'" />
    <BSheet v-model:open="sidebarOpen" title="会话" description="" side="left">
      <BButton variant="ghost" class="new-conversation" @click="select('')"><Plus aria-hidden="true" /> 新会话</BButton>
      <BButton variant="ghost" class="nav-action" @click="openOverview"><LayoutDashboard aria-hidden="true" />总览</BButton>
      <BButton variant="ghost" class="nav-action" @click="openTasks()">任务 {{ taskCount || '' }}</BButton>
      <div class="session-search"><BSearchField v-model="query" label="搜索会话" hidden-label placeholder="搜索会话" /></div>
      <SessionNavigation :snapshot="snapshot" :discovery="discovery.state" :collapsed="collapsedAgents" :opening="openingNative" :open-error="nativeOpenError" :available="discoveryAvailable" @toggle="toggleAgent" @open-native="openDiscovered" @refresh="discovery.refresh" @more="discovery.more" :active-id="overviewOpen || tasksOpen ? '' : activeId" :archived="showArchived" :query="query" @select="select" @create="newProjectSession" />
      <template #footer><NavigationActions :archived="showArchived" :ready-agents="readyAgents.length" @archive="showArchived = !showArchived" @agent="settings = true; sidebarOpen = false" @appearance="toggleTheme" @settings="openPreferences" /></template>
    </BSheet>
    <BSheet v-model:open="settings" title="Agent" description="" side="right"><AgentSettings :agents="snapshot.agents" :available="connected && runtime.state === 'connected'" @detect="work.detect" @setup="openAgentSetup" @workbuddy="settings = false; workbuddyOpen = true" @doubao="settings = false; doubaoOpen = true" /></BSheet>
    <AgentSetupPanel v-model:open="setupOpen" :agent="setupAgent" :available="connected && runtime.state === 'connected'" @changed="work.refresh" @ready="setupReady" />
    <WorkBuddyPanel v-model:open="workbuddyOpen" />
    <DoubaoPanel v-model:open="doubaoOpen" />
    <NativeSessionsPanel v-model:open="nativeOpen" :projects="snapshot.projects" :agents="snapshot.agents" :target="nativeTarget" :project-id="nativeProjectId" :preferred-agent="nativeAgentId" @select="selectNative" />
    <AgentCapabilitiesPanel v-model:open="capabilitiesOpen" :session="session ?? null" :sessions="snapshot.sessions" />
    <BSheet v-model:open="renameOpen" title="重命名会话" description=""><BTextField v-model="newTitle" label="会话名称" /><template #footer><BButton variant="primary" :disabled="!newTitle.trim()" @click="rename">保存</BButton></template></BSheet>
    <BSheet v-model:open="modelSettings" title="会话设置" description=""><div class="session-options"><ModelPicker v-model="model" v-model:catalog="modelCatalog" :agent="activeAgent" :project-id="projectId" :disabled="sending || runtime.state !== 'connected'" /><BSelectButton v-if="nativeHistoryAvailable" v-model="historyMode" label="历史保存" :options="[{ value: 'native', label: '由 Agent 保存' }, { value: 'local', label: '同时保留 Kona 运行记录' }]" /><p v-if="nativeHistoryAvailable && historyMode === 'native'" class="muted">Kona 保存关联与运行记录，正文只作临时显示。后台退出后从 Agent 读取历史；上传附件和结果文件快照保留在本机。</p><p v-else-if="!nativeHistoryAvailable" class="muted">此 Agent 暂不支持读取原生历史，Kona 会保留运行记录。</p><BCheckbox v-model="isolated" label="使用独立工作副本" hint="从 Git 当前提交创建 worktree；未提交的改动不会复制。归档会话会保留文件。" /></div><template #footer><BButton @click="modelSettings = false">完成</BButton></template></BSheet>
    <BSheet v-model:open="handoffOpen" title="移交任务" description="新会话将接收可见历史，并在同一个工作目录中继续。原会话保留。"><div class="session-options"><BSelectButton v-model="handoffTarget" label="接手 Agent" :options="handoffAgents.map(agent => ({ value: agent.id, label: agent.name }))" :disabled="sending" /><BTextArea v-model="handoffInstruction" label="补充要求" placeholder="说明下一步要完成什么" :disabled="sending" /><p v-if="error" role="alert" class="inspection-error">{{ error }}</p></div><template #footer><BButton variant="primary" :disabled="sending || !handoffAvailable || handoffSourceId !== activeId || !handoffAgents.some(agent => agent.id === handoffTarget)" @click="handoff">移交并继续</BButton></template></BSheet>
  </BProvider>
</template>
