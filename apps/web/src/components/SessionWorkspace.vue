<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import type { PlanDraftReference, PlanFeedback } from '../plan-feedback'
import type { ReviewDraftReference, ReviewFeedback } from '../diff-review'
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { BButton, BContextMenu, BMenu, BScrollArea, type MenuEntry } from '@buddy-ui/vue'
import { ArrowRightToLine, ChevronDown, CircleX, Copy, CopyPlus, Ellipsis, File, FolderOpen, GitCompare, Globe, Image as ImageIcon, Maximize2, Minimize2, Minus, PanelRight, PictureInPicture2, PlugZap, Plus, RefreshCw, Sparkles, Terminal, Trash2, X } from '@lucide/vue'
import WorkspaceToggle from './WorkspaceToggle.vue'
import WorkspaceNewTab from './WorkspaceNewTab.vue'
import FloatingWorkspaceWindow from './FloatingWorkspaceWindow.vue'
import type { FloatingWorkspaceSummary } from '../floating-workspace'
import { useAppToast } from '../toast'
import { workspaceFolderName, workspaceTabKind, workspaceTabLabels as labels, type WorkspaceTab, type WorkspaceTabKind, type WorkspaceTabBase } from '../workspace-tabs'
import { WorkspaceBrowsers } from '../workspace-browsers'
import type { ChatItem, Project, Session, Snapshot } from '@kona/shared/protocol'
import { projectWorkspace, workspaceProjectId } from '@kona/shared/workspace'
import { dirtyFiles, invalidateWorkspaceFiles } from '../file-drafts'
import type { Task } from '@kona/shared/tasks'
import type { RunResultTarget } from '@kona/shared/run-results'
import FilePanel from './FilePanel.vue'
import { gitChangeScope, type ChangeScope } from '../change-workspace'
import { recentTurnChanges } from '../turn-file-changes'
import AgentCapabilitiesPanel from './AgentCapabilitiesPanel.vue'
import ImageViewer from './ImageViewer.vue'
import { imageName, imageSource, type ViewerImage } from '../image-viewer'

const BrowserPanel = defineAsyncComponent(() => import('./BrowserPanel.vue'))
const WorkspacePanel = defineAsyncComponent(() => import('./WorkspacePanel.vue'))
const GitPanel = defineAsyncComponent(() => import('./GitPanel.vue'))
const GitComparePanel = defineAsyncComponent(() => import('./GitComparePanel.vue'))
const TurnChangesPanel = defineAsyncComponent(() => import('./TurnChangesPanel.vue'))
const GitHistoryPanel = defineAsyncComponent(() => import('./GitHistoryPanel.vue'))
const TaskDetails = defineAsyncComponent(() => import('./TaskDetails.vue'))
const SessionResults = defineAsyncComponent(() => import('./SessionResults.vue'))
const ProjectResults = defineAsyncComponent(() => import('./ProjectResults.vue'))

