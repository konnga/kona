<script setup lang="ts">
import type { PlanDraftReference, PlanFeedback } from '../plan-feedback'
import type { ReviewDraftReference, ReviewFeedback } from '../diff-review'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { BButton, BMenu, BScrollArea } from '@buddy-ui/vue'
import { Ellipsis, File, GitCompare, Globe, Maximize2, Minimize2, Plus, Terminal, X } from '@lucide/vue'
import WorkspaceToggle from './WorkspaceToggle.vue'
import WorkspaceNewTab from './WorkspaceNewTab.vue'
import BrowserPanel from './BrowserPanel.vue'
import TerminalPanel from './TerminalPanel.vue'
import { WorkspaceTerminals, type WorkspaceTerminalState } from '../workspace-terminals'
import { workspaceTabKind, workspaceTabLabels as labels, type WorkspaceTab, type WorkspaceTabKind, type WorkspaceTabBase } from '../workspace-tabs'
import { WorkspaceBrowsers } from '../workspace-browsers'
import type { ChatItem, Session, Snapshot } from '../../../shared/protocol'
import type { Task } from '../../../shared/tasks'
import type { RunResultTarget } from '../../../shared/run-results'
import FilePanel from './FilePanel.vue'
import WorkspacePanel from './WorkspacePanel.vue'
import GitPanel from './GitPanel.vue'
import GitHistoryPanel from './GitHistoryPanel.vue'
import TaskDetails from './TaskDetails.vue'
import SessionResults from './SessionResults.vue'

