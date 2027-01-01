<script setup lang="ts">
import { t } from '../i18n'
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { Check, ChevronDown, Columns2, Loader2, Maximize2, Minimize2, Plus, Search, Terminal, X } from '@lucide/vue'
import { BButton, BMenu, BScrollArea, type MenuEntry } from '@buddy-ui/vue'
import ActionButton from './ActionButton.vue'
import EmptyStateIllustration from './EmptyStateIllustration.vue'
import type TerminalPanelComponent from './TerminalPanel.vue'
import TerminalThemePicker from './TerminalThemePicker.vue'
const TerminalPanel = defineAsyncComponent(() => import('./TerminalPanel.vue'))
import type { AppearanceMode } from '../appearance'
import { resolveTerminalTheme, terminalChromeStyle, terminalThemePreview } from '../terminal-themes'
import type { TerminalFileLink } from '../terminal-links'
import { terminalThemeForMode } from '../workbench-preferences'
import { WorkspaceTerminals, resolveTerminalPaneTitle, terminalProjectLabels, type WorkspaceTerminalState } from '../workspace-terminals'
import { GLOBAL_TERMINAL_SESSION_ID, type TerminalInfo } from '@kona/shared/terminal'
import type { Project, Session, Snapshot } from '@kona/shared/protocol'
import type { WorktreeRecord } from '@kona/shared/platform-governance'
import { worktreeSemanticLabel } from '@kona/shared/ports'
import { parseWorktreeWorkspaceId, projectWorkspace, workspaceProjectId, worktreeWorkspaceId, type WorkspaceContext } from '@kona/shared/workspace'
import { setDragCursor } from '../drag-cursor'

const resizeCursorToken = Symbol('global-terminal-resize')
const splitCursorToken = Symbol('global-terminal-split')

interface GlobalTerminalPane {
  id: string
  sessionId: string
  cwd: string
  exited: boolean
  exitCode: number | null
}

interface GlobalTerminalTab {
  id: string
  panes: GlobalTerminalPane[]
  focusedPaneId: string
  ratios: number[]
}

const DEFAULT_HEIGHT = 280
const MIN_HEIGHT = 160
const HEIGHT_KEY = 'kona.layout.terminalHeight'
const MAX_PANES_PER_TAB = 4
const MIN_PANE_RATIO = 0.18

const props = defineProps<{
  snapshot: Snapshot
  activeSession: Session | null
  activeProject: Project | null
  effectiveTheme: AppearanceMode
  available: boolean
  terminalAvailable: boolean
  hidden?: boolean
}>()

const open = defineModel<boolean>('open', { required: true })
const maximized = defineModel<boolean>('maximized', { default: false })
const emit = defineEmits<{
  count: [value: number]
  quote: [value: { sessionId: string; text: string }]
  openFile: [target: TerminalFileLink]
}>()

const tabs = ref<GlobalTerminalTab[]>([])
const activeTabId = ref('')
const error = ref('')
const headerRef = ref<HTMLElement>()
const bodyRef = ref<HTMLElement>()
const tabListRef = ref<HTMLElement>()
const actionsRef = ref<HTMLElement>()
const tabScroll = ref<InstanceType<typeof BScrollArea>>()
const resizeHandle = ref<HTMLElement>()
const dragging = ref(false)
const splitDraggingIndex = ref<number | null>(null)
const cwdMaxWidth = ref(0)
const copiedCwd = ref(false)
let copiedCwdTimer: ReturnType<typeof setTimeout> | undefined
let headerObserver: ResizeObserver | undefined

const panelRefs = new Map<string, InstanceType<typeof TerminalPanelComponent>>()
function setPanelRef(paneId: string, instance: unknown) {
  if (instance) panelRefs.set(paneId, instance as InstanceType<typeof TerminalPanelComponent>)
  else panelRefs.delete(paneId)
}

const allPanes = computed(() => tabs.value.flatMap(tab => tab.panes))

const activeTab = computed(() =>
  tabs.value.find(tab => tab.id === activeTabId.value) ?? tabs.value.at(-1) ?? null,
)
function focusedPaneOf(tab: GlobalTerminalTab): GlobalTerminalPane | null {
  return tab.panes.find(pane => pane.id === tab.focusedPaneId) ?? tab.panes[0] ?? null
}
const focusedPane = computed(() => (activeTab.value ? focusedPaneOf(activeTab.value) : null))

function openActiveSearch() {
  const id = focusedPane.value?.id
  if (id) panelRefs.get(id)?.openSearch()
}
function clearActiveTerminal() {
  const id = focusedPane.value?.id
  if (id) panelRefs.get(id)?.clearTerminal()
}

const isMac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')
function dockKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey) return
  const key = event.key.toLowerCase()
  const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && event.shiftKey && !event.metaKey
  if (!mod) return
  if (key === 'f') {
    event.preventDefault()
    openActiveSearch()
  } else if (key === 'k') {
    event.preventDefault()
    clearActiveTerminal()
  } else if (key === 'd') {
    event.preventDefault()
    splitActiveTab()
  }
}

function updateHeaderLayout() {
  const headerEl = headerRef.value
  if (!headerEl || !headerEl.clientWidth) {
    cwdMaxWidth.value = 0
    return
  }
  const tabsWidth = tabListRef.value?.scrollWidth ?? 0
  const actionsWidth = actionsRef.value?.offsetWidth ?? 120
  const available = Math.floor(headerEl.clientWidth - tabsWidth - actionsWidth - 64)
  cwdMaxWidth.value = available >= 108 ? Math.min(360, available) : 0
}

function loadHeight(): number {
  try {
    const raw = Number(localStorage.getItem(HEIGHT_KEY))
    return Number.isFinite(raw) && raw >= MIN_HEIGHT ? Math.round(raw) : DEFAULT_HEIGHT
  } catch {
    return DEFAULT_HEIGHT
  }
}
const height = ref(loadHeight())
watch(height, value => {
  try { localStorage.setItem(HEIGHT_KEY, String(value)) } catch {}
})

const resolvedTerminalTheme = computed(() => {
  const id = terminalThemePreview.value ?? terminalThemeForMode(props.effectiveTheme)
  return resolveTerminalTheme(id, null, props.effectiveTheme === 'dark')
})

const dockStyle = computed(() => ({
  ...terminalChromeStyle(resolvedTerminalTheme.value),
  ...(!maximized.value ? { height: `${height.value}px` } : {}),
}))

const activeCwd = computed(() => {
  const pane = focusedPane.value
  if (!pane) return ''
  return pane.cwd || contextFor(pane).cwd || ''
})
const compactCwd = computed(() =>
  activeCwd.value.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~'),
)
const showHeaderCwd = computed(() => !!activeCwd.value && cwdMaxWidth.value >= 108)

async function copyActiveCwd() {
  const cwd = activeCwd.value
  if (!cwd) return
  try {
    await navigator.clipboard.writeText(cwd)
    copiedCwd.value = true
    if (copiedCwdTimer) clearTimeout(copiedCwdTimer)
    copiedCwdTimer = setTimeout(() => {
      copiedCwd.value = false
      copiedCwdTimer = undefined
    }, 1500)
  } catch {}
}

watch(activeTab, tab => {
  if (tab && tab.id !== activeTabId.value) activeTabId.value = tab.id
  else if (!tab && activeTabId.value) activeTabId.value = ''
})
watch(focusedPane, () => {
  copiedCwd.value = false
  if (copiedCwdTimer) { clearTimeout(copiedCwdTimer); copiedCwdTimer = undefined }
})
watch([() => tabs.value.length, open, maximized], () => {
  void nextTick(updateHeaderLayout)
})

