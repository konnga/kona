<script setup lang="ts">
import ActionButton from './components/ActionButton.vue'
import BrandMark from './components/BrandMark.vue'
import ComposerActionHints from './components/ComposerActionHints.vue'
import ComposerAgentPicker from './components/ComposerAgentPicker.vue'
import ComposerAttachments from './components/ComposerAttachments.vue'
import ComposerModePicker from './components/ComposerModePicker.vue'
import ComposerModelPicker from './components/ComposerModelPicker.vue'
import ComposerQueueBar from './components/ComposerQueueBar.vue'
import ComposerSlashPopup from './components/ComposerSlashPopup.vue'
import RuntimeStatusBanner from './components/RuntimeStatusBanner.vue'
import { ArrowUpRight, AtSign, Check, ChevronLeft, ChevronUp, ChevronDown, Columns2, CornerDownRight, Folder, GitBranch, ListPlus, Maximize2, Minimize2, RefreshCw, SlidersHorizontal, SquarePen, X, Ellipsis, PanelLeft, FolderOpen, Globe, LayoutDashboard, ListTodo, ChartNoAxesCombined, Quote } from '@lucide/vue'
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, provide, reactive, ref, shallowReactive, watch } from 'vue'
import { AgentComposer, BAlertDialog, BButton, BCheckbox, BCommandPalette, BMenu, BMessage, BProvider, BScrollArea, BSearchField, BSelectButton, BSheet, BSplitView, BSpinner, BTextArea, type CommandItem } from '@buddy-ui/vue'
import NativeGoalBar from './components/NativeGoalBar.vue'
import NativeCurrentWork from './components/NativeCurrentWork.vue'
import NativeSubagentBar from './components/NativeSubagentBar.vue'
import { openSubagentViewKey } from './subagent-view'
const NativeSubagentView = defineAsyncComponent(() => import('./components/NativeSubagentView.vue'))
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
import { useComposerMediaDrop } from './composer-attachments'
import {
  createPromptHistoryNavigator,
  extractPromptHistory,
  matchSlashDraft,
  type ComposerSlashCommandId,
  type ComposerSlashSkill,
} from './composer-slash'
import type { PlanDraftReference, PlanFeedback } from './plan-feedback'
import { reviewLocation, type ReviewDraftReference, type ReviewFeedback } from './diff-review'
import SessionWorkspace from './components/SessionWorkspace.vue'
import type { FloatingWorkspaceSummary } from './floating-workspace'
import GlobalTerminalDock from './components/GlobalTerminalDock.vue'
import { SCRATCH_PROJECT_ID, isScratchProject, workspaceProjectId } from '../../shared/workspace'
import WorkspaceToggle from './components/WorkspaceToggle.vue'
import type TaskWorkspaceComponent from './components/TaskWorkspace.vue'
import type WorkOverviewComponent from './components/WorkOverview.vue'
import type UsageDashboardComponent from './components/UsageDashboard.vue'
import SessionCollaboration from './components/SessionCollaboration.vue'
const TaskWorkspace = defineAsyncComponent(() => import('./components/TaskWorkspace.vue'))
const WorkOverview = defineAsyncComponent(() => import('./components/WorkOverview.vue'))
const UsageDashboard = defineAsyncComponent(() => import('./components/UsageDashboard.vue'))
import { canHandoff, handoffTargets } from './work-overview'
import { useNativeDiscovery } from './use-native-discovery'
import { discoveryKey } from './native-discovery'
import { nativeNavigationKey, navigationGroups, replaceNavigationOrder, type SessionNode, type SessionRowAction } from './session-navigation'
import { useSessionNavigation, type SessionSort } from './use-session-navigation'
import { completedSince, nativeTurns } from './session-completions'
import type { NativeThread } from '../../shared/native-history'
import SessionNavigation from './components/SessionNavigation.vue'
import SessionTitleEditor from './components/SessionTitleEditor.vue'
import SidebarAgentOverview from './components/SidebarAgentOverview.vue'
import SplitConversationPane from './components/SplitConversationPane.vue'
import {
  clampOverlayWorkspaceWidth,
  DEFAULT_OVERLAY_WORKSPACE_PERCENT,
  MAX_SPLIT_PANES,
  normalizeSplitWeights,
  readOverlayWorkspaceWidth,
  readPersistedSplitState,
  resizeSplitWeights,
  saveOverlayWorkspaceWidth,
  savePersistedSplitState,
  type SplitPaneEntry,
} from './split-panes'
import {
  cancelSessionDrag,
  registerSessionDropHandler,
  resolveSessionDropTarget,
  sessionDragState,
  type SessionDragPayload,
  type SessionDropTarget,
} from './session-drag'
import NavigationActions from './components/NavigationActions.vue'
import NavigationProjectsHeader from './components/NavigationProjectsHeader.vue'
import NavigationResize from './components/NavigationResize.vue'
import ConversationWidthHandle from './components/ConversationWidthHandle.vue'
import type SettingsPageComponent from './components/SettingsPage.vue'
const SettingsPage = defineAsyncComponent(() => import('./components/SettingsPage.vue'))
import AgentIcon from './components/AgentIcon.vue'
import AgentStatusBar from './components/AgentStatusBar.vue'
import SessionStatusBar from './components/SessionStatusBar.vue'
import { sessionStatusReadable } from './session-status-read'
import { APPEARANCE_PRESETS, appearanceRootStyle, appearanceStyle, readAppearance, type AppearanceMode } from './appearance'
import { platformSettingsState, refreshPlatformSettings } from './platform-governance'
import { provideAppMessage } from './message'
import { provideAppToast } from './toast'
import { workbenchPreferences } from './workbench-preferences'
import { locale as activeLocale, t, liveI18n } from './i18n'
import { buddyLocaleTag, buddyMessagesFor } from './buddy-i18n'
import { playNotificationCue } from './sound'
const GlobalSearchAuditSheet = defineAsyncComponent(() => import('./components/GlobalSearchAuditSheet.vue'))
import ChildRequestsBar from './components/ChildRequestsBar.vue'
import ComposerDelegatePopover from './components/ComposerDelegatePopover.vue'
import AgentSelectButton from './components/AgentSelectButton.vue'
const WorktreeMergeSheet = defineAsyncComponent(() => import('./components/WorktreeMergeSheet.vue'))
import ComposerMentionPopup from './components/ComposerMentionPopup.vue'
import type { AttachedProject, AttachedProjectMode } from '../../shared/phase3'
import { dirtyFiles } from './file-drafts'
import { codexResumeMessages } from '../../shared/codex-resume'
import { pendingWork, TASK_LABELS, taskPrompt } from '../../shared/tasks'
import type { PendingWork, Task } from '../../shared/tasks'
const WorkBuddyPanel = defineAsyncComponent(() => import('./components/WorkBuddyPanel.vue'))
const DoubaoPanel = defineAsyncComponent(() => import('./components/DoubaoPanel.vue'))
const NativeSessionsPanel = defineAsyncComponent(() => import('./components/NativeSessionsPanel.vue'))
import ModelPicker from './components/ModelPicker.vue'
const AgentSetupPanel = defineAsyncComponent(() => import('./components/AgentSetupPanel.vue'))
import { agentCanStart, agentSetupStep, nativeAccountAgent } from '../../shared/agent-setup'
import type { AgentId, Project, Session } from '../../shared/protocol'
import { NATIVE_HISTORY_AGENTS } from '../../shared/native-history'
import { MODEL_CATALOG_AGENTS, SESSION_MODEL_AGENTS, type AgentModel, type CodexModelSelection } from '../../shared/agent-models'

const work = useWorkbench()
const appMessage = provideAppMessage()
const appToast = provideAppToast(appMessage)
async function detectAgentsWithMessage() {
  if (work.detectingAgents.value) return
  const msgId = 'settings:detect-agents'
  appMessage.loading(t('正在检测本机 Agent…'), { id: msgId })
  const count = await work.detect()
  if (count === null) {
    appMessage.error(work.error.value || t('检测本机 Agent 失败'), { id: msgId, duration: 4500, closable: true })
  } else if (count === 0) {
    appMessage.info(t('检测完成，未找到本机 Agent 程序'), { id: msgId, duration: 3200 })
  } else {
    appMessage.success(t('检测完成，找到 {0} 个本机 Agent', { 0: count }), { id: msgId, duration: 3200 })
  }
}
const { planReferences, reviewReferences, codexSelection } = work
const discoveryAvailable = computed(() => work.connected.value && work.runtime.value.state === 'connected')
const discovery = useNativeDiscovery(work.snapshot, discoveryAvailable)
const sessionNavigation = useSessionNavigation()
const openingNative = ref(''), nativeOpenError = ref<{ projectId: string; agentId: AgentId; message: string } | null>(null)
let navigationRevision = 0
async function linkDiscovered(projectId: string, thread: NativeThread) {
  const revision = ++navigationRevision, group = discovery.state[discoveryKey(projectId, thread.agentId)]
  if (!group || !window.desktop) return
  const key = nativeNavigationKey(projectId, thread.agentId, group.profileId, thread.id)
  openingNative.value = key; nativeOpenError.value = null
  try {
    const linked = await window.desktop.linkNativeSession({ projectId, agentId: thread.agentId, nativeId: thread.id })
    await work.refresh()
    if (revision === navigationRevision && discovery.state[discoveryKey(projectId, thread.agentId)]?.stamp === group.stamp) return linked
  } catch (cause) { if (revision === navigationRevision) nativeOpenError.value = { projectId, agentId: thread.agentId, message: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('无法打开原生会话。') } }
  finally { if (openingNative.value === key) openingNative.value = '' }
}
async function openDiscovered(projectId: string, thread: NativeThread) {
  const linked = await linkDiscovered(projectId, thread)
  if (linked) await selectFromNavigation(linked.id)
}
async function splitDiscovered(projectId: string, thread: NativeThread) {
  const linked = await linkDiscovered(projectId, thread)
  if (linked) openInSplitPane(linked.id)
}
const { snapshot, detail, transcript, historyMode, nativeHistoryAvailable, activeId, projectId, agentId, model, isolated, executionMode, queuedMessages, attachments, attaching, draft, error, connectionError, connected, loading, sending, session, running, readyAgents, runtime } = work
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
const updateSystemAppearance = (event: MediaQueryListEvent) => { systemDark.value = event.matches }
watch(rootAppearanceStyle, style => {
  for (const [key, value] of Object.entries(style)) document.documentElement.style.setProperty(key, value)
}, { immediate: true, deep: true })
watch(() => appearance.value.pointerCursors, enabled => {
  document.documentElement.dataset.pointerCursors = enabled ? 'enabled' : 'disabled'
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
const sidebarOpen = ref(false), showArchived = ref(false)
const preferencesOpen = ref(false), preferencesSection = ref('general')
const settingsPage = ref<InstanceType<typeof SettingsPageComponent>>()
const taskPage = ref<InstanceType<typeof TaskWorkspaceComponent>>()
const usagePage = ref<InstanceType<typeof UsageDashboardComponent>>()
function waitForRef<T>(target: { value: T | undefined }): Promise<T | undefined> {
  if (target.value) return Promise.resolve(target.value)
  return new Promise(resolve => {
    const stop = watch(() => target.value, value => {
      if (value) { stop(); clearTimeout(timer); resolve(value) }
    }, { flush: 'post' })
    const timer = setTimeout(() => { stop(); resolve(target.value) }, 5000)
  })
}
const navigationSearch = ref<InstanceType<typeof NavigationProjectsHeader>>()
const drawerSearch = ref<InstanceType<typeof NavigationProjectsHeader>>()
const messageSearch = ref<InstanceType<typeof BSearchField>>()
const navigationToggle = ref<InstanceType<typeof ActionButton>>()
let drawerOpener: HTMLElement | null = null
let afterSessionMenu: { id: string; action: 'search' | 'rename' } | null = null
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
  else [...document.querySelectorAll<HTMLElement>(`.conversation .workspace-toggle, [aria-label="${t('打开会话导航')}"]`)].find(element => element.getClientRects().length)?.focus()
}
const workbuddyOpen = ref(false)
const doubaoOpen = ref(false)
const nativeOpen = ref(false), nativeTarget = ref<Session | null>(null)
const nativeProjectId = ref(''), nativeAgentId = ref<AgentId>('codex')
const query = ref(''), editingTitleId = ref('')
const composer = ref<InstanceType<typeof AgentComposer>>()
const modelSettings = ref(false)
const modelCatalog = ref<{ context: string; models: AgentModel[] } | null>(null)
const handoffOpen = ref(false), handoffInstruction = ref(''), handoffTarget = ref<AgentId>('codex')
const handoffSourceId = ref(''), overview = ref<InstanceType<typeof WorkOverviewComponent>>()
watch(activeId, id => { if (handoffOpen.value && id !== handoffSourceId.value) handoffOpen.value = false })
const { root: conversationRoot, compact, navigationCollapsed, navigationWidth, navigationDisplayWidth, navigationMax, navigationDesktop, workspaceOpen, desktopOpen, preferredSplit, splitWidth, splitMin, splitMax, revealConversation: revealConversationLayout } = useWorkspaceLayout()

// Multi-column split panes & right-side workspace overlay drawer
const secondaryPanes = ref<SplitPaneEntry[]>([])
const focusedPaneId = ref<string>('primary')
const zoomedPaneId = ref<string | null>(null)
const paneWeights = ref<number[]>([100])
const paneItemsMap = shallowReactive<Record<string, import('../../shared/protocol').ChatItem[]>>({})
const splitPaneRefs = new Map<string, InstanceType<typeof SplitConversationPane>>()
const overlayWorkspaceWidth = ref<number | null>(readOverlayWorkspaceWidth())
const panesContainer = ref<HTMLElement>()
let restoredSplitPanes = false

const isMultiPane = computed(() => secondaryPanes.value.length > 0 && !compact.value)
const workspaceOverlayMode = computed(() => isMultiPane.value)
const canAddSplitPane = computed(() => !compact.value && secondaryPanes.value.length + 1 < MAX_SPLIT_PANES)
const openSessionIds = computed(() => [activeId.value, ...secondaryPanes.value.map(pane => pane.sessionId)].filter(Boolean))
const focusedSecondaryPane = computed(() => secondaryPanes.value.find(pane => pane.id === focusedPaneId.value) ?? null)
const focusedSessionId = computed(() => focusedSecondaryPane.value ? focusedSecondaryPane.value.sessionId : activeId.value)
const focusedWorkspaceSession = computed(() => (
  focusedSecondaryPane.value
    ? (snapshot.value.sessions.find(item => item.id === focusedSecondaryPane.value!.sessionId) ?? null)
    : session.value
))
const focusedWorkspaceProject = computed(() => {
  const pane = focusedSecondaryPane.value
  if (!pane) return !activeId.value ? activeProject.value ?? null : null
  if (pane.sessionId) return null
  const pid = pane.projectId || projectId.value
  return snapshot.value.projects.find(project => project.id === pid) ?? null
})
const focusedWorkspaceItems = computed(() => (
  focusedSecondaryPane.value
    ? (paneItemsMap[focusedSecondaryPane.value.id] ?? [])
    : displayedItems.value
))
const focusedWorkspaceTask = computed(() => {
  const sid = focusedSessionId.value
  return sid ? snapshot.value.tasks?.find(task => task.sessionIds.includes(sid)) ?? null : null
})
const focusedWorkspaceRefreshing = computed(() => (
  focusedSecondaryPane.value
    ? (splitPaneRefs.get(focusedSecondaryPane.value.id)?.isRefreshing() ?? false)
    : (loading.value || transcript.loading || transcript.waitingForRuntime)
))
const workspaceOverlayContext = computed(() => {
  if (!workspaceOverlayMode.value) return null
  const target = focusedWorkspaceSession.value
  if (target) {
    const project = snapshot.value.projects.find(item => item.id === target.projectId)?.name
    return { title: target.title || t('新会话'), ...(project ? { project } : {}), agentId: target.agentId }
  }
  const proj = focusedWorkspaceProject.value
  return { title: t('新会话'), ...(proj ? { project: proj.name } : {}) }
})
const conversationStyle = computed(() => (
  workspaceOverlayMode.value
    ? { '--kona-overlay-workspace-width': overlayWorkspaceWidth.value ? `${overlayWorkspaceWidth.value}px` : `${DEFAULT_OVERLAY_WORKSPACE_PERCENT}%` }
    : undefined
))

function persistSplitLayout() {
  savePersistedSplitState({
    sessionIds: secondaryPanes.value.map(pane => pane.sessionId).filter(Boolean),
    weights: paneWeights.value,
  })
}

watch(() => snapshot.value.sessions, sessions => {
  if (!restoredSplitPanes && sessions.length) {
    restoredSplitPanes = true
    const persisted = readPersistedSplitState()
    const validIds = persisted.sessionIds.filter(id => id && id !== activeId.value && sessions.some(item => item.id === id && !item.archived))
    if (validIds.length) {
      secondaryPanes.value = validIds.map(id => ({ id: 'pane-' + crypto.randomUUID().slice(0, 8), sessionId: id }))
      paneWeights.value = normalizeSplitWeights(1 + secondaryPanes.value.length, persisted.weights)
    }
    return
  }
  if (!secondaryPanes.value.length) return
  const activeSessionIds = new Set(sessions.filter(item => !item.archived).map(item => item.id))
  const remaining = secondaryPanes.value.filter(pane => !pane.sessionId || activeSessionIds.has(pane.sessionId))
  if (remaining.length !== secondaryPanes.value.length) {
    secondaryPanes.value = remaining
    paneWeights.value = normalizeSplitWeights(1 + remaining.length)
    if (!remaining.some(pane => pane.id === focusedPaneId.value)) focusedPaneId.value = 'primary'
    if (zoomedPaneId.value && zoomedPaneId.value !== 'primary' && !remaining.some(pane => pane.id === zoomedPaneId.value)) zoomedPaneId.value = null
    persistSplitLayout()
  }
})

function focusPane(id: string) {
  if (id === 'primary' || secondaryPanes.value.some(pane => pane.id === id)) {
    focusedPaneId.value = id
  }
}

function openInSplitPane(sessionId = '', projectOverride?: string) {
  preferencesOpen.value = false
  usageOpen.value = false
  overviewOpen.value = false
  tasksOpen.value = false
  sidebarOpen.value = false

  if (sessionId) {
    if (activeId.value === sessionId) {
      focusedPaneId.value = 'primary'
      if (zoomedPaneId.value && zoomedPaneId.value !== 'primary') zoomedPaneId.value = null
      return
    }
    const existing = secondaryPanes.value.find(pane => pane.sessionId === sessionId)
    if (existing) {
      focusedPaneId.value = existing.id
      if (zoomedPaneId.value && zoomedPaneId.value !== existing.id) zoomedPaneId.value = null
      return
    }
  }

  const enteringMultiPane = secondaryPanes.value.length === 0
  if (enteringMultiPane && workspaceOpen.value) {
    workspaceOpen.value = false
    workspaceExpanded.value = false
  }

  zoomedPaneId.value = null
  if (secondaryPanes.value.length + 1 < MAX_SPLIT_PANES) {
    const id = 'pane-' + crypto.randomUUID().slice(0, 8)
    secondaryPanes.value = [...secondaryPanes.value, { id, sessionId, ...(projectOverride ? { projectId: projectOverride } : activeProject.value ? { projectId: activeProject.value.id } : {}) }]
    paneWeights.value = normalizeSplitWeights(1 + secondaryPanes.value.length)
    focusedPaneId.value = id
    persistSplitLayout()
    if (!sessionId) void nextTick(() => splitPaneRefs.get(id)?.focusComposer())
    return
  }

  const target = [...secondaryPanes.value].reverse().find(pane => pane.id !== focusedPaneId.value) ?? secondaryPanes.value.at(-1)
  if (target) {
    target.sessionId = sessionId
    focusedPaneId.value = target.id
    persistSplitLayout()
    if (!sessionId) void nextTick(() => splitPaneRefs.get(target.id)?.focusComposer())
  }
}

async function selectFromNavigation(id: string) {
  if (completedUnreadIds.value.includes(id)) {
    terminalMaximized.value = false
    revealConversation()
  }
  clearCompletedUnread(id)
  if (!isMultiPane.value || !id) {
    await select(id)
    return
  }
  if (activeId.value === id) {
    focusPane('primary')
    usageOpen.value = false; overviewOpen.value = false; tasksOpen.value = false; sidebarOpen.value = false
    if (zoomedPaneId.value && zoomedPaneId.value !== 'primary') zoomedPaneId.value = null
    return
  }
  const existing = secondaryPanes.value.find(pane => pane.sessionId === id)
  if (existing) {
    focusPane(existing.id)
    usageOpen.value = false; overviewOpen.value = false; tasksOpen.value = false; sidebarOpen.value = false
    if (zoomedPaneId.value && zoomedPaneId.value !== existing.id) zoomedPaneId.value = null
    return
  }
  if (focusedSecondaryPane.value) {
    focusedSecondaryPane.value.sessionId = id
    usageOpen.value = false; overviewOpen.value = false; tasksOpen.value = false; sidebarOpen.value = false
    persistSplitLayout()
    return
  }
  await select(id)
}

async function closePane(paneId: string) {
  if (paneId === 'primary') {
    const promoted = secondaryPanes.value[0]
    if (!promoted) return
    const rest = secondaryPanes.value.slice(1)
    delete paneItemsMap[promoted.id]
    secondaryPanes.value = rest
    paneWeights.value = normalizeSplitWeights(1 + rest.length)
    if (focusedPaneId.value === promoted.id || !rest.some(pane => pane.id === focusedPaneId.value)) focusedPaneId.value = 'primary'
    if (zoomedPaneId.value === promoted.id || rest.length === 0) zoomedPaneId.value = null
    persistSplitLayout()
    await select(promoted.sessionId)
    return
  }
  const index = secondaryPanes.value.findIndex(pane => pane.id === paneId)
  if (index < 0) return
  delete paneItemsMap[paneId]
  const next = secondaryPanes.value.filter(pane => pane.id !== paneId)
  secondaryPanes.value = next
  paneWeights.value = normalizeSplitWeights(1 + next.length)
  if (focusedPaneId.value === paneId) {
    focusedPaneId.value = next[index - 1]?.id ?? 'primary'
  }
  if (zoomedPaneId.value === paneId || next.length === 0) zoomedPaneId.value = null
  persistSplitLayout()
}

function toggleZoomPane(paneId: string) {
  zoomedPaneId.value = zoomedPaneId.value === paneId ? null : paneId
  focusPane(paneId)
}

function paneFlexStyle(index: number) {
  if (!isMultiPane.value || zoomedPaneId.value) return undefined
  const weight = paneWeights.value[index] ?? (100 / (1 + secondaryPanes.value.length))
  return { flex: `${weight} 1 0%` }
}

function startPaneResize(dividerIndex: number, event: PointerEvent) {
  const container = panesContainer.value
  if (!container || event.button !== 0) return
  event.preventDefault()
  const totalWidth = container.getBoundingClientRect().width
  if (totalWidth <= 0) return
  const startX = event.clientX
  const startWeights = normalizeSplitWeights(1 + secondaryPanes.value.length, paneWeights.value)
  const move = (moveEvent: PointerEvent) => {
    const deltaPercent = ((moveEvent.clientX - startX) / totalWidth) * 100
    paneWeights.value = resizeSplitWeights(startWeights, dividerIndex, deltaPercent)
  }
  const stop = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    persistSplitLayout()
  }
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function resetPaneWeights() {
  paneWeights.value = normalizeSplitWeights(1 + secondaryPanes.value.length)
  persistSplitLayout()
}

function startOverlayResize(event: PointerEvent) {
  const container = conversationRoot.value
  if (!container || event.button !== 0) return
  event.preventDefault()
  const containerWidth = container.getBoundingClientRect().width
  const currentWidth = overlayWorkspaceWidth.value ?? Math.round((containerWidth * DEFAULT_OVERLAY_WORKSPACE_PERCENT) / 100)
  const startX = event.clientX
  const move = (moveEvent: PointerEvent) => {
    const delta = startX - moveEvent.clientX
    overlayWorkspaceWidth.value = clampOverlayWorkspaceWidth(currentWidth + delta, containerWidth)
  }
  const stop = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    if (overlayWorkspaceWidth.value) saveOverlayWorkspaceWidth(overlayWorkspaceWidth.value)
  }
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function resetOverlayWidth() {
  overlayWorkspaceWidth.value = null
  try { localStorage.removeItem('kona.layout.overlayWorkspaceWidth') } catch {}
}

function handleOverlayEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !workspaceOverlayMode.value || !workspaceOpen.value) return
  const blockingOverlay = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'))
    .some(el => el.getClientRects().length)
  if (blockingOverlay) return
  event.preventDefault()
  void setWorkspaceOpen(false)
}
onMounted(() => window.addEventListener('keydown', handleOverlayEscape))
onUnmounted(() => window.removeEventListener('keydown', handleOverlayEscape))