const props = defineProps<{ open: boolean; view: string; expandable: boolean; expanded?: boolean; floatingHidden?: boolean; overlayContext?: { title: string; project?: string; agentId?: string } | null; session: Session | null; project: Project | null; chooseProject: () => Promise<Project | undefined>; task: Task | null; snapshot: Snapshot; items: ChatItem[]; turnRefreshing?: boolean; available: boolean; terminalAvailable?: boolean; draftReference: PlanDraftReference | null; reviewReference: ReviewDraftReference | null; sentReviewTarget: { id: string } | null; resultTarget?: RunResultTarget | null }>()
const emit = defineEmits<{
  'update:open': [value: boolean]; 'update:view': [value: string]; 'update:expanded': [value: boolean]; floatingChange: [value: FloatingWorkspaceSummary]
  feedback: [value: { sessionId: string; text: string }]; openResult: [sessionId: string, runId: string]; browserReference: [text: string]; browserCapture: [image: import('@kona/shared/browser').BrowserCapture]
  reviewFeedback: [value: ReviewFeedback]; clearReviewReference: []; refreshTurn: []; openTerminal: [fresh?: boolean]
  openSession: [id: string]; continueSession: [id: string]; execute: [task: Task]; reviewFiles: [id: string]; planFeedback: [value: PlanFeedback]; returnToDraft: []; taskFeedback: [value: { sessionId: string; text: string }]
}>()
const toast = useAppToast()
const tabs = ref<WorkspaceTab[]>([]), activeIds = reactive<Record<string, string>>({}), error = ref('')
const floatingIds = ref<string[]>([]), floatingActiveId = ref(''), floatingOpen = ref(false), floatingError = ref('')
const floatingIdSet = computed(() => new Set(floatingIds.value))
const floatingHostEl = ref<HTMLElement | null>(null)
const floatingWindowRef = ref<InstanceType<typeof FloatingWorkspaceWindow>>()
const floatingBodyEl = computed(() => floatingWindowRef.value?.bodyEl ?? null)
const directories = computed(() => {
  const list = [...props.snapshot.sessions, ...props.snapshot.projects.map(projectWorkspace)]
  const seen = new Set(list.map(item => item.id))
  for (const project of chosenProjects.values()) {
    const context = projectWorkspace(project)
    if (!seen.has(context.id)) list.push(context)
  }
  return list
})
const chosenProjects = reactive(new Map<string, Project>())
const allProjects = computed(() => {
  const list = [...props.snapshot.projects]
  const seen = new Set(list.map(item => item.id))
  for (const project of chosenProjects.values()) {
    if (!seen.has(project.id)) list.push(project)
  }
  return list
})
const directory = computed(() => props.session ?? (props.project ? projectWorkspace(props.project) : null))
const scope = computed(() => directory.value?.id ?? 'welcome')
const turnFiles = computed(() => props.session ? recentTurnChanges(props.items, props.session.cwd) : [])
const visibleTabs = computed(() => tabs.value.filter(tab => tab.scope === scope.value && !floatingIdSet.value.has(tab.id)))
const floatingTabs = computed(() => floatingIds.value.map(id => tabs.value.find(tab => tab.id === id)).filter((tab): tab is WorkspaceTab => Boolean(tab)))
const MAX_MOUNTED_PANES = 4
const MAX_REMEMBERED_SESSIONS = 6
const mountedTabOrder = ref<string[]>([])
const dirtySessionIds = computed(() => new Set(dirtyFiles.value.map(draft => draft.sessionId)))
const nonBrowserTabs = computed(() => tabs.value.filter(tab => tab.kind !== 'browser'))
const hasBrowserTabs = computed(() => tabs.value.some(tab => tab.kind === 'browser'))
const active = computed(() => visibleTabs.value.find(tab => tab.id === activeIds[scope.value]))
const floatingActive = computed(() => floatingTabs.value.find(tab => tab.id === floatingActiveId.value) ?? floatingTabs.value[0])
const floatingVisible = computed(() => floatingOpen.value && floatingTabs.value.length > 0 && !props.floatingHidden)
const activeBrowserId = computed(() => active.value?.kind === 'browser' ? active.value.browserId : null)
function touchMountedTab(id: string | undefined) {
  if (!id) return
  const next = [id, ...mountedTabOrder.value.filter(item => item !== id)].slice(0, MAX_MOUNTED_PANES)
  mountedTabOrder.value = next
}
watch(() => [props.open, active.value?.id, floatingVisible.value, floatingActive.value?.id] as const, ([open, activeId, floatOpen, floatId]) => {
  if (open && activeId && active.value?.kind !== 'browser') touchMountedTab(activeId)
  if (floatOpen && floatId && floatingActive.value?.kind !== 'browser') touchMountedTab(floatId)
}, { immediate: true })
watch(tabs, list => {
  const valid = new Set(list.map(tab => tab.id))
  const pruned = mountedTabOrder.value.filter(id => valid.has(id))
  if (pruned.length !== mountedTabOrder.value.length) mountedTabOrder.value = pruned
})
const mountedNonBrowserTabs = computed(() => {
  const mounted = new Set(mountedTabOrder.value)
  if (props.open && active.value && active.value.kind !== 'browser') mounted.add(active.value.id)
  if (floatingVisible.value && floatingActive.value && floatingActive.value.kind !== 'browser') mounted.add(floatingActive.value.id)
  return nonBrowserTabs.value.filter(tab =>
    mounted.has(tab.id) || (tab.kind === 'files' && dirtySessionIds.value.has(directoryFor(tab)?.id ?? tab.scope)),
  )
})
const tabScroll = ref<InstanceType<typeof BScrollArea>>()
let tabObserver: ResizeObserver | undefined, tabFrame = 0, tabWidth = 0
function revealTab() { document.getElementById(`workspace-tab-${active.value?.id}`)?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
const capabilityPanels = new Map<string, InstanceType<typeof AgentCapabilitiesPanel>>()
const filePanels = new Map<string, InstanceType<typeof FilePanel>>()
const closeError = computed(() =>
  active.value?.kind === 'browser' ? browserState.errors.get(active.value.id) ?? '' : '',
)
const rememberedItems = new Map<string, ChatItem[]>()
const lastViews = new Map<string, string>()
watch(() => props.items, items => {
  const id = props.session?.id
  if (!id) return
  rememberedItems.delete(id)
  rememberedItems.set(id, items)
  while (rememberedItems.size > MAX_REMEMBERED_SESSIONS) {
    const oldest = rememberedItems.keys().next().value
    if (oldest !== undefined) rememberedItems.delete(oldest)
  }
}, { immediate: true })
watch(() => props.snapshot.sessions, sessions => {
  const valid = new Set(sessions.map(session => session.id))
  for (const id of rememberedItems.keys()) if (!valid.has(id)) rememberedItems.delete(id)
})
function sessionFor(tab: WorkspaceTab) { return props.snapshot.sessions.find(session => session.id === tab.scope) ?? tab.session }
function originDirectoryFor(tab: WorkspaceTab) { return directories.value.find(context => context.id === tab.scope) ?? tab.session }
function projectById(id: string | null | undefined) {
  if (!id) return null
  return props.snapshot.projects.find(project => project.id === id) ?? chosenProjects.get(id) ?? null
}
function tabProjectOverride(tab: WorkspaceTab): string | null {
  return tab.kind === 'files' || tab.kind === 'changes' ? (tab.targetProjectId ?? null) : null
}
function directoryFor(tab: WorkspaceTab) {
  const override = tabProjectOverride(tab)
  if (override) {
    const target = projectById(override)
    if (target) return projectWorkspace(target)
  }
  return originDirectoryFor(tab)
}
function fileStorageKey(tab: Extract<WorkspaceTab, { kind: 'files' }>) {
  if (!tab.targetProjectId) return tab.storageKey ?? tab.scope
  const baseKey = `project:${tab.targetProjectId}`
  const separate = tabs.value.some(item => item.id !== tab.id && item.kind === 'files' && item.targetProjectId === tab.targetProjectId)
  return separate ? `${baseKey}:${tab.id}` : baseKey
}
function originProjectIdFor(tab: WorkspaceTab): string | null {
  const originSession = sessionFor(tab)
  if (originSession) return props.snapshot.projects.some(item => item.id === originSession.projectId) ? originSession.projectId : null
  return workspaceProjectId(tab.scope)
}
function defaultTabTitle(tab: Extract<WorkspaceTab, { kind: 'files' | 'changes' }>) {
  const origin = originDirectoryFor(tab)
  return tab.kind === 'files' ? workspaceFolderName(origin?.cwd ?? '') : labels.changes
}
function tabTitleForProject(kind: 'files' | 'changes', project: Project | null, fallbackCwd = '') {
  if (kind === 'files') return workspaceFolderName(project?.path ?? fallbackCwd)
  return project ? `${labels.changes} · ${project.name}` : labels.changes
}
function canSwitchTabProject(tab: WorkspaceTab) {
  if (tab.kind !== 'files' && tab.kind !== 'changes') return false
  return allProjects.value.length > 0 || Boolean(window.desktop?.chooseProject)
}
function tabProjectMenuItems(tab: WorkspaceTab): MenuEntry[] {
  if (tab.kind !== 'files' && tab.kind !== 'changes') return []
  const items: MenuEntry[] = []
  const origin = originDirectoryFor(tab)
  const originSession = sessionFor(tab)
  const originProjectId = originProjectIdFor(tab)
  const override = tab.targetProjectId ?? null
  const showOriginItem = Boolean(origin && (originSession?.worktree || !originProjectId))
  if (showOriginItem && origin) {
    const folder = workspaceFolderName(origin.cwd)
    items.push({
      id: 'project:origin',
      label: originSession?.worktree ? `${folder} · worktree` : folder,
      checked: !override,
    })
  }
  allProjects.value.forEach((project, idx) => {
    const selected = showOriginItem
      ? override === project.id
      : (override ?? originProjectId) === project.id
    items.push({
      id: `project:${project.id}`,
      label: project.name,
      checked: selected,
      ...(idx === 0 && showOriginItem ? { separatorBefore: true } : {}),
    })
  })
  if (window.desktop?.chooseProject) {
    items.push({
      id: 'project:choose',
      label: `${t('选择项目文件夹')}…`,
      ...(items.length > 0 ? { separatorBefore: true } : {}),
    })
  }
  return items
}
async function switchTabProject(tab: WorkspaceTab, actionId: string) {
  if (tab.kind !== 'files' && tab.kind !== 'changes') return
  const floating = isFloating(tab)
  const setErr = (msg: string) => {
    if (floating) floatingError.value = msg
    else error.value = msg
  }
  setErr('')
  if (tab.kind === 'files' && filePanels.get(tab.id)?.canClose() === false) {
    if (floating) { floatingOpen.value = true; selectFloating(tab, true) }
    else select(tab, true)
    setErr(t('此标签有未保存修改，请先保存或放弃修改。'))
    return
  }
  if (actionId === 'project:origin') {
    tab.targetProjectId = null
    tab.title = defaultTabTitle(tab)
    if (tab.kind === 'files') tab.fileTarget = null
    else tab.changeTarget = null
    if (floating) selectFloating(tab)
    else select(tab)
    return
  }
  let targetProject: Project | null = null
  if (actionId === 'project:choose') {
    if (!window.desktop?.chooseProject || choosingProject) return
    choosingProject = true
    try {
      const path = await window.desktop.chooseProject()
      if (!path || disposed || !tabs.value.some(item => item.id === tab.id)) return
      targetProject = await window.desktop.addProject(path)
      if (!targetProject || disposed || !tabs.value.some(item => item.id === tab.id)) return
      chosenProjects.set(targetProject.id, targetProject)
    } catch (cause) {
      if (!disposed) {
        setErr(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('无法打开项目文件夹。'))
      }
      return
    } finally { choosingProject = false }
  } else if (actionId.startsWith('project:')) {
    targetProject = projectById(actionId.slice('project:'.length))
  }
  if (!targetProject) return
  const originSession = sessionFor(tab)
  const originProjectId = originProjectIdFor(tab)
  const matchesOrigin = !originSession?.worktree && originProjectId === targetProject.id
  tab.targetProjectId = matchesOrigin ? null : targetProject.id
  tab.title = matchesOrigin
    ? defaultTabTitle(tab)
    : tabTitleForProject(tab.kind, targetProject)
  if (tab.kind === 'files') {
    tab.fileTarget = null
  } else {
    tab.changeTarget = null
    if (tab.targetProjectId && tab.mode === 'turn') tab.mode = 'working'
  }
  if (floating) selectFloating(tab)
  else select(tab)
}
watch(() => props.snapshot.projects, projects => {
  const known = new Set(projects.map(project => project.id))
  for (const id of [...chosenProjects.keys()]) {
    if (known.has(id)) chosenProjects.delete(id)
  }
  for (const tab of tabs.value) {
    if ((tab.kind === 'files' || tab.kind === 'changes') && tab.targetProjectId && !known.has(tab.targetProjectId) && !chosenProjects.has(tab.targetProjectId)) {
      tab.targetProjectId = null
      tab.title = defaultTabTitle(tab)
      if (tab.kind === 'files') tab.fileTarget = null
      else tab.changeTarget = null
    }
  }
})
function taskFor(tab: WorkspaceTab) { return tab.scope === scope.value ? props.task : props.snapshot.tasks?.find(task => task.sessionIds.includes(tab.scope)) ?? null }
function isFloating(tab: WorkspaceTab) { return floatingIdSet.value.has(tab.id) }
function canFloatTab(tab: WorkspaceTab) { return tab.kind !== 'browser' }
function isPaneVisible(tab: WorkspaceTab) {
  if (isFloating(tab)) return tab.id === floatingActive.value?.id
  return tab.id === active.value?.id
}
function isActive(tab: WorkspaceTab) {
  if (isFloating(tab)) return floatingVisible.value && tab.id === floatingActive.value?.id
  return props.open && tab.id === active.value?.id
}
function tabTooltip(tab: WorkspaceTab) {
  if (tab.kind === 'files') return directoryFor(tab)?.cwd ?? tab.title
  if (tab.kind === 'changes') {
    const cwd = directoryFor(tab)?.cwd
    return cwd ? `${tab.title} · ${cwd}` : tab.title
  }
  return tab.title
}
function tabOriginLabel(tab: WorkspaceTab) {
  const originSession = sessionFor(tab)
  if (originSession) return originSession.title || t('未命名会话')
  const projectId = workspaceProjectId(tab.scope)
  const originProject = projectId ? props.snapshot.projects.find(item => item.id === projectId) : undefined
  if (originProject) return originProject.name
  return t('工作区')
}
const floatingOriginContext = computed<{ title: string; project?: string; agentId?: string } | null>(() => {
  const tab = floatingActive.value
  if (!tab || tab.scope === scope.value || tab.kind === 'skills' || tab.kind === 'mcp') return null
  const originSession = sessionFor(tab)
  if (originSession) {
    const project = props.snapshot.projects.find(item => item.id === originSession.projectId)
    return {
      title: originSession.title || t('未命名会话'),
      ...(project ? { project: project.name } : {}),
      agentId: originSession.agentId,
    }
  }
  const projectId = workspaceProjectId(tab.scope)
  const originProject = projectId ? props.snapshot.projects.find(item => item.id === projectId) : undefined
  if (originProject) return { title: originProject.name }
  return null
})
const floatingSummary = computed<FloatingWorkspaceSummary>(() => ({
  count: floatingTabs.value.length,
  open: floatingVisible.value,
  activeTitle: floatingActive.value?.title ?? '',
  activeKind: floatingActive.value?.kind ?? null,
  items: floatingTabs.value.map(tab => {
    const tip = tabTooltip(tab)
    return {
      id: tab.id,
      title: tab.title,
      kind: tab.kind,
      active: tab.id === floatingActive.value?.id,
      ...(tip && tip !== tab.title ? { tooltip: tip } : {}),
    }
  }),
}))
watch(floatingSummary, value => emit('floatingChange', value), { immediate: true, deep: true })
function icon(kind: WorkspaceTabKind) { return kind === 'files' ? FolderOpen : kind === 'image' ? ImageIcon : kind === 'browser' ? Globe : kind === 'terminal' ? Terminal : kind === 'skills' ? Sparkles : kind === 'mcp' ? PlugZap : kind === 'changes' ? GitCompare : kind === 'new' ? Plus : File }
function focusLauncher(tab: WorkspaceTab) {
  void nextTick(() => {
    const field = document.getElementById(`workspace-pane-${tab.id}`)?.querySelector('input')
    field?.focus(); field?.select()
  })
}
function newTab(focusInput = false) {
  if (visibleTabs.value.length >= 24) { error.value = t('已有 24 个标签页，请先关闭部分标签。'); return }
  const tab: WorkspaceTab = { id: crypto.randomUUID(), scope: scope.value, kind: 'new', title: labels.new!, session: props.session }
  tabs.value.push(tab); select(tab)
  if (focusInput) focusLauncher(tab)
  return tabs.value.find(item => item.id === tab.id)!
}
function newFloatingTab(focusInput = false, originScope = scope.value, originSession = props.session) {
  if (floatingTabs.value.length >= 24) { floatingError.value = t('已有 24 个悬浮标签页，请先关闭部分标签。'); return }
  const tab: WorkspaceTab = { id: crypto.randomUUID(), scope: originScope, kind: 'new', title: labels.new!, session: originSession }
  tabs.value.push(tab)
  floatingIds.value = [...floatingIds.value, tab.id]
  floatingOpen.value = true
  selectFloating(tab)
  if (focusInput) focusLauncher(tab)
  return tabs.value.find(item => item.id === tab.id)!
}
function selectFloating(tab: WorkspaceTab, focus = false) {
  floatingActiveId.value = tab.id
  floatingError.value = ''
  void nextTick(() => {
    floatingWindowRef.value?.revealActiveTab()
    if (focus) floatingWindowRef.value?.focusActiveTab()
  })
}
function floatTab(tab: WorkspaceTab) {
  if (!floatingHostEl.value) floatingHostEl.value = document.getElementById('floating-workspace-host')
  if (!canFloatTab(tab) || isFloating(tab) || !floatingBodyEl.value) return
  if (floatingTabs.value.length >= 24) { error.value = t('已有 24 个悬浮标签页，请先关闭部分标签。'); return }
  const siblings = tabs.value.filter(item => item.scope === tab.scope && !floatingIdSet.value.has(item.id))
  const at = siblings.indexOf(tab)
  const wasActive = activeIds[tab.scope] === tab.id
  floatingIds.value = [...floatingIds.value, tab.id]
  floatingActiveId.value = tab.id
  floatingOpen.value = true
  error.value = ''
  floatingError.value = ''
  const remaining = siblings.filter(item => item.id !== tab.id)
  if (!remaining.length) {
    delete activeIds[tab.scope]
    if (tab.scope === scope.value) emit('update:open', false)
  } else if (wasActive) {
    const next = remaining[Math.min(at, remaining.length - 1)]!
    if (tab.scope === scope.value) select(next)
    else activeIds[tab.scope] = next.id
  }
  void nextTick(() => floatingWindowRef.value?.revealActiveTab())
}
function dockTab(tab: WorkspaceTab, reveal = true) {
  if (!isFloating(tab)) return
  const at = floatingIds.value.indexOf(tab.id)
  const wasActive = floatingActive.value?.id === tab.id
  floatingIds.value = floatingIds.value.filter(id => id !== tab.id)
  floatingError.value = ''
  if (!floatingIds.value.length) {
    floatingActiveId.value = ''
    floatingOpen.value = false
  } else if (wasActive) {
    floatingActiveId.value = floatingIds.value[Math.min(at, floatingIds.value.length - 1)] ?? ''
  }
  if (tab.scope === scope.value) {
    if (reveal) emit('update:open', true)
    select(tab, reveal)
  } else {
    activeIds[tab.scope] = tab.id
    if (reveal) {
      toast.notify({ title: t('已停靠回「{0}」工作区', { 0: tabOriginLabel(tab) }), duration: 2200 })
    }
  }
}
function dockAllFloating() {
  if (!floatingTabs.value.length) return
  const current = floatingActive.value
  const all = [...floatingTabs.value]
  floatingIds.value = []
  floatingActiveId.value = ''
  floatingOpen.value = false
  floatingError.value = ''
  for (const tab of all) activeIds[tab.scope] = tab.id
  if (current) activeIds[current.scope] = current.id
  const matchCurrentScope = current && current.scope === scope.value
    ? current
    : all.find(tab => tab.scope === scope.value)
  if (matchCurrentScope) {
    emit('update:open', true)
    select(matchCurrentScope, true)
  } else {
    toast.notify({ title: t('已将全部标签停靠回对应工作区'), duration: 2200 })
  }
}
function setFloatingOpen(open: boolean) {
  if (!floatingTabs.value.length) { floatingOpen.value = false; return }
  floatingOpen.value = open
  if (open && !floatingActive.value && floatingTabs.value[0]) {
    floatingActiveId.value = floatingTabs.value[0].id
  }
}
function toggleFloating() {
  setFloatingOpen(!floatingOpen.value)
}
function openFloatingTab(tabId: string) {
  const tab = floatingTabs.value.find(item => item.id === tabId)
  if (!tab) return
  floatingOpen.value = true
  selectFloating(tab, true)
}
function searchFiles() {
  const launcher = active.value?.kind === 'new' ? active.value : visibleTabs.value.find(tab => tab.kind === 'new')
  if (!launcher) { newTab(true); return }
  select(launcher); focusLauncher(launcher)
}
async function searchText(inFloating = false) {
  if (inFloating) {
    const tab = floatingActive.value?.kind === 'files'
      ? floatingActive.value
      : floatingTabs.value.find(item => item.kind === 'files')
    if (tab) {
      if (floatingActive.value?.id !== tab.id) selectFloating(tab)
      await nextTick()
      await filePanels.get(tab.id)?.openProjectSearch()
      return
    }
  }
  openView('files')
  await nextTick()
  const tab = active.value?.kind === 'files' ? active.value : lastTab('files')
  if (tab) {
    if (active.value?.id !== tab.id) select(tab)
    await nextTick()
    await filePanels.get(tab.id)?.openProjectSearch()
  }
}
function viewFor(tab: WorkspaceTab) {
  if (tab.kind !== 'changes') return tab.kind
  return tab.mode === 'history' ? 'history' : tab.mode !== 'session' ? 'commit' : 'changes'
}
function select(tab: WorkspaceTab, focus = false) {
  activeIds[tab.scope] = tab.id
  lastViews.set(`${tab.scope}:${tab.kind}`, tab.id)
  if (tab.scope === scope.value) emit('update:view', viewFor(tab))
  error.value = ''
  void nextTick(() => {
    const element = document.getElementById(`workspace-tab-${tab.id}`)
    element?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (focus) element?.focus()
  })
}
watch(scope, (next, previous) => {
  // Keep the pending launcher (including its search text) when the first folder is chosen.
  if (previous === 'welcome' && workspaceProjectId(next) !== null && !visibleTabs.value.length) {
    for (const tab of tabs.value.filter(tab => tab.scope === previous)) {
      tab.scope = next
      const key = `${previous}:${tab.kind}`
      if (lastViews.get(key) === tab.id) { lastViews.delete(key); lastViews.set(`${next}:${tab.kind}`, tab.id) }
    }
    if (activeIds[previous]) { activeIds[next] = activeIds[previous]; delete activeIds[previous] }
  }
  if (!visibleTabs.value.length) newTab()
  else select(active.value ?? visibleTabs.value[0]!)
}, { immediate: true })
watch(() => props.open, open => {
  if (open && !visibleTabs.value.length) newTab()
})
const viewMenu = computed(() => Object.entries(labels).filter(([kind]) => !['new', 'image', 'skills', 'mcp'].includes(kind) && (kind !== 'task' || props.task)).map(([id, label]) => ({ id, label })))
function replaceTab(tab: WorkspaceTab, value: WorkspaceTab): WorkspaceTab {
  const index = tabs.value.findIndex(item => item.id === tab.id)
  if (index >= 0) tabs.value[index] = value
  return tabs.value[index] ?? value
}
function content(view: string, target?: WorkspaceTab, path?: string, source?: 'results' | 'changes', asFloating = false, targetProjectId?: string | null) {
  const kind = view === 'commit' || view === 'history' ? 'changes' : view
  if (kind === 'terminal') { emit('openTerminal', true); return }
  const targetFloating = asFloating || (!!target && isFloating(target))
  const resolvedProjectId = targetProjectId !== undefined ? targetProjectId : (target ? tabProjectOverride(target) : null)
  const overrideProject = resolvedProjectId ? projectById(resolvedProjectId) : null
  const originDirectory = overrideProject
    ? projectWorkspace(overrideProject)
    : (target ? (directoryFor(target) ?? directory.value) : directory.value)
  const originTask = target ? taskFor(target) : props.task
  if (!workspaceTabKind(kind) || kind === 'image' || kind === 'task' && !originTask || !originDirectory && !['browser', 'new', 'skills', 'mcp'].includes(kind)) return
  const empty = target?.kind === 'new'
    ? target
    : targetFloating
      ? newFloatingTab(false, target?.scope ?? scope.value, target?.session ?? props.session)
      : newTab()
  if (!empty) return
  const base: WorkspaceTabBase = { id: empty.id, scope: empty.scope, title: labels[kind], session: empty.session }
  let value: WorkspaceTab
  if (kind === 'files') {
    const separate = tabs.value.some(item => item.id !== empty.id && item.scope === empty.scope && item.kind === 'files' && !item.targetProjectId)
    value = {
      ...base,
      kind,
      title: tabTitleForProject('files', overrideProject, originDirectory!.cwd),
      fileTarget: path ? { path, source } : null,
      storageKey: separate ? `${empty.scope}:${empty.id}` : empty.scope,
      ...(overrideProject ? { targetProjectId: overrideProject.id } : {}),
    }
  } else if (kind === 'browser') value = { ...base, kind, browserId: null }
  else if (kind === 'changes') value = {
    ...base,
    kind,
    title: tabTitleForProject('changes', overrideProject),
    mode: view === 'history' ? 'history' : view === 'commit' ? 'working' : 'session',
    treeOpen: true,
    changeTarget: null,
    ...(overrideProject ? { targetProjectId: overrideProject.id } : {}),
  }
  else if (kind === 'skills' || kind === 'mcp') value = { ...base, kind }
  else value = { ...base, kind }
  const tab = replaceTab(empty, value)
  if (isFloating(tab)) selectFloating(tab)
  else select(tab)
  return tab
}
const browserState = reactive({ creating: false, errors: new Map<string, string>() })
const browsers = new WorkspaceBrowsers(browserState, {
  bridge: () => {
    if (!window.desktop) throw new Error(t('请在桌面应用中使用浏览器。'))
    return window.desktop
  },
  tabs: () => tabs.value.filter((tab): tab is Extract<WorkspaceTab, { kind: 'browser' }> => tab.kind === 'browser'),
  restore: () => {
    const tab = content('browser', active.value?.kind === 'new' ? active.value : undefined)
    return tab?.kind === 'browser' ? tab : undefined
  },
  failed: (tab, message) => {
    const empty = replaceTab(tab, { id: tab.id, scope: tab.scope, session: tab.session, kind: 'new', title: labels.new })
    if (empty.scope === scope.value) { select(empty); error.value = message }
  },
  error: message => { error.value = message },
})
let disposed = false
async function openBrowser(url?: string, target?: WorkspaceTab) {
  if (browserState.creating || !window.desktop) return
  if (target && isFloating(target)) {
    dockTab(target, true)
    await nextTick()
  }
  const tab = content('browser', target)
  if (tab?.kind === 'browser') await browsers.open(tab, url)
}
let choosingProject = false
async function pickProject(fromFloating = false) {
  if (choosingProject) return
  choosingProject = true
  const origin = fromFloating ? floatingActive.value?.id : active.value?.id
  if (fromFloating) floatingError.value = ''
  else error.value = ''
  try {
    const project = await props.chooseProject()
    await nextTick()
    return project
  } catch (cause) {
    const currentId = fromFloating ? floatingActive.value?.id : active.value?.id
    const visible = fromFloating ? floatingVisible.value : props.open
    if (!disposed && visible && currentId === origin) {
      const msg = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('无法打开项目文件夹。')
      if (fromFloating) floatingError.value = msg
      else error.value = msg
    }
  } finally { choosingProject = false }
}
async function choose(kind: string, target?: WorkspaceTab, freshTerminal = false) {
  if (kind === 'terminal') { emit('openTerminal', freshTerminal); return }
  if (kind === 'browser') { await openBrowser(undefined, target); return }
  const targetFloating = !!target && isFloating(target)
  const originDirectory = target ? (directoryFor(target) ?? directory.value) : directory.value
  if (!originDirectory && !['skills', 'mcp', 'new'].includes(kind)) {
    const original = targetFloating ? floatingActive.value?.id : active.value?.id
    const project = await pickProject(targetFloating)
    const currentId = targetFloating ? floatingActive.value?.id : active.value?.id
    const visible = targetFloating ? floatingVisible.value : props.open
    if (!project || disposed || !visible || props.session || project.id !== props.project?.id || currentId !== original) return
  }
  content(kind, target)
}
function lastTab(kind: string, inFloating = false, targetScope = scope.value, targetProjectId?: string | null) {
  const matchesProject = (tab: WorkspaceTab) =>
    targetProjectId === undefined || tabProjectOverride(tab) === targetProjectId
  if (inFloating) {
    return floatingTabs.value.find(tab => tab.scope === targetScope && tab.kind === kind && matchesProject(tab))
      ?? floatingTabs.value.find(tab => tab.kind === kind && matchesProject(tab))
  }
  return visibleTabs.value.find(tab => tab.kind === kind && tab.id === lastViews.get(`${scope.value}:${kind}`) && matchesProject(tab))
    ?? visibleTabs.value.find(tab => tab.kind === kind && matchesProject(tab))
}
function openView(view: string, fromTab?: WorkspaceTab) {
  if (view === 'terminal') { emit('openTerminal', false); return }
  const inFloating = !!fromTab && isFloating(fromTab)
  const kind = view === 'commit' || view === 'history' ? 'changes' : view
  if (kind === 'new') {
    if (inFloating) { if (floatingActive.value?.kind !== 'new') newFloatingTab(false, fromTab.scope, fromTab.session) }
    else if (active.value?.kind !== 'new') newTab()
    return
  }
  const desiredProject = kind === 'files' || kind === 'changes'
    ? (fromTab ? tabProjectOverride(fromTab) : null)
    : undefined
  const existing = lastTab(kind, inFloating, fromTab?.scope ?? scope.value, desiredProject)
  if (existing) {
    if (existing.kind === 'changes') existing.mode = view === 'history' ? 'history' : view === 'commit' ? 'working' : 'session'
    if (inFloating) selectFloating(existing)
    else select(existing)
    return
  }
  if (kind === 'image') return
  if (inFloating) {
    content(view, fromTab, undefined, undefined, true, desiredProject ?? null)
    return
  }
  if (desiredProject) {
    content(view, undefined, undefined, undefined, false, desiredProject)
    return
  }
  void choose(view, active.value?.kind === 'new' ? active.value : undefined)
}
function showChanges(fromTab?: WorkspaceTab) {
  const inFloating = !!fromTab && isFloating(fromTab)
  const desiredProject = fromTab ? tabProjectOverride(fromTab) : null
  const tab = lastTab('changes', inFloating, fromTab?.scope ?? scope.value, desiredProject)
  if (tab) {
    if (inFloating) selectFloating(tab)
    else select(tab)
  } else openView('commit', fromTab)
}
function changeView(tab: Extract<WorkspaceTab, { kind: 'changes' }>, mode: ChangeScope) {
  tab.mode = mode
  if (isFloating(tab)) selectFloating(tab)
  else select(tab)
}
watch(() => props.view, view => { if (!active.value || view !== viewFor(active.value)) openView(view) })
function openCapabilityTab(kind: 'skills' | 'mcp', page?: 'installed' | 'groups' | 'instructions', fromTab?: WorkspaceTab) {
  const inFloating = !!fromTab && isFloating(fromTab)
  openView(kind, fromTab)
  void nextTick(() => {
    const tab = inFloating ? floatingActive.value : active.value
    const visible = inFloating ? floatingVisible.value : props.open
    if (visible && tab?.kind === kind) {
      if (page) capabilityPanels.get(tab.id)?.showPage(page)
      document.getElementById(`workspace-tab-${tab.id}`)?.focus({ preventScroll: true })
    }
  })
}
function openFile(path?: string, source?: 'results' | 'changes', line?: number, fromTab?: WorkspaceTab) {
  const inFloating = !!fromTab && isFloating(fromTab)
  const desiredProject = fromTab ? tabProjectOverride(fromTab) : null
  if (inFloating) {
    const existing = floatingTabs.value.find(tab => tab.scope === fromTab.scope && tab.kind === 'files' && tabProjectOverride(tab) === desiredProject && (!tab.fileTarget || tab.fileTarget.path === path))
    const tab = existing ?? content('files', fromTab, path, source, true, desiredProject)
    if (tab?.kind === 'files') { tab.fileTarget = path ? { path, source, ...(line ? { line } : {}) } : null; selectFloating(tab) }
    return
  }
  const existing = visibleTabs.value.find(tab => tab.kind === 'files' && tabProjectOverride(tab) === desiredProject && (!tab.fileTarget || tab.fileTarget.path === path))
  const tab = existing ?? content('files', active.value?.kind === 'new' ? active.value : undefined, path, source, false, desiredProject)
  if (tab?.kind === 'files') { tab.fileTarget = path ? { path, source, ...(line ? { line } : {}) } : null; select(tab) }
}
function openImage(image: ViewerImage) {
  const empty = active.value?.kind === 'new' ? active.value : newTab()
  if (!empty) return
  const tab = replaceTab(empty, { ...empty, kind: 'image', title: imageName(image.file), image })
  select(tab)
  return tab.id
}
function openChanges(path?: string, fromTab?: WorkspaceTab) {
  const inFloating = !!fromTab && isFloating(fromTab)
  openView('changes', fromTab)
  const target = inFloating ? floatingActive.value : active.value
  if (target?.kind === 'changes') target.changeTarget = path ? { path } : null
}
function handleFileFeedback(tab: WorkspaceTab, value: { sessionId: string; text: string }) {
  if (((isFloating(tab) && tab.scope !== scope.value) || tabProjectOverride(tab)) && directory.value) {
    emit('feedback', { sessionId: directory.value.id, text: value.text })
    return
  }
  emit('feedback', value)
}
function handleReviewFeedback(tab: WorkspaceTab, value: ReviewFeedback) {
  if (((isFloating(tab) && tab.scope !== scope.value) || tabProjectOverride(tab)) && directory.value) {
    emit('reviewFeedback', { ...value, sessionId: directory.value.id })
    return
  }
  emit('reviewFeedback', value)
}
async function closeTab(tab: WorkspaceTab) {
  const floating = isFloating(tab)
  if (tab.kind === 'files' && filePanels.get(tab.id)?.canClose() === false) {
    if (floating) {
      floatingOpen.value = true
      selectFloating(tab, true)
      floatingError.value = t('此标签有未保存修改，请先保存或放弃修改。')
    } else {
      select(tab, true)
      error.value = t('此标签有未保存修改，请先保存或放弃修改。')
    }
    return
  }
  if (tab.kind === 'browser' && !await browsers.close(tab)) return
  if (disposed || !tabs.value.some(item => item.id === tab.id)) return
  if (floating) {
    const at = floatingIds.value.indexOf(tab.id)
    const wasActive = floatingActive.value?.id === tab.id
    floatingIds.value = floatingIds.value.filter(id => id !== tab.id)
    tabs.value = tabs.value.filter(item => item.id !== tab.id)
    filePanels.delete(tab.id)
    capabilityPanels.delete(tab.id)
    if (!floatingIds.value.length) {
      floatingActiveId.value = ''
      floatingOpen.value = false
    } else if (wasActive) {
      const nextId = floatingIds.value[Math.min(at, floatingIds.value.length - 1)]
      const next = tabs.value.find(item => item.id === nextId)
      if (next) selectFloating(next, true)
    }
    return
  }
  const siblings = tabs.value.filter(item => item.scope === tab.scope && !floatingIdSet.value.has(item.id)), at = siblings.indexOf(tab)
  const wasActive = activeIds[tab.scope] === tab.id
  tabs.value = tabs.value.filter(item => item.id !== tab.id); filePanels.delete(tab.id); capabilityPanels.delete(tab.id)
  const remaining = siblings.filter(item => item.id !== tab.id)
  if (!remaining.length) {
    delete activeIds[tab.scope]
    if (tab.scope === scope.value) emit('update:open', false)
  } else if (wasActive) {
    const next = remaining[Math.min(at, remaining.length - 1)]!
    if (tab.scope === scope.value) select(next, true)
    else activeIds[tab.scope] = next.id
  }
}
function cycleTab(direction: number, index?: number, inFloating = false) {
  const list = inFloating ? floatingTabs.value : visibleTabs.value
  const current = index ?? list.findIndex(tab => tab.id === (inFloating ? floatingActive.value?.id : active.value?.id))
  if (current >= 0 && list.length) {
    const next = list[(current + direction + list.length) % list.length]!
    if (inFloating) selectFloating(next, true)
    else select(next, true)
  }
}
function closeActiveTab(inFloating = false) {
  const target = inFloating ? floatingActive.value : active.value
  if (target) return closeTab(target)
}
async function closeTabsBatch(targets: WorkspaceTab[], inFloating = false) {
  if (inFloating) floatingError.value = ''
  else error.value = ''
  let skipped = 0
  for (const target of targets) {
    if (target.kind === 'files' && filePanels.get(target.id)?.canClose() === false) {
      skipped++
      continue
    }
    await closeTab(target)
  }
  if (skipped) {
    const msg = t('已跳过 {0} 个有未保存修改的标签。', { 0: skipped })
    if (inFloating) floatingError.value = msg
    else error.value = msg
  }
}
function tabContextItems(tab: WorkspaceTab, index: number): MenuEntry[] {
  const siblings = visibleTabs.value
  const hasOthers = siblings.length > 1
  const hasRight = index < siblings.length - 1
  const atLimit = siblings.length >= 24
  const items: MenuEntry[] = [
    { id: 'close', label: t('关闭') },
    { id: 'close-others', label: t('关闭其他'), disabled: !hasOthers },
    { id: 'close-right', label: t('关闭右侧'), disabled: !hasRight },
    { id: 'close-all', label: t('关闭全部') },
    { id: 'new-tab', label: t('新建标签页'), disabled: atLimit, separatorBefore: true },
  ]
  if (tab.kind !== 'new' && tab.kind !== 'image' && tab.kind !== 'task') {
    items.push({ id: 'duplicate', label: t('复制标签页'), disabled: atLimit })
  }
  const extra: MenuEntry[] = []
  if (canSwitchTabProject(tab)) {
    extra.push({ id: 'switch-project', label: t('切换项目'), children: tabProjectMenuItems(tab) })
  }
  if (canFloatTab(tab)) {
    extra.push({ id: 'float', label: t('弹出为悬浮窗'), disabled: floatingTabs.value.length >= 24 })
  }
  if ((tab.kind === 'files' || tab.kind === 'changes') && directoryFor(tab)?.cwd) {
    extra.push({ id: 'copy-cwd', label: t('复制目录路径') })
  }
  if (tab.kind === 'browser' && tab.browserId && window.desktop?.browserAction) {
    extra.push({ id: 'reload-browser', label: t('重新加载网页') })
  }
  if (props.expandable) {
    extra.push({ id: 'toggle-expand', label: props.expanded ? t('还原工作区') : t('展开工作区') })
  }
  if (extra.length) {
    extra[0] = { ...extra[0]!, separatorBefore: true }
    items.push(...extra)
  }
  return items
}
function floatingTabContextItems(tab: WorkspaceTab, index: number): MenuEntry[] {
  const siblings = floatingTabs.value
  const hasOthers = siblings.length > 1
  const hasRight = index < siblings.length - 1
  const atLimit = siblings.length >= 24
  const items: MenuEntry[] = [
    { id: 'close', label: t('关闭') },
    { id: 'close-others', label: t('关闭其他'), disabled: !hasOthers },
    { id: 'close-right', label: t('关闭右侧'), disabled: !hasRight },
    { id: 'close-all', label: t('关闭全部') },
    { id: 'new-tab', label: t('新建标签页'), disabled: atLimit, separatorBefore: true },
  ]
  if (tab.kind !== 'new' && tab.kind !== 'image' && tab.kind !== 'task') {
    items.push({ id: 'duplicate', label: t('复制标签页'), disabled: atLimit })
  }
  const extra: MenuEntry[] = []
  if (canSwitchTabProject(tab)) {
    extra.push({ id: 'switch-project', label: t('切换项目'), children: tabProjectMenuItems(tab) })
  }
  extra.push({ id: 'dock', label: t('停靠回右侧') })
  if (siblings.length > 1) {
    extra.push({ id: 'dock-all', label: t('全部停靠回右侧') })
  }
  extra.push({ id: 'minimize', label: t('收起到底部状态栏') })
  if ((tab.kind === 'files' || tab.kind === 'changes') && directoryFor(tab)?.cwd) {
    extra.push({ id: 'copy-cwd', label: t('复制目录路径') })
  }
  extra[0] = { ...extra[0]!, separatorBefore: true }
  items.push(...extra)
  return items
}
const tabMenuIcons = computed<Record<string, unknown>>(() => ({
  close: X,
  'close-others': CircleX,
  'close-right': ArrowRightToLine,
  'close-all': Trash2,
  'new-tab': Plus,
  duplicate: CopyPlus,
  'switch-project': FolderOpen,
  float: PictureInPicture2,
  dock: PanelRight,
  'dock-all': PanelRight,
  minimize: Minus,
  'copy-cwd': Copy,
  'reload-browser': RefreshCw,
  'toggle-expand': props.expanded ? Minimize2 : Maximize2,
}))
async function runTabAction(action: string, tab: WorkspaceTab, index: number) {
  error.value = ''
  if (action.startsWith('project:')) { await switchTabProject(tab, action); return }
  if (action === 'close') { await closeTab(tab); return }
  if (action === 'close-others') {
    await closeTabsBatch(visibleTabs.value.filter(item => item.id !== tab.id))
    if (tabs.value.some(item => item.id === tab.id)) select(tab)
    return
  }
  if (action === 'close-right') { await closeTabsBatch(visibleTabs.value.slice(index + 1)); return }
  if (action === 'close-all') { await closeTabsBatch([...visibleTabs.value]); return }
  if (action === 'new-tab') { newTab(true); return }
  if (action === 'float') { floatTab(tab); return }
  if (action === 'duplicate') {
    if (tab.kind === 'browser') { await openBrowser(); return }
    const created = content(viewFor(tab), undefined, undefined, undefined, false, tabProjectOverride(tab))
    if (created?.kind === 'changes' && tab.kind === 'changes') created.mode = tab.mode
    return
  }
  if (action === 'copy-cwd') {
    const cwd = directoryFor(tab)?.cwd
    if (!cwd) return
    try { await navigator.clipboard.writeText(cwd) }
    catch { error.value = t('无法写入剪贴板。') }
    return
  }
  if (action === 'reload-browser' && tab.kind === 'browser' && tab.browserId) {
    try { await window.desktop?.browserAction(tab.browserId, 'reload') }
    catch { error.value = t('无法重新加载网页。') }
    return
  }
  if (action === 'toggle-expand' && props.expandable) {
    emit('update:expanded', !props.expanded)
  }
}
async function runFloatingTabAction(action: string, tab: WorkspaceTab, index: number) {
  floatingError.value = ''
  if (action.startsWith('project:')) { await switchTabProject(tab, action); return }
  if (action === 'close') { await closeTab(tab); return }
  if (action === 'close-others') {
    await closeTabsBatch(floatingTabs.value.filter(item => item.id !== tab.id), true)
    if (tabs.value.some(item => item.id === tab.id)) selectFloating(tab)
    return
  }
  if (action === 'close-right') { await closeTabsBatch(floatingTabs.value.slice(index + 1), true); return }
  if (action === 'close-all') { await closeTabsBatch([...floatingTabs.value], true); return }
  if (action === 'new-tab') { newFloatingTab(true); return }
  if (action === 'dock') { dockTab(tab); return }
  if (action === 'dock-all') { dockAllFloating(); return }
  if (action === 'minimize') { floatingOpen.value = false; return }
  if (action === 'duplicate') {
    const created = content(viewFor(tab), tab, undefined, undefined, true, tabProjectOverride(tab))
    if (created?.kind === 'changes' && tab.kind === 'changes') created.mode = tab.mode
    return
  }
  if (action === 'copy-cwd') {
    const cwd = directoryFor(tab)?.cwd
    if (!cwd) return
    try { await navigator.clipboard.writeText(cwd) }
    catch { floatingError.value = t('无法写入剪贴板。') }
  }
}
function tabKey(event: KeyboardEvent, index: number) {
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault(); cycleTab(event.key === 'ArrowRight' ? 1 : -1, index); return
  }
  if (event.key === 'Delete') { event.preventDefault(); void closeTab(visibleTabs.value[index]!); return }
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault(); select(visibleTabs.value[event.key === 'Home' ? 0 : visibleTabs.value.length - 1]!, true)
  }
}
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return
  if (document.querySelector('.au-tooltip[data-state$="open"]')) return
  const modal = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(element => element.getClientRects().length)
  if (!modal) { event.stopPropagation(); if (props.view === 'changes' && props.reviewReference) emit('returnToDraft'); else emit('update:open', false) }
}
onMounted(() => {
  floatingHostEl.value = document.getElementById('floating-workspace-host')
  tabObserver = new ResizeObserver(entries => {
    const width = entries[0]?.contentRect.width ?? 0
    if (width === tabWidth) return
    tabWidth = width
    cancelAnimationFrame(tabFrame)
    tabFrame = requestAnimationFrame(revealTab)
  })
  if (tabScroll.value?.$el) tabObserver.observe(tabScroll.value.$el)
  if (window.desktop) void browsers.start()
})
onUnmounted(() => {
  disposed = true
  browsers.dispose()
  tabObserver?.disconnect()
  cancelAnimationFrame(tabFrame)
})
defineExpose({ openView, openBrowser, openFile, openImage, openChanges, openCapabilityTab, newTab, searchFiles, searchText, cycleTab, closeActiveTab, activeBrowserId, toggleFloating, setFloatingOpen, openFloatingTab, floatingVisible })
</script>
<template>
  <aside class="session-workspace workspace-tabs-host" :aria-label="t('会话工作区')" @keydown="escape">
    <div v-if="overlayContext" class="workspace-overlay-context">
      <AgentIcon v-if="overlayContext.agentId" :agent="overlayContext.agentId" class="workspace-overlay-context-icon" />
      <span v-if="overlayContext.project" class="workspace-overlay-context-project">{{ overlayContext.project }}</span>
      <span v-if="overlayContext.project" class="workspace-overlay-context-sep" aria-hidden="true">·</span>
      <span class="workspace-overlay-context-title">{{ overlayContext.title }}</span>
    </div>
    <header class="workspace-tab-header">
      <BScrollArea ref="tabScroll" :label="t('工作区标签栏')" orientation="horizontal" class="workspace-tab-scroll">
        <div role="tablist" :aria-label="t('工作区视图')" class="workspace-tab-list">
          <BContextMenu
            v-for="(tab, index) in visibleTabs"
            :key="tab.id"
            class="workspace-content-tab"
            :data-kind="tab.kind"
            :data-active="active?.id === tab.id || undefined"
            :data-switchable-project="canSwitchTabProject(tab) || undefined"
            tabindex="-1"
            :label="t('工作区标签 {0}', { 0: tab.title })"
            :items="tabContextItems(tab, index)"
            @select="runTabAction($event, tab, index)"
            @check="runTabAction($event, tab, index)"
          >
            <BButton :id="`workspace-tab-${tab.id}`" role="tab" :aria-controls="`workspace-pane-${tab.id}`" :aria-selected="active?.id === tab.id" :tabindex="active?.id === tab.id ? 0 : -1" :aria-label="tab.title" :aria-description="tabTooltip(tab)" variant="ghost" size="sm" @click="select(tab)" @keydown="tabKey($event, index)"><component :is="icon(tab.kind)" aria-hidden="true" /><span>{{ tab.title }}</span></BButton>
            <BMenu
              v-if="canSwitchTabProject(tab)"
              :items="tabProjectMenuItems(tab)"
              align="start"
              @select="switchTabProject(tab, $event)"
              @check="switchTabProject(tab, $event)"
            >
              <ActionButton
                variant="ghost"
                size="sm"
                icon-only
                class="workspace-tab-project-trigger"
                :label="t('切换项目')"
                :tabindex="active?.id === tab.id ? 0 : -1"
                @click.stop
              ><ChevronDown aria-hidden="true" /></ActionButton>
            </BMenu>
            <ActionButton variant="ghost" size="sm" icon-only :label="t('关闭标签 {0}', { 0: tab.title })" :shortcut="active?.id === tab.id ? 'closeTab' : undefined" :tabindex="active?.id === tab.id ? 0 : -1" @click="closeTab(tab)"><X aria-hidden="true" /></ActionButton>
            <template #item="{ item }">
              <span class="file-tab-menu-item">
                <component :is="tabMenuIcons[item.id]" v-if="tabMenuIcons[item.id]" class="file-tab-menu-icon" aria-hidden="true" />
                <span>{{ item.label }}</span>
              </span>
            </template>
          </BContextMenu>
        </div>
      </BScrollArea>
      <ActionButton variant="ghost" size="sm" icon-only :label="t('新建标签页')" shortcut="newTab" :disabled="visibleTabs.length >= 24" @click="newTab(true)"><Plus aria-hidden="true" /></ActionButton>
      <div class="workspace-tab-actions">
        <BMenu :items="viewMenu" @select="$event === 'changes' ? showChanges() : openView($event)">
          <ActionButton variant="ghost" size="sm" icon-only :label="t('工作区视图菜单')"><Ellipsis aria-hidden="true" /></ActionButton>
          <template #item="{ item }">
            <span class="file-tab-menu-item">
              <component :is="icon(item.id as WorkspaceTabKind)" class="file-tab-menu-icon" aria-hidden="true" />
              <span>{{ item.label }}</span>
            </span>
          </template>
        </BMenu>
        <ActionButton v-if="active && canFloatTab(active)" variant="ghost" size="sm" icon-only :label="t('弹出为悬浮窗')" :disabled="floatingTabs.length >= 24" @click="floatTab(active)">
          <PictureInPicture2 aria-hidden="true" />
        </ActionButton>
        <ActionButton v-if="expandable" variant="ghost" size="sm" icon-only class="workspace-expand" :label="expanded ? t('还原工作区') : t('展开工作区')" @click="emit('update:expanded', !expanded)">
          <Minimize2 v-if="expanded" aria-hidden="true" /><Maximize2 v-else aria-hidden="true" />
        </ActionButton>
        <WorkspaceToggle :open="true" @toggle="emit('update:open', false)" />
      </div>
    </header>
    <p v-if="error || closeError" role="alert" class="workspace-tab-error">{{ error || closeError }}</p>
    <template v-for="tab in mountedNonBrowserTabs" :key="tab.id">
      <Teleport :to="floatingBodyEl || 'body'" :disabled="!isFloating(tab) || !floatingBodyEl">
        <div v-show="isPaneVisible(tab)" :id="`workspace-pane-${tab.id}`" role="tabpanel" :data-kind="tab.kind" :data-floating="isFloating(tab) || undefined" :aria-labelledby="`workspace-tab-${tab.id}`" class="workspace-dock-pane">
          <AgentCapabilitiesPanel :ref="el => { if (el) capabilityPanels.set(tab.id, el as InstanceType<typeof AgentCapabilitiesPanel>); else capabilityPanels.delete(tab.id) }" @resource="(kind, page) => openCapabilityTab(kind, page, tab)" v-if="tab.kind === 'skills' || tab.kind === 'mcp'" :key="tab.id" :open="isActive(tab)" :kind="tab.kind==='skills'?'skill':'mcp'" :session="sessionFor(tab)" :sessions="directories" :agents="snapshot.agents" :projects="snapshot.projects" />
          <WorkspaceNewTab v-else-if="tab.kind === 'new'" :workspace-id="directoryFor(tab)?.id ?? null" :active="isActive(tab)" :task="!!taskFor(tab)" @choose-project="pickProject(isFloating(tab))" @open="choose($event === 'changes' ? 'commit' : $event, tab, $event === 'terminal')" @file="content('files', tab, $event)" @url="openBrowser($event, tab)" />
          <ImageViewer v-else-if="tab.kind === 'image' && isActive(tab)" :images="[tab.image]" v-slot="{ open: preview }">
            <BScrollArea class="workspace-image" :label="t('图片内容')">
              <button type="button" class="image-viewer-trigger" aria-haspopup="dialog" :aria-label="t('查看图片 ') + tab.image.alt" @click="preview(tab.image.id, $event)">
                <img :src="imageSource(tab.image.file)" :alt="tab.image.alt" draggable="false" />
              </button>
            </BScrollArea>
          </ImageViewer>
          <ProjectResults v-else-if="tab.kind === 'results' && !sessionFor(tab) && workspaceProjectId(tab.scope)" :project-id="workspaceProjectId(tab.scope)!" :snapshot="snapshot" @open="(id, runId) => emit('openResult', id, runId)" />
          <template v-else-if="directoryFor(tab)">
            <TaskDetails v-if="tab.kind === 'task'" :draft-reference="isActive(tab) ? draftReference : null" :task="taskFor(tab)" :snapshot="snapshot" :available="available" embedded @task-feedback="emit('taskFeedback', $event)" @plan-feedback="emit('planFeedback', $event)" @return-to-draft="emit('returnToDraft')" @open-session="emit('openSession', $event)" @execute="emit('execute', $event)" @review-files="emit('reviewFiles', $event)" />
            <SessionResults v-else-if="tab.kind === 'results'" :session="sessionFor(tab)!" :task="taskFor(tab)?.currentSessionId === tab.scope ? taskFor(tab) : null" :snapshot="snapshot" :items="tab.scope === scope ? items : rememberedItems.get(tab.scope) ?? []" :available="available" :open="isActive(tab)" :target="isActive(tab) ? resultTarget ?? null : null" @files="openFile($event, 'results', undefined, tab)" @changes="openView('changes', tab)" @open-session="emit('openSession', $event)" @continue-session="emit('continueSession', $event)" @execute="emit('execute', $event)" @plan-feedback="emit('planFeedback', $event)" @task-feedback="emit('taskFeedback', $event)" />
            <FilePanel v-else-if="tab.kind === 'files'" :ref="value => { if (value) filePanels.set(tab.id, value as InstanceType<typeof FilePanel>); else filePanels.delete(tab.id) }" :session="directoryFor(tab)" :open="isActive(tab)" :storage-key="fileStorageKey(tab)" :file-target="tab.fileTarget ?? null" :return-label="tab.fileTarget?.source === 'results' ? t('返回结果') : tab.fileTarget?.source === 'changes' ? t('返回变更') : ''" embedded hide-heading @update:open="value => { if (isFloating(tab)) { if (!value) floatingOpen = false } else emit('update:open', value) }" @reference="handleFileFeedback(tab, $event)" @return-to-review="tab.fileTarget?.source === 'results' ? openView('results', tab) : showChanges(tab)" @open-changes="showChanges(tab)" />
            <template v-else-if="tab.kind === 'changes'">
              <div v-if="tab.mode === 'session'" class="workspace-changes-pane">
                <WorkspacePanel v-model:tree-open="tab.treeOpen" :file-target="tab.changeTarget" :session="directoryFor(tab)!"
                  :open="isActive(tab) && tab.mode === 'session'" :available="available" :turn-available="tab.scope === scope && !tab.targetProjectId && !!turnFiles.length"
                  :reference="isActive(tab) && tab.mode === 'session' && !tab.targetProjectId ? reviewReference : null"
                  :sent-review-target="isActive(tab) && tab.mode === 'session' && !tab.targetProjectId ? sentReviewTarget : null"
                  @update:open="value => { if (isFloating(tab)) { if (!value) floatingOpen = false } else emit('update:open', value) }" @feedback="handleReviewFeedback(tab, $event)"
                  @clear-reference="emit('clearReviewReference')" @return-to-draft="emit('returnToDraft')"
                  @open-file="(path, line) => openFile(path, 'changes', line, tab)" @scope="changeView(tab, $event)" @history="changeView(tab, 'history')" />
              </div>
              <div v-else-if="gitChangeScope(tab.mode)" class="workspace-changes-pane">
                <GitPanel v-model:tree-open="tab.treeOpen" :session="directoryFor(tab)!" :sessions="directories"
                  :open="isActive(tab) && gitChangeScope(tab.mode)" :scope="tab.mode"
                  :turn-available="tab.scope === scope && !tab.targetProjectId && !!turnFiles.length"
                  @scope="changeView(tab, $event)" @history="changeView(tab, 'history')" @open-file="openFile($event, 'changes', undefined, tab)"
                  @feedback="handleReviewFeedback(tab, $event)" @workspace-changed="invalidateWorkspaceFiles($event, directories)" />
              </div>
              <div v-else-if="tab.mode === 'branch'" class="workspace-changes-pane">
                <GitComparePanel v-model:tree-open="tab.treeOpen" :session="directoryFor(tab)!" :open="isActive(tab)" :scope="tab.mode"
                  :turn-available="tab.scope === scope && !tab.targetProjectId && !!turnFiles.length"
                  @scope="changeView(tab, $event)" @open-file="openFile($event, 'changes', undefined, tab)" @history="changeView(tab, 'history')" />
              </div>
              <div v-else-if="tab.mode === 'history'" class="workspace-changes-pane">
                <GitHistoryPanel :session="directoryFor(tab)!" :sessions="directories" :open="isActive(tab)"
                  :scope="tab.mode" :turn-available="tab.scope === scope && !tab.targetProjectId && !!turnFiles.length" embedded
                  @scope="changeView(tab, $event)" @update:open="value => { if (isFloating(tab)) { if (!value) floatingOpen = false } else emit('update:open', value) }"
                  @workspace-changed="invalidateWorkspaceFiles($event, directories)" />
              </div>
              <div v-else-if="tab.mode === 'turn'" class="workspace-changes-pane">
                <TurnChangesPanel v-model:tree-open="tab.treeOpen" :files="tab.scope === scope && !tab.targetProjectId ? turnFiles : []" :refreshing="turnRefreshing"
                  @scope="changeView(tab, $event)" @open-file="openFile($event, 'changes', undefined, tab)" @refresh="emit('refreshTurn')" @history="changeView(tab, 'history')" />
              </div>
            </template>
          </template>
        </div>
      </Teleport>
    </template>
    <div v-if="hasBrowserTabs" v-show="active?.kind === 'browser'" :id="active?.kind === 'browser' ? `workspace-pane-${active.id}` : undefined" role="tabpanel" :aria-labelledby="active?.kind === 'browser' ? `workspace-tab-${active.id}` : undefined" class="workspace-dock-pane">
      <BrowserPanel :active="open && active?.kind === 'browser'" :tab-id="activeBrowserId" @reference="emit('browserReference', $event)" @capture="emit('browserCapture', $event)" />
    </div>
    <Teleport :to="floatingHostEl || 'body'" :disabled="!floatingHostEl">
      <FloatingWorkspaceWindow
        ref="floatingWindowRef"
        :open="floatingVisible"
        :tabs="floatingTabs"
        :active-id="floatingActive?.id ?? ''"
        :error="floatingError"
        :origin-context="floatingOriginContext"
        :icon-for="icon"
        :tooltip-for="tabTooltip"
        :context-items-for="floatingTabContextItems"
        :can-switch-project-for="canSwitchTabProject"
        :project-items-for="tabProjectMenuItems"
        :menu-icons="tabMenuIcons"
        :can-new-tab="floatingTabs.length < 24"
        @select="selectFloating"
        @close-tab="closeTab"
        @new-tab="newFloatingTab(true)"
        @tab-action="runFloatingTabAction"
        @switch-project="switchTabProject"
        @dock-active="floatingActive && dockTab(floatingActive)"
        @minimize="floatingOpen = false"
        @cycle-tab="(dir, idx) => cycleTab(dir, idx, true)"
      />
    </Teleport>
  </aside>
</template>

<style>
.workspace-image { flex: 1; }
.workspace-image .au-scroll-area-content { display: grid; place-items: center; padding: 16px; }
.workspace-image img { display: block; max-width: 100%; max-height: 76dvh; object-fit: contain; border-radius: var(--au-radius-card); }
</style>