const terminalStates = reactive(new Map<string, WorkspaceTerminalState>())
const terminals = new WorkspaceTerminals(terminalStates, {
  bridge: () => {
    if (!window.desktop) throw new Error(t('请在桌面应用中使用终端。'))
    return window.desktop
  },
  canCreate: sessionId => {
    if (!props.available) return false
    if (sessionId === GLOBAL_TERMINAL_SESSION_ID) return true
    const session = props.snapshot.sessions.find(item => item.id === sessionId)
    if (session) return !session.archived
    const wt = parseWorktreeWorkspaceId(sessionId)
    if (wt) return props.snapshot.projects.some(project => project.id === wt.projectId)
    const projectId = workspaceProjectId(sessionId)
    return projectId !== null && props.snapshot.projects.some(project => project.id === projectId)
  },
  restore: (origin, info) => {
    if (allPanes.value.length >= 16) return null
    const pane: GlobalTerminalPane = {
      id: crypto.randomUUID(),
      sessionId: origin.sessionId,
      cwd: info.cwd,
      exited: info.state === 'exited',
      exitCode: info.exitCode,
    }
    tabs.value.push({
      id: crypto.randomUUID(),
      panes: [pane],
      focusedPaneId: pane.id,
      ratios: [1],
    })
    return pane.id
  },
})

function stateOf(pane: GlobalTerminalPane): WorkspaceTerminalState {
  return terminalStates.get(pane.id) ?? { status: 'idle', terminalId: null, error: '' }
}
function isTabClosing(tab: GlobalTerminalTab): boolean {
  return tab.panes.some(pane => stateOf(pane).status === 'closing')
}
function openErrorOf(pane: GlobalTerminalPane): string {
  const state = stateOf(pane)
  return state.status === 'error' && state.operation === 'open' ? state.error : ''
}
async function reconnectPane(pane: GlobalTerminalPane) {
  const previousId = stateOf(pane).terminalId
  await terminals.reconnect(pane.id)
  const next = stateOf(pane)
  if (next.terminalId && next.terminalId !== previousId) {
    pane.exited = false
    pane.exitCode = null
  } else if (next.status === 'ready' && next.terminalId && next.terminalId === previousId) {
    panelRefs.get(pane.id)?.resume()
  }
}
const closeError = computed(() => {
  const tab = activeTab.value
  if (!tab) return ''
  for (const pane of tab.panes) {
    const state = stateOf(pane)
    if (state.status === 'error' && state.operation === 'close') return state.error
  }
  return ''
})

const runningCount = computed(() =>
  allPanes.value.filter(pane => {
    const state = stateOf(pane)
    return state.status === 'opening' || (state.status === 'ready' && !pane.exited)
  }).length,
)
watch(runningCount, count => emit('count', count), { immediate: true })

const knownWorktrees = ref<WorktreeRecord[]>([])
let loadingWorktrees = false
let lastWorktreeRefreshAt = 0

async function refreshKnownWorktrees(force = false) {
  if (loadingWorktrees || !props.available || typeof window.desktop?.platformWorktrees !== 'function') return
  if (!force && knownWorktrees.value.length > 0 && Date.now() - lastWorktreeRefreshAt < 10_000) return
  loadingWorktrees = true
  try {
    knownWorktrees.value = await window.desktop.platformWorktrees(false)
    lastWorktreeRefreshAt = Date.now()
  } catch {
    // Keep existing cached worktree records if background is busy.
  } finally {
    loadingWorktrees = false
  }
}

const worktreeSignature = computed(() => {
  const projects = props.snapshot.projects.map(p => `${p.id}:${p.path}`).join('|')
  const wtSessions = props.snapshot.sessions
    .filter(s => s.worktree && !s.archived)
    .map(s => `${s.id}:${s.cwd}:${s.title}`)
    .join('|')
  return `${projects}#${wtSessions}`
})

function normalizePathKey(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '')
}

function worktreeForPane(pane: GlobalTerminalPane): WorktreeRecord | undefined {
  const targetCwd = normalizePathKey(pane.cwd)
  for (const rec of knownWorktrees.value) {
    if (rec.isMain || rec.prunable) continue
    if (rec.workspaceId && rec.workspaceId === pane.sessionId) return rec
    if (rec.sessionId && rec.sessionId === pane.sessionId) return rec
    const recPath = normalizePathKey(rec.path)
    if (targetCwd && recPath && (targetCwd === recPath || targetCwd.startsWith(recPath + '/'))) return rec
  }
  return undefined
}

function contextFor(pane: GlobalTerminalPane): WorkspaceContext {
  const session = props.snapshot.sessions.find(item => item.id === pane.sessionId)
  if (session) return session
  const wt = parseWorktreeWorkspaceId(pane.sessionId)
  if (wt !== null) {
    const matched = worktreeForPane(pane)
    return { id: pane.sessionId, cwd: pane.cwd || matched?.path || '', state: 'idle', archived: false, baseCommit: null, worktree: true }
  }
  const projectId = workspaceProjectId(pane.sessionId)
  if (projectId !== null) {
    const project = props.snapshot.projects.find(item => item.id === projectId)
    if (project) return projectWorkspace(project)
  }
  return { id: pane.sessionId, cwd: pane.cwd, state: 'idle', archived: false, baseCommit: null, worktree: false }
}

function ownerLabel(sessionId: string): string {
  const session = props.snapshot.sessions.find(item => item.id === sessionId)
  if (session) return session.title
  const wt = parseWorktreeWorkspaceId(sessionId)
  if (wt !== null) {
    const rec = knownWorktrees.value.find(item => item.workspaceId === sessionId || worktreeWorkspaceId(item.projectId, item.path) === sessionId)
    if (rec) return `${rec.projectName} · ${rec.branch}`
  }
  const projectId = workspaceProjectId(sessionId)
  if (projectId !== null) {
    const project = props.snapshot.projects.find(item => item.id === projectId)
    if (project) return project.name
  }
  return ''
}

function paneLabel(pane: GlobalTerminalPane): string {
  const session = props.snapshot.sessions.find(item => item.id === pane.sessionId)
  const worktree = worktreeForPane(pane)
  const ctx = contextFor(pane)
  return resolveTerminalPaneTitle({
    sessionId: pane.sessionId,
    cwd: pane.cwd || ctx.cwd,
    session,
    worktree,
    fallbackLabel: t('终端'),
  })
}

const terminalProjects = computed(() => terminalProjectLabels(props.snapshot.projects))

function terminalOwner(pane: GlobalTerminalPane) {
  const session = props.snapshot.sessions.find(item => item.id === pane.sessionId)
  const projectId = session?.projectId ?? workspaceProjectId(pane.sessionId) ?? parseWorktreeWorkspaceId(pane.sessionId)?.projectId
  return { session, project: projectId ? terminalProjects.value.get(projectId) : undefined }
}

const tabLabels = computed(() => {
  const labels = new Map<string, string>()
  const groups = new Map<string, string[]>()
  for (const tab of tabs.value) {
    const pane = focusedPaneOf(tab)
    const folder = pane ? paneLabel(pane) : t('终端')
    const project = pane && terminalOwner(pane).project
    const name = project
      ? (project.name === folder || project.label === folder ? project.label : `${project.label} · ${folder}`)
      : folder
    const ids = groups.get(name) ?? []
    ids.push(tab.id)
    groups.set(name, ids)
  }
  for (const [name, ids] of groups) {
    ids.forEach((id, index) => labels.set(id, ids.length > 1 ? `${name} ${index + 1}` : name))
  }
  return labels
})

function tabLabel(tab: GlobalTerminalTab): string {
  return tabLabels.value.get(tab.id) ?? t('终端')
}

function tabExited(tab: GlobalTerminalTab): boolean {
  return tab.panes.length > 0 && tab.panes.every(pane => pane.exited)
}

