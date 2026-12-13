<script setup lang="ts">
import ActionButton from './components/ActionButton.vue'
import BrandMark from './components/BrandMark.vue'
import ComposerActionHints from './components/ComposerActionHints.vue'
import ComposerAgentPicker from './components/ComposerAgentPicker.vue'
import ComposerModelPicker from './components/ComposerModelPicker.vue'
import RuntimeStatusBanner from './components/RuntimeStatusBanner.vue'
import { ArrowUpRight, AtSign, ChevronLeft, ChevronUp, ChevronDown, CornerDownRight, Plus, SlidersHorizontal, X, Ellipsis, PanelLeft, FolderOpen, Globe, LayoutDashboard, ListTodo, ChartNoAxesCombined, Quote, Users } from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue'
import { BButton, BCheckbox, BCommandPalette, BMenu, BProvider, BScrollArea, BSearchField, BSelectButton, BSheet, BSplitView, BSpinner, BTextArea, BTextField, BToast, type CommandItem } from '@buddy-ui/vue'
import { AgentComposer } from '@buddy-ui/agent'
import NativeGoalBar from './components/NativeGoalBar.vue'
import NativeCurrentWork from './components/NativeCurrentWork.vue'
import NativeSubagentBar from './components/NativeSubagentBar.vue'
import NativeSubagentView from './components/NativeSubagentView.vue'
import { openSubagentViewKey } from './subagent-view'
import ConversationTimeline from './components/ConversationTimeline.vue'
import ConversationTrail from './components/ConversationTrail.vue'
import ConversationItem from './components/ConversationItem.vue'
import EmptyStateIllustration from './components/EmptyStateIllustration.vue'
import { useConversationReading } from './use-conversation-reading'
import { useCollaborationNavigation } from './use-collaboration-navigation'
import { useWorkbench } from './use-workbench'
import { useWorkspaceLayout } from './use-workspace-layout'
import { shortcutText, useWorkbenchShortcuts } from './keyboard-shortcuts'
import type { ConversationWorkspace } from './conversation-workspace'
import { openBrowserKey } from './browser-context'
import { imageFile, imageViewerActionsKey } from './image-viewer'
import type { PlanDraftReference, PlanFeedback } from './plan-feedback'
import { reviewLocation, type ReviewDraftReference, type ReviewFeedback } from './diff-review'
import SessionWorkspace from './components/SessionWorkspace.vue'
import GlobalTerminalDock from './components/GlobalTerminalDock.vue'
import { workspaceProjectId } from '../../shared/workspace'
import WorkspaceToggle from './components/WorkspaceToggle.vue'
import TaskWorkspace from './components/TaskWorkspace.vue'
import WorkOverview from './components/WorkOverview.vue'
import UsageDashboard from './components/UsageDashboard.vue'
import SessionCollaboration from './components/SessionCollaboration.vue'
import { canHandoff, handoffTargets } from './work-overview'
import { useNativeDiscovery } from './use-native-discovery'
import { discoveryKey } from './native-discovery'
import { nativeNavigationKey, navigationGroups, replaceNavigationOrder } from './session-navigation'
import { useSessionNavigation, type SessionSort } from './use-session-navigation'
import type { NativeThread } from '../../shared/native-history'
import SessionNavigation from './components/SessionNavigation.vue'
import NavigationActions from './components/NavigationActions.vue'
import NavigationProjectsHeader from './components/NavigationProjectsHeader.vue'
import NavigationResize from './components/NavigationResize.vue'
import ConversationWidthHandle from './components/ConversationWidthHandle.vue'
import SettingsPage from './components/SettingsPage.vue'
import AgentIcon from './components/AgentIcon.vue'
import AgentStatusBar from './components/AgentStatusBar.vue'
import SessionStatusBar from './components/SessionStatusBar.vue'
import { sessionStatusReadable } from './session-status-read'
import { APPEARANCE_PRESETS, appearanceRootStyle, appearanceStyle, readAppearance, type AppearanceMode } from './appearance'
import { platformSettingsState, refreshPlatformSettings } from './platform-governance'
import { provideAppToast } from './toast'
import { workbenchPreferences } from './workbench-preferences'
import { playNotificationCue } from './sound'
import GlobalSearchAuditSheet from './components/GlobalSearchAuditSheet.vue'
import ChildRequestsBar from './components/ChildRequestsBar.vue'
import ComposerMentionPopup from './components/ComposerMentionPopup.vue'
import type { AgentProfile } from '../../shared/agent-profiles'
import type { AttachedProject, AttachedProjectMode } from '../../shared/phase3'
import { dirtyFiles } from './file-drafts'
import { pendingWork, TASK_LABELS, taskPrompt } from '../../shared/tasks'
import type { PendingWork, Task } from '../../shared/tasks'
import WorkBuddyPanel from './components/WorkBuddyPanel.vue'
import DoubaoPanel from './components/DoubaoPanel.vue'
import NativeSessionsPanel from './components/NativeSessionsPanel.vue'
import ModelPicker from './components/ModelPicker.vue'
import AgentSetupPanel from './components/AgentSetupPanel.vue'
import { agentCanStart, agentSetupStep, nativeAccountAgent } from '../../shared/agent-setup'
import type { AgentId, Session } from '../../shared/protocol'
import { NATIVE_HISTORY_AGENTS } from '../../shared/native-history'
import { MODEL_CATALOG_AGENTS, type AgentModel, type CodexModelSelection } from '../../shared/agent-models'
import type { PendingListPosition } from './pending-list'

