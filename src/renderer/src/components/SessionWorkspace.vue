<script setup lang="ts">
import ActionButton from './ActionButton.vue'
import AgentIcon from './AgentIcon.vue'
import type { PlanDraftReference, PlanFeedback } from '../plan-feedback'
import type { ReviewDraftReference, ReviewFeedback } from '../diff-review'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { BButton, BContextMenu, BMenu, BScrollArea, type MenuEntry } from '@buddy-ui/vue'
import { ArrowRightToLine, CircleX, Copy, CopyPlus, Ellipsis, File, FolderOpen, GitCompare, Globe, Image as ImageIcon, Maximize2, Minimize2, PlugZap, Plus, RefreshCw, Sparkles, Terminal, Trash2, X } from '@lucide/vue'
import WorkspaceToggle from './WorkspaceToggle.vue'
import WorkspaceNewTab from './WorkspaceNewTab.vue'
import BrowserPanel from './BrowserPanel.vue'
import { workspaceFolderName, workspaceTabKind, workspaceTabLabels as labels, type WorkspaceTab, type WorkspaceTabKind, type WorkspaceTabBase } from '../workspace-tabs'
import { WorkspaceBrowsers } from '../workspace-browsers'
import type { ChatItem, Project, Session, Snapshot } from '../../../shared/protocol'
import { projectWorkspace, workspaceProjectId } from '../../../shared/workspace'
import { invalidateWorkspaceFiles } from '../file-drafts'
import type { Task } from '../../../shared/tasks'
import type { RunResultTarget } from '../../../shared/run-results'
import FilePanel from './FilePanel.vue'
import WorkspacePanel from './WorkspacePanel.vue'
import GitPanel from './GitPanel.vue'
import GitComparePanel from './GitComparePanel.vue'
import TurnChangesPanel from './TurnChangesPanel.vue'
import { gitChangeScope, type ChangeScope } from '../change-workspace'
import { recentTurnChanges } from '../turn-file-changes'
import GitHistoryPanel from './GitHistoryPanel.vue'
import TaskDetails from './TaskDetails.vue'
import SessionResults from './SessionResults.vue'
import ProjectResults from './ProjectResults.vue'
import AgentCapabilitiesPanel from './AgentCapabilitiesPanel.vue'
import ImageViewer from './ImageViewer.vue'
import { imageName, imageSource, type ViewerImage } from '../image-viewer'