function tabTooltip(tab: GlobalTerminalTab): string {
  const primary = focusedPaneOf(tab)
  if (!primary) return t('终端')
  const parts: string[] = []
  const owner = ownerLabel(primary.sessionId)
  if (owner) parts.push(owner)
  const cwd = primary.cwd || contextFor(primary).cwd
  if (cwd) parts.push(cwd)
  if (tab.panes.length > 1) parts.push(t('已分屏（{0} 个终端）', { 0: tab.panes.length }))
  if (tabExited(tab)) parts.push(primary.exitCode === null ? t('已结束') : t('已结束（退出码 {0}）', { 0: primary.exitCode }))
  return parts.join('\n') || t('终端')
}

function quoteTarget(pane: GlobalTerminalPane): string | null {
  if (props.activeSession && !props.activeSession.archived) return props.activeSession.id
  const owner = props.snapshot.sessions.find(item => item.id === pane.sessionId && !item.archived)
  return owner?.id ?? null
}

function defaultTarget(): { sessionId: string; cwd: string } {
  if (props.activeSession && !props.activeSession.archived) {
    return { sessionId: props.activeSession.id, cwd: props.activeSession.cwd }
  }
  if (props.activeProject) {
    return { sessionId: projectWorkspace(props.activeProject).id, cwd: props.activeProject.path }
  }
  return { sessionId: GLOBAL_TERMINAL_SESSION_ID, cwd: '' }
}

function normalizeRatios(ratios: number[], count: number): number[] {
  if (count <= 0) return []
  if (ratios.length !== count) return Array.from({ length: count }, () => 1 / count)
  const total = ratios.reduce((sum, item) => sum + (Number.isFinite(item) && item > 0 ? item : 0), 0)
  if (total <= 0) return Array.from({ length: count }, () => 1 / count)
  return ratios.map(item => item / total)
}

function paneStyle(tab: GlobalTerminalTab, index: number): Record<string, string> | undefined {
  if (tab.panes.length <= 1) return undefined
  const ratio = tab.ratios[index] ?? (1 / tab.panes.length)
  return { flex: `${ratio} 1 0%` }
}

function focusPane(tab: GlobalTerminalTab, paneId: string) {
  if (tab.focusedPaneId !== paneId) tab.focusedPaneId = paneId
}

function selectTab(tab: GlobalTerminalTab, focusButton = false) {
  activeTabId.value = tab.id
  error.value = ''
  const targetPane = focusedPaneOf(tab)
  void nextTick(() => {
    const element = document.getElementById(`global-terminal-tab-${tab.id}`)
    element?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (focusButton) element?.focus()
    else if (targetPane) panelRefs.get(targetPane.id)?.focus()
  })
}

function createPane(fresh = true, targetOverride?: { sessionId: string; cwd: string }): GlobalTerminalPane | null {
  if (runningCount.value >= 8) {
    error.value = t('最多同时打开 8 个终端，请先关闭部分终端。')
    return null
  }
  error.value = ''
  const target = targetOverride ?? defaultTarget()
  const pane: GlobalTerminalPane = {
    id: crypto.randomUUID(),
    sessionId: target.sessionId,
    cwd: target.cwd,
    exited: false,
    exitCode: null,
  }
  terminals.register({ tabId: pane.id, sessionId: pane.sessionId, fresh })
  void terminals.connect(pane.id)
  return pane
}

function createPrimaryTab(fresh = true, target = defaultTarget()) {
  const pane = createPane(fresh, target)
  if (!pane) return
  const tab: GlobalTerminalTab = {
    id: crypto.randomUUID(),
    panes: [pane],
    focusedPaneId: pane.id,
    ratios: [1],
  }
  tabs.value.push(tab)
  selectTab(tab)
}

interface WorktreeMenuCandidate {
  workspaceId: string
  projectId: string
  cwd: string
  label: string
}

const unopenedWorktreeCandidates = computed<WorktreeMenuCandidate[]>(() => {
  const projects = terminalProjects.value
  const openSessionIds = new Set<string>()
  const openPaths = new Set<string>()
  for (const tab of tabs.value) {
    if (tabExited(tab) || isTabClosing(tab)) continue
    for (const pane of tab.panes) {
      if (openErrorOf(pane)) continue
      openSessionIds.add(pane.sessionId)
      const norm = normalizePathKey(pane.cwd || contextFor(pane).cwd)
      if (norm) openPaths.add(norm)
    }
  }

  const candidates: WorktreeMenuCandidate[] = []
  const seenPaths = new Set<string>()
  const activeProjId = props.activeSession?.projectId ?? props.activeProject?.id ?? ''

  // 1. Active non-archived worktree sessions in snapshot
  for (const session of props.snapshot.sessions) {
    if (!session.worktree || session.archived) continue
    const project = projects.get(session.projectId)
    if (!project) continue
    const normPath = normalizePathKey(session.cwd)
    seenPaths.add(normPath)
    if (openSessionIds.has(session.id) || (normPath && openPaths.has(normPath))) continue
    const matchedRec = knownWorktrees.value.find(r => !r.isMain && normalizePathKey(r.path) === normPath)
    const wtName = worktreeSemanticLabel({
      cwd: session.cwd,
      branch: matchedRec?.branch,
      sessionTitle: session.title,
    })
    candidates.push({
      workspaceId: session.id,
      projectId: session.projectId,
      cwd: session.cwd,
      label: `${project.label} · ${wtName}`,
    })
  }

  // 2. External / orphan git worktrees from git worktree list
  for (const rec of knownWorktrees.value) {
    if (rec.isMain || rec.prunable || rec.sessionArchived) continue
    const project = projects.get(rec.projectId)
    if (!project) continue
    const normPath = normalizePathKey(rec.path)
    if (seenPaths.has(normPath)) continue
    seenPaths.add(normPath)
    const wsId = rec.workspaceId ?? (rec.sessionId || worktreeWorkspaceId(rec.projectId, rec.path))
    if (openSessionIds.has(wsId) || (normPath && openPaths.has(normPath))) continue
    const wtName = worktreeSemanticLabel({
      cwd: rec.path,
      branch: rec.branch,
      sessionTitle: rec.sessionTitle,
    })
    candidates.push({
      workspaceId: wsId,
      projectId: rec.projectId,
      cwd: rec.path,
      label: `${project.label} · ${wtName}`,
    })
  }

  return candidates.sort((a, b) => {
    const aCurrent = a.projectId === activeProjId ? 0 : 1
    const bCurrent = b.projectId === activeProjId ? 0 : 1
    if (aCurrent !== bCurrent) return aCurrent - bCurrent
    return a.label.localeCompare(b.label)
  })
})

const projectMenu = computed<MenuEntry[]>(() => {
  const projects = terminalProjects.value
  const roots = new Set<string>()
  const items: MenuEntry[] = []
  for (const tab of tabs.value) {
    const pane = focusedPaneOf(tab)
    if (!pane) continue
    const { session, project } = terminalOwner(pane)
    const isWt = Boolean(session?.worktree || parseWorktreeWorkspaceId(pane.sessionId) || worktreeForPane(pane))
    // A worktree terminal should not hide the option to open the project root.
    if (project && !isWt && !tabExited(tab) && !isTabClosing(tab) && !openErrorOf(pane)) {
      roots.add(project.id)
    }
    const name = tabLabel(tab)
    items.push({
      id: tab.id,
      label: tabExited(tab) ? name + ' · ' + t('已结束') : name,
      checked: tab.id === activeTab.value?.id,
      disabled: isTabClosing(tab),
    })
  }
  unopenedWorktreeCandidates.value.forEach((wt, index) => {
    items.push({
      id: `wt-open:${wt.workspaceId}`,
      label: wt.label,
      separatorBefore: index === 0 && items.length > 0,
      disabled: !props.available || runningCount.value >= 8,
    })
  })
  const unopened = [...projects.values()].filter(project => !roots.has(project.id))
  unopened.forEach((project, index) => {
    items.push({
      id: projectWorkspace(project).id,
      label: project.label,
      separatorBefore: index === 0 && items.length > 0,
      disabled: !props.available || runningCount.value >= 8,
    })
  })
  return items
})