const props = defineProps<{ open: boolean; view: string; expanded?: boolean; session: Session | null; task: Task | null; snapshot: Snapshot; items: ChatItem[]; available: boolean; terminalAvailable?: boolean; draftReference: PlanDraftReference | null; reviewReference: ReviewDraftReference | null; sentReviewTarget: { id: string } | null; resultTarget?: RunResultTarget | null }>()
const emit = defineEmits<{
  'update:open': [value: boolean]; 'update:view': [value: string]; 'update:expanded': [value: boolean]
  feedback: [value: { sessionId: string; text: string }]; workspaceChanged: [cwd: string]; browserReference: [text: string]
  reviewFeedback: [value: ReviewFeedback]; clearReviewReference: []
  openSession: [id: string]; continueSession: [id: string]; execute: [task: Task]; reviewFiles: [id: string]; planFeedback: [value: PlanFeedback]; returnToDraft: []; taskFeedback: [value: { sessionId: string; text: string }]
}>()
const tabs = ref<WorkspaceTab[]>([]), activeIds = reactive<Record<string, string>>({}), error = ref('')
const scope = computed(() => props.session?.id ?? 'welcome')
const visibleTabs = computed(() => tabs.value.filter(tab => tab.scope === scope.value))
const active = computed(() => visibleTabs.value.find(tab => tab.id === activeIds[scope.value]))
const tabScroll = ref<InstanceType<typeof BScrollArea>>()
let tabObserver: ResizeObserver | undefined, tabFrame = 0, tabWidth = 0
function revealTab() { document.getElementById(`workspace-tab-${active.value?.id}`)?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
const filePanels = new Map<string, InstanceType<typeof FilePanel>>()
const terminalStates = reactive(new Map<string, WorkspaceTerminalState>())
const terminals = new WorkspaceTerminals(terminalStates, {
  bridge: () => { if (!window.desktop) throw new Error('请在桌面应用中使用终端。'); return window.desktop },
  canCreate: sessionId => {
    const session = props.snapshot.sessions.find(session => session.id === sessionId) ?? tabs.value.find(tab => tab.scope === sessionId)?.session
    return props.available && !!session && !session.archived
  },
  restore: origin => {
    const tab = tabs.value.find(tab => tab.id === origin.tabId)
    if (!tab || tabs.value.filter(item => item.scope === origin.sessionId).length >= 24) return null
    const id = crypto.randomUUID()
    tabs.value.push({ id, scope: origin.sessionId, kind: 'terminal', title: labels.terminal, session: tab.session })
    return id
  },
})
function terminalState(tab: WorkspaceTab): WorkspaceTerminalState { return terminalStates.get(tab.id) ?? { status: 'idle', terminalId: null, error: '' } }
function terminalError(tab: WorkspaceTab) { const state = terminalState(tab); return state.status === 'error' && state.operation === 'open' ? state.error : '' }
const closeError = computed(() => {
  const state = active.value?.kind === 'terminal' ? terminalState(active.value) : null
  if (active.value?.kind === 'browser') return browserState.errors.get(active.value.id) ?? ''
  return state?.status === 'error' && state.operation === 'close' ? state.error : ''
})
const rememberedItems = new Map<string, ChatItem[]>()
const lastViews = new Map<string, string>()
watch(() => props.items, items => { if (props.session) rememberedItems.set(props.session.id, items) }, { immediate: true })
function sessionFor(tab: WorkspaceTab) { return props.snapshot.sessions.find(session => session.id === tab.scope) ?? tab.session }
function taskFor(tab: WorkspaceTab) { return tab.scope === scope.value ? props.task : props.snapshot.tasks?.find(task => task.sessionIds.includes(tab.scope)) ?? null }
function isActive(tab: WorkspaceTab) { return props.open && tab.id === active.value?.id }
function icon(kind: WorkspaceTabKind) { return kind === 'browser' ? Globe : kind === 'terminal' ? Terminal : ['changes', 'commit', 'history'].includes(kind) ? GitCompare : kind === 'new' ? Plus : File }
function newTab(focusInput = false) {
  if (visibleTabs.value.length >= 24) { error.value = '已有 24 个标签页，请先关闭部分标签。'; return }
  const tab: WorkspaceTab = { id: crypto.randomUUID(), scope: scope.value, kind: 'new', title: labels.new!, session: props.session }
  tabs.value.push(tab); select(tab); if (focusInput) void nextTick(() => document.querySelector<HTMLInputElement>(`#workspace-pane-${tab.id} input`)?.focus()); return tabs.value.find(item => item.id === tab.id)!
}
function select(tab: WorkspaceTab, focus = false) {
  activeIds[tab.scope] = tab.id
  lastViews.set(`${tab.scope}:${tab.kind}`, tab.id)
  if (tab.scope === scope.value) emit('update:view', tab.kind)
  error.value = ''
  void nextTick(() => {
    const element = document.getElementById(`workspace-tab-${tab.id}`)
    element?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (focus) element?.focus()
  })
}
watch(scope, () => { if (!visibleTabs.value.length) newTab(); else if (active.value) select(active.value) }, { immediate: true })
const viewMenu = computed(() => Object.entries(labels).filter(([kind]) => kind !== 'new' && (kind !== 'task' || props.task)).map(([id, label]) => ({ id, label, disabled: !props.session && id !== 'browser' })))
function replaceTab(tab: WorkspaceTab, value: WorkspaceTab): WorkspaceTab {
  const index = tabs.value.findIndex(item => item.id === tab.id)
  if (index >= 0) tabs.value[index] = value
  return tabs.value[index] ?? value
}
function content(kind: string, target?: WorkspaceTab, path?: string, source?: 'results' | 'changes', freshTerminal = false) {
  if (!workspaceTabKind(kind) || !props.session && !['browser', 'new'].includes(kind)) return
  const empty = target?.kind === 'new' ? target : newTab()
  if (!empty) return
  const base: WorkspaceTabBase = { id: empty.id, scope: empty.scope, title: path ? path.split('/').at(-1)! : labels[kind], session: empty.session }
  let value: WorkspaceTab
  if (kind === 'files') {
    const separate = tabs.value.some(item => item.id !== empty.id && item.scope === empty.scope && item.kind === 'files')
    value = { ...base, kind, namedFile: !!path, fileTarget: path ? { path, source } : null, storageKey: separate ? `${empty.scope}:${empty.id}` : empty.scope }
  } else if (kind === 'browser') value = { ...base, kind, browserId: null }
  else if (kind === 'changes') value = { ...base, kind, changeTarget: null }
  else value = { ...base, kind }
  const tab = replaceTab(empty, value)
  if (kind === 'terminal') {
    terminals.register({ tabId: tab.id, sessionId: tab.scope, fresh: freshTerminal })
    void terminals.connect(tab.id)
  }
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
function choose(kind: string, target: WorkspaceTab) { if (kind === 'browser') void openBrowser(undefined, target); else content(kind, target, undefined, undefined, kind === 'terminal') }
watch(() => props.available, available => {
  if (available) for (const tab of tabs.value) {
    if (tab.kind === 'terminal' && terminalState(tab).status === 'idle') void terminals.connect(tab.id)
  }
})
function openView(kind: string) {
  if (kind === 'new') { if (active.value?.kind !== 'new') newTab(); return }
  const existing = visibleTabs.value.find(tab => tab.kind === kind && tab.id === lastViews.get(`${scope.value}:${kind}`)) ?? visibleTabs.value.find(tab => tab.kind === kind)
  if (existing) { select(existing); return }
  if (kind === 'browser') void openBrowser(undefined, active.value?.kind === 'new' ? active.value : undefined)
  else content(kind, active.value?.kind === 'new' ? active.value : undefined)
}
watch(() => props.view, kind => { if (kind !== active.value?.kind) openView(kind) })
function openFile(path?: string, source?: 'results' | 'changes', line?: number) {
  const existing = visibleTabs.value.find(tab => tab.kind === 'files' && (!tab.fileTarget || tab.fileTarget.path === path))
  const tab = existing ?? content('files', active.value?.kind === 'new' ? active.value : undefined, path, source)
  if (tab?.kind === 'files') { tab.fileTarget = path ? { path, source, ...(line ? { line } : {}) } : null; select(tab) }
}
function openChanges(path: string) { openView('changes'); if (active.value?.kind === 'changes') active.value.changeTarget = { path } }
async function closeTab(tab: WorkspaceTab) {
  if (terminalState(tab).status === 'closing') return
  if (tab.kind === 'files' && filePanels.get(tab.id)?.canClose() === false) { select(tab, true); error.value = '此标签有未保存修改，请先保存或放弃修改。'; return }
  if (tab.kind === 'browser' && !await browsers.close(tab)) return
  if (tab.kind === 'terminal') {
    const closed = await terminals.close(tab.id)
    if (disposed) return
    if (!closed) {
      if (tab.scope === scope.value) { select(tab); error.value = terminalState(tab).error }
      return
    }
  }
  if (disposed || !tabs.value.some(item => item.id === tab.id)) return
  const siblings = tabs.value.filter(item => item.scope === tab.scope), at = siblings.indexOf(tab)
  const wasActive = activeIds[tab.scope] === tab.id
  tabs.value = tabs.value.filter(item => item.id !== tab.id); filePanels.delete(tab.id)
  const remaining = siblings.filter(item => item.id !== tab.id)
  if (!remaining.length) {
    delete activeIds[tab.scope]
    if (tab.scope === scope.value) { const next = newTab(); if (next) select(next, true) }
  } else if (wasActive) {
    const next = remaining[Math.min(at, remaining.length - 1)]!
    if (tab.scope === scope.value) select(next, true)
    else activeIds[tab.scope] = next.id
  }
}
function tabKey(event: KeyboardEvent, index: number) {
  let at = index
  if (event.key === 'ArrowRight') at = (index + 1) % visibleTabs.value.length
  else if (event.key === 'ArrowLeft') at = (index + visibleTabs.value.length - 1) % visibleTabs.value.length
  else if (event.key === 'Home') at = 0
  else if (event.key === 'End') at = visibleTabs.value.length - 1
  else if (event.key === 'Delete') { event.preventDefault(); void closeTab(visibleTabs.value[index]!); return }
  else return
  event.preventDefault(); select(visibleTabs.value[at]!, true)
}
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || (event.target as HTMLElement)?.closest('.cm-search')) return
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
  terminals.dispose()
  browsers.dispose()
  tabObserver?.disconnect()
  cancelAnimationFrame(tabFrame)
})
defineExpose({ openView, openBrowser, openFile, openChanges })
</script>
<template>
  <aside class="session-workspace workspace-tabs-host" aria-label="会话工作区" @keydown="escape">
    <header class="workspace-tab-header">
      <BScrollArea ref="tabScroll" label="工作区标签栏" orientation="horizontal" class="workspace-tab-scroll">
        <div role="tablist" aria-label="工作区视图" class="workspace-tab-list">
          <div v-for="(tab, index) in visibleTabs" :key="tab.id" class="workspace-content-tab" :data-active="active?.id === tab.id || undefined">
            <BButton :id="`workspace-tab-${tab.id}`" role="tab" :aria-controls="`workspace-pane-${tab.id}`" :aria-selected="active?.id === tab.id" :tabindex="active?.id === tab.id ? 0 : -1" :aria-label="tab.title" :title="tab.kind === 'files' ? tab.fileTarget?.path ?? tab.title : tab.title" variant="ghost" size="sm" @click="select(tab)" @keydown="tabKey($event, index)"><component :is="icon(tab.kind)" aria-hidden="true" /><span>{{ tab.title }}</span></BButton>
            <BButton variant="ghost" size="sm" icon-only :disabled="terminalState(tab).status === 'closing'" :aria-label="`关闭标签 ${tab.title}`" :tabindex="active?.id === tab.id ? 0 : -1" @click="closeTab(tab)"><X aria-hidden="true" /></BButton>
          </div>
        </div>
      </BScrollArea>
      <BButton variant="ghost" size="sm" icon-only aria-label="新建标签页" title="新建标签页" :disabled="visibleTabs.length >= 24" @click="newTab(true)"><Plus aria-hidden="true" /></BButton>
      <div class="workspace-tab-actions"><BMenu :items="viewMenu" @select="openView"><BButton variant="ghost" size="sm" icon-only aria-label="工作区视图菜单"><Ellipsis aria-hidden="true" /></BButton></BMenu><BButton variant="ghost" size="sm" icon-only class="workspace-expand" :aria-label="expanded ? '还原工作区' : '展开工作区'" :title="expanded ? '还原工作区' : '展开工作区'" @click="emit('update:expanded', !expanded)"><Minimize2 v-if="expanded" aria-hidden="true" /><Maximize2 v-else aria-hidden="true" /></BButton><WorkspaceToggle :open="true" @toggle="emit('update:open', false)" /></div>
    </header>
    <p v-if="error || closeError" role="alert" class="workspace-tab-error">{{ error || closeError }}</p>
    <template v-for="tab in tabs" :key="tab.id">
      <div v-if="tab.kind !== 'browser'" v-show="tab.id === active?.id" :id="`workspace-pane-${tab.id}`" role="tabpanel" :aria-labelledby="`workspace-tab-${tab.id}`" class="workspace-dock-pane">
        <WorkspaceNewTab v-if="tab.kind === 'new'" :session-id="tab.session?.id ?? null" :active="isActive(tab)" :task="!!taskFor(tab)" @open="choose($event, tab)" @file="content('files', tab, $event)" @url="openBrowser($event, tab)" />
        <template v-else-if="sessionFor(tab)">
          <TaskDetails v-if="tab.kind === 'task'" :draft-reference="isActive(tab) ? draftReference : null" :task="taskFor(tab)" :snapshot="snapshot" :available="available" embedded @task-feedback="emit('taskFeedback', $event)" @plan-feedback="emit('planFeedback', $event)" @return-to-draft="emit('returnToDraft')" @open-session="emit('openSession', $event)" @execute="emit('execute', $event)" @review-files="emit('reviewFiles', $event)" />
          <SessionResults v-else-if="tab.kind === 'results'" :session="sessionFor(tab)!" :task="taskFor(tab)?.currentSessionId === tab.scope ? taskFor(tab) : null" :snapshot="snapshot" :items="tab.scope === scope ? items : rememberedItems.get(tab.scope) ?? []" :available="available" :open="isActive(tab)" :target="isActive(tab) ? resultTarget ?? null : null" @files="openFile($event, 'results')" @changes="openView('changes')" @open-session="emit('openSession', $event)" @continue-session="emit('continueSession', $event)" @execute="emit('execute', $event)" @plan-feedback="emit('planFeedback', $event)" @task-feedback="emit('taskFeedback', $event)" />
          <FilePanel v-else-if="tab.kind === 'files'" :ref="value => { if (value) filePanels.set(tab.id, value as InstanceType<typeof FilePanel>); else filePanels.delete(tab.id) }" :session="sessionFor(tab)" :open="isActive(tab)" :storage-key="tab.storageKey ?? tab.scope" :file-target="tab.fileTarget ?? null" :return-label="tab.fileTarget?.source === 'results' ? '返回结果' : tab.fileTarget?.source === 'changes' ? '返回复审' : ''" embedded hide-heading @active-file="path => { if (tab.namedFile && path) tab.title = path.split('/').at(-1)! }" @update:open="emit('update:open', $event)" @reference="emit('feedback', $event)" @return-to-review="openView(tab.fileTarget?.source ?? 'changes')" />
          <WorkspacePanel :file-target="tab.changeTarget ?? null" v-else-if="tab.kind === 'changes'" :session="sessionFor(tab)!" :open="isActive(tab)" :available="available" :reference="isActive(tab) ? reviewReference : null" :sent-review-target="isActive(tab) ? sentReviewTarget : null" embedded @update:open="emit('update:open', $event)" @feedback="emit('reviewFeedback', $event)" @clear-reference="emit('clearReviewReference')" @return-to-draft="emit('returnToDraft')" @open-file="openFile($event, 'changes')" @view="openView" />
          <GitPanel v-else-if="tab.kind === 'commit'" :session="sessionFor(tab)!" :sessions="snapshot.sessions" :open="isActive(tab)" embedded @update:open="emit('update:open', $event)" @workspace-changed="emit('workspaceChanged', $event)" />
          <GitHistoryPanel v-else-if="tab.kind === 'history'" :session="sessionFor(tab)!" :sessions="snapshot.sessions" :open="isActive(tab)" embedded @update:open="emit('update:open', $event)" @workspace-changed="emit('workspaceChanged', $event)" />
          <TerminalPanel v-else-if="tab.kind === 'terminal'" :session="sessionFor(tab)!" :available="terminalAvailable ?? available" :active="isActive(tab)" :terminal-id="terminalState(tab).terminalId ?? ''" :opening="terminalState(tab).status === 'opening'" :closing="terminalState(tab).status === 'closing'" :connection-error="terminalError(tab)" embedded @retry="terminals.connect(tab.id)" />
        </template>
      </div>
    </template>
    <div v-show="active?.kind === 'browser'" :id="active?.kind === 'browser' ? `workspace-pane-${active.id}` : undefined" role="tabpanel" :aria-labelledby="active?.kind === 'browser' ? `workspace-tab-${active.id}` : undefined" class="workspace-dock-pane">
      <BrowserPanel :active="open && active?.kind === 'browser'" :tab-id="active?.kind === 'browser' ? active.browserId : null" @reference="emit('browserReference', $event)" />
    </div>
  </aside>
</template>