const props = defineProps<{ open: boolean; view: string; expandable: boolean; expanded?: boolean; overlayContext?: { title: string; project?: string; agentId?: string } | null; session: Session | null; project: Project | null; chooseProject: () => Promise<Project | undefined>; task: Task | null; snapshot: Snapshot; items: ChatItem[]; turnRefreshing?: boolean; available: boolean; terminalAvailable?: boolean; draftReference: PlanDraftReference | null; reviewReference: ReviewDraftReference | null; sentReviewTarget: { id: string } | null; resultTarget?: RunResultTarget | null }>()
const emit = defineEmits<{
  'update:open': [value: boolean]; 'update:view': [value: string]; 'update:expanded': [value: boolean]
  feedback: [value: { sessionId: string; text: string }]; openResult: [sessionId: string, runId: string]; browserReference: [text: string]; browserCapture: [image: import('../../../shared/browser').BrowserCapture]
  reviewFeedback: [value: ReviewFeedback]; clearReviewReference: []; refreshTurn: []; openTerminal: [fresh?: boolean]
  openSession: [id: string]; continueSession: [id: string]; execute: [task: Task]; reviewFiles: [id: string]; planFeedback: [value: PlanFeedback]; returnToDraft: []; taskFeedback: [value: { sessionId: string; text: string }]
}>()
const tabs = ref<WorkspaceTab[]>([]), activeIds = reactive<Record<string, string>>({}), error = ref('')
const directories = computed(() => [...props.snapshot.sessions, ...props.snapshot.projects.map(projectWorkspace)])
const directory = computed(() => props.session ?? (props.project ? projectWorkspace(props.project) : null))
const scope = computed(() => directory.value?.id ?? 'welcome')
const turnFiles = computed(() => props.session ? recentTurnChanges(props.items, props.session.cwd) : [])
const visibleTabs = computed(() => tabs.value.filter(tab => tab.scope === scope.value))
const active = computed(() => visibleTabs.value.find(tab => tab.id === activeIds[scope.value]))
const activeBrowserId = computed(() => active.value?.kind === 'browser' ? active.value.browserId : null)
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
watch(() => props.items, items => { if (props.session) rememberedItems.set(props.session.id, items) }, { immediate: true })
function sessionFor(tab: WorkspaceTab) { return props.snapshot.sessions.find(session => session.id === tab.scope) ?? tab.session }
function directoryFor(tab: WorkspaceTab) { return directories.value.find(context => context.id === tab.scope) ?? tab.session }
function taskFor(tab: WorkspaceTab) { return tab.scope === scope.value ? props.task : props.snapshot.tasks?.find(task => task.sessionIds.includes(tab.scope)) ?? null }
function isActive(tab: WorkspaceTab) { return props.open && tab.id === active.value?.id }
function icon(kind: WorkspaceTabKind) { return kind === 'files' ? FolderOpen : kind === 'image' ? ImageIcon : kind === 'browser' ? Globe : kind === 'terminal' ? Terminal : kind === 'skills' ? Sparkles : kind === 'mcp' ? PlugZap : kind === 'changes' ? GitCompare : kind === 'new' ? Plus : File }
function focusLauncher(tab: WorkspaceTab) {
  void nextTick(() => {
    const field = document.getElementById(`workspace-pane-${tab.id}`)?.querySelector('input')
    field?.focus(); field?.select()
  })
}
function newTab(focusInput = false) {
  if (visibleTabs.value.length >= 24) { error.value = '已有 24 个标签页，请先关闭部分标签。'; return }
  const tab: WorkspaceTab = { id: crypto.randomUUID(), scope: scope.value, kind: 'new', title: labels.new!, session: props.session }
  tabs.value.push(tab); select(tab)
  if (focusInput) focusLauncher(tab)
  return tabs.value.find(item => item.id === tab.id)!
}
function searchFiles() {
  const launcher = active.value?.kind === 'new' ? active.value : visibleTabs.value.find(tab => tab.kind === 'new')
  if (!launcher) { newTab(true); return }
  select(launcher); focusLauncher(launcher)
}
async function searchText() {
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
function content(view: string, target?: WorkspaceTab, path?: string, source?: 'results' | 'changes') {
  const kind = view === 'commit' || view === 'history' ? 'changes' : view
  if (kind === 'terminal') { emit('openTerminal', true); return }
  if (!workspaceTabKind(kind) || kind === 'image' || kind === 'task' && !props.task || !directory.value && !['browser', 'new', 'skills', 'mcp'].includes(kind)) return
  const empty = target?.kind === 'new' ? target : newTab()
  if (!empty) return
  const base: WorkspaceTabBase = { id: empty.id, scope: empty.scope, title: labels[kind], session: empty.session }
  let value: WorkspaceTab
  if (kind === 'files') {
    const separate = tabs.value.some(item => item.id !== empty.id && item.scope === empty.scope && item.kind === 'files')
    value = { ...base, kind, title: workspaceFolderName(directory.value!.cwd), fileTarget: path ? { path, source } : null, storageKey: separate ? `${empty.scope}:${empty.id}` : empty.scope }
  } else if (kind === 'browser') value = { ...base, kind, browserId: null }
  else if (kind === 'changes') value = { ...base, kind, mode: view === 'history' ? 'history' : view === 'commit' ? 'unstaged' : 'session', treeOpen: true, changeTarget: null }
  else if (kind === 'skills' || kind === 'mcp') value = { ...base, kind }
  else value = { ...base, kind }
  const tab = replaceTab(empty, value)
  select(tab)
  return tab
}
const browserState = reactive({ creating: false, errors: new Map<string, string>() })
const browsers = new WorkspaceBrowsers(browserState, {
  bridge: () => {
    if (!window.desktop) throw new Error('请在桌面应用中使用浏览器。')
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
  const tab = content('browser', target)
  if (tab?.kind === 'browser') await browsers.open(tab, url)
}
let choosingProject = false
async function pickProject() {
  if (choosingProject) return
  choosingProject = true
  const origin = active.value?.id
  error.value = ''
  try {
    const project = await props.chooseProject()
    await nextTick()
    return project
  } catch (cause) {
    if (!disposed && props.open && active.value?.id === origin) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '无法打开项目文件夹。'
  } finally { choosingProject = false }
}
async function choose(kind: string, target?: WorkspaceTab, freshTerminal = false) {
  if (kind === 'terminal') { emit('openTerminal', freshTerminal); return }
  if (kind === 'browser') { await openBrowser(undefined, target); return }
  if (!directory.value && !['skills', 'mcp', 'new'].includes(kind)) {
    const original = active.value?.id
    const project = await pickProject()
    if (!project || disposed || !props.open || props.session || project.id !== props.project?.id || active.value?.id !== original) return
  }
  content(kind, target)
}
function lastTab(kind: string) {
  return visibleTabs.value.find(tab => tab.kind === kind && tab.id === lastViews.get(`${scope.value}:${kind}`)) ?? visibleTabs.value.find(tab => tab.kind === kind)
}
function openView(view: string) {
  if (view === 'terminal') { emit('openTerminal', false); return }
  const kind = view === 'commit' || view === 'history' ? 'changes' : view
  if (kind === 'new') { if (active.value?.kind !== 'new') newTab(); return }
  const existing = lastTab(kind)
  if (existing) {
    if (existing.kind === 'changes') existing.mode = view === 'history' ? 'history' : view === 'commit' ? 'unstaged' : 'session'
    select(existing)
    return
  }
  if (kind === 'image') return
  void choose(view, active.value?.kind === 'new' ? active.value : undefined)
}
function showChanges() {
  const tab = lastTab('changes')
  if (tab) select(tab)
  else openView('commit')
}
function changeView(tab: Extract<WorkspaceTab, { kind: 'changes' }>, mode: ChangeScope) {
  tab.mode = mode
  select(tab)
}
watch(() => props.view, view => { if (!active.value || view !== viewFor(active.value)) openView(view) })
function openCapabilityTab(kind: 'skills' | 'mcp', page?: 'installed' | 'groups' | 'instructions') {
  openView(kind)
  void nextTick(() => {
    const tab = active.value
    if (props.open && tab?.kind === kind) {
      if (page) capabilityPanels.get(tab.id)?.showPage(page)
      document.getElementById(`workspace-tab-${tab.id}`)?.focus({ preventScroll: true })
    }
  })
}
function openFile(path?: string, source?: 'results' | 'changes', line?: number) {
  const existing = visibleTabs.value.find(tab => tab.kind === 'files' && (!tab.fileTarget || tab.fileTarget.path === path))
  const tab = existing ?? content('files', active.value?.kind === 'new' ? active.value : undefined, path, source)
  if (tab?.kind === 'files') { tab.fileTarget = path ? { path, source, ...(line ? { line } : {}) } : null; select(tab) }
}
function openImage(image: ViewerImage) {
  const empty = active.value?.kind === 'new' ? active.value : newTab()
  if (!empty) return
  const tab = replaceTab(empty, { ...empty, kind: 'image', title: imageName(image.file), image })
  select(tab)
  return tab.id
}
function openChanges(path?: string) {
  openView('changes')
  if (active.value?.kind === 'changes') active.value.changeTarget = path ? { path } : null
}
async function closeTab(tab: WorkspaceTab) {
  if (tab.kind === 'files' && filePanels.get(tab.id)?.canClose() === false) { select(tab, true); error.value = '此标签有未保存修改，请先保存或放弃修改。'; return }
  if (tab.kind === 'browser' && !await browsers.close(tab)) return
  if (disposed || !tabs.value.some(item => item.id === tab.id)) return
  const siblings = tabs.value.filter(item => item.scope === tab.scope), at = siblings.indexOf(tab)
  const wasActive = activeIds[tab.scope] === tab.id
  tabs.value = tabs.value.filter(item => item.id !== tab.id); filePanels.delete(tab.id)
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
function cycleTab(direction: number, index = visibleTabs.value.findIndex(tab => tab.id === active.value?.id)) {
  const tabs = visibleTabs.value
  if (index >= 0 && tabs.length) select(tabs[(index + direction + tabs.length) % tabs.length]!, true)
}
function closeActiveTab() { if (active.value) return closeTab(active.value) }
async function closeTabsBatch(targets: WorkspaceTab[]) {
  error.value = ''
  let skipped = 0
  for (const target of targets) {
    if (target.kind === 'files' && filePanels.get(target.id)?.canClose() === false) {
      skipped++
      continue
    }
    await closeTab(target)
  }
  if (skipped) error.value = `已跳过 ${skipped} 个有未保存修改的标签。`
}
function tabContextItems(tab: WorkspaceTab, index: number): MenuEntry[] {
  const siblings = visibleTabs.value
  const hasOthers = siblings.length > 1
  const hasRight = index < siblings.length - 1
  const atLimit = siblings.length >= 24
  const items: MenuEntry[] = [
    { id: 'close', label: '关闭' },
    { id: 'close-others', label: '关闭其他', disabled: !hasOthers },
    { id: 'close-right', label: '关闭右侧', disabled: !hasRight },
    { id: 'close-all', label: '关闭全部' },
    { id: 'new-tab', label: '新建标签页', disabled: atLimit, separatorBefore: true },
  ]
  if (tab.kind !== 'new' && tab.kind !== 'image' && tab.kind !== 'task') {
    items.push({ id: 'duplicate', label: '复制标签页', disabled: atLimit })
  }
  const extra: MenuEntry[] = []
  if (tab.kind === 'files' && directoryFor(tab)?.cwd) {
    extra.push({ id: 'copy-cwd', label: '复制目录路径' })
  }
  if (tab.kind === 'browser' && tab.browserId && window.desktop?.browserAction) {
    extra.push({ id: 'reload-browser', label: '重新加载网页' })
  }
  if (props.expandable) {
    extra.push({ id: 'toggle-expand', label: props.expanded ? '还原工作区' : '展开工作区' })
  }
  if (extra.length) {
    extra[0] = { ...extra[0]!, separatorBefore: true }
    items.push(...extra)
  }
  return items
}
const tabMenuIcons = computed<Record<string, unknown>>(() => ({
  close: X,
  'close-others': CircleX,
  'close-right': ArrowRightToLine,
  'close-all': Trash2,
  'new-tab': Plus,
  duplicate: CopyPlus,
  'copy-cwd': Copy,
  'reload-browser': RefreshCw,
  'toggle-expand': props.expanded ? Minimize2 : Maximize2,
}))
async function runTabAction(action: string, tab: WorkspaceTab, index: number) {
  error.value = ''
  if (action === 'close') { await closeTab(tab); return }
  if (action === 'close-others') {
    await closeTabsBatch(visibleTabs.value.filter(item => item.id !== tab.id))
    if (tabs.value.some(item => item.id === tab.id)) select(tab)
    return
  }
  if (action === 'close-right') { await closeTabsBatch(visibleTabs.value.slice(index + 1)); return }
  if (action === 'close-all') { await closeTabsBatch([...visibleTabs.value]); return }
  if (action === 'new-tab') { newTab(true); return }
  if (action === 'duplicate') {
    if (tab.kind === 'browser') { await openBrowser(); return }
    const created = content(viewFor(tab))
    if (created?.kind === 'changes' && tab.kind === 'changes') created.mode = tab.mode
    return
  }
  if (action === 'copy-cwd') {
    const cwd = directoryFor(tab)?.cwd
    if (!cwd) return
    try { await navigator.clipboard.writeText(cwd) }
    catch { error.value = '无法写入剪贴板。' }
    return
  }
  if (action === 'reload-browser' && tab.kind === 'browser' && tab.browserId) {
    try { await window.desktop?.browserAction(tab.browserId, 'reload') }
    catch { error.value = '无法重新加载网页。' }
    return
  }
  if (action === 'toggle-expand' && props.expandable) {
    emit('update:expanded', !props.expanded)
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
  if (event.key !== 'Escape' || event.defaultPrevented || (event.target as HTMLElement)?.closest('.cm-search')) return
  if (document.querySelector('.au-tooltip[data-state$="open"]')) return
  const modal = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(element => element.getClientRects().length)
  if (!modal) { event.stopPropagation(); if (props.view === 'changes' && props.reviewReference) emit('returnToDraft'); else emit('update:open', false) }
}
onMounted(() => {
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
defineExpose({ openView, openBrowser, openFile, openImage, openChanges, openCapabilityTab, newTab, searchFiles, searchText, cycleTab, closeActiveTab, activeBrowserId })
</script>
<template>
  <aside class="session-workspace workspace-tabs-host" aria-label="会话工作区" @keydown="escape">
    <div v-if="overlayContext" class="workspace-overlay-context">
      <AgentIcon v-if="overlayContext.agentId" :agent="overlayContext.agentId" class="workspace-overlay-context-icon" />
      <span v-if="overlayContext.project" class="workspace-overlay-context-project">{{ overlayContext.project }}</span>
      <span v-if="overlayContext.project" class="workspace-overlay-context-sep" aria-hidden="true">·</span>
      <span class="workspace-overlay-context-title">{{ overlayContext.title }}</span>
    </div>
    <header class="workspace-tab-header">
      <BScrollArea ref="tabScroll" label="工作区标签栏" orientation="horizontal" class="workspace-tab-scroll">
        <div role="tablist" aria-label="工作区视图" class="workspace-tab-list">
          <BContextMenu
            v-for="(tab, index) in visibleTabs"
            :key="tab.id"
            class="workspace-content-tab"
            :data-kind="tab.kind"
            :data-active="active?.id === tab.id || undefined"
            tabindex="-1"
            :label="`工作区标签 ${tab.title}`"
            :items="tabContextItems(tab, index)"
            @select="runTabAction($event, tab, index)"
          >
            <BButton :id="`workspace-tab-${tab.id}`" role="tab" :aria-controls="`workspace-pane-${tab.id}`" :aria-selected="active?.id === tab.id" :tabindex="active?.id === tab.id ? 0 : -1" :aria-label="tab.title" :title="tab.kind === 'files' ? directoryFor(tab)?.cwd ?? tab.title : tab.title" variant="ghost" size="sm" @click="select(tab)" @keydown="tabKey($event, index)"><component :is="icon(tab.kind)" aria-hidden="true" /><span>{{ tab.title }}</span></BButton>
            <ActionButton variant="ghost" size="sm" icon-only :label="`关闭标签 ${tab.title}`" :shortcut="active?.id === tab.id ? 'closeTab' : undefined" :tabindex="active?.id === tab.id ? 0 : -1" @click="closeTab(tab)"><X aria-hidden="true" /></ActionButton>
            <template #item="{ item }">
              <span class="file-tab-menu-item">
                <component :is="tabMenuIcons[item.id]" v-if="tabMenuIcons[item.id]" class="file-tab-menu-icon" aria-hidden="true" />
                <span>{{ item.label }}</span>
              </span>
            </template>
          </BContextMenu>
        </div>
      </BScrollArea>
      <ActionButton variant="ghost" size="sm" icon-only label="新建标签页" shortcut="newTab" :disabled="visibleTabs.length >= 24" @click="newTab(true)"><Plus aria-hidden="true" /></ActionButton>
      <div class="workspace-tab-actions">
        <BMenu :items="viewMenu" @select="$event === 'changes' ? showChanges() : openView($event)"><ActionButton variant="ghost" size="sm" icon-only label="工作区视图菜单"><Ellipsis aria-hidden="true" /></ActionButton></BMenu>
        <ActionButton v-if="expandable" variant="ghost" size="sm" icon-only class="workspace-expand" :label="expanded ? '还原工作区' : '展开工作区'" @click="emit('update:expanded', !expanded)">
          <Minimize2 v-if="expanded" aria-hidden="true" /><Maximize2 v-else aria-hidden="true" />
        </ActionButton>
        <WorkspaceToggle :open="true" @toggle="emit('update:open', false)" />
      </div>
    </header>
    <p v-if="error || closeError" role="alert" class="workspace-tab-error">{{ error || closeError }}</p>
    <template v-for="tab in tabs" :key="tab.id">
      <div v-if="tab.kind !== 'browser'" v-show="tab.id === active?.id" :id="`workspace-pane-${tab.id}`" role="tabpanel" :data-kind="tab.kind" :aria-labelledby="`workspace-tab-${tab.id}`" class="workspace-dock-pane">
        <AgentCapabilitiesPanel :ref="el => { if (el) capabilityPanels.set(tab.id, el as InstanceType<typeof AgentCapabilitiesPanel>); else capabilityPanels.delete(tab.id) }" @resource="openCapabilityTab" v-if="tab.kind === 'skills' || tab.kind === 'mcp'" :key="tab.id" :open="isActive(tab)" :kind="tab.kind==='skills'?'skill':'mcp'" :session="sessionFor(tab)" :sessions="directories" :agents="snapshot.agents" :projects="snapshot.projects" />
        <WorkspaceNewTab v-else-if="tab.kind === 'new'" :workspace-id="directoryFor(tab)?.id ?? null" :active="isActive(tab)" :task="!!taskFor(tab)" @choose-project="pickProject" @open="choose($event === 'changes' ? 'commit' : $event, tab, $event === 'terminal')" @file="content('files', tab, $event)" @url="openBrowser($event, tab)" />
        <ImageViewer v-else-if="tab.kind === 'image' && isActive(tab)" :images="[tab.image]" v-slot="{ open: preview }">
          <BScrollArea class="workspace-image" label="图片内容">
            <button type="button" class="image-viewer-trigger" aria-haspopup="dialog" :aria-label="'查看图片 ' + tab.image.alt" @click="preview(tab.image.id, $event)">
              <img :src="imageSource(tab.image.file)" :alt="tab.image.alt" draggable="false" />
            </button>
          </BScrollArea>
        </ImageViewer>
        <ProjectResults v-else-if="tab.kind === 'results' && !sessionFor(tab) && workspaceProjectId(tab.scope)" :project-id="workspaceProjectId(tab.scope)!" :snapshot="snapshot" @open="(id, runId) => emit('openResult', id, runId)" />
        <template v-else-if="directoryFor(tab)">
          <TaskDetails v-if="tab.kind === 'task'" :draft-reference="isActive(tab) ? draftReference : null" :task="taskFor(tab)" :snapshot="snapshot" :available="available" embedded @task-feedback="emit('taskFeedback', $event)" @plan-feedback="emit('planFeedback', $event)" @return-to-draft="emit('returnToDraft')" @open-session="emit('openSession', $event)" @execute="emit('execute', $event)" @review-files="emit('reviewFiles', $event)" />
          <SessionResults v-else-if="tab.kind === 'results'" :session="sessionFor(tab)!" :task="taskFor(tab)?.currentSessionId === tab.scope ? taskFor(tab) : null" :snapshot="snapshot" :items="tab.scope === scope ? items : rememberedItems.get(tab.scope) ?? []" :available="available" :open="isActive(tab)" :target="isActive(tab) ? resultTarget ?? null : null" @files="openFile($event, 'results')" @changes="openView('changes')" @open-session="emit('openSession', $event)" @continue-session="emit('continueSession', $event)" @execute="emit('execute', $event)" @plan-feedback="emit('planFeedback', $event)" @task-feedback="emit('taskFeedback', $event)" />
          <FilePanel v-else-if="tab.kind === 'files'" :ref="value => { if (value) filePanels.set(tab.id, value as InstanceType<typeof FilePanel>); else filePanels.delete(tab.id) }" :session="directoryFor(tab)" :open="isActive(tab)" :storage-key="tab.storageKey ?? tab.scope" :file-target="tab.fileTarget ?? null" :return-label="tab.fileTarget?.source === 'results' ? '返回结果' : tab.fileTarget?.source === 'changes' ? '返回变更' : ''" embedded hide-heading @update:open="emit('update:open', $event)" @reference="emit('feedback', $event)" @return-to-review="tab.fileTarget?.source === 'results' ? openView('results') : showChanges()" />
          <template v-else-if="tab.kind === 'changes'">
            <div v-show="tab.mode === 'session'" class="workspace-changes-pane">
              <WorkspacePanel v-model:tree-open="tab.treeOpen" :file-target="tab.changeTarget" :session="directoryFor(tab)!"
                :open="isActive(tab) && tab.mode === 'session'" :available="available" :turn-available="tab.scope === scope && !!turnFiles.length"
                :reference="isActive(tab) && tab.mode === 'session' ? reviewReference : null"
                :sent-review-target="isActive(tab) && tab.mode === 'session' ? sentReviewTarget : null"
                @update:open="emit('update:open', $event)" @feedback="emit('reviewFeedback', $event)"
                @clear-reference="emit('clearReviewReference')" @return-to-draft="emit('returnToDraft')"
                @open-file="(path, line) => openFile(path, 'changes', line)" @scope="changeView(tab, $event)" @history="changeView(tab, 'history')" />
            </div>
            <div v-show="gitChangeScope(tab.mode)" class="workspace-changes-pane">
              <GitPanel v-model:tree-open="tab.treeOpen" :session="directoryFor(tab)!" :sessions="directories"
                :open="isActive(tab) && gitChangeScope(tab.mode)" :scope="gitChangeScope(tab.mode) ? tab.mode : 'unstaged'"
                :turn-available="tab.scope === scope && !!turnFiles.length"
                @scope="changeView(tab, $event)" @history="changeView(tab, 'history')" @open-file="openFile($event, 'changes')"
                @review-file="openChanges" @workspace-changed="invalidateWorkspaceFiles($event, directories)" />
            </div>
            <div v-if="tab.mode === 'branch'" class="workspace-changes-pane">
              <GitComparePanel v-model:tree-open="tab.treeOpen" :session="directoryFor(tab)!" :open="isActive(tab)" :scope="tab.mode"
                :turn-available="tab.scope === scope && !!turnFiles.length"
                @scope="changeView(tab, $event)" @open-file="openFile($event, 'changes')" @history="changeView(tab, 'history')" />
            </div>
            <div v-if="tab.mode === 'history'" class="workspace-changes-pane">
              <GitHistoryPanel :session="directoryFor(tab)!" :sessions="directories" :open="isActive(tab)"
                :scope="tab.mode" :turn-available="tab.scope === scope && !!turnFiles.length" embedded
                @scope="changeView(tab, $event)" @update:open="emit('update:open', $event)"
                @workspace-changed="invalidateWorkspaceFiles($event, directories)" />
            </div>
            <div v-if="tab.mode === 'turn'" class="workspace-changes-pane">
              <TurnChangesPanel v-model:tree-open="tab.treeOpen" :files="tab.scope === scope ? turnFiles : []" :refreshing="turnRefreshing"
                @scope="changeView(tab, $event)" @open-file="openFile($event, 'changes')" @refresh="emit('refreshTurn')" @history="changeView(tab, 'history')" />
            </div>
          </template>
        </template>
      </div>
    </template>
    <div v-show="active?.kind === 'browser'" :id="active?.kind === 'browser' ? `workspace-pane-${active.id}` : undefined" role="tabpanel" :aria-labelledby="active?.kind === 'browser' ? `workspace-tab-${active.id}` : undefined" class="workspace-dock-pane">
      <BrowserPanel :active="open && active?.kind === 'browser'" :tab-id="activeBrowserId" @reference="emit('browserReference', $event)" @capture="emit('browserCapture', $event)" />
    </div>
  </aside>
</template>

<style>
.workspace-image { flex: 1; }
.workspace-image .au-scroll-area-content { display: grid; place-items: center; padding: 16px; }
.workspace-image img { display: block; max-width: 100%; max-height: 76dvh; object-fit: contain; border-radius: var(--au-radius-card); }
</style>