let selectedFromMenu = false
function switchProjectTerminal(id: string) {
  selectedFromMenu = true
  const tab = tabs.value.find(item => item.id === id)
  if (tab && !isTabClosing(tab)) return selectTab(tab)
  if (id.startsWith('wt-open:')) {
    const wsId = id.slice('wt-open:'.length)
    const target = unopenedWorktreeCandidates.value.find(item => item.workspaceId === wsId)
    if (target && props.available) createPrimaryTab(false, { sessionId: target.workspaceId, cwd: target.cwd })
    return
  }
  const project = terminalProjects.value.get(workspaceProjectId(id) ?? '')
  if (project && props.available) createPrimaryTab(false, { sessionId: id, cwd: project.path })
}

function onProjectMenuClose(event: Event) {
  if (!selectedFromMenu) return
  selectedFromMenu = false
  event.preventDefault()
  const pane = focusedPane.value
  if (pane) panelRefs.get(pane.id)?.focus()
}

function splitActiveTab() {
  const tab = activeTab.value
  if (!tab || !props.available) return
  if (tab.panes.length >= MAX_PANES_PER_TAB) {
    error.value = t('单个终端标签最多左右分屏 {0} 个终端。', { 0: MAX_PANES_PER_TAB })
    return
  }
  const source = focusedPaneOf(tab)
  const target = source
    ? { sessionId: source.sessionId, cwd: source.cwd || contextFor(source).cwd }
    : defaultTarget()
  const pane = createPane(true, target)
  if (!pane) return
  const insertAfter = source ? tab.panes.findIndex(item => item.id === source.id) : tab.panes.length - 1
  const insertAt = insertAfter >= 0 ? insertAfter + 1 : tab.panes.length
  const ratios = normalizeRatios(tab.ratios, tab.panes.length)
  const sourceIndex = Math.max(0, insertAt - 1)
  const share = ratios[sourceIndex] ?? (1 / (tab.panes.length + 1))
  const nextRatios = [...ratios]
  nextRatios.splice(sourceIndex, 1, share / 2, share / 2)
  tab.panes.splice(insertAt, 0, pane)
  tab.ratios = normalizeRatios(nextRatios, tab.panes.length)
  tab.focusedPaneId = pane.id
  void nextTick(() => panelRefs.get(pane.id)?.focus())
}

async function closePane(tab: GlobalTerminalTab, pane: GlobalTerminalPane) {
  error.value = ''
  if (tab.panes.length <= 1) {
    await closeTab(tab)
    return
  }
  const paneIndex = tab.panes.findIndex(item => item.id === pane.id)
  const closed = await terminals.close(pane.id)
  if (!closed) return
  const nextPanes = tab.panes.filter(item => item.id !== pane.id)
  const nextRatios = tab.ratios.filter((_, index) => index !== paneIndex)
  tab.panes = nextPanes
  tab.ratios = normalizeRatios(nextRatios, nextPanes.length)
  if (tab.focusedPaneId === pane.id) {
    const nextFocus = nextPanes[Math.min(Math.max(0, paneIndex), nextPanes.length - 1)]
    tab.focusedPaneId = nextFocus?.id ?? ''
    if (nextFocus) void nextTick(() => panelRefs.get(nextFocus.id)?.focus())
  }
}

async function closeTab(tab: GlobalTerminalTab) {
  error.value = ''
  const index = tabs.value.findIndex(item => item.id === tab.id)
  const wasActive = activeTab.value?.id === tab.id
  const targets = [...tab.panes]
  const results = await Promise.all(targets.map(pane => terminals.close(pane.id).then(ok => ({ pane, ok }))))
  const remaining = results.filter(item => !item.ok).map(item => item.pane)
  if (remaining.length) {
    tab.panes = remaining
    tab.ratios = normalizeRatios([], remaining.length)
    if (!remaining.some(item => item.id === tab.focusedPaneId)) {
      tab.focusedPaneId = remaining[0]!.id
    }
    return
  }
  tabs.value = tabs.value.filter(item => item.id !== tab.id)
  if (!tabs.value.length) {
    open.value = false
    maximized.value = false
  } else if (wasActive) {
    const next = tabs.value[Math.min(Math.max(0, index), tabs.value.length - 1)]!
    selectTab(next)
  }
}

function onTerminalState(pane: GlobalTerminalPane, info: TerminalInfo) {
  if (info.cwd) pane.cwd = info.cwd
  pane.exited = info.state === 'exited'
  pane.exitCode = info.exitCode
}

let hydrating = false
let disposed = false
async function hydrate() {
  if (disposed || hydrating || !props.terminalAvailable || !window.desktop?.terminals) return
  hydrating = true
  try {
    const list = await window.desktop.terminals()
    if (disposed) return
    const byId = new Map(list.map(info => [info.id, info]))
    for (const pane of allPanes.value) {
      const state = stateOf(pane)
      if (!state.terminalId) continue
      const live = byId.get(state.terminalId)
      if (live) onTerminalState(pane, live)
      else if (state.status === 'ready') pane.exited = true
    }
    const settling = allPanes.value.some(pane => {
      const status = stateOf(pane).status
      return status === 'opening' || status === 'closing'
    })
    if (settling) return
    const owned = new Set(
      allPanes.value.map(pane => stateOf(pane).terminalId).filter((id): id is string => !!id),
    )
    for (const info of list) {
      if (info.state !== 'running' || owned.has(info.id)) continue
      const pane: GlobalTerminalPane = {
        id: crypto.randomUUID(),
        sessionId: info.sessionId,
        cwd: info.cwd,
        exited: false,
        exitCode: info.exitCode,
      }
      const tab: GlobalTerminalTab = {
        id: crypto.randomUUID(),
        panes: [pane],
        focusedPaneId: pane.id,
        ratios: [1],
      }
      tabs.value.push(tab)
      terminals.register({ tabId: pane.id, sessionId: info.sessionId, fresh: false }, info.id)
      owned.add(info.id)
      if (!activeTabId.value) activeTabId.value = tab.id
    }
  } catch {
    // Ignore transient offline errors during background hydration.
  } finally {
    hydrating = false
  }
}

async function openDock(fresh = false) {
  open.value = true
  error.value = ''
  if (fresh) {
    createPrimaryTab(true)
    return
  }
  if (!tabs.value.length) await hydrate()
  if (!tabs.value.length && props.available) {
    createPrimaryTab(false)
    return
  }
  const current = activeTab.value ?? tabs.value.at(-1)
  if (current) selectTab(current)
}

function toggle() {
  if (open.value) {
    open.value = false
    maximized.value = false
  } else {
    void openDock(false)
  }
}

function hide() {
  open.value = false
  maximized.value = false
}

function tabKey(event: KeyboardEvent, index: number) {
  if (!tabs.value.length) return
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault()
    const step = event.key === 'ArrowRight' ? 1 : -1
    selectTab(tabs.value[(index + step + tabs.value.length) % tabs.value.length]!, true)
  } else if (event.key === 'Delete') {
    event.preventDefault()
    void closeTab(tabs.value[index]!)
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    selectTab(tabs.value[event.key === 'Home' ? 0 : tabs.value.length - 1]!, true)
  }
}