function handlePaneWorkspaceToggle(paneId: string, view?: string) {
  const alreadyFocused = focusedPaneId.value === paneId
  focusPane(paneId)
  if (!view) {
    void setWorkspaceOpen(!(alreadyFocused && workspaceOpen.value))
    return
  }
  if (view === 'browser') {
    void openBrowser()
    return
  }
  openWorkspace(view)
}

function handlePaneOpenFile(paneId: string, path: string, line?: number) {
  focusPane(paneId)
  workspaceOpen.value = true
  void nextTick(() => workspace.value?.openFile(path, undefined, line))
}

function handlePaneOpenChanges(paneId: string, path?: string) {
  focusPane(paneId)
  workspaceOpen.value = true
  void nextTick(() => workspace.value?.openChanges(path))
}

function handleSecondarySessionCreated(pane: SplitPaneEntry, id: string) {
  pane.sessionId = id
  persistSplitLayout()
  void work.refresh()
}

function resolveDropAt(x: number, y: number): SessionDropTarget | null {
  if (compact.value || preferencesOpen.value || overviewOpen.value || tasksOpen.value || usageOpen.value) return null
  const host = conversationRoot.value
  if (!host) return null
  const hostRect = host.getBoundingClientRect()
  const paneEls = panesContainer.value
    ? Array.from(panesContainer.value.querySelectorAll<HTMLElement>(':scope > .conversation-primary, :scope > .split-pane'))
        .filter(el => el.getClientRects().length > 0)
    : []
  const paneRects = paneEls.map(el => {
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, width: r.width, height: r.height }
  })
  const paneCount = isMultiPane.value && !zoomedPaneId.value ? 1 + secondaryPanes.value.length : 1
  return resolveSessionDropTarget(
    x,
    y,
    { left: hostRect.left, top: hostRect.top, width: hostRect.width, height: hostRect.height },
    paneRects,
    paneCount,
  )
}

const sessionDropTarget = computed<SessionDropTarget | null>(() => {
  if (!sessionDragState.active || !sessionDragState.payload) return null
  return resolveDropAt(sessionDragState.x, sessionDragState.y)
})

const sessionDragGhostStyle = computed(() => (
  sessionDragState.active && sessionDragState.payload && !sessionDragState.hideGhost
    ? {
        left: `${Math.min(Math.max(8, sessionDragState.x + 12), window.innerWidth - 220)}px`,
        top: `${Math.min(Math.max(8, sessionDragState.y - 14), window.innerHeight - 40)}px`,
      }
    : undefined
))

async function dropSessionAtTarget(sessionId: string, target: SessionDropTarget) {
  if (!sessionId) return
  preferencesOpen.value = false
  usageOpen.value = false
  overviewOpen.value = false
  tasksOpen.value = false
  sidebarOpen.value = false

  if (activeId.value === sessionId) {
    focusPane('primary')
    if (zoomedPaneId.value && zoomedPaneId.value !== 'primary') zoomedPaneId.value = null
    return
  }
  const existing = secondaryPanes.value.find(pane => pane.sessionId === sessionId)
  if (existing) {
    focusPane(existing.id)
    if (zoomedPaneId.value && zoomedPaneId.value !== existing.id) zoomedPaneId.value = null
    return
  }

  if (target.mode === 'replace') {
    if (target.paneIndex === 0) {
      focusPane('primary')
      await select(sessionId)
      return
    }
    const pane = secondaryPanes.value[target.paneIndex - 1]
    if (pane) {
      pane.sessionId = sessionId
      focusPane(pane.id)
      persistSplitLayout()
    }
    return
  }

  if (secondaryPanes.value.length + 1 >= MAX_SPLIT_PANES) {
    const pane = secondaryPanes.value[Math.min(secondaryPanes.value.length - 1, Math.max(0, target.paneIndex - 1))]
    if (pane) {
      pane.sessionId = sessionId
      focusPane(pane.id)
      persistSplitLayout()
    }
    return
  }

  const enteringMultiPane = secondaryPanes.value.length === 0
  if (enteringMultiPane && workspaceOpen.value) {
    workspaceOpen.value = false
    workspaceExpanded.value = false
  }
  zoomedPaneId.value = null

  if (target.insertIndex === 0) {
    const previousPrimaryId = activeId.value
    const shiftedId = 'pane-' + crypto.randomUUID().slice(0, 8)
    secondaryPanes.value = [
      { id: shiftedId, sessionId: previousPrimaryId, ...(activeProject.value ? { projectId: activeProject.value.id } : {}) },
      ...secondaryPanes.value,
    ]
    paneWeights.value = normalizeSplitWeights(1 + secondaryPanes.value.length)
    focusPane('primary')
    await select(sessionId)
    persistSplitLayout()
    return
  }

  const newPaneId = 'pane-' + crypto.randomUUID().slice(0, 8)
  const insertAt = Math.min(secondaryPanes.value.length, Math.max(0, target.insertIndex - 1))
  const next = [...secondaryPanes.value]
  next.splice(insertAt, 0, { id: newPaneId, sessionId })
  secondaryPanes.value = next
  paneWeights.value = normalizeSplitWeights(1 + next.length)
  focusPane(newPaneId)
  persistSplitLayout()
}

async function handleSessionDrop(payload: SessionDragPayload, x: number, y: number) {
  const target = resolveDropAt(x, y)
  if (!target) return
  if (payload.kind === 'session') {
    await dropSessionAtTarget(payload.sessionId, target)
    return
  }
  const revision = ++navigationRevision
  const group = discovery.state[discoveryKey(payload.projectId, payload.thread.agentId)]
  if (!group || !window.desktop) return
  const key = nativeNavigationKey(payload.projectId, payload.thread.agentId, group.profileId, payload.thread.id)
  openingNative.value = key
  nativeOpenError.value = null
  try {
    const linked = await window.desktop.linkNativeSession({
      projectId: payload.projectId,
      agentId: payload.thread.agentId,
      nativeId: payload.thread.id,
    })
    await work.refresh()
    if (revision === navigationRevision && discovery.state[discoveryKey(payload.projectId, payload.thread.agentId)]?.stamp === group.stamp) {
      await dropSessionAtTarget(linked.id, target)
    }
  } catch (cause) {
    if (revision === navigationRevision) {
      nativeOpenError.value = {
        projectId: payload.projectId,
        agentId: payload.thread.agentId,
        message: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('无法打开原生会话。'),
      }
    }
  } finally {
    if (openingNative.value === key) openingNative.value = ''
  }
}

onMounted(() => registerSessionDropHandler((payload, x, y) => { void handleSessionDrop(payload, x, y) }))
onUnmounted(() => { registerSessionDropHandler(null); cancelSessionDrag() })