const work = useWorkbench()
const appToast = provideAppToast()
const { planReferences, reviewReferences, codexSelection } = work
const discoveryAvailable = computed(() => work.connected.value && work.runtime.value.state === 'connected')
const discovery = useNativeDiscovery(work.snapshot, discoveryAvailable)
const sessionNavigation = useSessionNavigation()
const openingNative = ref(''), nativeOpenError = ref<{ projectId: string; agentId: AgentId; message: string } | null>(null)
let navigationRevision = 0
async function openDiscovered(projectId: string, thread: NativeThread) {
  const revision = ++navigationRevision, group = discovery.state[discoveryKey(projectId, thread.agentId)]
  if (!group || !window.desktop) return
  const key = nativeNavigationKey(projectId, thread.agentId, group.profileId, thread.id)
  openingNative.value = key; nativeOpenError.value = null
  try {
    const linked = await window.desktop.linkNativeSession({ projectId, agentId: thread.agentId, nativeId: thread.id })
    await work.refresh()
    if (revision === navigationRevision && discovery.state[discoveryKey(projectId, thread.agentId)]?.stamp === group.stamp) await select(linked.id)
  } catch (cause) { if (revision === navigationRevision) nativeOpenError.value = { projectId, agentId: thread.agentId, message: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '无法打开原生会话。' } }
  finally { if (openingNative.value === key) openingNative.value = '' }
}
const { snapshot, detail, transcript, historyMode, nativeHistoryAvailable, activeId, projectId, agentId, model, isolated, attachments, attaching, draft, error, connectionError, connected, loading, sending, session, running, readyAgents, runtime } = work
const agentOrder = computed(() => sessionNavigation.preferences.agentOrder)
const orderedAgents = computed(() => {
  const ranks = new Map(agentOrder.value.map((id, index) => [id, index]))
  return [...snapshot.value.agents].sort((a, b) =>
    (ranks.get(a.id) ?? ranks.size) - (ranks.get(b.id) ?? ranks.size))
})
const navigationSnapshot = computed(() => ({ ...snapshot.value, agents: orderedAgents.value }))
const selectableAgents = computed(() => {
  const disabled = new Set(platformSettingsState.value.disabledAgents)
  const supported = orderedAgents.value.filter(agent => agent.supported && !disabled.has(agent.id))
  const installed = supported.filter(agent => agent.installed)
  return installed.length ? installed : (supported.length ? supported : orderedAgents.value.filter(agent => agent.supported))
})
watch(selectableAgents, list => {
  if (!session.value && list.length && !list.some(agent => agent.id === agentId.value)) {
    agentId.value = list[0]!.id
  }
}, { immediate: true })
function reorderAgents(ids: readonly AgentId[]) {
  const current = orderedAgents.value.map(agent => agent.id)
  const reordered = new Set(ids)
  if (reordered.size !== ids.length || !ids.every(id => current.includes(id))) return
  sessionNavigation.preferences.agentOrder = replaceNavigationOrder(current, ids)
}
function sortSessions(sort: SessionSort) {
  sessionNavigation.setSort(sort, sort === 'manual' ? navigationGroups(snapshot.value, discovery.state, false, '') : [], false)
  if (sort === 'manual') sessionNavigation.setSort(sort, navigationGroups(snapshot.value, discovery.state, true, ''), true)
}
function revealSessionInNavigation(target: Session) {
  sessionNavigation.reveal(target.projectId, !target.archived && sessionNavigation.preferences.pinned.includes(target.id), target.agentId)
}
let restoredNavigationSession = localStorage.getItem('kona.lastSession')
watch(() => session.value?.id, id => {
  if (!id || !session.value) return
  if (id !== restoredNavigationSession) revealSessionInNavigation(session.value)
  restoredNavigationSession = null
})
const savedTheme = localStorage.getItem('kona.theme')
const theme = ref<'system' | 'light' | 'dark'>(savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : 'system')
watch(theme, value => localStorage.setItem('kona.theme', value))
const appearance = ref(readAppearance())
watch(appearance, value => localStorage.setItem('kona.appearance', JSON.stringify(value)), { deep: true })
const systemColorScheme = window.matchMedia('(prefers-color-scheme: dark)')
const systemDark = ref(systemColorScheme.matches)
const effectiveAppearanceMode = computed<AppearanceMode>(() => theme.value === 'system' ? (systemDark.value ? 'dark' : 'light') : theme.value)
const rootAppearanceStyle = computed(() => appearanceRootStyle(appearance.value))
const workspaceStyle = computed(() => ({
  '--kona-navigation-width': navigationDisplayWidth.value + 'px',
  ...appearanceStyle(effectiveAppearanceMode.value, appearance.value),
}))
const activeAppearance = computed(() => appearance.value[effectiveAppearanceMode.value])
const updateSystemAppearance = (event: MediaQueryListEvent) => { systemDark.value = event.matches }
watch(rootAppearanceStyle, style => {
  for (const [key, value] of Object.entries(style)) document.documentElement.style.setProperty(key, value)
}, { immediate: true, deep: true })
watch(() => appearance.value.pointerCursors, enabled => {
  document.documentElement.dataset.pointerCursors = enabled ? 'enabled' : 'disabled'
}, { immediate: true })
watch(() => activeAppearance.value.translucentSidebar, enabled => {
  window.desktop?.setWindowVibrancy?.(enabled)
}, { immediate: true })
watch(() => workbenchPreferences.uiZoom, zoom => {
  window.desktop?.setZoomFactor?.(zoom)
}, { immediate: true })
const anySessionRunning = computed(() =>
  snapshot.value.sessions.some(s => ['starting', 'running', 'awaiting'].includes(s.state)),
)
watch([() => workbenchPreferences.keepAwake, anySessionRunning], ([mode, active]) => {
  window.desktop?.setKeepAwake?.(mode === 'always' || (mode === 'running' && active))
}, { immediate: true })
onMounted(() => {
  systemDark.value = systemColorScheme.matches
  systemColorScheme.addEventListener('change', updateSystemAppearance)
  void refreshPlatformSettings()
})
onUnmounted(() => {
  systemColorScheme.removeEventListener('change', updateSystemAppearance)
  window.desktop?.setWindowVibrancy?.(false)
})
const setupOpen = ref(false), setupAgentId = ref<AgentId>('codex')
const setupAgent = computed(() => snapshot.value.agents.find(agent => agent.id === setupAgentId.value))
function openAgentSetup(id: AgentId) { setupAgentId.value = id; setupOpen.value = true }
const busyWorktreeOpen = ref(false), busyWorktreePendingText = ref('')
async function sendWithSetup(text: string) {
  if (!currentAgentCanStart.value) { openAgentSetup(activeAgent.value?.id ?? agentId.value); return }
  if (!activeId.value && projectId.value && !isolated.value) {
    const busySameDir = snapshot.value.sessions.some(
      s => !s.archived && !s.worktree && s.projectId === projectId.value && ['starting', 'running', 'awaiting', 'stopping'].includes(s.state),
    )
    if (busySameDir) {
      busyWorktreePendingText.value = text
      busyWorktreeOpen.value = true
      return
    }
  }
  await work.send(text)
}
async function sendInParallelWorktree() {
  const text = busyWorktreePendingText.value
  busyWorktreeOpen.value = false
  busyWorktreePendingText.value = ''
  isolated.value = true
  await nextTick()
  await work.send(text)
}
async function setupReady() { await work.refresh(); await nextTick(); if (!tasksOpen.value && !overviewOpen.value && !usageOpen.value && !preferencesOpen.value) composer.value?.focus() }
const sidebarOpen = ref(false), showArchived = ref(false), renameOpen = ref(false)
const preferencesOpen = ref(false), preferencesSection = ref('general')
const settingsPage = ref<InstanceType<typeof SettingsPage>>()
const taskPage = ref<InstanceType<typeof TaskWorkspace>>()
const navigationSearch = ref<InstanceType<typeof NavigationProjectsHeader>>()
const drawerSearch = ref<InstanceType<typeof NavigationProjectsHeader>>()
const messageSearch = ref<InstanceType<typeof BSearchField>>()
const navigationToggle = ref<InstanceType<typeof ActionButton>>()
let drawerOpener: HTMLElement | null = null
let searchAfterMenuFor: string | null = null
let preferencesReturn: HTMLElement | null = null
function openPreferences() {
  if (preferencesOpen.value) return
  preferencesReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null
  sidebarOpen.value = false; preferencesOpen.value = true
}
async function closePreferences() {
  preferencesOpen.value = false
  await nextTick()
  if (preferencesReturn?.getClientRects().length) preferencesReturn.focus()
  else if (!tasksOpen.value && !overviewOpen.value && !usageOpen.value && (!compact.value || !workspaceOpen.value)) composer.value?.focus()
  else [...document.querySelectorAll<HTMLElement>('.conversation .workspace-toggle, [aria-label="打开会话导航"]')].find(element => element.getClientRects().length)?.focus()
}
const workbuddyOpen = ref(false)
const doubaoOpen = ref(false)
const nativeOpen = ref(false), nativeTarget = ref<Session | null>(null)
const nativeProjectId = ref(''), nativeAgentId = ref<AgentId>('codex')
const query = ref(''), newTitle = ref('')
const composer = ref<InstanceType<typeof AgentComposer>>()
const modelSettings = ref(false)
const modelCatalog = ref<{ context: string; models: AgentModel[] } | null>(null)
const handoffOpen = ref(false), handoffInstruction = ref(''), handoffTarget = ref<AgentId>('codex')
const handoffSourceId = ref(''), overview = ref<InstanceType<typeof WorkOverview>>()
watch(activeId, id => { if (handoffOpen.value && id !== handoffSourceId.value) handoffOpen.value = false })
const { root: conversationRoot, compact, navigationCollapsed, navigationWidth, navigationDisplayWidth, navigationMax, navigationDesktop, workspaceOpen, desktopOpen, preferredSplit, splitWidth, splitMin, splitMax, revealConversation: revealConversationLayout } = useWorkspaceLayout()
const workspaceView = ref('new')
const workspace = ref<InstanceType<typeof SessionWorkspace>>()
const canExpandWorkspace = computed(() => workspaceView.value !== 'skills' && workspaceView.value !== 'mcp')
const expandedConversationWorkspace = ref(false)
const workspaceExpanded = computed({
  get: () => workspaceOpen.value && canExpandWorkspace.value && expandedConversationWorkspace.value,
  set: (expanded: boolean) => { expandedConversationWorkspace.value = expanded },
})
function revealConversation() { workspaceExpanded.value = false; revealConversationLayout() }
const globalTerminal = ref<InstanceType<typeof GlobalTerminalDock>>()
const terminalOpen = ref(false)
const terminalMaximized = ref(false)
const terminalCount = ref(0)
async function openBrowser(url?: string) {
  if (url && workbenchPreferences.linkRouting === 'system') {
    void window.desktop?.openExternal(url)
    return
  }
  terminalMaximized.value = false
  usageOpen.value = false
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
async function browserCapture(shot: { name: string; data: string }) {
  try {
    const bytes = Uint8Array.from(atob(shot.data), c => c.charCodeAt(0))
    const file = new File([bytes], shot.name, { type: 'image/png' })
    const ok = await work.attach([file])
    if (ok) {
      revealConversation(); await nextTick(); composer.value?.focus()
      appToast.notify({ title: '已将网页截图添加到对话附件', tone: 'success', duration: 2500 })
    }
  } catch {
    error.value = '无法将网页截图添加到附件。'
  }
}
const resultTarget = ref<import('../../shared/run-results').RunResultTarget | null>(null)
const savedConversationWidth = Number(localStorage.getItem('kona.layout.conversationWidth'))
const conversationWidth = ref(Number.isFinite(savedConversationWidth) ? Math.min(1440, Math.max(560, savedConversationWidth)) : 816)
watch(conversationWidth, value => { try { localStorage.setItem('kona.layout.conversationWidth', String(value)) } catch {} })
function openWorkspace(view = workspaceView.value) {
  if (view === 'terminal') { void globalTerminal.value?.open(false); return }
  workspaceView.value = view; workspaceOpen.value = true; void nextTick(() => workspace.value?.openView(view))
}
const lastCapabilityKind = ref<'skills' | 'mcp'>('skills')
watch(workspaceView, view => { if (view === 'skills' || view === 'mcp') lastCapabilityKind.value = view })
function openCapabilityTab(kind: 'skills' | 'mcp' = lastCapabilityKind.value) { lastCapabilityKind.value = kind; terminalMaximized.value = false; sidebarOpen.value = false; preferencesOpen.value = false; overviewOpen.value = false; tasksOpen.value = false; usageOpen.value = false; workspaceOpen.value = true; void nextTick(() => workspace.value?.openCapabilityTab(kind)) }
async function setWorkspaceOpen(open: boolean) {
  const focused = document.activeElement
  const restoreToggleFocus = focused?.classList.contains('workspace-toggle') || (!open && focused?.closest('.session-workspace')) || (open && compact.value && focused?.closest('.conversation-primary'))
  workspaceOpen.value = open
  if (!open) workspaceExpanded.value = false
  if (!restoreToggleFocus) return
  await nextTick()
  const toggle = [...document.querySelectorAll<HTMLButtonElement>('.conversation .workspace-toggle')].find(button => button.getClientRects().length)
  toggle?.focus()
}
function reopenNavigation() {
  if (navigationDesktop.value) navigationCollapsed.value = false
  else if (!sidebarOpen.value) {
    drawerOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    sidebarOpen.value = true
  }
}
function restoreDrawerFocus(event: Event) {
  const opener = drawerOpener
  drawerOpener = null
  if (opener?.getClientRects().length && (document.activeElement === document.body || document.activeElement?.closest('.navigation-sheet'))) {
    event.preventDefault(); opener.focus({ preventScroll: true })
  }
}
async function toggleNavigation() {
  if (!navigationDesktop.value) {
    if (sidebarOpen.value) sidebarOpen.value = false
    else reopenNavigation()
    return
  }
  const focused = document.activeElement
  navigationCollapsed.value = !navigationCollapsed.value
  if (navigationCollapsed.value && focused?.closest('#session-navigation')) {
    await nextTick()
    if (!focused.getClientRects().length) navigationToggle.value?.focus({ preventScroll: true })
  }
}
function toggleArchivedNavigation() { showArchived.value = !showArchived.value; if (navigationCollapsed.value) reopenNavigation() }
function openResults(runId?: string) {
  const id = session.value?.id
  const selected = runId ?? snapshot.value.latestRuns?.find(run => run.sessionId === id)?.id
  resultTarget.value = id && selected ? { sessionId: id, runId: selected } : null
  openWorkspace('results')
}
const recordView = ref(false)
const tasksOpen = ref(localStorage.getItem('kona.activeView') === 'tasks'), taskTargetId = ref('')
const overviewOpen = ref(localStorage.getItem('kona.activeView') === 'overview')
const usageOpen = ref(localStorage.getItem('kona.activeView') === 'usage')
function openUsage() { usageOpen.value = true; overviewOpen.value = false; tasksOpen.value = false; sidebarOpen.value = false }
const overviewReturn = ref('')
watch([overviewOpen, tasksOpen, usageOpen], ([overview, tasks, usage]) => {
  localStorage.setItem('kona.activeView', usage ? 'usage' : overview ? 'overview' : tasks ? 'tasks' : 'conversation')
})
watch(() => [activeId.value, overviewOpen.value, tasksOpen.value, usageOpen.value, preferencesOpen.value], () => { terminalMaximized.value = false })
const pendingReturn = shallowRef<{ sessionId: string; position: PendingListPosition } | null>(null)
const pendingPosition = shallowRef<PendingListPosition | null>(null)
const taskCount = computed(() => (snapshot.value.pending ?? pendingWork(snapshot.value.tasks ?? [], snapshot.value.sessions)).length)
const sessionTask = computed(() => snapshot.value.tasks?.find(task => task.sessionIds.includes(activeId.value)))
const collaboration = ref<InstanceType<typeof SessionCollaboration>>()
const hasCollaboration = ref(false)
const reading = useConversationReading({
  activeId, detail, transcript, native: work,
  visible: () => !tasksOpen.value && !overviewOpen.value && !usageOpen.value && !preferencesOpen.value && !(compact.value && workspaceOpen.value),
  revealConversation,
  missingRequest: () => { error.value = '此请求已处理或过期。' },
})
watch(() => !tasksOpen.value && !overviewOpen.value && !usageOpen.value && !preferencesOpen.value && !(compact.value && workspaceOpen.value),
  value => { work.nativeWatching.value = value }, { immediate: true })
const { scroll, content: conversationContent, timeline, messageSearchOpen, messageQuery, searchIndex, searchCurrent, displayedItems, filteredItems,
  moveSearch, onScroll, focusRequest, followOutput, trail, showTrail, currentPrompt, locatingPrompt, jumpToPrompt } = reading
const nativeTurnControl = computed(() => detail.value?.nativeTurnControl)
const nativeTakeoverTurnId = computed(() => transcript.source === 'native' && runtime.value.state === 'connected' && connected.value && !nativeTurnControl.value
  ? transcript.thread?.controllableTurnId : undefined)
const liveCodexTurn = computed(() => {
  if (session.value?.agentId !== 'codex' && session.value?.agentId !== 'claude') return
  if (transcript.source === 'native') {
    if (nativeTurnControl.value) return nativeTurnControl.value.turnId
    const activity = transcript.activity
    if (activity?.state === 'running' || activity?.state === 'unconfirmed') return activity.turnId
  } else if (running.value) {
    return detail.value?.items.at(-1)?.turnId
  }
})
const runtimeRequests = computed(() => (nativeTurnControl.value?.items ?? (transcript.source === 'runtime' ? displayedItems.value : []))
  .filter(item => item.state === 'pending' && item.requestId && ['question', 'approval'].includes(item.kind)))
const pinnedQuestionIds = computed(() => transcript.source === 'native' && !nativeTurnControl.value
  ? transcript.currentWork?.questions.filter(item => item.questionSet?.resolution === 'unconfirmed').map(item => item.id) ?? []
  : runtimeRequests.value.map(item => item.id))
const showNativeCurrentWork = computed(() => {
  if (transcript.source !== 'native' || nativeTurnControl.value || messageSearchOpen.value || recordView.value) return false
  const active = !!transcript.activity && ['running', 'unconfirmed'].includes(transcript.activity.state)
  const hasQuestions = !!transcript.currentWork?.questions.some(item => item.questionSet?.resolution === 'unconfirmed')
  const hasSubagents = !!transcript.currentWork?.subagents?.length
  return active || hasQuestions || hasSubagents
})
const selectedSubagentId = ref<string | null>(null)
const sessionSubagents = computed(() =>
  transcript.source === 'native' && session.value?.agentId === 'claude' && session.value.nativeId
    ? transcript.thread?.subagents ?? []
    : [],
)
const selectedSubagent = computed(() =>
  selectedSubagentId.value ? sessionSubagents.value.find(agent => agent.id === selectedSubagentId.value) ?? null : null,
)
const visibleSubagents = computed(() =>
  sessionSubagents.value.filter(agent => agent.status === 'running' || agent.id === selectedSubagentId.value),
)
watch([activeId, () => transcript.source, () => session.value?.nativeId], () => {
  selectedSubagentId.value = null
})
watch(sessionSubagents, list => {
  if (selectedSubagentId.value && !list.some(agent => agent.id === selectedSubagentId.value)) {
    selectedSubagentId.value = null
  }
})
provide(openSubagentViewKey, subagentId => {
  if (sessionSubagents.value.some(agent => agent.id === subagentId)) {
    selectedSubagentId.value = subagentId
  }
})
const collaborationNavigation = useCollaborationNavigation({
  activeId, session, sessionTask, tasks: () => snapshot.value.tasks ?? [],
  active: () => !overviewOpen.value && !usageOpen.value && !tasksOpen.value && !preferencesOpen.value,
  select, execute: executeTask, revealConversation, openWorkspace, openResults,
  openRequest: async (item, runId) => {
    if (item.kind === 'approval') await focusRequest(item.request)
    else if (item.kind === 'failure') work.showRuntime()
    else if (item.kind === 'review') openResults(runId)
    else if (item.kind === 'code-review') {
      reviewReference.value = null
      sentReviewTarget.value = { id: item.review.id }
      openWorkspace('changes')
    }
  },
  workspace: { open: workspaceOpen, view: workspaceView, result: resultTarget }, overviewReturn, reading,
  capturePosition: () => collaboration.value?.capture() ?? null,
  restorePosition: async (position, current) => { await collaboration.value?.restore(position, current) },
})
const { collaborationReturn, openCollaboration, returnToParent, openRelatedSession } = collaborationNavigation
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
const handoffAvailable = computed(() => !!session.value && !work.externalRunning.value && connected.value && runtime.value.state === 'connected' && canHandoff(snapshot.value, session.value))
const activeProject = computed(() => snapshot.value.projects.find(p => p.id === (session.value?.projectId ?? projectId.value)))
const activeAgent = computed(() => snapshot.value.agents.find(a => a.id === (session.value?.agentId ?? agentId.value)))
const composerThread = computed(() => {
  const selected = session.value
  if (!selected?.nativeId || (selected.agentId !== 'codex' && selected.agentId !== 'claude')) return null
  const native = transcript.thread?.id === selected.nativeId ? transcript.thread : null
  const owned = detail.value?.codexThread?.id === selected.nativeId ? detail.value.codexThread : null
  const current = transcript.source === 'native' ? native : owned
  const previous = transcript.source === 'native' ? owned : native
  return {
    model: current?.model ?? previous?.model ?? selected.model,
    effort: current?.reasoningEffort ?? previous?.reasoningEffort,
    goal: current?.goal === undefined ? previous?.goal : current.goal,
  }
})
const composerModel = computed(() => composerThread.value?.model || session.value?.model)
const composerModelPickerVisible = computed(() => !!activeAgent.value && (activeAgent.value.id === 'codex' || (!session.value && MODEL_CATALOG_AGENTS.includes(activeAgent.value.id))))
const composerModelSelection = computed<CodexModelSelection | null>({
  get: () => activeAgent.value?.id === 'codex'
    ? codexSelection.value
    : (model.value ? { model: model.value, effort: null } : null),
  set(value) {
    if (activeAgent.value?.id === 'codex') codexSelection.value = value
    else model.value = value?.model ?? ''
  },
})
const usesOtherProfile = computed(() => !!session.value && (session.value.profileId ?? '') !== (activeAgent.value?.selectedProfile?.id ?? ''))
const currentAgentCanStart = computed(() => usesOtherProfile.value ? !!activeAgent.value?.installed : agentCanStart(activeAgent.value))
watch([() => activeAgent.value?.id, () => activeAgent.value?.command, () => runtime.value.state], async () => {
  const agent = activeAgent.value
  if (runtime.value.state !== 'connected' || !window.desktop || !agent?.installed || !nativeAccountAgent(agent.id) || agent.selectedProfile?.kind === 'api' || running.value || Date.now() - (agent.nativeAccount?.checkedAt ?? 0) < 60000) return
  try { await window.desktop.nativeAccountStatus(agent.id); await work.refresh() } catch { /* Existing native configuration can still be tried. */ }
})
watch(sessionTask, task => { if (!task && workspaceView.value === 'task') workspaceView.value = 'new' })
const states = { idle: '就绪', starting: '启动中', running: '正在处理', awaiting: '等待确认', stopping: '正在停止', error: '运行失败' }
const menuItems = computed(() => [{ id: 'history-source', label: transcript.source === 'native' ? (session.value?.historyMode === 'native' ? '查看临时记录' : '查看运行记录') : '查看原生历史', disabled: running.value || !session.value?.nativeId || !NATIVE_HISTORY_AGENTS.includes(session.value.agentId) }, { id: 'records', label: recordView.value ? '返回精简会话' : '查看逐条记录' }, { id: 'search', label: '搜索已加载消息', shortcut: shortcutText('findMessages') }, { id: 'attached-projects', label: '附加多仓库 / 只读参考目录', disabled: !!session.value?.archived || !connected.value }, { id: 'promote-task', label: '转为任务（启用计划与验收）', disabled: !!sessionTask.value || !!session.value?.archived || !connected.value }, { id: 'rename', label: '重命名' }, { id: 'pin', label: sessionNavigation.preferences.pinned.includes(activeId.value) ? '取消置顶' : '置顶会话', disabled: !!session.value?.archived }, { id: 'handoff', label: '移交给其他 Agent', disabled: !handoffAvailable.value }, { id: 'archive', label: session.value?.archived ? '恢复会话' : '归档会话', disabled: running.value }])
const canCompose = computed(() => !work.externalRunning.value && connected.value && (runtime.value.state === 'connected' || running.value) && !attaching.value && !session.value?.archived && sessionTask.value?.status !== 'accepted' && (activeId.value ? !!session.value : !!projectId.value && !!activeAgent.value?.supported))
const canAddImageToChat = computed(() => canCompose.value && !running.value && !sending.value)
provide(imageViewerActionsKey, {
  canAddToChat: canAddImageToChat,
  openTab(image) {
    const id = workspace.value?.openImage(image)
    if (!id) throw new Error('无法打开图片标签页，请检查工作区标签数量。')
    workspaceOpen.value = true
    return () => {
      nativeOpen.value = false
      void nextTick(() => document.getElementById('workspace-tab-' + id)?.focus({ preventScroll: true }))
    }
  },
  async addToChat(image) {
    if (!canAddImageToChat.value) throw new Error('当前聊天暂时无法添加附件。')
    const id = activeId.value
    if (!await work.attach([imageFile(image.file)])) throw new Error(error.value || '无法将图片添加到聊天。')
    return () => {
      if (id !== activeId.value) return
      nativeOpen.value = false
      void returnToDraft()
    }
  },
})
async function select(id: string, follow = true, reload = false): Promise<void> {
  usageOpen.value = false
  navigationRevision++; nativeOpenError.value = null
  const target = snapshot.value.sessions.find(session => session.id === id)
  if (target) revealSessionInNavigation(target)
  collaborationNavigation.beforeSelect(id)
  reading.selectSession(id, follow)
  overviewOpen.value = false; overviewReturn.value = ''
  pendingReturn.value = null
  pendingPosition.value = null
  tasksOpen.value = false; sidebarOpen.value = false
  if (!reload && id && id === activeId.value && session.value) {
    try { await work.refresh() }
    catch (cause) { connectionError.value = cause instanceof Error ? cause.message : '暂时无法读取会话。' }
  }
  else await work.select(id)
}
function openOverview() {
  usageOpen.value = false
  collaborationNavigation.clear()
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
async function openSessionResult(id: string, runId?: string, fromOverview = false) {
  if (fromOverview) await openOverviewSession(id)
  else await select(id)
  if (session.value?.id !== id || overviewOpen.value || tasksOpen.value) return
  openResults(runId)
  await nextTick()
  const pane = [...document.querySelectorAll<HTMLElement>('.session-results[tabindex]')].find(element => element.getClientRects().length)
  pane?.focus()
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
function applyDefaultWorkspaceView() {
  if (compact.value || workbenchPreferences.defaultWorkspaceView === 'closed') return
  openWorkspace(workbenchPreferences.defaultWorkspaceView)
}

async function newProjectSession(id: string, agent?: AgentId) {
  await select('')
  if (snapshot.value.projects.some(project => project.id === id)) {
    projectId.value = id
    sessionNavigation.reveal(id, false, agent)
  }
  if (agent) agentId.value = agent
  query.value = ''
  applyDefaultWorkspaceView()
  await nextTick()
  composer.value?.focus()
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
  usageOpen.value = false
  collaborationNavigation.clear()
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
async function collaborationFeedback(value: { sessionId: string; text: string }) {
  work.appendFeedback(value.sessionId, value.text)
  await nextTick()
  if (activeId.value === value.sessionId && !overviewOpen.value && !usageOpen.value && !tasksOpen.value) composer.value?.focus()
}
async function menu(id: string): Promise<void> {
  if (id === 'history-source') await reading.toggleSource()
  else if (id === 'records') recordView.value = !recordView.value
  else if (id === 'search') searchAfterMenuFor = activeId.value
  else if (id === 'pin' && session.value && !session.value.archived) {
    sessionNavigation.togglePinned(session.value.id)
    revealSessionInNavigation(session.value)
  }
  else if (id === 'archive') {
    const target = session.value
    const wasArchived = !!target?.archived
    await work.archive()
    if (!wasArchived && target && !error.value) {
      appToast.notify({
        title: `已归档「${target.title}」`,
        duration: 5000,
        action: { label: '撤销', altText: '撤销归档会话' },
        onAction: () => {
          void window.desktop?.archive(target.id, false).then(() => work.refresh())
        },
      })
    }
  }
  else if (id === 'handoff') openHandoff()
  else if (id === 'attached-projects') void openAttachedProjects()
  else if (id === 'promote-task') await promoteCurrentSession()
  else { newTitle.value = session.value?.title ?? ''; renameOpen.value = true }
}

const attachedOpen = ref(false)
const attachedList = ref<AttachedProject[]>([])
const attachTargetProjectId = ref('')
const attachMode = ref<AttachedProjectMode>('readonly')
const attachBusy = ref(false)
const attachableProjects = computed(() =>
  snapshot.value.projects.filter(
    p => p.id !== session.value?.projectId && !attachedList.value.some(a => a.projectId === p.id),
  ),
)
watch(activeId, async id => {
  attachedList.value = []
  if (!id || !window.desktop?.sessionAttachedProjects) return
  try { attachedList.value = await window.desktop.sessionAttachedProjects(id) } catch {}
}, { immediate: true })
async function openAttachedProjects() {
  if (!session.value || !window.desktop?.sessionAttachedProjects) return
  attachedOpen.value = true
  try {
    attachedList.value = await window.desktop.sessionAttachedProjects(session.value.id)
    attachTargetProjectId.value = attachableProjects.value[0]?.id ?? ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法读取关联项目。'
  }
}
async function addAttachedProject() {
  if (!session.value || !attachTargetProjectId.value || attachBusy.value || !window.desktop?.attachSessionProject) return
  attachBusy.value = true
  try {
    attachedList.value = await window.desktop.attachSessionProject({
      sessionId: session.value.id,
      projectId: attachTargetProjectId.value,
      mode: attachMode.value,
    })
    attachTargetProjectId.value = attachableProjects.value[0]?.id ?? ''
    appToast.notify({ title: attachMode.value === 'worktree' ? '已创建并挂载多仓库联合 Worktree' : '已挂载只读参考项目（自动拦截写入）', tone: 'success', duration: 3500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '挂载关联项目失败。'
  } finally {
    attachBusy.value = false
  }
}
async function removeAttachedProject(pid: string) {
  if (!session.value || attachBusy.value || !window.desktop?.detachSessionProject) return
  attachBusy.value = true
  try {
    attachedList.value = await window.desktop.detachSessionProject(session.value.id, pid)
    attachTargetProjectId.value = attachableProjects.value[0]?.id ?? ''
  } finally {
    attachBusy.value = false
  }
}
async function promoteCurrentSession() {
  const current = session.value
  if (!current || sessionTask.value || !window.desktop?.platformPromoteSession) return
  try {
    const firstUser = displayedItems.value.find(item => item.kind === 'user' && item.text.trim())?.text.trim() ?? current.title
    await window.desktop.platformPromoteSession(current.id, current.title, firstUser)
    await work.refresh()
    openWorkspace('task')
    appToast.notify({ title: '已升级为任务，可编辑计划、分派子任务或人工验收', tone: 'success', duration: 4000 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法将当前会话转为任务。'
  }
}
const handoffSummary = ref('')
function openHandoff() {
  if (!handoffAvailable.value || !session.value) { error.value = '此会话现在无法移交，请核对执行状态与可用 Agent。'; return }
  handoffSourceId.value = session.value.id
  handoffTarget.value = handoffAgents.value[0]!.id; handoffInstruction.value = ''; handoffSummary.value = ''; error.value = ''; handoffOpen.value = true
  void window.desktop?.platformContextBundle?.(session.value.id).then(bundle => {
    if (handoffSourceId.value !== session.value?.id) return
    handoffSummary.value = bundle.markdown
  }).catch(() => {})
}
async function handoff(): Promise<void> {
  if (!handoffAvailable.value || handoffSourceId.value !== activeId.value || !handoffAgents.value.some(agent => agent.id === handoffTarget.value)) return
  const returning = !!overviewReturn.value
  if (await work.handoff(handoffTarget.value, handoffInstruction.value, handoffSourceId.value)) {
    handoffOpen.value = false
    if (returning) overviewReturn.value = activeId.value
  }
}
function feedback(value: { sessionId: string; text: string }): void {
  const project = workspaceProjectId(value.sessionId)
  if (project === null) work.appendFeedback(value.sessionId, value.text)
  else if (!activeId.value && projectId.value === project) work.appendFeedback('new', value.text)
}
async function reviewFeedback(value: ReviewFeedback) {
  if (workspaceProjectId(value.sessionId) !== null) {
    feedback(value)
    return
  }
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
  draftReference.value = null; reviewReference.value = null; sentReviewTarget.value = null
  if (pendingReturn.value?.sessionId !== id) pendingReturn.value = null
})
async function rename(): Promise<void> { await work.rename(newTitle.value); if (!error.value) renameOpen.value = false }
function openNative(target: Session | null = null, id = target?.projectId ?? session.value?.projectId ?? projectId.value): void {
  nativeTarget.value = target; nativeProjectId.value = id
  nativeAgentId.value = target?.agentId ?? snapshot.value.sessions.filter(entry => entry.projectId === id && NATIVE_HISTORY_AGENTS.includes(entry.agentId)).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.agentId ?? agentId.value
  nativeOpen.value = true; sidebarOpen.value = false
}
function openProjectHistory(id: string) { openNative(null, id) }
async function selectNative(session: Session): Promise<void> {
  try { await work.refresh(); preferencesOpen.value = false; await select(session.id) }
  catch (value) { error.value = value instanceof Error ? value.message : '读取关联会话失败' }
}

async function newConversation() {
  preferencesOpen.value = false
  revealConversation()
  await select('')
  applyDefaultWorkspaceView()
  await nextTick()
  if (canCompose.value) composer.value?.focus()
  else conversationRoot.value?.querySelector<HTMLButtonElement>('.welcome button:not(:disabled)')?.focus()
}

async function searchSessions() {
  preferencesOpen.value = false
  reopenNavigation()
  await nextTick()
  const header = navigationDesktop.value ? navigationSearch.value : drawerSearch.value
  header?.showSearch()
}

async function findMessages() {
  revealConversation()
  if (!messageSearchOpen.value) messageQuery.value = ''
  messageSearchOpen.value = true
  await nextTick()
  messageSearch.value?.focus()
}
function onSessionMenuClose(event: Event) {
  const id = searchAfterMenuFor
  searchAfterMenuFor = null
  if (!id || id !== session.value?.id || !inWorkbench()) return
  event.preventDefault()
  void findMessages()
}

function toggleTerminal() {
  if (preferencesOpen.value) {
    preferencesOpen.value = false
    if (!terminalOpen.value) void globalTerminal.value?.open(false)
    return
  }
  globalTerminal.value?.toggle()
}
function openGlobalTerminal(fresh = false) {
  void globalTerminal.value?.open(fresh)
}
function quoteTerminal(value: { sessionId: string; text: string }) {
  feedback(value)
  if (terminalMaximized.value) terminalMaximized.value = false
  if (value.sessionId === activeId.value) {
    revealConversation()
    void nextTick(() => composer.value?.focus())
  }
}
function relativeToRoot(root: string, target: string): string | null {
  const cleanRoot = root.replace(/\\/g, '/').replace(/\/+$/, '')
  const cleanTarget = target.replace(/\\/g, '/')
  if (!cleanRoot) return null
  const isWin = /^[a-zA-Z]:\//.test(cleanRoot)
  const rootCmp = isWin ? cleanRoot.toLowerCase() : cleanRoot
  const targetCmp = isWin ? cleanTarget.toLowerCase() : cleanTarget
  if (targetCmp === rootCmp) return null
  if (targetCmp.startsWith(`${rootCmp}/`)) return cleanTarget.slice(cleanRoot.length + 1)
  return null
}
function openTerminalFile(target: { path: string; line?: number; column?: number }) {
  const currentRoot = session.value?.cwd || activeProject.value?.path || ''
  let rel = relativeToRoot(currentRoot, target.path)
  if (!rel && !target.path.startsWith('/') && !target.path.startsWith('~/') && !/^[a-zA-Z]:[\\/]/.test(target.path)) {
    rel = target.path.replace(/\\/g, '/')
  }
  if (!rel) {
    const matchedSession = snapshot.value.sessions.find(item => !item.archived && relativeToRoot(item.cwd, target.path))
    if (matchedSession) {
      rel = relativeToRoot(matchedSession.cwd, target.path)
      if (rel) {
        select(matchedSession.id)
      }
    }
  }
  if (!rel) {
    appToast.notify({ title: '该文件不在当前工作区内', duration: 2400 })
    return
  }
  terminalMaximized.value = false
  preferencesOpen.value = false
  usageOpen.value = false
  tasksOpen.value = false
  overviewOpen.value = false
  workspaceOpen.value = true
  void nextTick(() => workspace.value?.openFile(rel!, undefined, target.line))
}

const inWorkbench = () => !preferencesOpen.value && !usageOpen.value && !tasksOpen.value && !overviewOpen.value
const tabsVisible = computed(() => inWorkbench() && workspaceOpen.value && !(terminalOpen.value && terminalMaximized.value))
watch(tabsVisible, visible => window.desktop?.setWorkspaceTabsVisible?.(visible), { immediate: true })
onUnmounted(() => window.desktop?.setWorkspaceTabsVisible?.(false))

function handleComposerKeydown(event: KeyboardEvent) {
  if (workbenchPreferences.sendShortcut !== 'mod-enter') return
  if (event.isComposing || event.keyCode === 229 || event.key !== 'Enter') return
  if (!(event.target instanceof HTMLTextAreaElement)) return
  if ((event.metaKey || event.ctrlKey) && !event.altKey) {
    event.preventDefault()
    event.stopPropagation()
    const ready = !nativeTurnControl.value && canCompose.value && !running.value && !sending.value
    if (ready && (draft.value.trim().length > 0 || attachments.value.length > 0)) {
      void sendWithSetup(draft.value.trim())
    }
    return
  }
  if (!event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
    // Allow plain Enter to insert a newline without AgentComposer intercepting it.
    event.stopPropagation()
  }
}

const conversationBody = ref<HTMLElement>()
const conversationSelection = ref<{ text: string; top: number; left: number } | null>(null)

function clearConversationSelection() {
  conversationSelection.value = null
}

function updateConversationSelection() {
  const host = conversationBody.value
  const transcriptEl = conversationContent.value
  if (!host || !transcriptEl || !activeId.value) {
    conversationSelection.value = null
    return
  }
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
    conversationSelection.value = null
    return
  }
  const text = sel.toString().trim()
  if (text.length < 2) {
    conversationSelection.value = null
    return
  }
  const range = sel.getRangeAt(0)
  if (!transcriptEl.contains(range.commonAncestorContainer)) {
    conversationSelection.value = null
    return
  }
  const rect = range.getBoundingClientRect()
  const hostRect = host.getBoundingClientRect()
  if (!rect.width && !rect.height) {
    conversationSelection.value = null
    return
  }
  const top = Math.max(8, Math.min(hostRect.height - 40, rect.top - hostRect.top - 36))
  const left = Math.max(12, Math.min(hostRect.width - 132, rect.left - hostRect.left + rect.width / 2 - 54))
  conversationSelection.value = { text, top, left }
}

async function quoteConversationSelection() {
  const current = conversationSelection.value
  if (!current) return
  referenceMessage(current.text)
  window.getSelection()?.removeAllRanges()
  conversationSelection.value = null
  await nextTick()
  composer.value?.focus()
}

watch(activeId, clearConversationSelection)

const completedUnreadIds = ref<string[]>([])
function markCompletedUnread(id: string) {
  if (!completedUnreadIds.value.includes(id)) completedUnreadIds.value = [...completedUnreadIds.value, id]
}
function clearCompletedUnread(id: string) {
  if (completedUnreadIds.value.includes(id)) completedUnreadIds.value = completedUnreadIds.value.filter(item => item !== id)
}
function clearVisibleCompletedUnread() {
  if (activeId.value && inWorkbench()) clearCompletedUnread(activeId.value)
}
watch(() => [activeId.value, preferencesOpen.value, usageOpen.value, tasksOpen.value, overviewOpen.value], clearVisibleCompletedUnread)
onMounted(() => { window.addEventListener('focus', clearVisibleCompletedUnread) })
onUnmounted(() => { window.removeEventListener('focus', clearVisibleCompletedUnread) })

const previousSessionStates = new Map<string, Session['state']>()
let sessionStatesInitialized = false
watch(() => snapshot.value.sessions, sessions => {
  if (!sessionStatesInitialized) {
    for (const item of sessions) previousSessionStates.set(item.id, item.state)
    sessionStatesInitialized = true
    return
  }
  const activeIds = new Set(sessions.map(item => item.id))
  if (completedUnreadIds.value.some(id => !activeIds.has(id))) {
    completedUnreadIds.value = completedUnreadIds.value.filter(id => activeIds.has(id))
  }
  for (const item of sessions) {
    if (item.archived || item.state === 'starting' || item.state === 'running') {
      clearCompletedUnread(item.id)
    }
    const prev = previousSessionStates.get(item.id)
    if ((prev === 'running' || prev === 'starting') && prev !== item.state) {
      const away = item.id !== activeId.value || !inWorkbench() || !document.hasFocus()
      const playCue = (kind: 'complete' | 'awaiting' | 'error') => {
        if (workbenchPreferences.soundEnabled && (!workbenchPreferences.soundOnlyUnfocused || !document.hasFocus())) {
          playNotificationCue(kind)
        }
      }
      if (item.state === 'awaiting' && away) {
        playCue('awaiting')
        if (workbenchPreferences.desktopNotifications) {
          appToast.notify({
            title: '会话等待确认',
            description: item.title,
            tone: 'info',
            duration: 7000,
            action: { label: '前往确认', altText: '跳转到等待确认的会话' },
            onAction: () => {
              preferencesOpen.value = false
              void select(item.id, false, true).then(() => focusRequest())
            },
          })
          if (!document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Kona · 会话等待确认', { body: item.title })
          }
        }
      } else if (item.state === 'idle' && away) {
        markCompletedUnread(item.id)
        playCue('complete')
        if (workbenchPreferences.desktopNotifications) {
          appToast.notify({
            title: '后台会话已完成',
            description: item.title,
            tone: 'success',
            duration: 6000,
            action: { label: '查看', altText: '跳转到已完成的会话' },
            onAction: () => {
              preferencesOpen.value = false
              void select(item.id)
            },
          })
          if (!document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Kona · 会话已完成', { body: item.title })
          }
        }
      } else if (item.state === 'error' && away) {
        playCue('error')
        if (workbenchPreferences.desktopNotifications) {
          appToast.notify({
            title: '会话运行失败',
            description: item.title,
            tone: 'error',
            duration: 7000,
            action: { label: '查看', altText: '跳转到运行失败的会话' },
            onAction: () => {
              preferencesOpen.value = false
              void select(item.id)
            },
          })
        }
      }
    }
  }
  previousSessionStates.clear()
  for (const item of sessions) previousSessionStates.set(item.id, item.state)
})

function cycleTheme() {
  const order: ('system' | 'light' | 'dark')[] = ['system', 'light', 'dark']
  const next = order[(order.indexOf(theme.value) + 1) % order.length]!
  theme.value = next
  const labels = { system: '跟随系统', light: '浅色', dark: '深色' }
  appToast.notify({ title: `外观已切换为${labels[next]}`, duration: 2500 })
}

const globalSheetOpen = ref(false)
const globalSheetTab = ref<'search' | 'audit'>('search')
const childRequestsBar = ref<InstanceType<typeof ChildRequestsBar>>()

// Composer @ mention popup
const mentionManualOpen = ref(false)
const mentionMatch = computed(() => /(?:^|\s)@([^\s@]{0,60})$/.exec(draft.value))
const mentionOpen = computed(() => mentionManualOpen.value || Boolean(mentionMatch.value))
const mentionQuery = computed(() => mentionMatch.value?.[1] ?? '')
const mentionWorkspaceId = computed(() => activeId.value || (projectId.value ? `project:${projectId.value}` : ''))

function replaceTrailingMention(replacement: string) {
  const match = mentionMatch.value
  if (match) {
    const start = draft.value.length - match[0].length + (match[0].startsWith(' ') || match[0].startsWith('\n') ? 1 : 0)
    draft.value = draft.value.slice(0, start) + replacement
  } else {
    draft.value = draft.value ? `${draft.value}${draft.value.endsWith(' ') || draft.value.endsWith('\n') ? '' : ' '}${replacement}` : replacement
  }
  mentionManualOpen.value = false
  void nextTick(() => composer.value?.focus())
}
function handleMentionFile(path: string) { replaceTrailingMention(`@${path} `) }
function handleMentionSnippet(content: string) { replaceTrailingMention(content) }
function handleMentionSession(payload: { id: string; title: string; agentId: string }) {
  replaceTrailingMention(`[参考历史会话：${payload.title} (${payload.agentId} · ${payload.id.slice(0, 8)})] `)
}
function handleMentionDelegate(targetAgentId: AgentId) {
  if (mentionMatch.value) replaceTrailingMention('')
  else mentionManualOpen.value = false
  childRequestsBar.value?.openDispatch(targetAgentId)
}

// Mid-turn steer (Codex / Claude)
const steering = ref(false)
const canSteerCurrent = computed(() =>
  Boolean(session.value && running.value && !nativeTurnControl.value && ['codex', 'claude'].includes(session.value.agentId) && draft.value.trim()),
)
async function steerCurrentTurn() {
  if (!session.value || !canSteerCurrent.value || steering.value || !window.desktop?.steer) return
  const text = draft.value.trim()
  steering.value = true
  try {
    await window.desktop.steer(session.value.id, text)
    draft.value = ''
    appToast.notify({ title: '已向运行中的轮次发送插话', tone: 'success', duration: 2500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '插话发送失败。'
  } finally {
    steering.value = false
  }
}

// Edit & Fork message
const forkOpen = ref(false), forkItemId = ref(''), forkText = ref(''), forking = ref(false)
function openFork(payload: { itemId: string; text: string }) {
  if (!session.value || running.value || session.value.archived) return
  forkItemId.value = payload.itemId
  forkText.value = payload.text
  forkOpen.value = true
}
async function confirmFork() {
  if (!session.value || !forkItemId.value || !forkText.value.trim() || forking.value || !window.desktop?.forkSession) return
  forking.value = true
  try {
    const forked = await window.desktop.forkSession(session.value.id, forkItemId.value, forkText.value.trim())
    forkOpen.value = false
    await work.refresh()
    await select(forked.id)
    appToast.notify({ title: '已从编辑处分叉新会话并重新发送', tone: 'success', duration: 3500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '分叉重发失败。'
  } finally {
    forking.value = false
  }
}

// Smart rate-limit / failure recovery: alternative profiles
const alternativeProfiles = ref<AgentProfile[]>([])
watch([() => session.value?.state, () => activeAgent.value?.id], async ([state, id]) => {
  alternativeProfiles.value = []
  if (state !== 'error' || !id || !window.desktop?.agentProfiles) return
  try {
    const view = await window.desktop.agentProfiles(id)
    const currentId = view.selectedId || activeAgent.value?.selectedProfile?.id || ''
    alternativeProfiles.value = view.profiles.filter(p => p.id !== currentId)
  } catch {}
}, { immediate: true })

async function switchToBackupProfile(profile: AgentProfile) {
  if (!activeAgent.value || !window.desktop?.selectAgentProfile) return
  try {
    await window.desktop.selectAgentProfile(activeAgent.value.id, profile.id)
    await work.refresh()
    appToast.notify({ title: `已切换至备用配置「${profile.name}」`, description: '现在可以直接重发或继续对话', tone: 'success', duration: 3500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '切换备用账号失败。'
  }
}
function openGlobalSheet(tab: 'search' | 'audit') {
  globalSheetTab.value = tab
  globalSheetOpen.value = true
}
function insertSnippet(content: string) {
  if (activeId.value) work.appendFeedback(activeId.value, content)
  else draft.value += `${draft.value ? '\n\n' : ''}${content}`
  revealConversation()
  void nextTick(() => composer.value?.focus())
}

const commandPaletteOpen = ref(false)
const settingsSectionCommands = [
  { id: 'general', label: '通用设置', keywords: ['货币', '发送', '通知', 'general'] },
  { id: 'appearance', label: '外观设置', keywords: ['主题', '颜色', '字体', '密度', 'appearance'] },
  { id: 'workspace', label: '工作区设置', keywords: ['布局', '换行', '行号', 'diff', 'workspace'] },
  { id: 'shortcuts', label: '键盘快捷键', keywords: ['shortcuts', '热键'] },
  { id: 'agents', label: 'Agent 设置', keywords: ['codex', 'claude', 'agent'] },
  { id: 'projects', label: '项目设置', keywords: ['project', '原生会话'] },
  { id: 'usage', label: '用量与价格', keywords: ['usage', 'token', '费用'] },
  { id: 'about', label: '关于 Kona', keywords: ['版本', '重连', 'about'] },
]

const commandItems = computed<CommandItem[]>(() => {
  const projectMap = new Map(snapshot.value.projects.map(p => [p.id, p.name]))
  const items: CommandItem[] = [
    { id: 'action:new-conversation', label: '新建会话', group: '常用操作', shortcut: shortcutText('newConversation'), keywords: ['new', 'chat', '对话'] },
    { id: 'action:new-task', label: '新建任务', group: '常用操作', shortcut: shortcutText('newTask'), disabled: !snapshot.value.projects.length, keywords: ['task', '任务'] },
    { id: 'action:open-overview', label: '打开总览', group: '常用操作', keywords: ['overview', '工作台'] },
    { id: 'action:open-tasks', label: '打开任务', group: '常用操作', keywords: ['tasks', '待处理'] },
    { id: 'action:open-usage', label: '打开用量', group: '常用操作', keywords: ['usage', '统计'] },
    { id: 'action:toggle-workspace', label: workspaceOpen.value ? '收起工作区' : '展开工作区', group: '常用操作', shortcut: shortcutText('toggleWorkspace'), keywords: ['workspace', '分屏'] },
    { id: 'action:toggle-terminal', label: terminalOpen.value ? '隐藏终端' : '打开终端', group: '常用操作', shortcut: shortcutText('toggleTerminal'), keywords: ['terminal', 'shell'] },
    { id: 'action:open-browser', label: '打开浏览器', group: '常用操作', keywords: ['browser', 'web'] },
    { id: 'action:search-files', label: '搜索工作区文件', group: '常用操作', shortcut: shortcutText('searchFiles'), keywords: ['file', '文件'] },
    { id: 'action:find-messages', label: '搜索已加载消息', group: '常用操作', shortcut: shortcutText('findMessages'), disabled: !session.value, keywords: ['search', '消息'] },
    { id: 'action:global-search', label: '全局全文搜索（跨项目 / 跨 Agent）', group: '平台治理', keywords: ['global', 'search', '全文', '检索'] },
    { id: 'action:audit-log', label: '查看操作审计日志', group: '平台治理', keywords: ['audit', '审计', '审批记录', '日志'] },
    { id: 'action:promote-session', label: '将当前会话转为任务', group: '平台治理', disabled: !session.value || !!sessionTask.value || !!session.value?.archived, keywords: ['task', '升级', '任务'] },
    { id: 'action:dispatch-worker', label: '派发协作子 Agent（只读 / Worktree）', group: '多 Agent 协作', disabled: !session.value || !!session.value?.archived, keywords: ['worker', 'delegate', '委派', '子任务', '协作'] },
    { id: 'action:blind-review', label: '多 Agent 盲答讨论 / 起草盲审', group: '多 Agent 协作', keywords: ['blind', 'review', 'roundtable', '盲审', '圆桌', '讨论'] },
    { id: 'action:multi-compare', label: '多 Agent 并行对比（同题多解）', group: '多 Agent 协作', keywords: ['compare', 'race', '对比', '并行'] },
    { id: 'action:benchmarks', label: '私有项目 Agent 效能基准', group: '多 Agent 协作', keywords: ['benchmark', '效能', '基准', '通过率', '胜出率'] },
    { id: 'action:inbox', label: '打开事项收件箱（GitHub Issues / Linear）', group: '多 Agent 协作', keywords: ['inbox', 'issue', 'github', 'linear', '收件箱'] },
    { id: 'action:attached-projects', label: '管理会话附加多仓库 / 只读参考目录', group: '多 Agent 协作', disabled: !session.value || !!session.value?.archived, keywords: ['multi-repo', 'reference', '多仓库', '只读参考'] },
    { id: 'theme:cycle', label: '切换外观模式', description: '在跟随系统、浅色、深色之间切换', group: '外观与主题', shortcut: shortcutText('cycleTheme'), keywords: ['theme', 'light', 'dark'] },
    { id: 'theme:light', label: '切换为浅色主题', group: '外观与主题', keywords: ['light', '浅色'] },
    { id: 'theme:dark', label: '切换为深色主题', group: '外观与主题', keywords: ['dark', '深色'] },
    { id: 'theme:system', label: '外观跟随系统', group: '外观与主题', keywords: ['system', '跟随系统'] },
  ]
  for (const snippet of platformSettingsState.value.promptSnippets) {
    items.push({
      id: `snippet:${snippet.id}`,
      label: `插入提示词片段：${snippet.name}`,
      description: snippet.content.slice(0, 60),
      group: '提示词片段',
      keywords: ['snippet', 'prompt', '提示词', ...snippet.tags],
    })
  }
  for (const preset of APPEARANCE_PRESETS) {
    items.push({
      id: `preset:${preset.id}`,
      label: `应用主题预设：${preset.name}`,
      description: preset.mode === 'dark' ? '深色预设' : '浅色预设',
      group: '外观与主题',
      keywords: ['preset', '主题', preset.mode],
    })
  }
  for (const saved of appearance.value.customThemes) {
    items.push({
      id: `custom-theme:${saved.id}`,
      label: `应用自定义主题：${saved.name}`,
      description: saved.mode === 'dark' ? '深色自定义' : '浅色自定义',
      group: '外观与主题',
      keywords: ['custom', '主题', saved.mode],
    })
  }
  for (const sec of settingsSectionCommands) {
    const shortcut = sec.id === 'general' ? shortcutText('settings') : sec.id === 'shortcuts' ? shortcutText('shortcuts') : undefined
    items.push({
      id: `settings:${sec.id}`,
      label: sec.label,
      group: '设置',
      ...(shortcut ? { shortcut } : {}),
      keywords: ['settings', '设置', ...sec.keywords],
    })
  }
  const recentSessions = [...snapshot.value.sessions]
    .filter(item => !item.archived)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 15)
  for (const item of recentSessions) {
    const projectName = projectMap.get(item.projectId)
    items.push({
      id: `session:${item.id}`,
      label: item.title,
      ...(projectName ? { description: projectName } : {}),
      group: '切换会话',
      keywords: ['session', '会话', projectName ?? ''],
    })
  }
  for (const project of snapshot.value.projects) {
    items.push({
      id: `project:${project.id}`,
      label: `在 ${project.name} 新建会话`,
      description: project.path,
      group: '项目',
      keywords: ['project', '项目', project.name],
    })
  }
  return items
})

async function runCommand(id: string) {
  if (id === 'action:new-conversation') return newConversation()
  if (id === 'action:new-task') {
    preferencesOpen.value = false
    if (!tasksOpen.value) openTasks()
    await nextTick()
    taskPage.value?.beginCreate()
    return
  }
  if (id === 'action:open-overview') { preferencesOpen.value = false; openOverview(); return }
  if (id === 'action:open-tasks') { preferencesOpen.value = false; openTasks(); return }
  if (id === 'action:open-usage') { preferencesOpen.value = false; openUsage(); return }
  if (id === 'action:toggle-workspace') { preferencesOpen.value = false; return setWorkspaceOpen(!workspaceOpen.value) }
  if (id === 'action:toggle-terminal') { preferencesOpen.value = false; return toggleTerminal() }
  if (id === 'action:open-browser') { preferencesOpen.value = false; return openBrowser() }
  if (id === 'action:search-files') { preferencesOpen.value = false; workspaceOpen.value = true; await nextTick(); workspace.value?.searchFiles(); return }
  if (id === 'action:find-messages') { preferencesOpen.value = false; return findMessages() }
  if (id === 'action:global-search') { openGlobalSheet('search'); return }
  if (id === 'action:audit-log') { openGlobalSheet('audit'); return }
  if (id === 'action:promote-session') { preferencesOpen.value = false; return promoteCurrentSession() }
  if (id === 'action:dispatch-worker') { preferencesOpen.value = false; childRequestsBar.value?.openDispatch(); return }
  if (id === 'action:blind-review') { preferencesOpen.value = false; openOverview(); await nextTick(); overview.value?.openMode('blind-review'); return }
  if (id === 'action:multi-compare') { preferencesOpen.value = false; openOverview(); await nextTick(); overview.value?.openMode('compare'); return }
  if (id === 'action:benchmarks') { preferencesOpen.value = false; openOverview(); await nextTick(); overview.value?.openMode('benchmarks'); return }
  if (id === 'action:inbox') { preferencesOpen.value = false; openOverview(); await nextTick(); overview.value?.openMode('inbox'); return }
  if (id === 'action:attached-projects') { preferencesOpen.value = false; return openAttachedProjects() }
  if (id.startsWith('snippet:')) {
    const snippet = platformSettingsState.value.promptSnippets.find(item => item.id === id.slice(8))
    if (snippet) { preferencesOpen.value = false; insertSnippet(snippet.content) }
    return
  }
  if (id === 'theme:cycle') return cycleTheme()
  if (id === 'theme:light' || id === 'theme:dark' || id === 'theme:system') {
    theme.value = id.slice(6) as 'light' | 'dark' | 'system'
    return
  }
  if (id.startsWith('preset:')) {
    const preset = APPEARANCE_PRESETS.find(item => item.id === id.slice(7))
    if (!preset) return
    theme.value = preset.mode
    appearance.value = {
      ...appearance.value,
      [preset.mode]: {
        ...preset.palette,
        uiFont: appearance.value[preset.mode].uiFont,
        codeFont: appearance.value[preset.mode].codeFont,
        translucentSidebar: appearance.value[preset.mode].translucentSidebar,
        ...(preset.palette.syntax ? { syntax: { ...preset.palette.syntax } } : {}),
      },
    }
    appToast.notify({ title: `已应用「${preset.name}」`, duration: 3000 })
    return
  }
  if (id.startsWith('custom-theme:')) {
    const saved = appearance.value.customThemes.find(item => item.id === id.slice(13))
    if (!saved) return
    theme.value = saved.mode
    appearance.value = {
      ...appearance.value,
      [saved.mode]: {
        ...saved.palette,
        ...(saved.palette.syntax ? { syntax: { ...saved.palette.syntax } } : {}),
      },
    }
    appToast.notify({ title: `已应用「${saved.name}」`, duration: 3000 })
    return
  }
  if (id.startsWith('settings:')) {
    const target = id.slice(9)
    if (settingsPage.value) return settingsPage.value.select(target)
    preferencesSection.value = target
    openPreferences()
    return
  }
  if (id.startsWith('session:')) {
    preferencesOpen.value = false
    return select(id.slice(8))
  }
  if (id.startsWith('project:')) {
    preferencesOpen.value = false
    return newProjectSession(id.slice(8))
  }
}

useWorkbenchShortcuts({
  newConversation: { run: newConversation },
  newTask: {
    when: () => connected.value && runtime.value.state === 'connected' && snapshot.value.projects.length > 0,
    run: async () => {
      preferencesOpen.value = false
      if (!tasksOpen.value) openTasks()
      await nextTick()
      taskPage.value?.beginCreate()
    },
  },
  searchSessions: { run: searchSessions },
  commandPalette: { run: () => { commandPaletteOpen.value = !commandPaletteOpen.value } },
  cycleTheme: { run: cycleTheme },
  findMessages: { when: () => inWorkbench() && !!session.value && !(compact.value && workspaceOpen.value) && !workspaceExpanded.value, run: findMessages },
  settings: { run: openPreferences },
  shortcuts: { run: () => {
    if (settingsPage.value) return settingsPage.value.select('shortcuts')
    preferencesSection.value = 'shortcuts'
    openPreferences()
  } },
  toggleNavigation: { when: () => !preferencesOpen.value, run: toggleNavigation },
  toggleWorkspace: { when: inWorkbench, run: () => setWorkspaceOpen(!workspaceOpen.value) },
  toggleTerminal: { run: toggleTerminal },
  newTab: { when: inWorkbench, run: () => { workspaceOpen.value = true; workspace.value?.newTab(true) } },
  searchFiles: { when: inWorkbench, run: () => { workspaceOpen.value = true; workspace.value?.searchFiles() } },
  closeTab: { when: () => tabsVisible.value, run: () => workspace.value?.closeActiveTab() },
  nextTab: { when: () => tabsVisible.value, run: () => workspace.value?.cycleTab(1) },
  previousTab: { when: () => tabsVisible.value, run: () => workspace.value?.cycleTab(-1) },
}, () => tabsVisible.value ? workspace.value?.activeBrowserId : null)
</script>

<template>
  <BProvider :theme="theme" material="solid" class="workspace" :style="workspaceStyle" :data-density="appearance.density" :data-reduced-motion="workbenchPreferences.reducedMotion || undefined" :data-code-wrap="workbenchPreferences.codeWrap || undefined" :data-pointer-cursors="appearance.pointerCursors ? 'enabled' : 'disabled'" :data-translucent-sidebar="activeAppearance.translucentSidebar || undefined" :data-settings="preferencesOpen || undefined" :data-navigation-collapsed="navigationCollapsed || undefined" :data-workspace-layout="compact ? 'compact' : 'columns'">
    <aside v-show="!preferencesOpen" id="session-navigation" class="navigation" aria-label="会话导航">
      <header class="navigation-brand"><BrandMark /><strong>Kona</strong><ActionButton ref="navigationToggle" side="right" shortcut="toggleNavigation" class="navigation-collapse" variant="ghost" size="sm" icon-only :label="navigationCollapsed ? '展开会话导航' : '收起会话导航'" :aria-expanded="!navigationCollapsed" @click="toggleNavigation"><PanelLeft aria-hidden="true" /></ActionButton></header>
      <ActionButton side="right" shortcut="newConversation" variant="ghost" class="new-conversation" :icon-only="navigationCollapsed" label="新会话" :aria-current="!activeId && !tasksOpen && !overviewOpen && !usageOpen ? 'page' : undefined" @click="newConversation"><Plus aria-hidden="true" /><span class="navigation-label">新会话</span></ActionButton>
      <ActionButton side="right" :tooltip-disabled="!navigationCollapsed" variant="ghost" class="nav-action overview-nav" :icon-only="navigationCollapsed" label="总览" :aria-current="overviewOpen ? 'page' : undefined" @click="openOverview"><LayoutDashboard aria-hidden="true" /><span class="navigation-label">总览</span></ActionButton>
      <ActionButton side="right" :tooltip-disabled="!navigationCollapsed" variant="ghost" class="nav-action task-nav" :icon-only="navigationCollapsed" label="任务" :aria-current="tasksOpen ? 'page' : undefined" @click="openTasks()"><ListTodo aria-hidden="true" /><span class="navigation-label">任务</span><span v-if="taskCount" class="nav-count">{{ taskCount }}</span></ActionButton>
      <ActionButton side="right" :tooltip-disabled="!navigationCollapsed" variant="ghost" class="nav-action usage-nav" :icon-only="navigationCollapsed" label="用量" :aria-current="usageOpen ? 'page' : undefined" @click="openUsage"><ChartNoAxesCombined aria-hidden="true" /><span class="navigation-label">用量</span></ActionButton>
      <NavigationProjectsHeader v-model:grouping="sessionNavigation.preferences.grouping" v-model:collapsed="sessionNavigation.preferences.projectsCollapsed" :sort="sessionNavigation.preferences.sort" :archived="showArchived" :can-add="connected && runtime.state === 'connected'" @sort="sortSessions" @add="work.addProject" @toggle-archived="toggleArchivedNavigation" ref="navigationSearch" v-model="query" :active="navigationDesktop && !navigationCollapsed && !preferencesOpen" />
      <BScrollArea label="会话列表" class="sessions-scroll">
        <SessionNavigation :navigation="sessionNavigation" :completed-ids="completedUnreadIds" @reorder-agents="reorderAgents" :observed-activity="transcript.source === 'native' && transcript.activity && session?.nativeId ? { sessionId: session.id, nativeId: session.nativeId, activity: transcript.activity } : null" :snapshot="navigationSnapshot" :discovery="discovery.state" :opening="openingNative" :open-error="nativeOpenError" :available="discoveryAvailable" @history="openProjectHistory" @open-native="openDiscovered" @refresh="discovery.refresh" @more="discovery.more" :active-id="usageOpen || overviewOpen || tasksOpen ? '' : activeId" :archived="showArchived" :query="query" @select="select" @create="newProjectSession" />
      </BScrollArea>
      <NavigationResize v-if="navigationDesktop && !navigationCollapsed && !preferencesOpen" v-model="navigationDisplayWidth" :min="232" :max="navigationMax" @reset="navigationWidth = 232" />
    </aside>
    <SettingsPage ref="settingsPage" v-if="preferencesOpen" v-model:theme="theme" v-model:appearance="appearance" :effective-theme="effectiveAppearanceMode" v-model:workspace-open="desktopOpen" v-model:navigation-collapsed="navigationCollapsed" v-model:navigation-width="navigationWidth" v-model:split="preferredSplit" v-model:history-mode="historyMode" v-model:isolated="isolated" v-model:section="preferencesSection" :agents="orderedAgents" @reorder-agents="reorderAgents" :detecting-agents="work.detectingAgents.value" :detected-agent-count="work.detectedAgentCount.value" :projects="snapshot.projects" :runtime="runtime" :available="connected && runtime.state === 'connected'" :error="error || connectionError" @close="closePreferences" @detect="work.detect" @agent-changed="work.refresh" @workbuddy="workbuddyOpen = true" @doubao="doubaoOpen = true" @add-project="work.addProject" @native="openNative(null, $event)" @reconnect="work.reconnect" @restart-runtime="work.restartRuntime" />
    <UsageDashboard v-if="usageOpen" v-show="!preferencesOpen" :active="!preferencesOpen" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')" @navigation="reopenNavigation" @session="openOverviewSession" @pricing="preferencesSection = 'usage'; openPreferences()" />
    <WorkOverview ref="overview" v-show="overviewOpen && !preferencesOpen" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')"
      @navigation="reopenNavigation" @create="newProjectSession" @open-session="openOverviewSession" @handoff="openOverviewHandoff" @open-result="(id, runId) => openSessionResult(id, runId, true)" @open-task="openTasks" @open-pending="openOverviewPending" @changed="work.refresh" />
    <TaskWorkspace ref="taskPage" v-show="!preferencesOpen" @task-feedback="taskFeedback" @plan-feedback="planFeedback" v-if="tasksOpen" :snapshot="snapshot" :initial-task-id="taskTargetId" :pending-position="pendingPosition" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')" @navigation="reopenNavigation" @open-session="select" @open-pending="openPending" @execute="executeTask" @review-files="reviewTaskFiles" />
    <section v-show="!tasksOpen && !overviewOpen && !usageOpen && !preferencesOpen" ref="conversationRoot" class="conversation" :data-history-source="transcript.source" :data-workspace="workspaceOpen || undefined" :data-expanded-workspace="workspaceExpanded && workspaceOpen || undefined">
      <BSplitView v-model="splitWidth" label="对话与工作区分屏" primary-label="对话工作区" secondary-label="任务与文件工作区" :min="splitMin" :max="splitMax" :disabled="!workspaceOpen" class="conversation-split" :class="{ 'with-workspace': workspaceOpen }">
      <template #primary><div class="conversation-primary" :class="{ 'conversation-start': !session && !displayedItems.length && !hasCollaboration }" :style="{ '--conversation-content-width': `${conversationWidth}px` }">
      <header class="conversation-header">
        <ActionButton variant="ghost" size="sm" icon-only class="navigation-reopen" label="打开会话导航" shortcut="toggleNavigation" @click="reopenNavigation"><PanelLeft aria-hidden="true" /></ActionButton>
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
        <div class="conversation-header-actions">
          <BMenu v-if="session" :items="menuItems" @select="menu" @close-auto-focus="onSessionMenuClose"><ActionButton variant="ghost" size="sm" icon-only label="会话操作" side="bottom"><Ellipsis aria-hidden="true" /></ActionButton></BMenu>
          <ActionButton variant="ghost" size="sm" icon-only label="浏览器" hint="打开浏览器" side="bottom" :aria-pressed="workspaceOpen && workspaceView === 'browser'" @click="openBrowser()"><Globe aria-hidden="true" /></ActionButton>
          <WorkspaceToggle v-if="!workspaceOpen" :open="false" @toggle="setWorkspaceOpen(true)" />
        </div>
      </header>
      <div v-if="error || connectionError" class="error-banner" role="alert"><span>{{ error || connectionError }}</span><ActionButton variant="ghost" size="sm" label="关闭错误提示" @click="error = ''; connectionError = ''"><X aria-hidden="true" /></ActionButton></div>
      <RuntimeStatusBanner :runtime="runtime" @reconnect="work.reconnect" @restart="work.restartRuntime" />
      <div v-if="sessionTask" class="task-session-bar"><BButton variant="ghost" size="sm" @click="openWorkspace('task')">目标与计划</BButton><BButton v-if="!running && sessionTask.latestRun" variant="ghost" size="sm" @click="openResults()">检查结果</BButton><span>{{ TASK_LABELS[sessionTask.status] }}</span></div>
      <SessionCollaboration ref="collaboration" :task="sessionTask ?? null" :session-id="activeId" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :active="!overviewOpen && !usageOpen && !tasksOpen && !preferencesOpen" :draft="draft" :has-return="!!collaborationReturn || workspaceOpen && workspaceView === 'task'"
        @presence="hasCollaboration = $event" @open="openCollaboration" @parent="returnToParent" @manage="openWorkspace('task')" @feedback="collaborationFeedback" @changed="work.refresh" />
      <div v-if="messageSearchOpen" class="message-search" @keydown.enter.prevent="moveSearch($event.shiftKey ? -1 : 1)"><BSearchField ref="messageSearch" v-model="messageQuery" label="搜索已加载消息" hidden-label placeholder="搜索已加载消息" /><span aria-live="polite">{{ searchCurrent ? searchIndex + 1 : 0 }} / {{ filteredItems.length }}</span><ActionButton variant="ghost" size="sm" icon-only label="上一个匹配" :disabled="!searchCurrent" @click="moveSearch(-1)"><ChevronUp aria-hidden="true" /></ActionButton><ActionButton variant="ghost" size="sm" icon-only label="下一个匹配" :disabled="!searchCurrent" @click="moveSearch(1)"><ChevronDown aria-hidden="true" /></ActionButton><ActionButton variant="ghost" size="sm" label="关闭消息搜索" @click="messageSearchOpen = false"><X aria-hidden="true" /></ActionButton></div>
      <div ref="conversationBody" class="conversation-body" @mouseup="updateConversationSelection" @keyup="updateConversationSelection">
      <BScrollArea ref="scroll" label="会话内容" class="conversation-scroll" :data-following-live="!!liveCodexTurn && followOutput || undefined" @scroll="onScroll(); clearConversationSelection()">
        <NativeSubagentView
          v-if="selectedSubagent && session?.nativeId"
          :agent="selectedSubagent"
          :native-context="{ projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId, sessionId: session.id }"
          :workspace="conversationWorkspace"
          :ungrouped="recordView"
          @back="selectedSubagentId = null"
          @reference="referenceMessage"
        />
        <template v-else>
        <div v-if="transcript.source === 'native' && transcript.loading" class="native-transcript-actions">
          <BSpinner label="正在读取原生历史" size="sm" />
        </div>
        <div v-if="transcript.source === 'runtime' && !running && session?.nativeId && nativeHistoryAvailable" class="native-transcript-actions"><BButton variant="ghost" size="sm" :disabled="transcript.loading" @click="work.showNative">查看原生历史</BButton><BSpinner v-if="transcript.loading" label="正在读取原生历史" size="sm" /></div>
        <div v-if="transcript.error" class="native-transcript-error" role="alert"><p>{{ transcript.error }}</p><p v-if="transcript.hasSnapshot && transcript.source === 'native'" class="muted">下方保留上次读取的历史。</p><BButton v-if="transcript.source === 'native'" size="sm" @click="work.showRuntime">{{ session?.historyMode === 'native' ? '查看临时运行记录' : '查看 Kona 运行记录' }}</BButton><BButton v-else size="sm" @click="work.showNative">重试读取历史</BButton></div>
        <div v-if="!hasCollaboration && !displayedItems.length && !(transcript.source === 'native' && (transcript.loading || transcript.error || transcript.waitingForRuntime))" class="welcome">
          <EmptyStateIllustration v-if="!activeId" scene="newConversation" />
          <h2>{{ session?.nativeLinked ? '继续原来的任务' : '今天想完成什么？' }}</h2>
          <template v-if="session?.nativeLinked"><p>{{ transcript.source === 'native' ? '原生会话尚无可显示的消息。' : `继续使用 ${activeAgent?.name} 的原生上下文。` }}</p><BButton v-if="transcript.source !== 'native'" @click="work.showNative">查看原生历史</BButton></template>
          <BButton v-if="!snapshot.projects.length" class="welcome-project-action" :disabled="!connected" @click="work.addProject">选择项目</BButton>
        </div>
        <div v-if="displayedItems.length" ref="conversationContent" class="transcript">
          <p v-if="!filteredItems.length" class="muted">已加载消息中没有匹配结果。</p>
          <ConversationTimeline ref="timeline" :agent-id="session?.agentId" :live-turn-id="liveCodexTurn" :pinned-questions="pinnedQuestionIds" :native-context="session?.nativeId ? { projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId, sessionId: session.id } : undefined" :workspace="conversationWorkspace" :highlight-id="searchCurrent" :items="filteredItems" :scope="activeId" :ungrouped="recordView || messageSearchOpen" @answer="work.answer" @reference="referenceMessage" @fork="openFork" />
        </div>
        <div v-if="showNativeCurrentWork" class="transcript transcript-current-work"><NativeCurrentWork :work="transcript.currentWork" :activity="transcript.activity" :items="displayedItems" :agent-name="activeAgent?.name" :native-context="session?.nativeId ? { projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId, sessionId: session.id } : undefined" :workspace="conversationWorkspace" /></div>
        <div v-if="runtimeRequests.length && !messageSearchOpen && !recordView" class="transcript"><section v-for="item in runtimeRequests" :key="item.id" class="pending-request" :data-pending-item="item.id" :data-request-id="item.requestId" aria-label="待处理请求" tabindex="-1"><ConversationItem :item="item" @answer="work.answer" /></section></div>
        </template>
      </BScrollArea>
      <div class="conversation-width-handles">
        <ConversationWidthHandle side="left" :model-value="conversationWidth" :min="560" :max="1440" @update:model-value="conversationWidth = $event" />
        <ConversationWidthHandle side="right" :model-value="conversationWidth" :min="560" :max="1440" @update:model-value="conversationWidth = $event" />
      </div>
      <ConversationTrail v-if="activeId && showTrail && !selectedSubagent" :key="`${activeId}:${transcript.source}`" :session-id="activeId"
        :stops="trail" :current="currentPrompt" :locating="locatingPrompt" @jump="jumpToPrompt" />
      <button
        v-if="conversationSelection"
        type="button"
        class="selection-quote-pill conversation-quote-pill"
        :style="{ top: `${conversationSelection.top}px`, left: `${conversationSelection.left}px` }"
        @mousedown.prevent
        @click="quoteConversationSelection"
      >
        <Quote aria-hidden="true" />
        <span>引用到对话</span>
      </button>
      </div>
      <div v-if="activeAgent && !running && (!currentAgentCanStart || session?.state === 'error' || !usesOtherProfile && (activeAgent.modelCheck?.status === 'failed' || activeAgent.probe?.status === 'failed'))" class="agent-setup-prompt" role="status">
        <span>{{ session?.state === 'error' && agentCanStart(activeAgent) ? '本轮执行失败（如遇限流或额度耗尽，可切换备用账号或一键移交）' : agentSetupStep(activeAgent).label }}</span>
        <div class="agent-setup-prompt-actions">
          <BButton v-if="session?.state === 'error' && alternativeProfiles.length" size="sm" variant="ghost" :disabled="!connected" @click="switchToBackupProfile(alternativeProfiles[0]!)">切换「{{ alternativeProfiles[0]!.name }}」</BButton>
          <BButton v-if="session?.state === 'error' && handoffAvailable" size="sm" variant="ghost" :disabled="!connected" @click="openHandoff()">带上下文移交</BButton>
          <BButton size="sm" :disabled="!connected" @click="openAgentSetup(activeAgent.id)">{{ session?.state === 'error' && agentCanStart(activeAgent) ? '检查与修复' : agentSetupStep(activeAgent).action }}</BButton>
        </div>
      </div>
      <footer class="composer-area"><div class="composer-container">
        <NativeSubagentBar v-if="visibleSubagents.length" v-model="selectedSubagentId" :subagents="visibleSubagents" :main-running="!!liveCodexTurn" />
        <SessionStatusBar :native-activity="transcript.source === 'native' ? transcript.activity : null" v-if="session" :session="session" :agent="activeAgent" :available="sessionStatusReadable(connected, runtime.state)" :runtime="runtime" :active="!tasksOpen && !overviewOpen && !usageOpen && !preferencesOpen && (!compact || !workspaceOpen) && !workspaceExpanded" :latest-run="snapshot.latestRuns?.find(run => run.sessionId === session!.id)" @changes="openWorkspace('commit')" />
        <BScrollArea v-if="!session?.archived && planReferences.length" class="composer-plan-references" orientation="horizontal" label="草稿中的计划引用">
          <BButton v-for="reference in planReferences" :key="reference.quote" variant="ghost" size="sm" :title="reference.excerpt" @click="openPlanReference(reference)">计划第 {{ reference.line + 1 }} 行 <ArrowUpRight aria-hidden="true" /></BButton>
        </BScrollArea>
        <BScrollArea v-if="!session?.archived && reviewReferences.length" class="composer-plan-references" orientation="horizontal" label="草稿中的代码批注">
          <BButton v-for="reference in reviewReferences" :key="reference.note.id" variant="ghost" size="sm" :title="`${reference.note.path} · ${reviewLocation(reference.note)}`" @click="openReviewReference(reference)">
            <span class="composer-reference-path">{{ reference.note.path }}</span>
            <span>{{ reviewLocation(reference.note) }}</span><ArrowUpRight aria-hidden="true" />
          </BButton>
        </BScrollArea>
        <NativeGoalBar v-if="composerThread?.goal" :key="composerThread.goal.threadId" :goal="composerThread.goal" />
        <BScrollArea v-if="session && !session.archived && attachedList.length" class="composer-plan-references" orientation="horizontal" label="已挂载的关联仓库">
          <BButton v-for="item in attachedList" :key="item.projectId" variant="ghost" size="sm" :title="item.effectivePath" @click="openAttachedProjects">
            <FolderOpen aria-hidden="true" />{{ item.name }} · {{ item.mode === 'worktree' ? '联合 Worktree' : '只读参考' }}
          </BButton>
        </BScrollArea>
        <ChildRequestsBar
          v-if="session && !session.archived"
          ref="childRequestsBar"
          :session="session"
          :snapshot="snapshot"
          :available="connected && runtime.state === 'connected'"
          :active="!tasksOpen && !overviewOpen && !usageOpen && !preferencesOpen"
          @open-session="select"
          @changed="work.refresh"
        />
        <ComposerMentionPopup
          v-if="!session?.archived"
          :open="mentionOpen"
          :query="mentionQuery"
          :workspace-id="mentionWorkspaceId"
          :active-session-id="activeId"
          :snapshot="snapshot"
          :can-delegate="Boolean(session && !session.archived)"
          @close="mentionManualOpen = false"
          @insert-file="handleMentionFile"
          @insert-snippet="handleMentionSnippet"
          @insert-session="handleMentionSession"
          @delegate-agent="handleMentionDelegate"
        />
        <div v-if="session?.archived" class="archived-message">已归档 <BButton size="sm" @click="work.archive">恢复会话</BButton></div>
        <ComposerActionHints v-else @keydown.capture="handleComposerKeydown">
          <AgentComposer ref="composer" v-model="draft" :attachments="attachments" editable-while-busy
            :busy="running || sending || !!nativeTurnControl"
            :disabled="nativeTurnControl ? !sessionStatusReadable(connected, runtime.state) || nativeTurnControl.stopping : !canCompose"
            v-bind="nativeTurnControl ? { stopLabel: nativeTurnControl.stopping ? '正在停止本轮' : '停止本轮' } : {}"
            :placeholder="attaching ? '正在添加附件…' : projectId || session ? '描述你的任务…' : '先选择项目，再开始对话'"
            @send="sendWithSetup" @stop="nativeTurnControl ? work.stopNativeTurn(nativeTurnControl.turnId) : work.stop()" @attach="work.attach" @remove-attachment="work.removeAttachment">
            <template #tools>
              <template v-if="!session">
                <ComposerAgentPicker v-model="agentId" :agents="selectableAgents" :disabled="sending" data-composer-hint="选择 Agent" />
                <BSelectButton v-if="snapshot.projects.length" v-model="projectId" label="项目" placeholder="选择项目" variant="ghost" size="sm" data-composer-hint="选择项目" :options="snapshot.projects.map(project => ({ value: project.id, label: project.name }))" :disabled="sending" />
              </template>
              <BButton v-if="nativeTakeoverTurnId" size="sm" :disabled="work.takingOver.value" @click="work.takeOverNativeTurn(nativeTakeoverTurnId)">{{ work.takingOver.value ? '正在接手…' : '接手当前轮次' }}</BButton>
              <ActionButton v-if="!session?.archived" variant="ghost" size="sm" icon-only label="引用文件、片段或委派" hint="@ 引用文件 / 片段 / 委派" :aria-pressed="mentionOpen" @click="mentionManualOpen = !mentionManualOpen"><AtSign aria-hidden="true" /></ActionButton>
              <ActionButton v-if="!session" variant="ghost" size="sm" :icon-only="!isolated" label="会话设置" :hint="isolated ? '会话设置（已开启独立工作副本）' : '会话设置'" :aria-pressed="isolated || modelSettings" @click="modelSettings = true"><SlidersHorizontal aria-hidden="true" /><template v-if="isolated">独立副本</template></ActionButton>
              <ActionButton v-if="session && !session.archived" variant="ghost" size="sm" label="派发子 Agent" hint="派发只读分析或独立 Worktree 子 Agent" :disabled="!connected || runtime.state !== 'connected'" @click="childRequestsBar?.openDispatch()"><Users aria-hidden="true" />委派</ActionButton>
              <BButton v-if="canSteerCurrent" size="sm" variant="primary" :disabled="steering" @click="steerCurrentTurn"><CornerDownRight aria-hidden="true" />{{ steering ? '插话中…' : '插话' }}</BButton>
              <ComposerModelPicker v-if="composerModelPickerVisible && activeAgent" v-model="composerModelSelection"
                :key="JSON.stringify([activeAgent.id, session?.id ?? projectId, activeAgent.command, activeAgent.version, activeAgent.accountRevision])"
                :agent-id="activeAgent.id" :agent-name="activeAgent.name"
                :project-id="session?.projectId ?? projectId" :session-id="session?.id"
                :current-model="session ? detail?.codexSelection?.model ?? composerModel : model"
                :current-effort="activeAgent.id === 'codex' ? (detail?.codexSelection ? detail.codexSelection.effort : composerThread?.effort) : null"
                :disabled="!activeAgent.installed || (!session && (!projectId || !!activeId)) || !connected || runtime.state !== 'connected' || sending || running || work.externalRunning.value || !!nativeTurnControl" />
              <span v-else-if="session" class="composer-agent">
                <AgentIcon v-if="activeAgent" :agent="activeAgent.id" />
                <span class="composer-agent-label" :title="[activeAgent?.name, session.profileName, composerModel, composerThread?.effort].filter(Boolean).join(' · ')">
                  {{ activeAgent?.name }}<span v-if="session.profileName"> · {{ session.profileName }}</span><span v-if="composerModel" class="composer-model"> · {{ composerModel }}</span><span v-if="composerThread?.effort"> · {{ composerThread.effort }}</span>
                </span>
              </span>
            </template>
          </AgentComposer>
        </ComposerActionHints>
      </div></footer>
      </div></template>
      <template #secondary>
        <div v-if="compact && workspaceOpen && (collaborationReturn || pendingReturn || overviewReturn || session?.state === 'awaiting')" class="workspace-return">
          <BButton v-if="collaborationReturn" variant="ghost" size="sm" @click="returnToParent()"><ChevronLeft aria-hidden="true" />返回父任务</BButton>
          <BButton v-else-if="pendingReturn" variant="ghost" size="sm" @click="returnToPending"><ChevronLeft aria-hidden="true" />返回待处理</BButton>
          <BButton v-else-if="overviewReturn" variant="ghost" size="sm" @click="openOverview"><ChevronLeft aria-hidden="true" />返回总览</BButton>
          <BButton v-if="session?.state === 'awaiting'" variant="ghost" size="sm" @click="focusRequest()">等待确认</BButton>
        </div>
        <SessionWorkspace :project="!activeId ? activeProject ?? null : null" :choose-project="work.chooseProject" @open-result="openSessionResult" @task-feedback="taskFeedback" ref="workspace" v-show="workspaceOpen" :expandable="canExpandWorkspace" v-model:expanded="workspaceExpanded" @browser-reference="browserReference" @browser-capture="browserCapture" :open="tabsVisible" v-model:view="workspaceView" :draft-reference="draftReference" :review-reference="reviewReference" :sent-review-target="sentReviewTarget" @clear-review-reference="reviewReference = null" @review-feedback="reviewFeedback" @return-to-draft="returnToDraft" @plan-feedback="planFeedback" @update:open="setWorkspaceOpen($event)" :session="session" :task="sessionTask ?? null" :snapshot="snapshot" :items="displayedItems" :turn-refreshing="loading || transcript.loading || transcript.waitingForRuntime" @refresh-turn="transcript.source === 'native' ? work.refreshNative() : work.refresh()" :result-target="resultTarget" :terminal-available="connected && ['connected', 'update-pending', 'legacy'].includes(runtime.state)" :available="connected && runtime.state === 'connected'" @feedback="feedback" @open-terminal="openGlobalTerminal($event)" @open-session="openRelatedSession" @continue-session="continueSession" @execute="executeTask" @review-files="reviewTaskFiles" />
      </template>
      </BSplitView>
    </section>
    <GlobalTerminalDock ref="globalTerminal" v-model:open="terminalOpen" v-model:maximized="terminalMaximized" :hidden="preferencesOpen" :snapshot="snapshot" :active-session="session" :active-project="activeProject ?? null" :effective-theme="effectiveAppearanceMode" :available="connected && runtime.state === 'connected'" :terminal-available="connected && ['connected', 'update-pending', 'legacy'].includes(runtime.state)" @count="terminalCount = $event" @quote="quoteTerminal" @open-file="openTerminalFile" />
    <AgentStatusBar :active-view="tabsVisible ? workspaceView : ''" :settings-open="preferencesOpen" :dirty-count="dirtyFiles.length" :terminal-open="terminalOpen && !preferencesOpen" :terminal-count="terminalCount" :agents="orderedAgents" @reorder-agents="reorderAgents" :ordered="agentOrder.length > 0" :active-agent-id="activeAgent?.id" :session="session" :sessions="snapshot.sessions" :runtime="runtime" :available="connected && runtime.state === 'connected'" @settings="openPreferences" @terminal="toggleTerminal" @capabilities="openCapabilityTab()" />
    <BSheet v-model:open="sidebarOpen" class="navigation-sheet" title="会话" description="" side="left" @close-auto-focus="restoreDrawerFocus">
      <ActionButton variant="ghost" class="new-conversation" label="新会话" shortcut="newConversation" @click="newConversation"><Plus aria-hidden="true" /> 新会话</ActionButton>
      <BButton variant="ghost" class="nav-action" @click="openOverview"><LayoutDashboard aria-hidden="true" />总览</BButton>
      <BButton variant="ghost" class="nav-action" @click="openTasks()">任务 {{ taskCount || '' }}</BButton>
      <BButton variant="ghost" class="nav-action" @click="openUsage"><ChartNoAxesCombined aria-hidden="true" />用量</BButton>
      <NavigationProjectsHeader v-model:grouping="sessionNavigation.preferences.grouping" v-model:collapsed="sessionNavigation.preferences.projectsCollapsed" :sort="sessionNavigation.preferences.sort" :archived="showArchived" :can-add="connected && runtime.state === 'connected'" @sort="sortSessions" @add="work.addProject" @toggle-archived="showArchived = !showArchived" ref="drawerSearch" v-model="query" :active="sidebarOpen" />
      <SessionNavigation :navigation="sessionNavigation" :completed-ids="completedUnreadIds" @reorder-agents="reorderAgents" :observed-activity="transcript.source === 'native' && transcript.activity && session?.nativeId ? { sessionId: session.id, nativeId: session.nativeId, activity: transcript.activity } : null" :snapshot="navigationSnapshot" :discovery="discovery.state" :opening="openingNative" :open-error="nativeOpenError" :available="discoveryAvailable" @history="openProjectHistory" @open-native="openDiscovered" @refresh="discovery.refresh" @more="discovery.more" :active-id="usageOpen || overviewOpen || tasksOpen ? '' : activeId" :archived="showArchived" :query="query" @select="select" @create="newProjectSession" />
      <template #footer><NavigationActions :archived="showArchived" @archive="showArchived = !showArchived" @settings="openPreferences" /></template>
    </BSheet>
    <AgentSetupPanel v-model:open="setupOpen" :agent="setupAgent" :available="connected && runtime.state === 'connected'" @changed="work.refresh" @ready="setupReady" />
    <WorkBuddyPanel v-model:open="workbuddyOpen" />
    <DoubaoPanel v-model:open="doubaoOpen" />
    <NativeSessionsPanel v-model:open="nativeOpen" :projects="snapshot.projects" :agents="snapshot.agents" :target="nativeTarget" :project-id="nativeProjectId" :preferred-agent="nativeAgentId" @select="selectNative" />
    <BSheet v-model:open="renameOpen" title="重命名会话" description=""><BTextField v-model="newTitle" label="会话名称" /><template #footer><BButton variant="primary" :disabled="!newTitle.trim()" @click="rename">保存</BButton></template></BSheet>
    <BSheet v-model:open="modelSettings" class="session-settings-sheet" title="会话设置" description="">
      <div class="session-settings-body">
        <div v-if="activeAgent || activeProject" class="session-settings-context">
          <AgentIcon v-if="activeAgent" :agent="activeAgent.id" />
          <strong>{{ activeAgent?.name }}</strong>
          <span v-if="activeProject" class="session-settings-sep" aria-hidden="true">·</span>
          <span v-if="activeProject" class="session-settings-project">{{ activeProject.name }}</span>
        </div>

        <div class="session-option-card">
          <div class="session-option-row">
            <ModelPicker v-model="model" v-model:catalog="modelCatalog" :agent="activeAgent" :project-id="projectId" :disabled="sending || runtime.state !== 'connected'" />
          </div>
        </div>

        <div class="session-option-card">
          <div class="session-option-row">
            <div class="session-option-head">
              <span class="session-option-title">历史保存</span>
            </div>
            <BSelectButton v-if="nativeHistoryAvailable" v-model="historyMode" label="历史保存" :options="[{ value: 'native', label: '由 Agent 保存' }, { value: 'local', label: '同时保留 Kona 运行记录' }]" />
            <p v-if="nativeHistoryAvailable && historyMode === 'native'" class="session-option-hint">Kona 保存关联与运行记录，正文只作临时显示。后台退出后从 Agent 读取历史；上传附件和结果文件快照保留在本机。</p>
            <p v-else-if="!nativeHistoryAvailable" class="session-option-hint">此 Agent 暂不支持读取原生历史，Kona 会保留运行记录。</p>
          </div>
          <div class="session-option-row">
            <BCheckbox v-model="isolated" label="使用独立工作副本" hint="从 Git 当前提交创建 worktree；未提交的改动不会复制。归档会话会保留文件。" />
          </div>
        </div>
      </div>
      <template #footer><BButton variant="primary" @click="modelSettings = false">完成</BButton></template>
    </BSheet>
    <BSheet v-model:open="handoffOpen" title="移交任务" description="新会话将接收结构化上下文包（Context Bundle）与可见历史，并在同一个工作目录中继续。原会话保留。"><div class="session-options"><pre v-if="handoffSummary" class="handoff-context-preview">{{ handoffSummary }}</pre><BSelectButton v-model="handoffTarget" label="接手 Agent" :options="handoffAgents.map(agent => ({ value: agent.id, label: agent.name }))" :disabled="sending" /><BTextArea v-model="handoffInstruction" label="补充要求" placeholder="说明下一步要完成什么" :disabled="sending" /><p v-if="error" role="alert" class="inspection-error">{{ error }}</p></div><template #footer><BButton variant="primary" :disabled="sending || !handoffAvailable || handoffSourceId !== activeId || !handoffAgents.some(agent => agent.id === handoffTarget)" @click="handoff">移交并继续</BButton></template></BSheet>
    <BSheet v-model:open="busyWorktreeOpen" title="当前目录正有 Agent 运行" description="同一工作目录不能同时执行多个会话。可以为本次任务自动创建独立 Git Worktree 并行运行。"><template #footer><BButton variant="primary" @click="sendInParallelWorktree">创建独立 Worktree 并发送</BButton><BButton variant="ghost" @click="busyWorktreeOpen = false">取消</BButton></template></BSheet>
    <BSheet v-model:open="forkOpen" title="编辑消息并分叉会话" description="将保留该消息之前的对话上下文并创建独立分叉会话，原会话完整保留。"><div class="session-options"><BTextArea v-model="forkText" label="修改后的消息" :rows="6" :disabled="forking" /></div><template #footer><BButton variant="primary" :disabled="forking || !forkText.trim()" @click="confirmFork">分叉并重新发送</BButton><BButton variant="ghost" :disabled="forking" @click="forkOpen = false">取消</BButton></template></BSheet>
    <BSheet v-model:open="attachedOpen" title="附加多仓库与只读参考目录" description="为当前会话挂载附加项目：联合 Worktree 自动建隔离分支供协同改动；只读参考目录在后台硬性拦截写入审批。">
      <div class="session-options">
        <div v-if="attachedList.length" class="settings-card">
          <div v-for="item in attachedList" :key="item.projectId" class="settings-row">
            <div class="settings-row-copy">
              <span>{{ item.name }} · {{ item.mode === 'worktree' ? '联合 Worktree' : '只读参考' }}</span>
              <p class="muted"><code>{{ item.effectivePath }}</code><template v-if="item.branch"> ({{ item.branch }})</template></p>
            </div>
            <BButton size="sm" variant="ghost" :disabled="attachBusy" @click="removeAttachedProject(item.projectId)">移除</BButton>
          </div>
        </div>
        <p v-else class="muted">当前会话未附加其他项目。</p>
        <template v-if="attachableProjects.length">
          <BSelectButton v-model="attachTargetProjectId" label="选择附加项目" :options="attachableProjects.map(p => ({ value: p.id, label: p.name }))" :disabled="attachBusy" />
          <BSelectButton v-model="attachMode" label="挂载模式" :options="[{ value: 'readonly', label: '只读参考目录（自动拦截写入）' }, { value: 'worktree', label: '联合 Worktree（创建独立分支协同修改）' }]" :disabled="attachBusy" />
        </template>
        <p v-else class="muted">没有其他可附加的项目（可先在设置 → 项目中添加）。</p>
      </div>
      <template #footer>
        <BButton variant="primary" :disabled="attachBusy || !attachTargetProjectId" @click="addAttachedProject">挂载项目</BButton>
        <BButton variant="ghost" @click="attachedOpen = false">完成</BButton>
      </template>
    </BSheet>
    <GlobalSearchAuditSheet v-model:open="globalSheetOpen" :snapshot="snapshot" :initial-tab="globalSheetTab" @open-session="preferencesOpen = false; select($event)" />
    <BCommandPalette v-model:open="commandPaletteOpen" title="命令面板" placeholder="搜索会话、提示词片段、主题预设、检索审计或操作…" empty-label="没有匹配的命令" :items="commandItems" @select="runCommand" />
    <BToast :items="appToast.items.value" position="bottom-end" @dismiss="appToast.dismiss" @action="appToast.triggerAction" />
  </BProvider>
</template>