let pointerId: number | null = null
let startY = 0
let startHeight = DEFAULT_HEIGHT
function maxHeight() {
  return Math.max(240, Math.round(window.innerHeight * 0.72))
}
function clampHeight(value: number) {
  return Math.round(Math.max(MIN_HEIGHT, Math.min(maxHeight(), value)))
}
function startResize(event: PointerEvent) {
  if (maximized.value || event.button !== 0 || !event.isPrimary || pointerId !== null) return
  event.preventDefault()
  pointerId = event.pointerId
  startY = event.clientY
  startHeight = height.value
  dragging.value = true
  setDragCursor(resizeCursorToken, 'row-resize')
  resizeHandle.value?.focus({ preventScroll: true })
  resizeHandle.value?.setPointerCapture(event.pointerId)
}
function moveResize(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  height.value = clampHeight(startHeight + (startY - event.clientY))
}
function finishResize() {
  const id = pointerId
  pointerId = null
  dragging.value = false
  setDragCursor(resizeCursorToken, null)
  if (id !== null && resizeHandle.value?.hasPointerCapture(id)) {
    resizeHandle.value.releasePointerCapture(id)
  }
}
function upResize(event: PointerEvent) {
  if (event.pointerId === pointerId) {
    moveResize(event)
    finishResize()
  }
}
function cancelResize() {
  if (pointerId !== null) height.value = startHeight
  finishResize()
}
function resizeKey(event: KeyboardEvent) {
  if (maximized.value) return
  if (event.key === 'Escape' && dragging.value) {
    event.preventDefault()
    event.stopPropagation()
    cancelResize()
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey || dragging.value) return
  const step = event.shiftKey ? 48 : 16
  if (event.key === 'ArrowUp') height.value = clampHeight(height.value + step)
  else if (event.key === 'ArrowDown') height.value = clampHeight(height.value - step)
  else if (event.key === 'Home') height.value = MIN_HEIGHT
  else if (event.key === 'End') height.value = maxHeight()
  else return
  event.preventDefault()
}

let splitPointerId: number | null = null
let splitTargetEl: HTMLElement | null = null
let splitTabRef: GlobalTerminalTab | null = null
let splitIndex = -1
let splitStartX = 0
let splitStartLeft = 0
let splitStartRight = 0

function startSplitResize(tab: GlobalTerminalTab, index: number, event: PointerEvent) {
  if (tab.panes.length <= 1 || event.button !== 0 || !event.isPrimary || splitPointerId !== null) return
  event.preventDefault()
  const ratios = normalizeRatios(tab.ratios, tab.panes.length)
  tab.ratios = ratios
  splitPointerId = event.pointerId
  splitTargetEl = event.currentTarget as HTMLElement
  splitTabRef = tab
  splitIndex = index
  splitStartX = event.clientX
  splitStartLeft = ratios[index]!
  splitStartRight = ratios[index + 1]!
  splitDraggingIndex.value = index
  setDragCursor(splitCursorToken, 'col-resize')
  splitTargetEl.focus({ preventScroll: true })
  splitTargetEl.setPointerCapture(event.pointerId)
}
function moveSplitResize(event: PointerEvent) {
  if (event.pointerId !== splitPointerId || !splitTabRef) return
  const width = bodyRef.value?.clientWidth ?? 0
  if (width <= 0) return
  const pairTotal = splitStartLeft + splitStartRight
  const minEach = Math.min(MIN_PANE_RATIO, pairTotal / 3)
  const delta = (event.clientX - splitStartX) / width
  const nextLeft = Math.max(minEach, Math.min(pairTotal - minEach, splitStartLeft + delta))
  const nextRatios = [...splitTabRef.ratios]
  nextRatios[splitIndex] = nextLeft
  nextRatios[splitIndex + 1] = pairTotal - nextLeft
  splitTabRef.ratios = nextRatios
}
function finishSplitResize() {
  const id = splitPointerId
  const el = splitTargetEl
  splitPointerId = null
  splitTargetEl = null
  splitTabRef = null
  splitIndex = -1
  splitDraggingIndex.value = null
  setDragCursor(splitCursorToken, null)
  if (id !== null && el?.hasPointerCapture(id)) {
    el.releasePointerCapture(id)
  }
}
function upSplitResize(event: PointerEvent) {
  if (event.pointerId === splitPointerId) {
    moveSplitResize(event)
    finishSplitResize()
  }
}
function cancelSplitResize() {
  if (splitPointerId !== null && splitTabRef && splitIndex >= 0) {
    const nextRatios = [...splitTabRef.ratios]
    nextRatios[splitIndex] = splitStartLeft
    nextRatios[splitIndex + 1] = splitStartRight
    splitTabRef.ratios = nextRatios
  }
  finishSplitResize()
}
function resetSplitRatios(tab: GlobalTerminalTab) {
  tab.ratios = normalizeRatios([], tab.panes.length)
}
function splitResizeKey(tab: GlobalTerminalTab, index: number, event: KeyboardEvent) {
  if (tab.panes.length <= 1) return
  if (event.key === 'Escape' && splitDraggingIndex.value !== null) {
    event.preventDefault()
    event.stopPropagation()
    cancelSplitResize()
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey || splitDraggingIndex.value !== null) return
  const ratios = normalizeRatios(tab.ratios, tab.panes.length)
  const left = ratios[index]!
  const right = ratios[index + 1]!
  const pairTotal = left + right
  const minEach = Math.min(MIN_PANE_RATIO, pairTotal / 3)
  const step = event.shiftKey ? 0.08 : 0.03
  let nextLeft = left
  if (event.key === 'ArrowLeft') nextLeft = Math.max(minEach, left - step)
  else if (event.key === 'ArrowRight') nextLeft = Math.min(pairTotal - minEach, left + step)
  else if (event.key === 'Home') nextLeft = minEach
  else if (event.key === 'End') nextLeft = pairTotal - minEach
  else return
  event.preventDefault()
  const nextRatios = [...ratios]
  nextRatios[index] = nextLeft
  nextRatios[index + 1] = pairTotal - nextLeft
  tab.ratios = nextRatios
}

watch(() => props.terminalAvailable, available => {
  if (available) {
    void hydrate()
    void refreshKnownWorktrees()
  }
}, { immediate: true })
watch(() => props.available, available => {
  if (!available) return
  void refreshKnownWorktrees()
  for (const pane of allPanes.value) {
    if (stateOf(pane).status === 'idle') void terminals.connect(pane.id)
  }
})
watch(() => props.snapshot, () => {
  if (props.terminalAvailable && allPanes.value.length) void hydrate()
})
watch(worktreeSignature, () => {
  if (props.available && (open.value || tabs.value.length > 0)) void refreshKnownWorktrees(true)
})
watch(open, isOpen => {
  if (isOpen && props.available) void refreshKnownWorktrees()
})

async function focusTerminalById(terminalId: string): Promise<boolean> {
  if (!terminalId) return false
  open.value = true
  error.value = ''
  const locate = () => {
    for (const tab of tabs.value) {
      const pane = tab.panes.find(item => stateOf(item).terminalId === terminalId)
      if (pane) return { tab, pane }
    }
    return null
  }
  let hit = locate()
  if (!hit) {
    await hydrate()
    hit = locate()
  }
  if (!hit) return false
  focusPane(hit.tab, hit.pane.id)
  selectTab(hit.tab)
  return true
}

async function runCommandInWorkspace(input: {
  workspaceId: string
  cwd: string
  command: string
  reusableTerminalIds?: readonly string[] | undefined
}): Promise<boolean> {
  const cmd = input.command.replace(/[\r\n]+/g, ' ').trim()
  if (!cmd || !props.available) return false
  open.value = true
  error.value = ''
  void refreshKnownWorktrees()
  if (!tabs.value.length) await hydrate()

  const reusable = new Set(input.reusableTerminalIds)
  const targetNorm = normalizePathKey(input.cwd)
  let targetTab: GlobalTerminalTab | undefined
  let targetPane: GlobalTerminalPane | undefined

  for (const tab of tabs.value) {
    if (isTabClosing(tab) || tabExited(tab)) continue
    for (const pane of tab.panes) {
      if (pane.exited || openErrorOf(pane)) continue
      const st = stateOf(pane)
      if (st.status !== 'ready' || !st.terminalId || !reusable.has(st.terminalId)) continue
      if (pane.sessionId === input.workspaceId && targetNorm && normalizePathKey(pane.cwd) === targetNorm) {
        targetTab = tab
        targetPane = pane
        break
      }
    }
    if (targetPane) break
  }

  if (!targetTab || !targetPane) {
    const created = createPane(true, { sessionId: input.workspaceId, cwd: input.cwd })
    if (!created) return false
    const tab: GlobalTerminalTab = {
      id: crypto.randomUUID(),
      panes: [created],
      focusedPaneId: created.id,
      ratios: [1],
    }
    tabs.value.push(tab)
    targetTab = tab
    targetPane = created
  }

  focusPane(targetTab, targetPane.id)
  selectTab(targetTab)
  await terminals.connect(targetPane.id)

  const readyState = stateOf(targetPane)
  if (readyState.status !== 'ready' || !readyState.terminalId || !window.desktop?.writeTerminal) {
    if (!error.value) error.value = readyState.status === 'error' ? readyState.error : t('终端尚未就绪，无法发送启动命令。')
    return false
  }

  try {
    await window.desktop.writeTerminal(targetPane.sessionId, readyState.terminalId, crypto.randomUUID(), `${cmd}\r`)
    void nextTick(() => panelRefs.get(targetPane!.id)?.focus())
    return true
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('发送启动命令失败。')
    return false
  }
}