const workspaceView = ref('new')
const workspace = ref<InstanceType<typeof SessionWorkspace>>()
const floatingSummary = ref<FloatingWorkspaceSummary>({ count: 0, open: false, activeTitle: '', activeKind: null })
const canExpandWorkspace = computed(() => workspaceView.value !== 'skills' && workspaceView.value !== 'mcp')
const expandedConversationWorkspace = ref(false)
const workspaceExpanded = computed({
  get: () => workspaceOpen.value && canExpandWorkspace.value && expandedConversationWorkspace.value,
  set: (expanded: boolean) => { expandedConversationWorkspace.value = expanded },
})
function revealConversation() {
  workspaceExpanded.value = false
  if (workspaceOverlayMode.value) workspaceOpen.value = false
  revealConversationLayout()
}
const globalTerminal = ref<InstanceType<typeof GlobalTerminalDock>>()
const terminalOpen = ref(false)
const terminalMaximized = ref(false)
const terminalCount = ref(0)
async function openBrowser(url?: string) {
  if (url && workbenchPreferences.linkRouting === 'system' && !/^file:\/\//i.test(url)) {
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
  if (focusedSecondaryPane.value) {
    const pane = splitPaneRefs.get(focusedSecondaryPane.value.id)
    pane?.appendDraft(text)
    revealConversation()
    await nextTick()
    pane?.focusComposer()
    return
  }
  if (activeId.value) work.appendFeedback(activeId.value, text)
  else draft.value += `${draft.value ? '\n\n' : ''}${text}`
  revealConversation(); await nextTick(); composer.value?.focus()
}
async function browserCapture(shot: { name: string; data: string }) {
  try {
    const bytes = Uint8Array.from(atob(shot.data), c => c.charCodeAt(0))
    const file = new File([bytes], shot.name, { type: 'image/png' })
    if (focusedSecondaryPane.value) {
      const pane = splitPaneRefs.get(focusedSecondaryPane.value.id)
      const ok = await pane?.attachFiles([file])
      if (ok) {
        revealConversation(); await nextTick(); pane?.focusComposer()
        appToast.notify({ title: t('已将网页截图添加到对话附件'), tone: 'success', duration: 2500 })
      }
      return
    }
    const ok = await work.attach([file])
    if (ok) {
      revealConversation(); await nextTick(); composer.value?.focus()
      appToast.notify({ title: t('已将网页截图添加到对话附件'), tone: 'success', duration: 2500 })
    }
  } catch {
    error.value = t('无法将网页截图添加到附件。')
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
function openCapabilityTab(kind: 'skills' | 'mcp' = lastCapabilityKind.value, page?: 'installed' | 'groups' | 'instructions') { lastCapabilityKind.value = kind; terminalMaximized.value = false; sidebarOpen.value = false; preferencesOpen.value = false; overviewOpen.value = false; tasksOpen.value = false; usageOpen.value = false; workspaceOpen.value = true; void nextTick(() => workspace.value?.openCapabilityTab(kind, page)) }
function openGitHistoryTab() { terminalMaximized.value = false; sidebarOpen.value = false; preferencesOpen.value = false; overviewOpen.value = false; tasksOpen.value = false; usageOpen.value = false; workspaceOpen.value = true; void nextTick(() => workspace.value?.openView('history')) }
async function setWorkspaceOpen(open: boolean) {
  const focused = document.activeElement
  const restoreToggleFocus = focused?.classList.contains('workspace-toggle') || (!open && focused?.closest('.session-workspace')) || (open && compact.value && focused?.closest('.conversation-primary'))
  workspaceOpen.value = open
  if (!open) workspaceExpanded.value = false
  if (!restoreToggleFocus) return
  await nextTick()
  if (workspaceOverlayMode.value) {
    const selector = open ? '.session-workspace .workspace-toggle' : '.conversation-panes [data-focused] .workspace-toggle'
    const toggle = [...document.querySelectorAll<HTMLButtonElement>(selector)].find(button => button.getClientRects().length)
    toggle?.focus()
    return
  }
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
const pendingCount = computed(() => (snapshot.value.pending ?? pendingWork(snapshot.value.tasks ?? [], snapshot.value.sessions)).length)
const activeAgentCount = computed(() => snapshot.value.sessions.filter(item => !item.archived && ['starting', 'running', 'stopping'].includes(item.state)).length)
const observedNativeActivity = computed(() => (
  transcript.source === 'native' && transcript.activity && session.value?.nativeId
    ? { sessionId: session.value.id, nativeId: session.value.nativeId, activity: transcript.activity }
    : null
))
const sessionTask = computed(() => snapshot.value.tasks?.find(task => task.sessionIds.includes(activeId.value)))
const collaboration = ref<InstanceType<typeof SessionCollaboration>>()
const hasCollaboration = ref(false)
const reading = useConversationReading({
  activeId, detail, transcript, native: work,
  visible: () => !tasksOpen.value && !overviewOpen.value && !usageOpen.value && !preferencesOpen.value && !(compact.value && workspaceOpen.value),
  revealConversation,
  missingRequest: () => { error.value = t('此请求已处理或过期。') },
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
const canSelectSessionModel = computed(() => !!activeAgent.value && SESSION_MODEL_AGENTS.includes(activeAgent.value.id))
const composerModelPickerVisible = computed(() => !!activeAgent.value && (canSelectSessionModel.value || (!session.value && MODEL_CATALOG_AGENTS.includes(activeAgent.value.id))))
const composerModelSelection = computed<CodexModelSelection | null>({
  get: () => canSelectSessionModel.value
    ? codexSelection.value
    : (model.value ? { model: model.value, effort: null } : null),
  set(value) {
    if (canSelectSessionModel.value) codexSelection.value = value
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
const states = liveI18n(() => ({ idle: t('就绪'), starting: t('启动中'), running: t('正在处理'), awaiting: t('等待确认'), stopping: t('正在停止'), error: t('运行失败') }))
const composerProjectModel = computed({
  get: () => projectId.value || SCRATCH_PROJECT_ID,
  set: (value: string) => { projectId.value = isScratchProject(value) ? '' : value },
})
const composerProjectOptions = computed(() => [
  { value: SCRATCH_PROJECT_ID, label: t('不在项目中工作') },
  ...snapshot.value.projects.map(project => ({ value: project.id, label: project.name })),
])
const menuItems = computed(() => [{ id: 'history-source', label: transcript.source === 'native' ? (session.value?.historyMode === 'native' ? t('查看临时记录') : t('查看运行记录')) : t('查看原生历史'), disabled: running.value || !session.value?.nativeId || !NATIVE_HISTORY_AGENTS.includes(session.value.agentId) }, { id: 'records', label: recordView.value ? t('返回精简会话') : t('查看逐条记录') }, { id: 'search', label: t('搜索已加载消息'), shortcut: shortcutText('findMessages') }, { id: 'attached-projects', label: t('附加多仓库 / 只读参考目录'), disabled: !!session.value?.archived || !connected.value }, ...(session.value?.worktree ? [{ id: 'merge-worktree', label: t('合并 Worktree 到主分支'), disabled: running.value || !!session.value?.archived || !connected.value }] : []), { id: 'promote-task', label: t('转为任务（启用计划与验收）'), disabled: !!sessionTask.value || !!session.value?.archived || !connected.value || isScratchProject(session.value?.projectId) }, { id: 'rename', label: t('重命名') }, { id: 'pin', label: sessionNavigation.preferences.pinned.includes(activeId.value) ? t('取消置顶') : t('置顶会话'), disabled: !!session.value?.archived }, { id: 'handoff', label: t('移交给其他 Agent'), disabled: !handoffAvailable.value }, { id: 'archive', label: session.value?.archived ? t('恢复会话') : t('归档会话'), disabled: running.value }, { id: 'delete', label: t('删除会话'), danger: true, separatorBefore: true, disabled: running.value }])
const canCompose = computed(() => !work.externalRunning.value && connected.value && (runtime.value.state === 'connected' || running.value) && !attaching.value && !session.value?.archived && sessionTask.value?.status !== 'accepted' && (activeId.value ? !!session.value : !!activeAgent.value?.supported))
const canAddImageToChat = computed(() => canCompose.value && !running.value && !sending.value && !nativeTurnControl.value)
const composerMedia = useComposerMediaDrop({
  disabled: () => !canAddImageToChat.value,
  existingAttachments: () => attachments.value,
  onAttach: work.attach,
  onError: message => { error.value = message },
})
function insertPastedAttachmentText(payload: { id: string; text: string }) {
  draft.value = draft.value ? `${draft.value.replace(/\n+$/, '')}\n${payload.text}` : payload.text
  work.removeAttachment(payload.id)
  void nextTick(() => composer.value?.focus())
}
provide(imageViewerActionsKey, {
  canAddToChat: canAddImageToChat,
  openTab(image) {
    const id = workspace.value?.openImage(image)
    if (!id) throw new Error(t('无法打开图片标签页，请检查工作区标签数量。'))
    workspaceOpen.value = true
    return () => {
      nativeOpen.value = false
      void nextTick(() => document.getElementById('workspace-tab-' + id)?.focus({ preventScroll: true }))
    }
  },
  async addToChat(image) {
    if (!canAddImageToChat.value) throw new Error(t('当前聊天暂时无法添加附件。'))
    const id = activeId.value
    if (!await work.attach([imageFile(image.file)])) throw new Error(error.value || t('无法将图片添加到聊天。'))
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
  tasksOpen.value = false; sidebarOpen.value = false
  if (!reload && id && id === activeId.value && session.value) {
    try { await work.refresh() }
    catch (cause) { connectionError.value = cause instanceof Error ? cause.message : t('暂时无法读取会话。') }
  }
  else await work.select(id)
}
function openOverview() {
  usageOpen.value = false
  collaborationNavigation.clear()
  overviewOpen.value = true; tasksOpen.value = false; sidebarOpen.value = false
  overviewReturn.value = ''
  void waitForRef(overview).then(view => view?.restore())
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
async function openSidebarPending(item: PendingWork) {
  if (item.kind === 'review') {
    await openSessionResult(item.sessionId, snapshot.value.latestRuns?.find(run => run.sessionId === item.sessionId)?.id, false)
    return
  }
  revealConversation()
  await select(item.sessionId, false, item.kind === 'approval')
  if (session.value?.id !== item.sessionId || tasksOpen.value || overviewOpen.value) return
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
  if (isScratchProject(id)) {
    projectId.value = ''
    sessionNavigation.reveal(id, false, agent)
  } else if (snapshot.value.projects.some(project => project.id === id)) {
    projectId.value = id
    sessionNavigation.reveal(id, false, agent)
  }
  if (agent) agentId.value = agent
  query.value = ''
  applyDefaultWorkspaceView()
  await nextTick()
  composer.value?.focus()
}
function openTasks(id = '') {
  usageOpen.value = false
  collaborationNavigation.clear()
  overviewOpen.value = false; overviewReturn.value = ''
  taskTargetId.value = id
  tasksOpen.value = true
  sidebarOpen.value = false
}
async function executeTask(task: Task) {
  await select(task.currentSessionId)
  if (session.value?.id !== task.currentSessionId) return
  openWorkspace('task')
  const prompt = taskPrompt(task)
  if (draft.value.trim() && draft.value !== prompt) { error.value = t('会话已有草稿，请核对后发送。'); return }
  if (!draft.value.trim()) work.appendFeedback(task.currentSessionId, prompt)
  await sendWithSetup(prompt)
}
async function reviewTaskFiles(id: string) { await select(id); if (session.value?.id === id) openWorkspace('changes') }
async function collaborationFeedback(value: { sessionId: string; text: string }) {
  work.appendFeedback(value.sessionId, value.text)
  await nextTick()
  if (activeId.value === value.sessionId && !overviewOpen.value && !usageOpen.value && !tasksOpen.value) composer.value?.focus()
}
async function onSessionAction(node: SessionNode, action: SessionRowAction) {
  const { row, projectId } = node
  if (action === 'read') return clearCompletedUnread(node.id)
  if (action === 'delete') {
    if (row.session) {
      requestDeleteSession({ kind: 'session', session: row.session })
    } else if (row.thread) {
      const scan = discovery.state[discoveryKey(projectId, row.agentId)]
      requestDeleteSession({
        kind: 'native',
        projectId,
        agentId: row.agentId,
        profileId: scan?.profileId ?? '',
        nativeId: row.thread.id,
        title: row.title,
      })
    }
    return
  }
  if (typeof action === 'object') {
    const target = row.session?.id ?? (row.thread && { projectId, agentId: row.agentId, nativeId: row.thread.id })
    if (target) await work.rename(target, action.rename)
    return
  }
  const target = row.session ?? (row.thread && await linkDiscovered(projectId, row.thread))
  if (!target) return
  if (action === 'split') openInSplitPane(target.id)
  else if (action === 'unread') manualUnread.add(target.id)
  else if (action === 'fork') await forkLastMessage(target.id)
  else await manageSession(target, action)
}
async function manageSession(target: Session, action: 'pin' | 'archive' | 'restore') {
  if (action === 'pin') {
    if (target.archived) return
    sessionNavigation.togglePinned(target.id)
    revealSessionInNavigation(target)
  } else if (action === 'restore') {
    await work.archive(target.id, false)
  } else if (action === 'archive' && await work.archive(target.id, true)) {
    appToast.notify({
      title: t('已归档「{0}」', { 0: target.title }),
      duration: 5000,
      action: { label: t('撤销'), altText: t('撤销归档会话') },
      onAction: () => { void work.archive(target.id, false) },
    })
  }
}
async function menu(id: string): Promise<void> {
  if (id === 'history-source') await reading.toggleSource()
  else if (id === 'records') recordView.value = !recordView.value
  else if (id === 'search' || id === 'rename') afterSessionMenu = { id: activeId.value, action: id }
  else if (session.value && (id === 'pin' || id === 'archive'))
    await manageSession(session.value, id === 'archive' && session.value.archived ? 'restore' : id)
  else if (id === 'handoff') openHandoff()
  else if (id === 'merge-worktree') sessionMergeOpen.value = true
  else if (id === 'attached-projects') void openAttachedProjects()
  else if (id === 'promote-task') await promoteCurrentSession()
  else if (id === 'delete' && session.value) requestDeleteSession({ kind: 'session', session: session.value })
}

const sessionMergeOpen = ref(false)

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
    error.value = cause instanceof Error ? cause.message : t('无法读取关联项目。')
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
    appToast.notify({ title: attachMode.value === 'worktree' ? t('已创建并挂载多仓库联合 Worktree') : t('已挂载只读参考项目（自动拦截写入）'), tone: 'success', duration: 3500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('挂载关联项目失败。')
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
    appToast.notify({ title: t('已升级为任务，可编辑计划、分派子任务或人工验收'), tone: 'success', duration: 4000 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('无法将当前会话转为任务。')
  }
}
const handoffSummary = ref('')
function openHandoff() {
  if (!handoffAvailable.value || !session.value) { error.value = t('此会话现在无法移交，请核对执行状态与可用 Agent。'); return }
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
  const secondary = secondaryPanes.value.find(pane => pane.sessionId === value.sessionId)
    ?? (workspaceProjectId(value.sessionId) !== null ? focusedSecondaryPane.value : null)
  if (secondary) {
    const pane = splitPaneRefs.get(secondary.id)
    pane?.appendDraft(value.text)
    revealConversation()
    void nextTick(() => pane?.focusComposer())
    return
  }
  const project = workspaceProjectId(value.sessionId)
  if (project === null) work.appendFeedback(value.sessionId, value.text)
  else if (!activeId.value && projectId.value === project) work.appendFeedback('new', value.text)
  if (workspaceOverlayMode.value) {
    revealConversation()
    void nextTick(() => composer.value?.focus())
  }
}
async function reviewFeedback(value: ReviewFeedback) {
  const secondary = secondaryPanes.value.find(pane => pane.sessionId === value.sessionId)
  if (secondary) {
    const pane = splitPaneRefs.get(secondary.id)
    pane?.appendDraft(value.text)
    revealConversation()
    await nextTick()
    pane?.focusComposer()
    return
  }
  if (workspaceProjectId(value.sessionId) !== null) {
    feedback(value)
    return
  }
  work.appendReviewFeedback(value)
  if (workspaceOverlayMode.value) revealConversation()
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
  if (focusedSecondaryPane.value) splitPaneRefs.get(focusedSecondaryPane.value.id)?.focusComposer()
  else composer.value?.focus()
}
function referenceMessage(text: string) { if (activeId.value) work.appendFeedback(activeId.value, t('关于以下消息：\n{0}\n\n', { 0: text.split('\n').map(line => `> ${line}`).join('\n') })) }
watch(activeId, () => {
  editingTitleId.value = ''
  resultTarget.value = null
  draftReference.value = null; reviewReference.value = null; sentReviewTarget.value = null
})
function finishTitleEdit(title?: string) {
  const id = editingTitleId.value
  editingTitleId.value = ''
  if (id && title) void work.rename(id, title)
}
function openNative(target: Session | null = null, id = target?.projectId ?? session.value?.projectId ?? projectId.value): void {
  nativeTarget.value = target; nativeProjectId.value = id
  nativeAgentId.value = target?.agentId ?? snapshot.value.sessions.filter(entry => entry.projectId === id && NATIVE_HISTORY_AGENTS.includes(entry.agentId)).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.agentId ?? agentId.value
  nativeOpen.value = true; sidebarOpen.value = false
}
function openProjectHistory(id: string) { openNative(null, id) }
const removeProjectTarget = ref<Project | null>(null)
const removeProjectOpen = ref(false)
const removeProjectBusy = ref(false)
const removeProjectDescription = computed(() => {
  const target = removeProjectTarget.value
  if (!target) return ''
  return t('仅从 Kona 项目列表中移除，不会删除本地项目文件、Agent 原生历史，也不会删除 Kona 中已保存的会话与任务记录；以后重新添加该目录即可恢复。')
})
function requestRemoveProject(id: string) {
  const target = snapshot.value.projects.find(item => item.id === id)
  if (!target) return
  removeProjectTarget.value = target
  removeProjectOpen.value = true
}
async function confirmRemoveProject() {
  const target = removeProjectTarget.value
  if (!target || removeProjectBusy.value) return
  removeProjectBusy.value = true
  const removedSessionIds = snapshot.value.sessions.filter(item => item.projectId === target.id).map(item => item.id)
  const removedSet = new Set(removedSessionIds)
  try {
    const ok = await work.removeProject(target.id)
    if (!ok) {
      appMessage.error(work.error.value || t('移除项目失败'), { duration: 4500, closable: true })
      return
    }
    sessionNavigation.forgetProject(target.id, removedSessionIds)
    for (const pane of [...secondaryPanes.value]) {
      if (removedSet.has(pane.sessionId)) await closePane(pane.id)
    }
    if (nativeOpen.value && nativeProjectId.value === target.id) {
      nativeOpen.value = false
      nativeProjectId.value = ''
    }
    appMessage.success(t('已移除项目「{0}」', { 0: target.name }), { duration: 2800 })
  } finally {
    removeProjectBusy.value = false
    removeProjectOpen.value = false
    removeProjectTarget.value = null
  }
}

type DeleteSessionTarget =
  | { kind: 'session'; session: Session }
  | { kind: 'native'; projectId: string; agentId: AgentId; profileId: string; nativeId: string; title: string }

const deleteSessionTarget = ref<DeleteSessionTarget | null>(null)
const deleteSessionOpen = ref(false)
const deleteSessionBusy = ref(false)
const deleteSessionTitle = computed(() => {
  const target = deleteSessionTarget.value
  if (!target) return ''
  return target.kind === 'session' ? target.session.title : target.title
})
const deleteSessionDescription = computed(() => {
  const target = deleteSessionTarget.value
  if (!target) return ''
  if (target.kind === 'native' || target.session.nativeLinked) {
    return t('将从 Kona 中删除此会话记录并从列表隐藏该原生会话；不会删除 Agent 原生客户端里的原始历史文件，也不会删除本地代码文件。')
  }
  return t('将永久删除此会话在 Kona 中保存的聊天记录与附件，无法恢复；不会删除本地项目代码文件。')
})
function requestDeleteSession(target: DeleteSessionTarget) {
  deleteSessionTarget.value = target
  deleteSessionOpen.value = true
}
async function confirmDeleteSession() {
  const target = deleteSessionTarget.value
  if (!target || deleteSessionBusy.value) return
  deleteSessionBusy.value = true
  const title = target.kind === 'session' ? target.session.title : target.title
  try {
    if (target.kind === 'session') {
      const id = target.session.id
      const ok = await work.deleteSession(id)
      if (!ok) {
        appMessage.error(work.error.value || t('删除会话失败'), { duration: 4500, closable: true })
        return
      }
      sessionNavigation.forgetSession(id)
      manualUnread.delete(id)
      for (const pane of [...secondaryPanes.value]) {
        if (pane.sessionId === id) await closePane(pane.id)
      }
    } else {
      const ok = await work.hideNativeThread(target.projectId, target.agentId, target.profileId, target.nativeId)
      if (!ok) {
        appMessage.error(work.error.value || t('删除会话失败'), { duration: 4500, closable: true })
        return
      }
    }
    appMessage.success(t('已删除会话「{0}」', { 0: title }), { duration: 2800 })
  } finally {
    deleteSessionBusy.value = false
    deleteSessionOpen.value = false
    deleteSessionTarget.value = null
  }
}
async function selectNative(session: Session): Promise<void> {
  try { await work.refresh(); preferencesOpen.value = false; await select(session.id) }
  catch (value) { error.value = value instanceof Error ? value.message : t('读取关联会话失败') }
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
  const pending = afterSessionMenu
  afterSessionMenu = null
  if (!pending || pending.id !== session.value?.id || !inWorkbench()) return
  event.preventDefault()
  if (pending.action === 'rename') editingTitleId.value = pending.id
  else void findMessages()
}

function toggleFloatingWorkspace() {
  if (!floatingSummary.value.count) return
  if (preferencesOpen.value) {
    preferencesOpen.value = false
    workspace.value?.setFloatingOpen(true)
    return
  }
  workspace.value?.toggleFloating()
}
function floatingOwnsTabShortcut() {
  if (!floatingSummary.value.open || preferencesOpen.value) return false
  return !!document.activeElement?.closest('.floating-workspace') || !tabsVisible.value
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
    appToast.notify({ title: t('该文件不在当前工作区内'), duration: 2400 })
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

const promptHistory = createPromptHistoryNavigator()
let navigatingPromptHistory = false
const composerPromptHistory = computed(() => extractPromptHistory(displayedItems.value))
watch(activeId, () => { promptHistory.reset() })
watch(draft, value => {
  if (!navigatingPromptHistory) promptHistory.reset()
  if (slashDismissedDraft.value !== null && slashDismissedDraft.value !== value) slashDismissedDraft.value = null
  if (mentionDismissedDraft.value !== null && mentionDismissedDraft.value !== value) mentionDismissedDraft.value = null
})

function cycleExecutionMode() {
  // Never enter full-access via Shift+Tab; cycling from full-access safely returns to default.
  const order: ('default' | 'plan' | 'auto')[] = ['default', 'plan', 'auto']
  const idx = order.indexOf(executionMode.value as 'default' | 'plan' | 'auto')
  executionMode.value = idx < 0 ? 'default' : order[(idx + 1) % order.length]!
}

function composerCaretEdges(target: HTMLElement): { atStart: boolean; atEnd: boolean } {
  if (target instanceof HTMLTextAreaElement) {
    return {
      atStart: target.selectionStart === 0 && target.selectionEnd === 0,
      atEnd: target.selectionStart === target.value.length && target.selectionEnd === target.value.length,
    }
  }
  const sel = window.getSelection()
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0 || !target.contains(sel.anchorNode)) {
    return { atStart: false, atEnd: false }
  }
  const range = sel.getRangeAt(0)
  const before = document.createRange()
  before.selectNodeContents(target)
  before.setEnd(range.startContainer, range.startOffset)
  const after = document.createRange()
  after.selectNodeContents(target)
  after.setStart(range.endContainer, range.endOffset)
  return {
    atStart: before.toString().length === 0,
    atEnd: after.toString().length === 0,
  }
}

function handleComposerKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  const rawTarget = event.target
  const editorEl = rawTarget instanceof HTMLTextAreaElement
    ? rawTarget
    : rawTarget instanceof HTMLElement
      ? rawTarget.closest<HTMLElement>('.au-token-editor-input')
      : null
  if (!editorEl) return

  // 1. Slash command popup keyboard navigation
  if (slashOpen.value) {
    if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); slashPopup.value?.move(1); return }
    if (event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); slashPopup.value?.move(-1); return }
    if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (slashPopup.value?.hasItems()) {
        event.preventDefault(); event.stopPropagation(); slashPopup.value.selectActive(); return
      }
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); slashDismissedDraft.value = draft.value; return }
  }

  // 2. @ mention popup keyboard navigation
  if (mentionOpen.value) {
    if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); mentionPopup.value?.move(1); return }
    if (event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); mentionPopup.value?.move(-1); return }
    if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (mentionPopup.value?.hasItems()) {
        event.preventDefault(); event.stopPropagation(); mentionPopup.value.selectActive(); return
      }
    }
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation()
      mentionManualOpen.value = false
      mentionDismissedDraft.value = draft.value
      return
    }
  }

  // 3. Shift+Tab cycles execution mode (Default -> Plan -> Auto)
  if (event.key === 'Tab' && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault(); event.stopPropagation()
    cycleExecutionMode()
    return
  }

  // 4. ArrowUp / ArrowDown navigates sent prompt history
  if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const { atStart, atEnd } = composerCaretEdges(editorEl)
    const canStepUp = event.key === 'ArrowUp' && atStart && (draft.value === '' || promptHistory.cursor.value !== null)
    const canStepDown = event.key === 'ArrowDown' && promptHistory.cursor.value !== null && atEnd
    if (canStepUp || canStepDown) {
      const next = promptHistory.step(event.key === 'ArrowUp' ? 'up' : 'down', composerPromptHistory.value, draft.value)
      if (next !== null) {
        event.preventDefault(); event.stopPropagation()
        navigatingPromptHistory = true
        draft.value = next
        void nextTick(() => {
          if (editorEl instanceof HTMLTextAreaElement) {
            editorEl.selectionStart = editorEl.selectionEnd = next.length
          }
          navigatingPromptHistory = false
        })
        return
      }
    }
  }

  // 5. Running follow-up queue on Enter / Cmd+Enter
  if (event.key === 'Enter' && canQueueFollowUp.value) {
    const wantsQueue = workbenchPreferences.sendShortcut === 'mod-enter'
      ? ((event.metaKey || event.ctrlKey) && !event.altKey)
      : (!event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey)
    if (wantsQueue) {
      event.preventDefault(); event.stopPropagation()
      enqueueFollowUpWithFeedback()
      return
    }
  }

  // 6. Existing mod-enter send shortcut
  if (workbenchPreferences.sendShortcut !== 'mod-enter') return
  if (event.key !== 'Enter') return
  if ((event.metaKey || event.ctrlKey) && !event.altKey) {
    event.preventDefault()
    event.stopPropagation()
    const ready = !nativeTurnControl.value && canCompose.value && !running.value && !sending.value
    if (ready && (draft.value.trim().length > 0 || attachments.value.length > 0)) {
      void sendWithSetup(draft.value.trim())
    }
    return
  }
  if (editorEl instanceof HTMLTextAreaElement && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
    // Allow plain Enter to insert a newline without AgentComposer intercepting it.
    event.stopPropagation()
  }
}

const conversationBody = ref<HTMLElement>()
const conversationSelection = ref<{ text: string; top: number; left: number } | null>(null)

function clearConversationSelection() {
  if (conversationSelection.value) conversationSelection.value = null
}

async function updateConversationSelection() {
  // Shift-click can finish before the browser dispatches selectionchange.
  timeline.value?.retainSelection?.()
  await nextTick()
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

const trackingSince = Date.now()
const completedUnreadIds = computed(() => sessionNavigation.preferences.completedUnread)
const manualUnread = reactive(new Set<string>())
const unreadIds = computed(() => [...completedUnreadIds.value, ...manualUnread])
function markCompletedUnread(id: string) {
  manualUnread.delete(id)
  if (!completedUnreadIds.value.includes(id)) completedUnreadIds.value.push(id)
}
function clearCompletedUnread(id: string) {
  manualUnread.delete(id)
  const index = completedUnreadIds.value.indexOf(id)
  if (index >= 0) completedUnreadIds.value.splice(index, 1)
}
const visibleSessionId = computed(() => inWorkbench() && !sidebarOpen.value && !workspaceExpanded.value
  && !(compact.value && workspaceOpen.value) && !(terminalOpen.value && terminalMaximized.value)
  ? focusedSessionId.value : '')
function clearVisibleCompletedUnread() {
  if (visibleSessionId.value && document.hasFocus()) clearCompletedUnread(visibleSessionId.value)
}
watch(visibleSessionId, clearVisibleCompletedUnread)
onMounted(() => { window.addEventListener('focus', clearVisibleCompletedUnread) })
onUnmounted(() => { window.removeEventListener('focus', clearVisibleCompletedUnread) })

watch(snapshot, (current, previous) => {
  const completed = completedSince(previous, current, trackingSince)
  const previousStates = new Map(previous.sessions.map(item => [item.id, item.state]))
  const idleIds = new Set(current.sessions.filter(item => !item.archived && item.state === 'idle').map(item => item.id))
  const nativeUnread = new Set(completedUnreadIds.value.filter(id => id.startsWith('native:')))
  for (const id of unreadIds.value) if (!nativeUnread.has(id) && !idleIds.has(id)) clearCompletedUnread(id)
  for (const item of current.sessions) {
    // Linking changes the row key, even when the native activity record has already expired.
    if (nativeUnread.size && item.nativeId) {
      const key = nativeNavigationKey(item.projectId, item.agentId, item.profileId ?? '', item.nativeId)
      if (nativeUnread.has(key)) {
        clearCompletedUnread(key)
        if (idleIds.has(item.id)) markCompletedUnread(item.id)
      }
    }
    if (item.archived) continue
    const prev = previousStates.get(item.id)
    const justCompleted = item.state === 'idle' && completed.has(item.id)
    if (justCompleted || (prev === 'running' || prev === 'starting') && prev !== item.state) {
      const away = item.id !== visibleSessionId.value || !document.hasFocus()
      const playCue = (kind: 'complete' | 'awaiting' | 'error') => {
        if (workbenchPreferences.soundEnabled && (!workbenchPreferences.soundOnlyUnfocused || !document.hasFocus())) {
          playNotificationCue(kind)
        }
      }
      if (item.state === 'awaiting' && away) {
        playCue('awaiting')
        if (workbenchPreferences.desktopNotifications) {
          appToast.notify({
            title: t('会话等待确认'),
            description: item.title,
            tone: 'info',
            duration: 7000,
            action: { label: t('前往确认'), altText: t('跳转到等待确认的会话') },
            onAction: () => {
              preferencesOpen.value = false
              void select(item.id, false, true).then(() => focusRequest())
            },
          })
          if (!document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(t('Kona · 会话等待确认'), { body: item.title })
          }
        }
      } else if (justCompleted && away) {
        markCompletedUnread(item.id)
        playCue('complete')
        if (workbenchPreferences.desktopNotifications) {
          appToast.notify({
            title: t('后台会话已完成'),
            description: item.title,
            tone: 'success',
            duration: 6000,
            action: { label: t('查看'), altText: t('跳转到已完成的会话') },
            onAction: () => {
              preferencesOpen.value = false
              void selectFromNavigation(item.id)
            },
          })
          if (!document.hasFocus() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(t('Kona · 会话已完成'), { body: item.title })
          }
        }
      } else if (item.state === 'error' && away) {
        playCue('error')
        if (workbenchPreferences.desktopNotifications) {
          appToast.notify({
            title: t('会话运行失败'),
            description: item.title,
            tone: 'error',
            duration: 7000,
            action: { label: t('查看'), altText: t('跳转到运行失败的会话') },
            onAction: () => {
              preferencesOpen.value = false
              void select(item.id)
            },
          })
        }
      }
    }
  }
})

const seenNativeCompletions = new Map<string, string>()
watch(() => nativeTurns(snapshot.value, discovery.state, observedNativeActivity.value), turns => {
  const sessions = new Map(snapshot.value.sessions.map(item => [item.id, item]))
  const runs = new Map(snapshot.value.latestRuns?.map(run => [run.sessionId, run]))
  for (const [key, { id, activity }] of turns) {
    const local = sessions.get(id)
    // Kona's own runs have an authoritative result; don't notify twice via a later native scan.
    const run = runs.get(id)
    if (local && (local.archived || local.state !== 'idle' || run && (run.endedAt ?? Infinity) >= activity.startedAt)) continue
    if (activity.state === 'running' || activity.state === 'cancelled' || activity.state === 'failed') clearCompletedUnread(id)
    if (activity.state !== 'completed' || seenNativeCompletions.get(key) === activity.turnId) continue
    seenNativeCompletions.set(key, activity.turnId)
    if ((activity.endedAt ?? activity.updatedAt) >= trackingSince && (id !== visibleSessionId.value || !document.hasFocus()))
      markCompletedUnread(id)
  }
})

function cycleTheme() {
  const order: ('system' | 'light' | 'dark')[] = ['system', 'light', 'dark']
  const next = order[(order.indexOf(theme.value) + 1) % order.length]!
  theme.value = next
  const labels = { system: t('跟随系统'), light: t('浅色'), dark: t('深色') }
  appToast.notify({ title: t('外观已切换为{0}', { 0: labels[next] }), duration: 2500 })
}

const globalSheetOpen = ref(false)
const globalSheetTab = ref<'search' | 'audit'>('search')
const childRequestsBar = ref<InstanceType<typeof ChildRequestsBar>>()
const delegatePopover = ref<InstanceType<typeof ComposerDelegatePopover>>()

// Composer @ mention & / slash command popups
const mentionPopup = ref<InstanceType<typeof ComposerMentionPopup>>()
const slashPopup = ref<InstanceType<typeof ComposerSlashPopup>>()
const mentionManualOpen = ref(false)
const mentionDismissedDraft = ref<string | null>(null)
const slashDismissedDraft = ref<string | null>(null)
const mentionMatch = computed(() => /(?:^|\s)@([^\s@]{0,60})$/.exec(draft.value))
const mentionOpen = computed(() => !session.value?.archived && (mentionManualOpen.value || (Boolean(mentionMatch.value) && mentionDismissedDraft.value !== draft.value)))
const mentionQuery = computed(() => mentionMatch.value?.[1] ?? '')
const mentionWorkspaceId = computed(() => activeId.value || (projectId.value ? `project:${projectId.value}` : ''))
const slashQuery = computed(() => matchSlashDraft(draft.value))
const slashOpen = computed(() => !session.value?.archived && !mentionManualOpen.value && slashQuery.value !== null && slashDismissedDraft.value !== draft.value)

function handleSlashCommand(id: ComposerSlashCommandId) {
  switch (id) {
    case 'plan':
    case 'default':
    case 'auto':
    case 'full-access':
      executionMode.value = id
      draft.value = ''
      break
    case 'review':
      draft.value = t('请审查当前工作区的代码改动，重点排查正确性缺陷、边界条件、安全隐患与性能问题，并给出具体修复建议。')
      break
    case 'compact':
      draft.value = t('请整理并压缩当前会话进展：总结已完成的工作、关键技术决策、当前遗留问题及下一步计划。')
      break
    case 'diff':
      draft.value = ''
      openWorkspace('commit')
      return
    case 'worktree':
      draft.value = ''
      isolated.value = !isolated.value
      break
    case 'delegate':
      draft.value = ''
      delegatePopover.value?.open()
      return
    case 'new':
      draft.value = ''
      void newConversation()
      return
    case 'skills':
      draft.value = ''
      openCapabilityTab()
      return
    case 'providers':
      draft.value = ''
      preferencesSection.value = 'providers'
      openPreferences()
      return
  }
  void nextTick(() => composer.value?.focus())
}

function handleSlashSkill(skill: ComposerSlashSkill) {
  draft.value = `/${skill.name} `
  void nextTick(() => composer.value?.focus())
}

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
  replaceTrailingMention(t('[参考历史会话：{0} ({1} · {2})] ', { 0: payload.title, 1: payload.agentId, 2: payload.id.slice(0, 8) }))
}
function handleMentionDelegate(targetAgentId: AgentId) {
  if (mentionMatch.value) replaceTrailingMention('')
  else mentionManualOpen.value = false
  delegatePopover.value?.open(targetAgentId)
}

// Mid-turn steer (Codex / Claude) & Follow-up Queue
const steering = ref(false)
const canSteerCurrent = computed(() =>
  Boolean(session.value && running.value && !nativeTurnControl.value && ['codex', 'claude'].includes(session.value.agentId) && draft.value.trim()),
)
const canQueueFollowUp = computed(() =>
  Boolean(session.value && running.value && !nativeTurnControl.value && !attaching.value && (draft.value.trim() || attachments.value.length)),
)
function enqueueFollowUpWithFeedback() {
  work.enqueueFollowUp()
}
async function steerQueuedMessage(queueId: string) {
  if (!session.value || steering.value || !window.desktop?.steer) return
  const item = queuedMessages.value.find(entry => entry.id === queueId)
  if (!item?.text) return
  steering.value = true
  try {
    await window.desktop.steer(session.value.id, item.text)
    work.takeQueuedFollowUp(queueId)
    appToast.notify({ title: t('已向运行中的轮次发送插话'), tone: 'success', duration: 2500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('插话发送失败。')
  } finally {
    steering.value = false
  }
}
async function steerCurrentTurn() {
  if (!session.value || !canSteerCurrent.value || steering.value || !window.desktop?.steer) return
  const text = draft.value.trim()
  steering.value = true
  try {
    await window.desktop.steer(session.value.id, text)
    draft.value = ''
    appToast.notify({ title: t('已向运行中的轮次发送插话'), tone: 'success', duration: 2500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('插话发送失败。')
  } finally {
    steering.value = false
  }
}

// Edit & Fork message
const forkOpen = ref(false), forkSessionId = ref(''), forkItemId = ref(''), forkText = ref(''), forking = ref(false)
async function forkLastMessage(id: string) {
  if (!window.desktop) return
  try {
    const source = await window.desktop.session(id)
    const message = [...source.items].reverse().find(item => item.kind === 'user' && item.text.trim())
    if (!message) return appToast.notify({ title: t('没有可分叉的用户消息') })
    openFork({ itemId: message.id, text: message.text }, source.session)
  } catch { appToast.notify({ title: t('无法读取会话消息'), tone: 'error' }) }
}
function openFork(payload: { itemId: string; text: string }, source = session.value) {
  if (!source || source.archived || !['idle', 'error'].includes(source.state)) return
  forkSessionId.value = source.id
  forkItemId.value = payload.itemId
  forkText.value = payload.text
  forkOpen.value = true
}
async function confirmFork() {
  if (!forkSessionId.value || !forkItemId.value || !forkText.value.trim() || forking.value || !window.desktop?.forkSession) return
  forking.value = true
  try {
    const forked = await window.desktop.forkSession(forkSessionId.value, forkItemId.value, forkText.value.trim())
    forkOpen.value = false
    await work.refresh()
    await select(forked.id)
    appToast.notify({ title: t('已从编辑处分叉新会话并重新发送'), tone: 'success', duration: 3500 })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('分叉重发失败。')
  } finally {
    forking.value = false
  }
}

const resumeBlock = computed(() => session.value?.state === 'error' && session.value.agentId === 'codex'
  ? detail.value?.items.at(-1)?.turn?.codexResumeBlock : undefined)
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
const settingsSectionCommands = liveI18n(() => ([
  { id: 'general', label: t('通用设置'), keywords: ['货币', '发送', '归档', '提示词', 'general'] },
  { id: 'appearance', label: t('外观设置'), keywords: ['主题', '颜色', '字体', '密度', 'appearance'] },
  { id: 'notifications', label: t('通知设置'), keywords: ['通知', '提醒', '音效', 'webhook', '飞书', 'slack', 'notifications'] },
  { id: 'shortcuts', label: t('键盘快捷键'), keywords: ['shortcuts', '热键'] },
  { id: 'workspace', label: t('工作区设置'), keywords: ['布局', '换行', '行号', 'diff', 'workspace'] },
  { id: 'terminal', label: t('终端与 Git 设置'), keywords: ['终端', 'shell', 'worktree', '分支前缀', 'terminal'] },
  { id: 'projects', label: t('项目设置'), keywords: ['project', '原生会话', 'worktreeinclude'] },
  { id: 'governance', label: t('治理与巡检设置'), keywords: ['门禁', '定时巡检', 'governance', 'cron'] },
  { id: 'agents', label: t('Agent 设置'), keywords: ['codex', 'claude', 'agent'] },
  { id: 'security', label: t('审批与协作设置'), keywords: ['审批', '安全', '信任命令', '编排', 'code review', 'security'] },
  { id: 'usage', label: t('用量与价格'), keywords: ['usage', 'token', '费用', '预算'] },
  { id: 'network', label: t('网络与远程设置'), keywords: ['代理', 'proxy', '伴侣', 'ssh', '远程', 'network'] },
  { id: 'about', label: t('关于 Kona'), keywords: ['版本', '重连', '备份', 'about'] },
]))

const commandItems = computed<CommandItem[]>(() => {
  const projectMap = new Map(snapshot.value.projects.map(p => [p.id, p.name]))
  const items: CommandItem[] = [
    { id: 'action:new-conversation', label: t('新建会话'), group: t('常用操作'), shortcut: shortcutText('newConversation'), keywords: ['new', 'chat', '对话'] },
    { id: 'action:split-pane', label: t('拆分对话面板'), group: t('常用操作'), shortcut: shortcutText('splitPane'), disabled: !canAddSplitPane.value, keywords: ['split', 'pane', '分屏', '多栏'] },
    { id: 'action:new-task', label: t('新建任务'), group: t('常用操作'), shortcut: shortcutText('newTask'), disabled: !snapshot.value.projects.length, keywords: ['task', '任务'] },
    { id: 'action:open-overview', label: t('打开总览'), group: t('常用操作'), keywords: ['overview', '工作台', '待处理'] },
    { id: 'action:open-tasks', label: t('打开任务'), group: t('常用操作'), keywords: ['tasks', '看板', '列表'] },
    { id: 'action:open-usage', label: t('打开用量'), group: t('常用操作'), keywords: ['usage', '统计'] },
    { id: 'action:open-instructions', label: t('管理 AI 指令'), group: t('常用操作'), keywords: ['instructions', 'agents.md', 'claude.md', 'rules', '指令', '规则'] },
    { id: 'action:toggle-workspace', label: workspaceOpen.value ? t('收起工作区') : t('展开工作区'), group: t('常用操作'), shortcut: shortcutText('toggleWorkspace'), keywords: ['workspace', '分屏'] },
    { id: 'action:toggle-terminal', label: terminalOpen.value ? t('隐藏终端') : t('打开终端'), group: t('常用操作'), shortcut: shortcutText('toggleTerminal'), keywords: ['terminal', 'shell'] },
    { id: 'action:open-browser', label: t('打开浏览器'), group: t('常用操作'), keywords: ['browser', 'web'] },
    { id: 'action:search-files', label: t('搜索工作区文件'), group: t('常用操作'), shortcut: shortcutText('searchFiles'), keywords: ['file', '文件'] },
    { id: 'action:search-text', label: t('在项目中搜索文件内容'), group: t('常用操作'), shortcut: shortcutText('searchText'), keywords: ['search', 'grep', 'find', '全文', '文件内容', '搜索'] },
    { id: 'action:find-messages', label: t('搜索已加载消息'), group: t('常用操作'), shortcut: shortcutText('findMessages'), disabled: !session.value, keywords: ['search', '消息'] },
    { id: 'action:global-search', label: t('全局全文搜索（跨项目 / 跨 Agent）'), group: t('平台治理'), keywords: ['global', 'search', '全文', '检索'] },
    { id: 'action:audit-log', label: t('查看操作审计日志'), group: t('平台治理'), keywords: ['audit', '审计', '审批记录', '日志'] },
    { id: 'action:promote-session', label: t('将当前会话转为任务'), group: t('平台治理'), disabled: !session.value || !!sessionTask.value || !!session.value?.archived, keywords: ['task', '升级', '任务'] },
    { id: 'action:dispatch-worker', label: t('派发协作子 Agent（只读 / Worktree）'), group: t('多 Agent 协作'), disabled: !session.value || !!session.value?.archived, keywords: ['worker', 'delegate', '委派', '子任务', '协作'] },
    { id: 'action:blind-review', label: t('多 Agent 盲答讨论 / 起草盲审'), group: t('多 Agent 协作'), keywords: ['blind', 'review', 'roundtable', '盲审', '圆桌', '讨论'] },
    { id: 'action:multi-compare', label: t('多 Agent 并行对比（同题多解）'), group: t('多 Agent 协作'), keywords: ['compare', 'race', '对比', '并行'] },
    { id: 'action:worktrees', label: t('管理 Git Worktree 副本'), group: t('多 Agent 协作'), keywords: ['worktree', '分支', '副本', '清理'] },
    { id: 'action:benchmarks', label: t('私有项目 Agent 效能基准'), group: t('多 Agent 协作'), keywords: ['benchmark', '效能', '基准', '通过率', '胜出率'] },
    { id: 'action:inbox', label: t('打开事项收件箱（GitHub Issues / Linear）'), group: t('多 Agent 协作'), keywords: ['inbox', 'issue', 'github', 'linear', '收件箱'] },
    { id: 'action:attached-projects', label: t('管理会话附加多仓库 / 只读参考目录'), group: t('多 Agent 协作'), disabled: !session.value || !!session.value?.archived, keywords: ['multi-repo', 'reference', '多仓库', '只读参考'] },
    { id: 'theme:cycle', label: t('切换外观模式'), description: t('在跟随系统、浅色、深色之间切换'), group: t('外观与主题'), shortcut: shortcutText('cycleTheme'), keywords: ['theme', 'light', 'dark'] },
    { id: 'theme:light', label: t('切换为浅色主题'), group: t('外观与主题'), keywords: ['light', '浅色'] },
    { id: 'theme:dark', label: t('切换为深色主题'), group: t('外观与主题'), keywords: ['dark', '深色'] },
    { id: 'theme:system', label: t('外观跟随系统'), group: t('外观与主题'), keywords: ['system', '跟随系统'] },
  ]
  for (const snippet of platformSettingsState.value.promptSnippets) {
    items.push({
      id: `snippet:${snippet.id}`,
      label: t('插入提示词片段：{0}', { 0: snippet.name }),
      description: snippet.content.slice(0, 60),
      group: t('提示词片段'),
      keywords: ['snippet', 'prompt', '提示词', ...snippet.tags],
    })
  }
  for (const preset of APPEARANCE_PRESETS) {
    items.push({
      id: `preset:${preset.id}`,
      label: t('应用主题预设：{0}', { 0: preset.name }),
      description: preset.mode === 'dark' ? t('深色预设') : t('浅色预设'),
      group: t('外观与主题'),
      keywords: ['preset', '主题', preset.mode],
    })
  }
  for (const saved of appearance.value.customThemes) {
    items.push({
      id: `custom-theme:${saved.id}`,
      label: t('应用自定义主题：{0}', { 0: saved.name }),
      description: saved.mode === 'dark' ? t('深色自定义') : t('浅色自定义'),
      group: t('外观与主题'),
      keywords: ['custom', '主题', saved.mode],
    })
  }
  for (const sec of settingsSectionCommands) {
    const shortcut = sec.id === 'general' ? shortcutText('settings') : sec.id === 'shortcuts' ? shortcutText('shortcuts') : undefined
    items.push({
      id: `settings:${sec.id}`,
      label: sec.label,
      group: t('设置'),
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
      group: t('切换会话'),
      keywords: ['session', '会话', projectName ?? ''],
    })
  }
  for (const project of snapshot.value.projects) {
    items.push({
      id: `project:${project.id}`,
      label: t('在 {0} 新建会话', { 0: project.name }),
      description: project.path,
      group: t('项目'),
      keywords: ['project', '项目', project.name],
    })
  }
  return items
})

async function runCommand(id: string) {
  if (id === 'action:new-conversation') return newConversation()
  if (id === 'action:split-pane') { openInSplitPane(); return }
  if (id === 'action:new-task') {
    preferencesOpen.value = false
    if (!tasksOpen.value) openTasks()
    await nextTick()
    ;(await waitForRef(taskPage))?.beginCreate()
    return
  }
  if (id === 'action:open-overview') { preferencesOpen.value = false; openOverview(); return }
  if (id === 'action:open-tasks') { preferencesOpen.value = false; openTasks(); return }
  if (id === 'action:open-usage') { preferencesOpen.value = false; openUsage(); return }
  if (id === 'action:open-instructions') { openCapabilityTab('skills', 'instructions'); return }
  if (id === 'action:toggle-workspace') { preferencesOpen.value = false; return setWorkspaceOpen(!workspaceOpen.value) }
  if (id === 'action:toggle-terminal') { preferencesOpen.value = false; return toggleTerminal() }
  if (id === 'action:open-browser') { preferencesOpen.value = false; return openBrowser() }
  if (id === 'action:search-files') { preferencesOpen.value = false; workspaceOpen.value = true; await nextTick(); workspace.value?.searchFiles(); return }
  if (id === 'action:search-text') { preferencesOpen.value = false; workspaceOpen.value = true; await nextTick(); void workspace.value?.searchText(); return }
  if (id === 'action:find-messages') { preferencesOpen.value = false; return findMessages() }
  if (id === 'action:global-search') { openGlobalSheet('search'); return }
  if (id === 'action:audit-log') { openGlobalSheet('audit'); return }
  if (id === 'action:promote-session') { preferencesOpen.value = false; return promoteCurrentSession() }
  if (id === 'action:dispatch-worker') { preferencesOpen.value = false; await nextTick(); delegatePopover.value?.open(); return }
  if (id === 'action:blind-review') { preferencesOpen.value = false; openTasks(); await nextTick(); (await waitForRef(taskPage))?.openSection('blind-review'); return }
  if (id === 'action:multi-compare') { preferencesOpen.value = false; openTasks(); await nextTick(); (await waitForRef(taskPage))?.openSection('compare'); return }
  if (id === 'action:worktrees') { preferencesOpen.value = false; openTasks(); await nextTick(); (await waitForRef(taskPage))?.openSection('worktrees'); return }
  if (id === 'action:benchmarks') { preferencesOpen.value = false; openUsage(); await nextTick(); (await waitForRef(usagePage))?.openSection('benchmarks'); return }
  if (id === 'action:inbox') { preferencesOpen.value = false; openTasks(); await nextTick(); (await waitForRef(taskPage))?.openSection('inbox'); return }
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
        ...(preset.palette.syntax ? { syntax: { ...preset.palette.syntax } } : {}),
      },
    }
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
  splitPane: { when: () => inWorkbench() && canAddSplitPane.value, run: () => openInSplitPane() },
  newTask: {
    when: () => connected.value && runtime.value.state === 'connected' && snapshot.value.projects.length > 0,
    run: async () => {
      preferencesOpen.value = false
      if (!tasksOpen.value) openTasks()
      await nextTick()
      ;(await waitForRef(taskPage))?.beginCreate()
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
  searchText: { when: inWorkbench, run: () => { if (floatingOwnsTabShortcut() && floatingSummary.value.activeKind === 'files') { void workspace.value?.searchText(true); return }; workspaceOpen.value = true; void nextTick(() => workspace.value?.searchText()) } },
  closeTab: { when: () => tabsVisible.value || (floatingSummary.value.open && !preferencesOpen.value), run: () => workspace.value?.closeActiveTab(floatingOwnsTabShortcut()) },
  nextTab: { when: () => tabsVisible.value || (floatingSummary.value.open && !preferencesOpen.value), run: () => workspace.value?.cycleTab(1, undefined, floatingOwnsTabShortcut()) },
  previousTab: { when: () => tabsVisible.value || (floatingSummary.value.open && !preferencesOpen.value), run: () => workspace.value?.cycleTab(-1, undefined, floatingOwnsTabShortcut()) },
}, () => tabsVisible.value ? workspace.value?.activeBrowserId : null)
</script>

<template>
  <BProvider :theme="theme" :locale="buddyLocaleTag(activeLocale)" :messages="buddyMessagesFor(activeLocale)" material="solid" class="workspace" :style="workspaceStyle" :data-density="appearance.density" :data-reduced-motion="workbenchPreferences.reducedMotion || undefined" :data-code-wrap="workbenchPreferences.codeWrap || undefined" :data-pointer-cursors="appearance.pointerCursors ? 'enabled' : 'disabled'" :data-settings="preferencesOpen || undefined" :data-navigation-collapsed="navigationCollapsed || undefined" :data-workspace-layout="compact ? 'compact' : 'columns'">
    <aside v-show="!preferencesOpen" id="session-navigation" class="navigation" :aria-label="t('会话导航')">
      <header class="navigation-brand">
        <div class="navigation-brand-row">
          <div class="navigation-brand-identity"><BrandMark /><strong>Kona</strong></div>
          <ActionButton side="right" shortcut="newConversation" variant="ghost" size="sm" icon-only class="new-conversation" :label="t('新会话')" :aria-current="!activeId && !tasksOpen && !overviewOpen && !usageOpen ? 'page' : undefined" @click="newConversation"><SquarePen aria-hidden="true" /></ActionButton>
        </div>
        <ActionButton ref="navigationToggle" side="right" shortcut="toggleNavigation" class="navigation-collapse" variant="ghost" size="sm" icon-only :label="navigationCollapsed ? t('展开会话导航') : t('收起会话导航')" :aria-expanded="!navigationCollapsed" @click="toggleNavigation"><PanelLeft aria-hidden="true" /></ActionButton>
      </header>
      <ActionButton side="right" :tooltip-disabled="!navigationCollapsed" variant="ghost" class="nav-action overview-nav" :icon-only="navigationCollapsed" :label="t('总览')" :aria-current="overviewOpen ? 'page' : undefined" @click="openOverview"><LayoutDashboard aria-hidden="true" /><span class="navigation-label">{{ t('总览') }}</span><span v-if="pendingCount" class="nav-count">{{ pendingCount }}</span><span v-if="pendingCount || activeAgentCount || completedUnreadIds.length" class="overview-nav-dot" :data-attention="pendingCount ? '' : undefined" aria-hidden="true" /></ActionButton>
      <ActionButton side="right" :tooltip-disabled="!navigationCollapsed" variant="ghost" class="nav-action task-nav" :icon-only="navigationCollapsed" :label="t('任务')" :aria-current="tasksOpen ? 'page' : undefined" @click="openTasks()"><ListTodo aria-hidden="true" /><span class="navigation-label">{{ t('任务') }}</span></ActionButton>
      <ActionButton side="right" :tooltip-disabled="!navigationCollapsed" variant="ghost" class="nav-action usage-nav" :icon-only="navigationCollapsed" :label="t('用量')" :aria-current="usageOpen ? 'page' : undefined" @click="openUsage"><ChartNoAxesCombined aria-hidden="true" /><span class="navigation-label">{{ t('用量') }}</span></ActionButton>
      <NavigationProjectsHeader v-model:grouping="sessionNavigation.preferences.grouping" v-model:collapsed="sessionNavigation.preferences.projectsCollapsed" :sort="sessionNavigation.preferences.sort" :archived="showArchived" :can-add="connected && runtime.state === 'connected'" @sort="sortSessions" @add="work.addProject" @toggle-archived="toggleArchivedNavigation" ref="navigationSearch" v-model="query" :active="navigationDesktop && !navigationCollapsed && !preferencesOpen" />
      <SessionNavigation :navigation="sessionNavigation" :completed-ids="unreadIds" @reorder-agents="reorderAgents" :observed-activity="observedNativeActivity" :snapshot="navigationSnapshot" :discovery="discovery.state" :opening="openingNative" :open-error="nativeOpenError" :available="discoveryAvailable" @history="openProjectHistory" @open-native="openDiscovered" @split-native="splitDiscovered" @refresh="discovery.refresh" @more="discovery.more" @remove-project="requestRemoveProject" :active-id="usageOpen || overviewOpen || tasksOpen ? '' : focusedSessionId" :archived="showArchived" :query="query" @select="selectFromNavigation" @session-action="onSessionAction" @split-session="openInSplitPane" @create="newProjectSession" />
      <SidebarAgentOverview
        :snapshot="navigationSnapshot"
        :discovery="discovery.state"
        :active-id="usageOpen || overviewOpen || tasksOpen ? '' : focusedSessionId"
        :open-session-ids="openSessionIds"
        :opening="openingNative"
        :available="discoveryAvailable"
        :observed-activity="observedNativeActivity"
        :completed-ids="completedUnreadIds"
        :manual-unread="manualUnread"
        @select="selectFromNavigation"
        @open-pending="openSidebarPending"
        @open-native="openDiscovered"
        @split-session="openInSplitPane"
        @split-native="splitDiscovered"
        @open-overview="openOverview"
      />
      <NavigationResize v-if="navigationDesktop && !navigationCollapsed && !preferencesOpen" v-model="navigationDisplayWidth" :min="232" :max="navigationMax" @reset="navigationWidth = 232" />
    </aside>
    <SettingsPage ref="settingsPage" v-if="preferencesOpen" v-model:theme="theme" v-model:appearance="appearance" :effective-theme="effectiveAppearanceMode" v-model:workspace-open="desktopOpen" v-model:navigation-collapsed="navigationCollapsed" v-model:navigation-width="navigationWidth" v-model:split="preferredSplit" v-model:history-mode="historyMode" v-model:isolated="isolated" v-model:section="preferencesSection" :agents="orderedAgents" @reorder-agents="reorderAgents" :detecting-agents="work.detectingAgents.value" :detected-agent-count="work.detectedAgentCount.value" :projects="snapshot.projects" :runtime="runtime" :available="connected && runtime.state === 'connected'" :error="error || connectionError" @close="closePreferences" @detect="detectAgentsWithMessage" @agent-changed="work.refresh" @workbuddy="workbuddyOpen = true" @doubao="doubaoOpen = true" @add-project="work.addProject" @remove-project="requestRemoveProject" @native="openNative(null, $event)" @reconnect="work.reconnect" @restart-runtime="work.restartRuntime" />
    <UsageDashboard ref="usagePage" v-if="usageOpen" v-show="!preferencesOpen" :active="!preferencesOpen" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')" @navigation="reopenNavigation" @session="openOverviewSession" @pricing="preferencesSection = 'usage'; openPreferences()" />
    <WorkOverview ref="overview" v-if="overviewOpen" v-show="!preferencesOpen" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')"
      @navigation="reopenNavigation" @create="newProjectSession" @open-session="openOverviewSession" @handoff="openOverviewHandoff" @open-result="(id, runId) => openSessionResult(id, runId, true)" @open-task="openTasks" @open-pending="openOverviewPending" @changed="work.refresh" />
    <TaskWorkspace ref="taskPage" v-show="!preferencesOpen" @task-feedback="taskFeedback" @plan-feedback="planFeedback" v-if="tasksOpen" :snapshot="snapshot" :initial-task-id="taskTargetId" :available="connected && runtime.state === 'connected'" :connection-error="connectionError || (runtime.state !== 'connected' ? runtime.detail : '')" @navigation="reopenNavigation" @open-session="select" @execute="executeTask" @review-files="reviewTaskFiles" @changed="work.refresh" />
    <section v-show="!tasksOpen && !overviewOpen && !usageOpen && !preferencesOpen" ref="conversationRoot" class="conversation" :style="conversationStyle" :data-history-source="transcript.source" :data-multi-pane="isMultiPane || undefined" :data-workspace-overlay="workspaceOverlayMode || undefined" :data-workspace="workspaceOpen || undefined" :data-expanded-workspace="workspaceExpanded && workspaceOpen || undefined">
      <BSplitView v-model="splitWidth" :label="t('对话与工作区分屏')" :primary-label="t('对话工作区')" :secondary-label="t('任务与文件工作区')" :min="splitMin" :max="splitMax" :disabled="!workspaceOpen || workspaceOverlayMode" class="conversation-split" :class="{ 'with-workspace': workspaceOpen && !workspaceOverlayMode, 'with-overlay-workspace': workspaceOverlayMode }">
      <template #primary>
      <div ref="panesContainer" class="conversation-panes" :data-multi-pane="isMultiPane || undefined" :data-zoomed="zoomedPaneId ? '' : undefined">
      <div
        v-show="!isMultiPane || !zoomedPaneId || zoomedPaneId === 'primary'"
        class="conversation-primary"
        :class="{ 'conversation-start': !session && !displayedItems.length && !hasCollaboration, 'is-pane-member': isMultiPane }"
        :style="[isMultiPane ? { '--conversation-content-width': '100%' } : { '--conversation-content-width': `${conversationWidth}px` }, paneFlexStyle(0)]"
        :data-focused="isMultiPane && focusedPaneId === 'primary' ? '' : undefined"
        :data-file-drop="composerMedia.dragging.value || undefined"
        @mousedown.capture="isMultiPane && !(($event.target as Element | null)?.closest('.workspace-toggle')) && focusPane('primary')"
        @focusin.capture="isMultiPane && !(($event.target as Element | null)?.closest('.workspace-toggle')) && focusPane('primary')"
        @dragenter="composerMedia.onDragEnter"
        @dragover="composerMedia.onDragOver"
        @dragleave="composerMedia.onDragLeave"
        @drop="composerMedia.onDrop"
      >
      <header class="conversation-header">
        <ActionButton variant="ghost" size="sm" icon-only class="navigation-reopen" :label="t('打开会话导航')" shortcut="toggleNavigation" @click="reopenNavigation"><PanelLeft aria-hidden="true" /></ActionButton>
        <div v-if="collaborationReturn" class="pending-return">
          <BButton variant="ghost" size="sm" @click="returnToParent()"><ChevronLeft aria-hidden="true" /> {{ t('返回父任务') }}</BButton>
        </div>
        <div v-else-if="overviewReturn" class="pending-return">
          <BButton variant="ghost" size="sm" @click="openOverview"><ChevronLeft aria-hidden="true" /> {{ t('返回总览') }}</BButton>
        </div>
        <div class="conversation-heading">
          <AgentIcon v-if="isMultiPane && session" :agent="session.agentId" class="split-pane-agent-icon" />
          <SessionTitleEditor v-if="session && editingTitleId === session.id" :title="session.title" @finish="finishTitleEdit" />
          <h1 v-else>{{ session?.title ?? t('新会话') }}</h1>
          <span v-if="activeProject" :title="activeProject.path" class="project-name">{{ activeProject.name }}</span>
        </div>
        <BButton v-if="session?.state === 'awaiting'" variant="ghost" size="sm" class="awaiting-action" @click="focusRequest()">{{ t('等待确认') }}</BButton>
        <span v-else-if="session && session.state !== 'idle'" class="run-status" role="status"><BSpinner v-if="running" :label="t('正在运行')" size="sm" />{{ resumeBlock ? t('未发送') : states[session.state] }}</span>
        <span v-if="!connected" class="connection-status">{{ loading ? t('连接后台…') : t('后台未连接') }}</span>
        <div class="conversation-header-actions">
          <BMenu v-if="session" :items="menuItems" @select="menu" @close-auto-focus="onSessionMenuClose"><ActionButton variant="ghost" size="sm" icon-only :label="t('会话操作')" side="bottom"><Ellipsis aria-hidden="true" /></ActionButton></BMenu>
          <ActionButton variant="ghost" size="sm" icon-only :label="t('浏览器')" :hint="t('打开浏览器')" side="bottom" :aria-pressed="workspaceOpen && workspaceView === 'browser' && (!isMultiPane || focusedPaneId === 'primary')" @click="focusPane('primary'); openBrowser()"><Globe aria-hidden="true" /></ActionButton>
          <WorkspaceToggle v-if="!workspaceOpen || workspaceOverlayMode" :open="workspaceOpen && (!isMultiPane || focusedPaneId === 'primary')" @toggle="handlePaneWorkspaceToggle('primary')" />
          <ActionButton v-if="canAddSplitPane" variant="ghost" size="sm" icon-only :label="t('拆分对话面板')" shortcut="splitPane" side="bottom" @click="openInSplitPane()"><Columns2 aria-hidden="true" /></ActionButton>
          <ActionButton v-if="isMultiPane" variant="ghost" size="sm" icon-only :label="zoomedPaneId === 'primary' ? t('还原分屏') : t('最大化分屏')" :hint="zoomedPaneId === 'primary' ? t('还原分屏') : t('最大化分屏')" side="bottom" @click="toggleZoomPane('primary')"><Minimize2 v-if="zoomedPaneId === 'primary'" aria-hidden="true" /><Maximize2 v-else aria-hidden="true" /></ActionButton>
          <ActionButton v-if="isMultiPane" variant="ghost" size="sm" icon-only :label="t('关闭分屏')" :hint="t('关闭分屏')" side="bottom" @click="closePane('primary')"><X aria-hidden="true" /></ActionButton>
        </div>
      </header>
      <div v-if="error || connectionError" class="error-banner" role="alert"><span>{{ error || connectionError }}</span><ActionButton variant="ghost" size="sm" :label="t('关闭错误提示')" @click="error = ''; connectionError = ''"><X aria-hidden="true" /></ActionButton></div>
      <RuntimeStatusBanner :runtime="runtime" @reconnect="work.reconnect" @restart="work.restartRuntime" />
      <div v-if="sessionTask" class="task-session-bar"><BButton variant="ghost" size="sm" @click="openWorkspace('task')">{{ t('目标与计划') }}</BButton><BButton v-if="!running && sessionTask.latestRun" variant="ghost" size="sm" @click="openResults()">{{ t('检查结果') }}</BButton><span>{{ TASK_LABELS[sessionTask.status] }}</span></div>
      <SessionCollaboration ref="collaboration" :task="sessionTask ?? null" :session-id="activeId" :snapshot="snapshot" :available="connected && runtime.state === 'connected'" :active="!overviewOpen && !usageOpen && !tasksOpen && !preferencesOpen" :draft="draft" :has-return="!!collaborationReturn || workspaceOpen && workspaceView === 'task'"
        @presence="hasCollaboration = $event" @open="openCollaboration" @parent="returnToParent" @manage="openWorkspace('task')" @feedback="collaborationFeedback" @changed="work.refresh" />
      <div v-if="messageSearchOpen" class="message-search" @keydown.enter.prevent="moveSearch($event.shiftKey ? -1 : 1)"><BSearchField ref="messageSearch" v-model="messageQuery" :label="t('搜索已加载消息')" hidden-label :placeholder="t('搜索已加载消息')" /><span aria-live="polite">{{ searchCurrent ? searchIndex + 1 : 0 }} / {{ filteredItems.length }}</span><ActionButton variant="ghost" size="sm" icon-only :label="t('上一个匹配')" :disabled="!searchCurrent" @click="moveSearch(-1)"><ChevronUp aria-hidden="true" /></ActionButton><ActionButton variant="ghost" size="sm" icon-only :label="t('下一个匹配')" :disabled="!searchCurrent" @click="moveSearch(1)"><ChevronDown aria-hidden="true" /></ActionButton><ActionButton variant="ghost" size="sm" :label="t('关闭消息搜索')" @click="messageSearchOpen = false"><X aria-hidden="true" /></ActionButton></div>
      <div ref="conversationBody" class="conversation-body" @mouseup="updateConversationSelection" @keyup="updateConversationSelection">
      <BScrollArea ref="scroll" :label="t('会话内容')" class="conversation-scroll" :data-following-live="!!liveCodexTurn && followOutput || undefined" @scroll="onScroll(); clearConversationSelection()">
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
          <BSpinner :label="t('正在读取原生历史')" size="sm" />
        </div>
        <div v-if="transcript.source === 'runtime' && !running && session?.nativeId && nativeHistoryAvailable" class="native-transcript-actions"><BButton variant="ghost" size="sm" :disabled="transcript.loading" @click="work.showNative">{{ t('查看原生历史') }}</BButton><BSpinner v-if="transcript.loading" :label="t('正在读取原生历史')" size="sm" /></div>
        <div v-if="transcript.error" class="native-transcript-error" role="alert"><p>{{ transcript.error }}</p><p v-if="transcript.hasSnapshot && transcript.source === 'native'" class="muted">{{ t('下方保留上次读取的历史。') }}</p><BButton v-if="transcript.source === 'native'" size="sm" @click="work.showRuntime">{{ session?.historyMode === 'native' ? t('查看临时运行记录') : t('查看 Kona 运行记录') }}</BButton><BButton v-else size="sm" @click="work.showNative">{{ t('重试读取历史') }}</BButton></div>
        <div v-if="!hasCollaboration && !displayedItems.length && !(transcript.source === 'native' && (transcript.loading || transcript.error || transcript.waitingForRuntime))" class="welcome" :class="{ 'welcome-session': !!session }">
          <template v-if="session">
            <div class="welcome-session-card">
              <div class="welcome-session-emblem">
                <AgentIcon :agent="session.agentId" />
              </div>
              <div class="welcome-session-meta">
                <span>{{ activeAgent?.name ?? session.agentId }}</span>
                <code v-if="session.nativeLinked && session.nativeId" class="welcome-session-id">{{ session.nativeId.slice(0, 8) }}</code>
              </div>
              <h2>{{ session.nativeLinked ? (transcript.source === 'native' ? t('暂无可显示的原生消息') : t('继续原会话')) : t('开始当前对话') }}</h2>
              <p>
                {{
                  session.nativeLinked
                    ? (transcript.source === 'native'
                        ? t('可直接发送消息继续上下文，或重新读取原生记录。')
                        : t('继续使用 {0} 的原生上下文。', { 0: activeAgent?.name ?? session.agentId }))
                    : t('在下方输入目标即可开始本次会话。')
                }}
              </p>
              <div v-if="session.nativeLinked" class="welcome-session-actions">
                <BButton v-if="transcript.source === 'native' && nativeHistoryAvailable" size="sm" variant="secondary" :disabled="transcript.loading" @click="work.refreshNative">
                  <RefreshCw aria-hidden="true" />{{ t('重新读取') }}
                </BButton>
                <BButton v-else-if="transcript.source !== 'native' && nativeHistoryAvailable" size="sm" variant="secondary" :disabled="transcript.loading" @click="work.showNative">
                  {{ t('查看原生历史') }}
                </BButton>
                <BButton v-if="transcript.source === 'native' && detail?.items?.length" size="sm" variant="ghost" @click="work.showRuntime">
                  {{ session.historyMode === 'native' ? t('查看临时运行记录') : t('查看 Kona 运行记录') }}
                </BButton>
              </div>
            </div>
          </template>
          <template v-else>
            <EmptyStateIllustration scene="newConversation" />
            <h2>{{ t('今天想完成什么？') }}</h2>
            <BButton v-if="!snapshot.projects.length" class="welcome-project-action" :disabled="!connected" @click="work.addProject">{{ t('选择项目') }}</BButton>
          </template>
        </div>
        <div v-if="displayedItems.length" ref="conversationContent" class="transcript">
          <p v-if="!filteredItems.length" class="muted">{{ t('已加载消息中没有匹配结果。') }}</p>
          <ConversationTimeline ref="timeline" paged :following="followOutput" :agent-id="session?.agentId" :live-turn-id="liveCodexTurn" :pinned-questions="pinnedQuestionIds" :native-context="session?.nativeId ? { projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId, sessionId: session.id } : undefined" :workspace="conversationWorkspace" :highlight-id="searchCurrent" :items="filteredItems" :scope="activeId" :ungrouped="recordView || messageSearchOpen" @answer="work.answer" @reference="referenceMessage" @fork="openFork" />
        </div>
        <div v-if="showNativeCurrentWork" class="transcript transcript-current-work"><NativeCurrentWork :work="transcript.currentWork" :activity="transcript.activity" :items="displayedItems" :agent-name="activeAgent?.name" :native-context="session?.nativeId ? { projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId, sessionId: session.id } : undefined" :workspace="conversationWorkspace" /></div>
        <div v-if="runtimeRequests.length && !messageSearchOpen && !recordView" class="transcript"><section v-for="item in runtimeRequests" :key="item.id" class="pending-request" :data-pending-item="item.id" :data-request-id="item.requestId" :aria-label="t('待处理请求')" tabindex="-1"><ConversationItem :item="item" @answer="work.answer" /></section></div>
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
        <span>{{ t('引用到对话') }}</span>
      </button>
      </div>
      <footer class="composer-area"><div class="composer-container">
        <div v-if="!resumeBlock && activeAgent && !running && !currentAgentCanStart" class="agent-setup-prompt" role="status">
          <span class="agent-setup-prompt-message">{{ agentSetupStep(activeAgent).label }}</span>
          <div class="agent-setup-prompt-actions">
            <BButton size="sm" :disabled="!connected" @click="openAgentSetup(activeAgent.id)">{{ agentSetupStep(activeAgent).action }}</BButton>
          </div>
        </div>
        <div v-if="resumeBlock && !session?.archived && !work.externalRunning.value" class="agent-setup-prompt" role="status">
          <span class="agent-setup-prompt-message">{{ codexResumeMessages[resumeBlock] }}</span>
          <div v-if="work.hasUnsent.value" class="agent-setup-prompt-actions">
            <BButton size="sm" variant="ghost" :disabled="sending || attaching" @click="work.appendUnsent">{{ t('追加未发消息') }}</BButton>
          </div>
        </div>
        <NativeSubagentBar v-if="visibleSubagents.length" v-model="selectedSubagentId" :subagents="visibleSubagents" :main-running="!!liveCodexTurn" />
        <SessionStatusBar :native-activity="transcript.source === 'native' ? transcript.activity : null" v-if="session" :session="session" :sessions="snapshot.sessions" :agent="activeAgent" :available="sessionStatusReadable(connected, runtime.state)" :runtime="runtime" :active="!tasksOpen && !overviewOpen && !usageOpen && !preferencesOpen && (!compact || !workspaceOpen) && !workspaceExpanded" :latest-run="snapshot.latestRuns?.find(run => run.sessionId === session!.id)" @changes="openWorkspace('commit')" />
        <BScrollArea v-if="!session?.archived && planReferences.length" class="composer-plan-references" orientation="horizontal" :label="t('草稿中的计划引用')">
          <BButton v-for="reference in planReferences" :key="reference.quote" variant="ghost" size="sm" :title="reference.excerpt" @click="openPlanReference(reference)">{{ t('计划第') }} {{ reference.line + 1 }} {{ t('行') }} <ArrowUpRight aria-hidden="true" /></BButton>
        </BScrollArea>
        <BScrollArea v-if="!session?.archived && reviewReferences.length" class="composer-plan-references" orientation="horizontal" :label="t('草稿中的代码批注')">
          <BButton v-for="reference in reviewReferences" :key="reference.note.id" variant="ghost" size="sm" :title="`${reference.note.path} · ${reviewLocation(reference.note)}`" @click="openReviewReference(reference)">
            <span class="composer-reference-path">{{ reference.note.path }}</span>
            <span>{{ reviewLocation(reference.note) }}</span><ArrowUpRight aria-hidden="true" />
          </BButton>
        </BScrollArea>
        <NativeGoalBar v-if="composerThread?.goal" :key="composerThread.goal.threadId" :goal="composerThread.goal" />
        <BScrollArea v-if="session && !session.archived && attachedList.length" class="composer-plan-references" orientation="horizontal" :label="t('已挂载的关联仓库')">
          <BButton v-for="item in attachedList" :key="item.projectId" variant="ghost" size="sm" :title="item.effectivePath" @click="openAttachedProjects">
            <FolderOpen aria-hidden="true" />{{ item.name }} · {{ item.mode === 'worktree' ? t('联合 Worktree') : t('只读参考') }}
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
        <ComposerQueueBar
          v-if="session && !session.archived && queuedMessages.length"
          :items="queuedMessages"
          :can-steer="Boolean(running && !nativeTurnControl && ['codex', 'claude'].includes(session.agentId))"
          :steering="steering"
          @edit="work.editQueuedFollowUp"
          @remove="work.removeQueuedFollowUp"
          @steer="steerQueuedMessage"
        />
        <ComposerSlashPopup
          v-if="!session?.archived"
          ref="slashPopup"
          :open="slashOpen"
          :query="slashQuery ?? ''"
          :agent-id="activeAgent?.id ?? agentId"
          :agent-name="activeAgent?.name ?? agentId"
          :project-id="session?.projectId ?? projectId"
          :session="session"
          :can-delegate="Boolean(session && !session.archived)"
          @close="slashDismissedDraft = draft"
          @run-command="handleSlashCommand"
          @select-skill="handleSlashSkill"
        />
        <ComposerMentionPopup
          v-if="!session?.archived"
          ref="mentionPopup"
          :open="mentionOpen"
          :query="mentionQuery"
          :workspace-id="mentionWorkspaceId"
          :active-session-id="activeId"
          :snapshot="snapshot"
          :can-delegate="Boolean(session && !session.archived)"
          @close="mentionManualOpen = false; mentionDismissedDraft = draft"
          @insert-file="handleMentionFile"
          @insert-snippet="handleMentionSnippet"
          @insert-session="handleMentionSession"
          @delegate-agent="handleMentionDelegate"
        />
        <div v-if="session?.archived" class="archived-message">{{ t('已归档') }} <BButton size="sm" @click="work.archive(session.id, false)">{{ t('恢复会话') }}</BButton></div>
        <ComposerActionHints v-else @keydown.capture="handleComposerKeydown">
          <div class="composer-drop-shell" :data-dragging="composerMedia.dragging.value || undefined">
            <div v-if="composerMedia.dragging.value" class="composer-drop-overlay" aria-hidden="true">{{ t('松开以添加附件') }}</div>
          <AgentComposer ref="composer" v-model="draft" :attachments="attachments" editable-while-busy rich-text clearable
            :submit-on-enter="workbenchPreferences.sendShortcut !== 'mod-enter'"
            :busy="running || sending || !!nativeTurnControl"
            :disabled="nativeTurnControl ? !sessionStatusReadable(connected, runtime.state) || nativeTurnControl.stopping : !canCompose"
            v-bind="nativeTurnControl ? { stopLabel: nativeTurnControl.stopping ? t('正在停止本轮') : t('停止本轮') } : {}"
            :placeholder="attaching ? t('正在添加附件…') : running ? t('输入后续指令按回车排队，或点击插话…') : t('描述你的任务…（/ 命令，@ 引用）')"
            @paste="composerMedia.onPaste"
            @link-click="href => openBrowser(href)"
            @send="sendWithSetup" @stop="nativeTurnControl ? work.stopNativeTurn(nativeTurnControl.turnId) : work.stop()" @attach="work.attach" @remove-attachment="work.removeAttachment">
            <template #attachments>
              <ComposerAttachments
                :attachments="attachments"
                :disabled="!canAddImageToChat"
                @remove="work.removeAttachment"
                @insert-text="insertPastedAttachmentText"
              />
            </template>
            <template #tools>
              <template v-if="!session">
                <ComposerAgentPicker v-model="agentId" :agents="selectableAgents" :disabled="sending" :data-composer-hint="t('选择 Agent')" />
                <span class="composer-project-control">
                  <button
                    v-if="projectId"
                    type="button"
                    class="composer-project-clear"
                    :aria-label="t('不在项目中工作')"
                    :data-composer-hint="t('不在项目中工作')"
                    :disabled="sending"
                    @click="projectId = ''"
                  >
                    <X aria-hidden="true" />
                  </button>
                  <BSelectButton
                    v-if="snapshot.projects.length"
                    v-model="composerProjectModel"
                    :label="t('项目')"
                    :placeholder="t('选择项目')"
                    variant="ghost"
                    size="sm"
                    :class="{ 'composer-project-scratch': !projectId }"
                    :data-composer-hint="projectId ? t('切换项目') : t('当前不在项目中工作，点击可选择项目')"
                    :options="composerProjectOptions"
                    :disabled="sending"
                  >
                    <template #value="{ option }">
                      <Folder v-if="!projectId" class="composer-project-icon" aria-hidden="true" />
                      <span>{{ projectId ? option?.label : t('选择项目') }}</span>
                    </template>
                  </BSelectButton>
                  <BButton
                    v-else
                    variant="ghost"
                    size="sm"
                    class="composer-project-scratch"
                    :data-composer-hint="t('当前不在项目中工作，点击可添加项目')"
                    :disabled="!connected || sending"
                    @click="work.addProject"
                  >
                    <Folder class="composer-project-icon" aria-hidden="true" />
                    {{ t('选择项目') }}
                  </BButton>
                </span>
              </template>
              <BButton v-if="nativeTakeoverTurnId" size="sm" :disabled="work.takingOver.value" @click="work.takeOverNativeTurn(nativeTakeoverTurnId)">{{ work.takingOver.value ? t('正在接手…') : t('接手当前轮次') }}</BButton>
              <ComposerModePicker v-if="!session?.archived" v-model="executionMode" :disabled="sending" />
              <ActionButton v-if="!session && projectId" variant="ghost" size="sm" class="composer-worktree-toggle" :data-active="isolated || undefined" :label="t('独立工作副本')" :hint="isolated ? t('已开启 Git Worktree 独立工作副本') : t('开启 Git Worktree 独立工作副本')" :aria-pressed="isolated" @click="isolated = !isolated"><GitBranch aria-hidden="true" /><span>{{ t('副本') }}</span><Check v-if="isolated" class="composer-worktree-check" aria-hidden="true" /></ActionButton>
              <ComposerDelegatePopover
                v-if="(session && !session.archived) || (!session && projectId)"
                ref="delegatePopover"
                :session="session ?? null"
                :project-id="session ? (isScratchProject(session.projectId) ? '' : session.projectId) : projectId"
                :snapshot="snapshot"
                :available="connected && runtime.state === 'connected'"
                @dispatched="childRequestsBar?.refresh(); work.refresh()"
                @launched="id => { void work.refresh(); select(id) }"
              />
              <ActionButton v-if="!session?.archived" variant="ghost" size="sm" icon-only :label="t('引用文件、片段或委派')" :hint="t('@ 引用文件 / 片段 / 委派')" :aria-pressed="mentionOpen" @click="mentionManualOpen = !mentionManualOpen"><AtSign aria-hidden="true" /></ActionButton>
              <ActionButton v-if="!session" variant="ghost" size="sm" icon-only :label="t('会话设置')" :hint="t('会话设置')" :aria-pressed="modelSettings" @click="modelSettings = true"><SlidersHorizontal aria-hidden="true" /></ActionButton>
              <BButton v-if="canQueueFollowUp" size="sm" variant="ghost" @click="enqueueFollowUpWithFeedback"><ListPlus aria-hidden="true" />{{ t('排队') }}</BButton>
              <BButton v-if="canSteerCurrent" size="sm" variant="primary" :disabled="steering" @click="steerCurrentTurn"><CornerDownRight aria-hidden="true" />{{ steering ? t('插话中…') : t('插话') }}</BButton>
              <ComposerModelPicker v-if="composerModelPickerVisible && activeAgent" v-model="composerModelSelection"
                :key="JSON.stringify([activeAgent.id, session?.id ?? (projectId || SCRATCH_PROJECT_ID), activeAgent.command, activeAgent.version, activeAgent.accountRevision, session ? (session.profileId ?? '') : (activeAgent.selectedProfile?.id ?? '')])"
                :agent-id="activeAgent.id" :agent-name="activeAgent.name"
                :project-id="session?.projectId ?? (projectId || SCRATCH_PROJECT_ID)" :session-id="session?.id"
                :selected-profile-id="session ? session.profileId : activeAgent.selectedProfile?.id"
                :selected-profile-name="session ? session.profileName : activeAgent.selectedProfile?.name"
                :current-model="session ? detail?.codexSelection?.model ?? composerModel : model"
                :current-effort="session ? (detail?.codexSelection ? detail.codexSelection.effort : (activeAgent.id === 'codex' ? composerThread?.effort : null)) : null"
                :current-context-window="session ? (detail?.codexSelection?.contextWindow ?? null) : null"
                :disabled="!activeAgent.installed || (!session && !!activeId) || !connected || runtime.state !== 'connected' || sending || running || work.externalRunning.value || !!nativeTurnControl"
                @profile-changed="work.refresh()"
                @open-providers="preferencesSection = 'providers'; openPreferences()" />
              <div v-else-if="session" class="composer-agent">
                <span class="composer-agent-pill" :title="[activeAgent?.name, session.profileName, composerModel, composerThread?.effort].filter(Boolean).join(' · ')">
                  <AgentIcon v-if="activeAgent" :agent="activeAgent.id" />
                  <span class="composer-agent-label">
                    {{ activeAgent?.name }}<span v-if="session.profileName"> · {{ session.profileName }}</span><span v-if="composerModel" class="composer-model"> · {{ composerModel }}</span><span v-if="composerThread?.effort"> · {{ composerThread.effort }}</span>
                  </span>
                </span>
              </div>
            </template>
          </AgentComposer>
          </div>
        </ComposerActionHints>
      </div></footer>
      </div>
      <template v-if="isMultiPane" v-for="(pane, index) in secondaryPanes" :key="pane.id">
        <div
          v-show="!zoomedPaneId"
          class="conversation-pane-divider"
          role="separator"
          aria-orientation="vertical"
          :aria-label="t('调整分屏宽度')"
          @pointerdown="startPaneResize(index, $event)"
          @dblclick="resetPaneWeights"
        />
        <SplitConversationPane
          v-show="!zoomedPaneId || zoomedPaneId === pane.id"
          :ref="(el: any) => { if (el) splitPaneRefs.set(pane.id, el); else splitPaneRefs.delete(pane.id) }"
          :style="paneFlexStyle(index + 1)"
          :pane-id="pane.id"
          :session-id="pane.sessionId"
          :initial-project-id="pane.projectId"
          :snapshot="snapshot"
          :selectable-agents="selectableAgents"
          :connected="connected"
          :runtime="runtime"
          :focused="focusedPaneId === pane.id"
          :zoomed="zoomedPaneId === pane.id"
          :can-split="canAddSplitPane"
          :workspace-open="workspaceOpen"
          :active="!tasksOpen && !overviewOpen && !usageOpen && !preferencesOpen"
          @focus="focusPane(pane.id)"
          @close="closePane(pane.id)"
          @split="openInSplitPane()"
          @toggle-zoom="toggleZoomPane(pane.id)"
          @open-workspace="handlePaneWorkspaceToggle(pane.id, $event)"
          @open-file="(path, line) => handlePaneOpenFile(pane.id, path, line)"
          @open-changes="path => handlePaneOpenChanges(pane.id, path)"
          @session-created="id => handleSecondarySessionCreated(pane, id)"
          @items-change="items => { paneItemsMap[pane.id] = items }"
          @changed="work.refresh"
        />
      </template>
      </div>
      </template>
      <template #secondary>
        <div
          v-if="workspaceOverlayMode && workspaceOpen && !workspaceExpanded"
          class="workspace-overlay-resize"
          role="separator"
          aria-orientation="vertical"
          :aria-label="t('调整工作区浮层宽度')"
          @pointerdown="startOverlayResize"
          @dblclick="resetOverlayWidth"
        />
        <div v-if="compact && workspaceOpen && (collaborationReturn || overviewReturn || session?.state === 'awaiting')" class="workspace-return">
          <BButton v-if="collaborationReturn" variant="ghost" size="sm" @click="returnToParent()"><ChevronLeft aria-hidden="true" />{{ t('返回父任务') }}</BButton>
          <BButton v-else-if="overviewReturn" variant="ghost" size="sm" @click="openOverview"><ChevronLeft aria-hidden="true" />{{ t('返回总览') }}</BButton>
          <BButton v-if="session?.state === 'awaiting'" variant="ghost" size="sm" @click="focusRequest()">{{ t('等待确认') }}</BButton>
        </div>
        <SessionWorkspace :overlay-context="workspaceOverlayContext" :floating-hidden="preferencesOpen" @floating-change="floatingSummary = $event" :project="focusedWorkspaceProject" :choose-project="work.chooseProject" @open-result="openSessionResult" @task-feedback="taskFeedback" ref="workspace" v-show="workspaceOpen" :expandable="canExpandWorkspace" v-model:expanded="workspaceExpanded" @browser-reference="browserReference" @browser-capture="browserCapture" :open="tabsVisible" v-model:view="workspaceView" :draft-reference="draftReference" :review-reference="reviewReference" :sent-review-target="sentReviewTarget" @clear-review-reference="reviewReference = null" @review-feedback="reviewFeedback" @return-to-draft="returnToDraft" @plan-feedback="planFeedback" @update:open="setWorkspaceOpen($event)" :session="focusedWorkspaceSession" :task="focusedWorkspaceTask" :snapshot="snapshot" :items="focusedWorkspaceItems" :turn-refreshing="focusedWorkspaceRefreshing" @refresh-turn="focusedSecondaryPane ? splitPaneRefs.get(focusedSecondaryPane.id)?.refresh() : (transcript.source === 'native' ? work.refreshNative() : work.refresh())" :result-target="resultTarget" :terminal-available="connected && ['connected', 'update-pending', 'legacy'].includes(runtime.state)" :available="connected && runtime.state === 'connected'" @feedback="feedback" @open-terminal="openGlobalTerminal($event)" @open-session="openRelatedSession" @continue-session="continueSession" @execute="executeTask" @review-files="reviewTaskFiles" />
      </template>
      </BSplitView>
      <div v-if="workspaceOverlayMode && workspaceOpen" class="workspace-overlay-backdrop" aria-hidden="true" @click="setWorkspaceOpen(false)" />
      <div
        v-if="sessionDropTarget"
        class="session-drop-preview"
        aria-hidden="true"
        :data-mode="sessionDropTarget.mode"
        :style="{
          left: `${sessionDropTarget.preview.left}px`,
          top: `${sessionDropTarget.preview.top}px`,
          width: `${sessionDropTarget.preview.width}px`,
          height: `${sessionDropTarget.preview.height}px`,
        }"
      >
        <div class="session-drop-badge">
          <Columns2 aria-hidden="true" />
          <span>{{ sessionDropTarget.label }}</span>
        </div>
      </div>
    </section>
    <Teleport to="body">
      <div
        v-if="sessionDragGhostStyle && sessionDragState.payload"
        class="session-drag-ghost"
        aria-hidden="true"
        :style="sessionDragGhostStyle"
      >
        <AgentIcon :agent="sessionDragState.payload.agentId" class="session-drag-ghost-icon" />
        <span class="session-drag-ghost-title">{{ sessionDragState.payload.title }}</span>
      </div>
    </Teleport>
    <GlobalTerminalDock ref="globalTerminal" v-model:open="terminalOpen" v-model:maximized="terminalMaximized" :hidden="preferencesOpen" :snapshot="snapshot" :active-session="session" :active-project="activeProject ?? null" :effective-theme="effectiveAppearanceMode" :available="connected && runtime.state === 'connected'" :terminal-available="connected && ['connected', 'update-pending', 'legacy'].includes(runtime.state)" @count="terminalCount = $event" @quote="quoteTerminal" @open-file="openTerminalFile" />
    <div id="floating-workspace-host" class="floating-workspace-host" />
    <AgentStatusBar :active-view="tabsVisible ? workspaceView : ''" :settings-open="preferencesOpen" :dirty-count="dirtyFiles.length" :floating-open="floatingSummary.open && !preferencesOpen" :floating-count="floatingSummary.count" :floating-title="floatingSummary.activeTitle" :terminal-open="terminalOpen && !preferencesOpen" :terminal-count="terminalCount" :agents="orderedAgents" @reorder-agents="reorderAgents" :ordered="agentOrder.length > 0" :active-agent-id="activeAgent?.id" :session="session" :sessions="snapshot.sessions" :runtime="runtime" :available="connected && runtime.state === 'connected'" @settings="openPreferences" @floating="toggleFloatingWorkspace" @git="openGitHistoryTab" @terminal="toggleTerminal" @capabilities="openCapabilityTab()" />
    <BSheet v-model:open="sidebarOpen" class="navigation-sheet" :title="t('会话')" description="" side="left" @close-auto-focus="restoreDrawerFocus">
      <ActionButton variant="ghost" class="new-conversation" :label="t('新会话')" shortcut="newConversation" @click="newConversation"><SquarePen aria-hidden="true" /> {{ t('新会话') }}</ActionButton>
      <BButton variant="ghost" class="nav-action" @click="openOverview"><LayoutDashboard aria-hidden="true" />{{ t('总览') }} {{ pendingCount || '' }}</BButton>
      <BButton variant="ghost" class="nav-action" @click="openTasks()"><ListTodo aria-hidden="true" />{{ t('任务') }}</BButton>
      <BButton variant="ghost" class="nav-action" @click="openUsage"><ChartNoAxesCombined aria-hidden="true" />{{ t('用量') }}</BButton>
      <NavigationProjectsHeader v-model:grouping="sessionNavigation.preferences.grouping" v-model:collapsed="sessionNavigation.preferences.projectsCollapsed" :sort="sessionNavigation.preferences.sort" :archived="showArchived" :can-add="connected && runtime.state === 'connected'" @sort="sortSessions" @add="work.addProject" @toggle-archived="showArchived = !showArchived" ref="drawerSearch" v-model="query" :active="sidebarOpen" />
      <SessionNavigation :compact="compact" :navigation="sessionNavigation" :completed-ids="unreadIds" @reorder-agents="reorderAgents" :observed-activity="observedNativeActivity" :snapshot="navigationSnapshot" :discovery="discovery.state" :opening="openingNative" :open-error="nativeOpenError" :available="discoveryAvailable" @history="openProjectHistory" @open-native="openDiscovered" @split-native="splitDiscovered" @refresh="discovery.refresh" @more="discovery.more" @remove-project="requestRemoveProject" :active-id="usageOpen || overviewOpen || tasksOpen ? '' : focusedSessionId" :archived="showArchived" :query="query" @select="selectFromNavigation" @session-action="onSessionAction" @split-session="openInSplitPane" @create="newProjectSession" />
      <SidebarAgentOverview
        :scrollable="false"
        :snapshot="navigationSnapshot"
        :discovery="discovery.state"
        :active-id="usageOpen || overviewOpen || tasksOpen ? '' : focusedSessionId"
        :open-session-ids="openSessionIds"
        :opening="openingNative"
        :available="discoveryAvailable"
        :observed-activity="observedNativeActivity"
        :completed-ids="completedUnreadIds"
        :manual-unread="manualUnread"
        @select="selectFromNavigation"
        @open-pending="openSidebarPending"
        @open-native="openDiscovered"
        @split-session="openInSplitPane"
        @split-native="splitDiscovered"
        @open-overview="openOverview"
      />
      <template #footer><NavigationActions :archived="showArchived" @archive="showArchived = !showArchived" @settings="openPreferences" /></template>
    </BSheet>
    <AgentSetupPanel v-if="setupOpen" v-model:open="setupOpen" :agent="setupAgent" :available="connected && runtime.state === 'connected'" @changed="work.refresh" @ready="setupReady" @open-providers="preferencesSection = 'providers'; openPreferences()" />
    <WorkBuddyPanel v-if="workbuddyOpen" v-model:open="workbuddyOpen" />
    <DoubaoPanel v-if="doubaoOpen" v-model:open="doubaoOpen" />
    <NativeSessionsPanel v-if="nativeOpen" v-model:open="nativeOpen" :projects="snapshot.projects" :agents="snapshot.agents" :target="nativeTarget" :project-id="nativeProjectId" :preferred-agent="nativeAgentId" @select="selectNative" />
    <BSheet v-model:open="modelSettings" class="session-settings-sheet" :title="t('会话设置')" description="">
      <div class="session-settings-body">
        <div v-if="activeAgent || activeProject" class="session-settings-context">
          <AgentIcon v-if="activeAgent" :agent="activeAgent.id" />
          <strong>{{ activeAgent?.name }}</strong>
          <span v-if="activeProject" class="session-settings-sep" aria-hidden="true">·</span>
          <span v-if="activeProject" class="session-settings-project">{{ activeProject.name }}</span>
        </div>

        <div class="session-option-card">
          <div class="session-option-row">
            <ModelPicker v-model="model" v-model:catalog="modelCatalog" :agent="activeAgent" :project-id="projectId || SCRATCH_PROJECT_ID" :disabled="sending || runtime.state !== 'connected'" />
          </div>
        </div>

        <div class="session-option-card">
          <div class="session-option-row">
            <div class="session-option-head">
              <span class="session-option-title">{{ t('历史保存') }}</span>
            </div>
            <BSelectButton v-if="nativeHistoryAvailable" v-model="historyMode" :label="t('历史保存')" :options="[{ value: 'native', label: t('由 Agent 保存') }, { value: 'local', label: t('同时保留 Kona 运行记录') }]" />
            <p v-if="nativeHistoryAvailable && historyMode === 'native'" class="session-option-hint">{{ t('Kona 保存关联与运行记录，正文只作临时显示。后台退出后从 Agent 读取历史；上传附件和结果文件快照保留在本机。') }}</p>
            <p v-else-if="!nativeHistoryAvailable" class="session-option-hint">{{ t('此 Agent 暂不支持读取原生历史，Kona 会保留运行记录。') }}</p>
          </div>
          <div class="session-option-row">
            <BCheckbox v-model="isolated" :label="t('使用独立工作副本')" :hint="t('从 Git 当前提交创建 worktree；未提交的改动不会复制。归档会话会保留文件。')" />
          </div>
        </div>
      </div>
      <template #footer><BButton variant="primary" @click="modelSettings = false">{{ t('完成') }}</BButton></template>
    </BSheet>
    <BSheet v-model:open="handoffOpen" :title="t('移交任务')" :description="t('新会话将接收结构化上下文包（Context Bundle）与可见历史，并在同一个工作目录中继续。原会话保留。')"><div class="session-options"><pre v-if="handoffSummary" class="handoff-context-preview">{{ handoffSummary }}</pre><AgentSelectButton v-model="handoffTarget" :agents="handoffAgents" :label="t('接手 Agent')" :disabled="sending" /><BTextArea v-model="handoffInstruction" :label="t('补充要求')" :placeholder="t('说明下一步要完成什么')" :disabled="sending" /><p v-if="error" role="alert" class="inspection-error">{{ error }}</p></div><template #footer><BButton variant="primary" :disabled="sending || !handoffAvailable || handoffSourceId !== activeId || !handoffAgents.some(agent => agent.id === handoffTarget)" @click="handoff">{{ t('移交并继续') }}</BButton></template></BSheet>
    <WorktreeMergeSheet v-if="sessionMergeOpen" :open="sessionMergeOpen" :session-id="session?.id" :title="session?.title" @update:open="sessionMergeOpen = $event" @merged="work.refresh()" />
    <BSheet v-model:open="busyWorktreeOpen" :title="t('当前目录正有 Agent 运行')" :description="t('同一工作目录不能同时执行多个会话。可以为本次任务自动创建独立 Git Worktree 并行运行。')"><template #footer><BButton variant="primary" @click="sendInParallelWorktree">{{ t('创建独立 Worktree 并发送') }}</BButton><BButton variant="ghost" @click="busyWorktreeOpen = false">{{ t('取消') }}</BButton></template></BSheet>
    <BSheet v-model:open="forkOpen" :title="t('编辑消息并分叉会话')" :description="t('将保留该消息之前的对话上下文并创建独立分叉会话，原会话完整保留。')"><div class="session-options"><BTextArea v-model="forkText" :label="t('修改后的消息')" :rows="6" :disabled="forking" /></div><template #footer><BButton variant="primary" :disabled="forking || !forkText.trim()" @click="confirmFork">{{ t('分叉并重新发送') }}</BButton><BButton variant="ghost" :disabled="forking" @click="forkOpen = false">{{ t('取消') }}</BButton></template></BSheet>
    <BSheet v-model:open="attachedOpen" :title="t('附加多仓库与只读参考目录')" :description="t('为当前会话挂载附加项目：联合 Worktree 自动建隔离分支供协同改动；只读参考目录在后台硬性拦截写入审批。')">
      <div class="session-options">
        <div v-if="attachedList.length" class="settings-card">
          <div v-for="item in attachedList" :key="item.projectId" class="settings-row">
            <div class="settings-row-copy">
              <span>{{ item.name }} · {{ item.mode === 'worktree' ? t('联合 Worktree') : t('只读参考') }}</span>
              <p class="muted"><code>{{ item.effectivePath }}</code><template v-if="item.branch"> ({{ item.branch }})</template></p>
            </div>
            <BButton size="sm" variant="ghost" :disabled="attachBusy" @click="removeAttachedProject(item.projectId)">{{ t('移除') }}</BButton>
          </div>
        </div>
        <p v-else class="muted">{{ t('当前会话未附加其他项目。') }}</p>
        <template v-if="attachableProjects.length">
          <BSelectButton v-model="attachTargetProjectId" :label="t('选择附加项目')" :options="attachableProjects.map(p => ({ value: p.id, label: p.name }))" :disabled="attachBusy" />
          <BSelectButton v-model="attachMode" :label="t('挂载模式')" :options="[{ value: 'readonly', label: t('只读参考目录（自动拦截写入）') }, { value: 'worktree', label: t('联合 Worktree（创建独立分支协同修改）') }]" :disabled="attachBusy" />
        </template>
        <p v-else class="muted">{{ t('没有其他可附加的项目（可先在设置 → 项目中添加）。') }}</p>
      </div>
      <template #footer>
        <BButton variant="primary" :disabled="attachBusy || !attachTargetProjectId" @click="addAttachedProject">{{ t('挂载项目') }}</BButton>
        <BButton variant="ghost" @click="attachedOpen = false">{{ t('完成') }}</BButton>
      </template>
    </BSheet>
    <GlobalSearchAuditSheet v-if="globalSheetOpen" v-model:open="globalSheetOpen" :snapshot="snapshot" :initial-tab="globalSheetTab" @open-session="preferencesOpen = false; select($event)" />
    <BCommandPalette v-model:open="commandPaletteOpen" :title="t('命令面板')" :placeholder="t('搜索会话、提示词片段、主题预设、检索审计或操作…')" :empty-label="t('没有匹配的命令')" :items="commandItems" @select="runCommand" />
    <BAlertDialog
      v-model:open="removeProjectOpen"
      :title="t('移除项目「{0}」？', { 0: removeProjectTarget?.name ?? '' })"
      :description="removeProjectDescription"
      :confirm-label="removeProjectBusy ? t('正在移除…') : t('移除项目')"
      :cancel-label="t('取消')"
      :confirm-disabled="removeProjectBusy"
      danger
      @confirm="confirmRemoveProject"
      @cancel="removeProjectTarget = null"
    />
    <BAlertDialog
      v-model:open="deleteSessionOpen"
      :title="t('删除会话「{0}」？', { 0: deleteSessionTitle })"
      :description="deleteSessionDescription"
      :confirm-label="deleteSessionBusy ? t('正在删除…') : t('删除会话')"
      :cancel-label="t('取消')"
      :confirm-disabled="deleteSessionBusy"
      danger
      @confirm="confirmDeleteSession"
      @cancel="deleteSessionTarget = null"
    />
    <BMessage :items="appMessage.items.value" @dismiss="appMessage.dismiss" @action="appMessage.triggerAction" />
  </BProvider>
</template>