const onWindowFocus = () => {
  if (props.terminalAvailable) void hydrate()
}
onMounted(() => {
  window.addEventListener('focus', onWindowFocus)
  if (typeof ResizeObserver !== 'undefined') {
    headerObserver = new ResizeObserver(updateHeaderLayout)
    if (headerRef.value) headerObserver.observe(headerRef.value)
    if (tabListRef.value) headerObserver.observe(tabListRef.value)
    if (actionsRef.value) headerObserver.observe(actionsRef.value)
  }
  void nextTick(updateHeaderLayout)
})
onUnmounted(() => {
  disposed = true
  finishResize()
  finishSplitResize()
  headerObserver?.disconnect()
  if (copiedCwdTimer) clearTimeout(copiedCwdTimer)
  window.removeEventListener('focus', onWindowFocus)
  terminals.dispose()
})

defineExpose({ open: openDock, toggle, create: () => void openDock(true), focusTerminalById, runCommandInWorkspace })
</script>

<template>
  <section
    v-show="open && !hidden"
    class="global-terminal-dock"
    :data-maximized="maximized || undefined"
    :data-resizing="dragging || undefined"
    :data-terminal-themed="!resolvedTerminalTheme.isAuto || undefined"
    :data-terminal-appearance="!resolvedTerminalTheme.isAuto ? resolvedTerminalTheme.chrome.appearance : undefined"
    :style="dockStyle"
    :aria-label="t('全局终端面板')"
    @keydown="dockKeydown"
  >
    <div
      v-if="!maximized"
      ref="resizeHandle"
      class="global-terminal-resize"
      role="separator"
      tabindex="0"
      :aria-label="t('调整终端面板高度')"
      aria-orientation="horizontal"
      :aria-valuemin="MIN_HEIGHT"
      :aria-valuemax="maxHeight()"
      :aria-valuenow="height"
      :aria-valuetext="t('{0} 像素', { 0: height })"
      :data-dragging="dragging || undefined"
      :aria-description="t('拖动调整终端高度，双击恢复默认')"
      @pointerdown="startResize"
      @pointermove="moveResize"
      @pointerup="upResize"
      @pointercancel="cancelResize"
      @lostpointercapture="finishResize"
      @keydown="resizeKey"
      @dblclick="height = DEFAULT_HEIGHT"
    />
    <header ref="headerRef" class="global-terminal-header">
      <BScrollArea ref="tabScroll" :label="t('全局终端标签栏')" orientation="horizontal" class="global-terminal-tab-scroll">
        <div ref="tabListRef" role="tablist" :aria-label="t('终端标签')" class="global-terminal-tab-list">
          <div
            v-for="(tab, index) in tabs"
            :key="tab.id"
            class="global-terminal-tab"
            :data-switchable="projectMenu.length > 1 || undefined"
            :data-active="tab.id === activeTab?.id || undefined"
            :data-closing="isTabClosing(tab) || undefined"
            :data-exited="tabExited(tab) || undefined"
          >
            <BButton
              :id="`global-terminal-tab-${tab.id}`"
              role="tab"
              :aria-controls="`global-terminal-group-${tab.id}`"
              :aria-selected="tab.id === activeTab?.id"
              :tabindex="tab.id === activeTab?.id ? 0 : -1"
              :aria-label="tabLabel(tab)"
              :aria-description="tabTooltip(tab)"
              variant="ghost"
              size="sm"
              @click="selectTab(tab)"
              @keydown="tabKey($event, index)"
            >
              <Terminal aria-hidden="true" />
              <span>{{ tabLabel(tab) }}</span>
              <span v-if="tab.panes.length > 1" class="global-terminal-tab-split-count" aria-hidden="true">· {{ tab.panes.length }}</span>
              <span v-else-if="tabExited(tab)" class="global-terminal-tab-exit" aria-hidden="true">{{ focusedPaneOf(tab)?.exitCode === 0 ? '✓' : '·' }}</span>
            </BButton>
            <BMenu
              v-if="projectMenu.length > 1"
              :items="projectMenu"
              align="start"
              class="global-terminal-project-menu"
              @close-auto-focus="onProjectMenuClose"
              @check="switchProjectTerminal"
              @select="switchProjectTerminal"
            >
              <BButton
                variant="ghost"
                size="sm"
                icon-only
                class="global-terminal-project-trigger"
                :aria-label="t('切换项目终端')"
                :tabindex="tab.id === activeTab?.id ? 0 : -1"
              ><ChevronDown aria-hidden="true" /></BButton>
              <template #item="{ item }">
                <span class="global-terminal-project-item">
                  <Terminal v-if="item.checked !== undefined" aria-hidden="true" />
                  <Plus v-else aria-hidden="true" />
                  <span>{{ item.label }}</span>
                </span>
              </template>
            </BMenu>
            <ActionButton
              variant="ghost"
              size="sm"
              icon-only
              :disabled="isTabClosing(tab)"
              :label="t('关闭终端 {0}', { 0: tabLabel(tab) })"
              :hint="tab.panes.length > 1 ? t('关闭此标签内全部终端') : t('关闭并结束终端')"
              :tabindex="tab.id === activeTab?.id ? 0 : -1"
              @click="closeTab(tab)"
            >
              <Loader2 v-if="isTabClosing(tab)" class="global-terminal-spin" aria-hidden="true" />
              <X v-else aria-hidden="true" />
            </ActionButton>
          </div>
        </div>
      </BScrollArea>
      <ActionButton
        variant="ghost"
        size="sm"
        icon-only
        :label="t('新建终端')"
        :hint="t('新建终端标签页')"
        :disabled="!available || runningCount >= 8"
        @click="createPrimaryTab(true)"
      >
        <Plus aria-hidden="true" />
      </ActionButton>
      <div v-if="showHeaderCwd" class="global-terminal-cwd-slot">
        <button
          type="button"
          class="global-terminal-cwd"
          :data-copied="copiedCwd || undefined"
          :style="{ maxWidth: `${cwdMaxWidth}px` }"
          :aria-label="copiedCwd ? t('已复制终端路径') : t('复制终端路径 {0}', { 0: activeCwd })"
          @mousedown.prevent
          @click="copyActiveCwd"
        >
          <Check v-if="copiedCwd" aria-hidden="true" class="global-terminal-cwd-icon" />
          <span class="global-terminal-cwd-text"><bdi>{{ compactCwd }}</bdi></span>
        </button>
      </div>
      <div ref="actionsRef" class="global-terminal-actions">
        <ActionButton
          variant="ghost"
          size="sm"
          icon-only
          class="global-terminal-split-btn"
          :label="t('在当前终端内分屏')"
          :hint="isMac ? t('在当前标签内左右分屏（⌘D）') : t('在当前标签内左右分屏（Ctrl+Shift+D）')"
          :disabled="!activeTab || !available || runningCount >= 8 || activeTab.panes.length >= MAX_PANES_PER_TAB"
          @mousedown.prevent
          @click="splitActiveTab"
        >
          <Columns2 aria-hidden="true" />
        </ActionButton>
        <ActionButton
          variant="ghost"
          size="sm"
          icon-only
          :label="t('搜索终端内容')"
          :hint="isMac ? t('搜索终端历史（⌘F）') : t('搜索终端历史（Ctrl+Shift+F）')"
          :disabled="!focusedPane"
          @mousedown.prevent
          @click="openActiveSearch"
        >
          <Search aria-hidden="true" />
        </ActionButton>
        <TerminalThemePicker variant="popover" :mode="effectiveTheme" />
        <ActionButton
          variant="ghost"
          size="sm"
          icon-only
          :label="maximized ? t('还原终端高度') : t('最大化终端')"
          @click="maximized = !maximized"
        >
          <Minimize2 v-if="maximized" aria-hidden="true" />
          <Maximize2 v-else aria-hidden="true" />
        </ActionButton>
        <ActionButton
          variant="ghost"
          size="sm"
          icon-only
          :label="t('隐藏终端')"
          :hint="t('隐藏终端（后台保持运行）')"
          shortcut="toggleTerminal"
          @click="hide"
        >
          <ChevronDown aria-hidden="true" />
        </ActionButton>
      </div>
    </header>
    <p v-if="error || closeError" role="alert" class="global-terminal-error">{{ error || closeError }}</p>
    <div ref="bodyRef" class="global-terminal-body">
      <template v-for="tab in tabs" :key="tab.id">
      <div
        v-if="open && !hidden && tab.id === activeTab?.id"
        :id="`global-terminal-group-${tab.id}`"
        role="tabpanel"
        :aria-labelledby="`global-terminal-tab-${tab.id}`"
        class="global-terminal-group"
        :data-split="tab.panes.length > 1 || undefined"
      >
        <template v-for="(pane, paneIndex) in tab.panes" :key="pane.id">
          <div
            v-if="paneIndex > 0"
            class="global-terminal-split-handle"
            role="separator"
            tabindex="0"
            :aria-label="t('调整左右终端分屏比例')"
            aria-orientation="vertical"
            :aria-valuemin="Math.round(MIN_PANE_RATIO * 100)"
            :aria-valuemax="Math.round((1 - MIN_PANE_RATIO) * 100)"
            :aria-valuenow="Math.round((tab.ratios[paneIndex - 1] ?? 0.5) * 100)"
            :data-dragging="splitDraggingIndex === paneIndex - 1 || undefined"
            :aria-description="t('拖动调整分屏宽度，双击恢复均分')"
            @pointerdown="startSplitResize(tab, paneIndex - 1, $event)"
            @pointermove="moveSplitResize"
            @pointerup="upSplitResize"
            @pointercancel="cancelSplitResize"
            @lostpointercapture="finishSplitResize"
            @keydown="splitResizeKey(tab, paneIndex - 1, $event)"
            @dblclick="resetSplitRatios(tab)"
          />
          <div
            class="global-terminal-pane"
            :data-pane-focused="tab.panes.length > 1 && pane.id === tab.focusedPaneId || undefined"
            :style="paneStyle(tab, paneIndex)"
            @mousedown.capture="focusPane(tab, pane.id)"
            @focusin="focusPane(tab, pane.id)"
          >
            <ActionButton
              v-if="tab.panes.length > 1"
              class="global-terminal-pane-close"
              variant="ghost"
              size="sm"
              icon-only
              :disabled="stateOf(pane).status === 'closing'"
              :label="t('关闭分屏 {0}', { 0: paneLabel(pane) })"
              :hint="t('关闭此分屏终端')"
              side="bottom"
              @mousedown.prevent
              @click="closePane(tab, pane)"
            >
              <Loader2 v-if="stateOf(pane).status === 'closing'" class="global-terminal-spin" aria-hidden="true" />
              <X v-else aria-hidden="true" />
            </ActionButton>
            <TerminalPanel
              :ref="el => setPanelRef(pane.id, el)"
              :session="contextFor(pane)"
              :auto-focus="tab.focusedPaneId === pane.id"
              :quote-session-id="quoteTarget(pane)"
              :effective-theme="effectiveTheme"
              :available="terminalAvailable"
              :can-create="available"
              :active="open && !hidden && tab.id === activeTab?.id"
              :terminal-id="stateOf(pane).terminalId ?? ''"
              :opening="stateOf(pane).status === 'opening'"
              :closing="stateOf(pane).status === 'closing'"
              :connection-error="openErrorOf(pane)"
              embedded
              hide-header
              @retry="reconnectPane(pane)"
              @quote="emit('quote', $event)"
              @state="onTerminalState(pane, $event)"
              @open-file="emit('openFile', $event)"
            />
          </div>
        </template>
      </div>
      </template>
      <div v-if="!tabs.length" class="global-terminal-empty">
        <EmptyStateIllustration scene="terminalEmpty" class="global-terminal-empty-illustration" />
        <p class="muted">{{ available ? t('还没有打开的终端。') : t('等待后台连接后可新建终端。') }}</p>
        <BButton v-if="available" size="sm" @click="createPrimaryTab(true)"><Plus aria-hidden="true" />{{ t('新建终端') }}</BButton>
      </div>
    </div>
  </section>
</template>

<style>
.global-terminal-dock {
  position: relative;
  grid-column: 2;
  grid-row: 2;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-top: 1px solid var(--au-line);
  background: var(--au-surface);
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.global-terminal-dock[data-terminal-themed] {
  --au-bg: var(--kona-terminal-header-bg);
  --au-surface: var(--kona-terminal-bg);
  --au-surface-muted: var(--kona-terminal-hover);
  --au-line: var(--kona-terminal-border);
  --au-text: var(--kona-terminal-fg);
  --au-text-secondary: var(--kona-terminal-muted);
  --au-text-tertiary: var(--kona-terminal-scrollbar);
  --au-accent: var(--kona-terminal-accent);
  --au-focus: var(--kona-terminal-accent);
  color: var(--kona-terminal-fg);
}
.global-terminal-dock[data-terminal-appearance='dark'] {
  color-scheme: dark;
}
.global-terminal-dock[data-terminal-appearance='light'] {
  color-scheme: light;
}
.global-terminal-dock[data-maximized] {
  grid-row: 1 / 3;
  height: 100%;
  border-top: 0;
  z-index: 6;
}
.global-terminal-resize {
  position: absolute;
  inset-inline: 0;
  top: -4px;
  height: 8px;
  z-index: 3;
  cursor: row-resize;
  touch-action: none;
  outline: none;
}
.global-terminal-resize::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 4px;
  height: 1px;
  background: transparent;
  pointer-events: none;
}
.global-terminal-resize:is(:hover, :focus-visible, [data-dragging])::after {
  background: var(--au-accent);
}
.global-terminal-resize:focus-visible::after {
  height: 2px;
}
.global-terminal-header {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  padding: 3px 8px;
  flex: none;
  border-bottom: 1px solid var(--au-line);
  background: var(--au-bg);
}
.global-terminal-tab-scroll {
  flex: 0 1 auto;
  min-width: 60px;
  max-width: calc(100% - 120px);
}
.global-terminal-tab-list {
  display: flex;
  align-items: center;
  gap: 3px;
  width: max-content;
}
.global-terminal-tab {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 96px;
  max-width: 260px;
  min-height: 28px;
  border-radius: var(--au-radius-small);
  transition: background-color var(--au-duration), color var(--au-duration);
}
.global-terminal-tab:not([data-active]):hover {
  background: var(--au-item-hover);
}
.global-terminal-tab[data-active] {
  background: var(--au-surface);
  box-shadow: inset 0 0 0 1px var(--au-line);
}
.global-terminal-tab[data-closing] {
  opacity: 0.65;
}
.global-terminal-tab > [role='tab'] {
  min-width: 0;
  width: 100%;
  flex: 1;
  gap: 6px;
  min-height: 28px;
  height: 28px;
  padding: 0 28px 0 8px;
  justify-content: flex-start;
  font-size: 12px;
  font-weight: 400;
  background: transparent;
}
.global-terminal-tab:not([data-exited]):hover > [role='tab'] {
  color: var(--au-text);
}
.global-terminal-tab[data-switchable] > [role='tab'] {
  padding-inline-end: 47px;
}
.global-terminal-project-item {
  display: flex;
  align-items: center;
  gap: 7px;
  max-width: min(320px, 72vw);
}
.global-terminal-project-item > svg {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--au-text-secondary);
}
.global-terminal-project-item > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.global-terminal-tab > [role='tab'].au-button[data-variant='ghost']:is(:hover, :active):not(:disabled) {
  background-color: transparent;
  transform: none;
}
.global-terminal-tab[data-active] > [role='tab'] {
  color: var(--au-text);
  font-weight: 500;
}
.global-terminal-tab[data-exited] > [role='tab'] {
  color: var(--au-text-tertiary);
}
.global-terminal-tab [role='tab'] > span:not(.global-terminal-tab-exit):not(.global-terminal-tab-split-count) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.global-terminal-tab-split-count,
.global-terminal-tab-exit {
  flex: none;
  font-size: 11px;
  color: var(--au-text-secondary);
  font-variant-numeric: tabular-nums;
}
.global-terminal-tab .lucide {
  width: 13px;
  height: 13px;
  flex: none;
}
.global-terminal-tab > button.au-button:not([role='tab']) {
  position: absolute;
  inset-inline-end: 4px;
  inset-block: 0;
  margin-block: auto;
  z-index: 1;
  min-width: 20px;
  width: 20px;
  min-height: 20px;
  height: 20px;
  padding: 0;
  border-radius: 999px;
  color: var(--au-text-secondary);
  opacity: 0;
}
.global-terminal-tab > button.global-terminal-project-trigger.au-button {
  inset-inline-end: 25px;
  border-radius: var(--au-radius-small);
}
.global-terminal-tab > button.au-button:not([role='tab']) .lucide {
  width: 12px;
  height: 12px;
}
.global-terminal-tab:is([data-active], [data-closing], :hover, :focus-within) > button.au-button:not([role='tab']),
.global-terminal-tab > .global-terminal-project-trigger[aria-expanded='true'] {
  opacity: 1;
}
.global-terminal-tab > button.au-button:not([role='tab'])[data-variant='ghost']:hover:not(:disabled) {
  background-color: color-mix(in srgb, var(--au-text) 10%, transparent);
  color: var(--au-text);
}
.global-terminal-tab > button.au-button:not([role='tab'])[data-variant='ghost']:active:not(:disabled) {
  background-color: color-mix(in srgb, var(--au-text) 16%, transparent);
  transform: none;
}
.global-terminal-header > button,
.global-terminal-actions > button {
  flex: none;
  min-width: 26px;
  width: 26px;
  min-height: 26px;
  height: 26px;
  padding: 0;
}
.global-terminal-header > button .lucide,
.global-terminal-actions > button .lucide {
  width: 14px;
  height: 14px;
}
.global-terminal-cwd-slot {
  display: flex;
  align-items: center;
  margin-left: auto;
  min-width: 0;
  flex: 0 1 auto;
}
.global-terminal-cwd-slot + .global-terminal-actions {
  margin-left: 0;
}
.global-terminal-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  flex: none;
}
.global-terminal-cwd {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  min-width: 0;
  margin-right: 4px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--au-radius-small);
  background: transparent;
  color: var(--au-text-secondary);
  font: 12px/1 var(--au-font-mono);
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.global-terminal-cwd:hover,
.global-terminal-cwd:focus-visible {
  background: var(--au-surface-muted);
  color: var(--au-text);
}
.global-terminal-cwd[data-copied] {
  color: var(--au-accent);
}
.global-terminal-cwd-icon {
  width: 12px;
  height: 12px;
  flex: none;
}
.global-terminal-cwd-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  direction: rtl;
  text-align: left;
}
.global-terminal-error {
  margin: 0;
  padding: 6px 12px;
  color: var(--au-danger);
  font-size: 12px;
  border-bottom: 1px solid var(--au-line);
  flex: none;
}
.global-terminal-body {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.global-terminal-group {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.global-terminal-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.global-terminal-group[data-split] > .global-terminal-pane::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 2px;
  z-index: 3;
  background: transparent;
  pointer-events: none;
  transition: background-color 140ms ease;
}
.global-terminal-group[data-split] > .global-terminal-pane[data-pane-focused]::before {
  background: var(--au-accent);
}
.global-terminal-pane-close.au-button {
  position: absolute;
  top: 6px;
  right: 8px;
  z-index: 3;
  min-width: 22px;
  width: 22px;
  min-height: 22px;
  height: 22px;
  padding: 0;
  opacity: 0;
  color: var(--au-text-secondary);
  background: color-mix(in srgb, var(--au-surface) 84%, transparent);
  transition: opacity 120ms ease, background-color 120ms ease, color 120ms ease;
}
.global-terminal-pane-close.au-button .lucide {
  width: 12px;
  height: 12px;
}
.global-terminal-pane:is(:hover, :focus-within) > .global-terminal-pane-close.au-button {
  opacity: 1;
}
.global-terminal-split-handle {
  position: relative;
  flex: none;
  width: 1px;
  background: var(--au-line);
  cursor: col-resize;
  touch-action: none;
  outline: none;
  z-index: 4;
}
.global-terminal-split-handle::before {
  content: '';
  position: absolute;
  inset-block: 0;
  left: -3px;
  right: -3px;
}
.global-terminal-split-handle::after {
  content: '';
  position: absolute;
  inset-block: 0;
  left: 0;
  width: 1px;
  background: transparent;
  pointer-events: none;
}
.global-terminal-split-handle:is(:hover, :focus-visible, [data-dragging])::after {
  background: var(--au-accent);
}
.global-terminal-split-handle:focus-visible::after {
  width: 2px;
  left: -0.5px;
}
@media (forced-colors: active) {
  .global-terminal-split-handle:is(:hover, :focus-visible, [data-dragging])::after {
    background: Highlight;
  }
}
.global-terminal-spin {
  animation: global-terminal-spin 0.8s linear infinite;
}
@keyframes global-terminal-spin {
  to { transform: rotate(360deg); }
}
.global-terminal-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 16px;
}
.global-terminal-empty p {
  margin: 0;
}
.global-terminal-empty-illustration {
  --empty-state-illustration-width: clamp(82px, 14dvh, 116px);
}
@media (max-width: 1050px) {
  .global-terminal-dock {
    grid-column: 1 / -1;
  }
}
@media (max-width: 767px) {
  .global-terminal-dock:not([data-maximized]) {
    max-height: 55dvh;
  }
  .global-terminal-tab > button.au-button:not([role='tab']) {
    opacity: 1;
  }
  .global-terminal-split-btn,
  .global-terminal-split-handle,
  .global-terminal-pane-close.au-button {
    display: none;
  }
  .global-terminal-group[data-split] > .global-terminal-pane:not([data-pane-focused]) {
    display: none;
  }
  .global-terminal-group[data-split] > .global-terminal-pane[data-pane-focused] {
    flex: 1 1 auto !important;
  }
  .global-terminal-group[data-split] > .global-terminal-pane::before {
    display: none;
  }
}
@media (forced-colors: active) {
  .global-terminal-resize:is(:hover, :focus-visible, [data-dragging])::after,
  .global-terminal-split-handle:is(:hover, :focus-visible, [data-dragging])::after {
    background: Highlight;
  }
}
</style>
