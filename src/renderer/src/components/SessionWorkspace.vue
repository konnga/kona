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
import type { TerminalInfo } from '../../../shared/terminal'
import type { BrowserState } from '../../../shared/browser'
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
interface WorkspaceTab {
  id: string; scope: string; kind: string; title: string; session: Session | null
  browserId?: string; terminalId?: string; terminalRequestId?: string; terminalError?: string; fresh?: boolean; storageKey?: string; namedFile?: boolean
  changeTarget?: { path: string }
  fileTarget?: { path: string; line?: number; source?: 'results' | 'changes' | undefined } | undefined
}
const labels: Record<string, string> = { new: '新标签页', files: '文件', changes: '改动', commit: '提交', history: '历史', results: '结果', task: '任务', terminal: '终端', browser: '浏览器' }
const tabs = ref<WorkspaceTab[]>([]), activeIds = reactive<Record<string, string>>({}), error = ref(''), creatingBrowser = ref(false)
const scope = computed(() => props.session?.id ?? 'welcome')
const visibleTabs = computed(() => tabs.value.filter(tab => tab.scope === scope.value))
const active = computed(() => visibleTabs.value.find(tab => tab.id === activeIds[scope.value]))
const tabScroll = ref<InstanceType<typeof BScrollArea>>()
let tabObserver: ResizeObserver | undefined, tabFrame = 0, tabWidth = 0
function revealTab() { document.getElementById(`workspace-tab-${active.value?.id}`)?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
const filePanels = new Map<string, InstanceType<typeof FilePanel>>()
const openingTerminals = reactive(new Set<string>()), closingTabs = reactive(new Set<string>())
const terminalJobs = new Map<string, Promise<void>>(), terminalQueues = new Map<string, Promise<void>>()
const rememberedItems = new Map<string, ChatItem[]>()
const lastViews = new Map<string, string>()
watch(() => props.items, items => { if (props.session) rememberedItems.set(props.session.id, items) }, { immediate: true })
function sessionFor(tab: WorkspaceTab) { return props.snapshot.sessions.find(session => session.id === tab.scope) ?? tab.session }
function taskFor(tab: WorkspaceTab) { return tab.scope === scope.value ? props.task : props.snapshot.tasks?.find(task => task.sessionIds.includes(tab.scope)) ?? null }
function isActive(tab: WorkspaceTab) { return props.open && tab.id === active.value?.id }
function icon(kind: string) { return kind === 'browser' ? Globe : kind === 'terminal' ? Terminal : ['changes', 'commit', 'history'].includes(kind) ? GitCompare : kind === 'new' ? Plus : File }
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
function content(kind: string, target?: WorkspaceTab, path?: string, source?: 'results' | 'changes', freshTerminal = false) {
  if (!labels[kind] || !props.session && !['browser', 'new'].includes(kind)) return
  const tab = target?.kind === 'new' ? target : newTab(); if (!tab) return
  tab.kind = kind; tab.title = path ? path.split('/').at(-1)! : labels[kind]!
  if (kind === 'files') {
    tab.namedFile = !!path
    tab.fileTarget = path ? { path, source } : undefined
    tab.storageKey = tabs.value.some(item => item !== tab && item.scope === tab.scope && item.kind === 'files') ? `${tab.scope}:${tab.id}` : tab.scope
  }
  if (kind === 'terminal') { tab.fresh = freshTerminal; void connectTerminal(tab) }
  select(tab); return tab
}
let pendingBrowser: WorkspaceTab | undefined, browserRevision = -1, stopBrowser: (() => void) | undefined, disposed = false
function acceptBrowser(state: BrowserState) {
  if (disposed || state.revision < browserRevision) return
  browserRevision = state.revision
  for (const page of state.tabs) {
    let tab = tabs.value.find(item => item.browserId === page.id)
    if (!tab) {
      tab = pendingBrowser ?? content('browser', active.value?.kind === 'new' ? active.value : undefined)
      if (!tab) { void window.desktop?.browserClose(page.id).catch(() => {}); continue }
      tab.browserId = page.id; pendingBrowser = undefined
    }
    tab.title = page.url ? page.title : labels.browser!
  }
  const next = tabs.value.find(tab => tab.browserId === state.activeId)
  // Native popup links become workspace tabs; background title updates never change the selected content.
  if (next?.scope === scope.value && !visibleTabs.value.some(tab => tab.id === activeIds[scope.value])) select(next)
}
async function openBrowser(url?: string, target?: WorkspaceTab) {
  if (creatingBrowser.value || !window.desktop) return
  const tab = content('browser', target); if (!tab) return
  pendingBrowser = tab; creatingBrowser.value = true
  try { acceptBrowser(await window.desktop.browserOpen(url)) }
  catch (cause) { tab.kind = 'new'; tab.title = labels.new!; select(tab); error.value = failure(cause) }
  finally { pendingBrowser = undefined; creatingBrowser.value = false }
}
function choose(kind: string, target: WorkspaceTab) { if (kind === 'browser') void openBrowser(undefined, target); else content(kind, target, undefined, undefined, kind === 'terminal') }
// Each tab owns one PTY. Serialize startup per session so simultaneous tabs cannot adopt the same shell.
function connectTerminal(tab: WorkspaceTab): Promise<void> {
  const previous = terminalJobs.get(tab.id)
  if (previous) return previous
  if (tab.terminalId || closingTabs.has(tab.id) || disposed) return Promise.resolve()
  openingTerminals.add(tab.id); tab.terminalError = ''
  const job = (terminalQueues.get(tab.scope) ?? Promise.resolve()).then(async () => {
    if (disposed || closingTabs.has(tab.id) || !tabs.value.some(value => value.id === tab.id)) return
    if (!window.desktop) throw new Error('请在桌面应用中使用终端。')
    if (!tab.fresh) {
      const running = (await window.desktop.terminals(tab.scope)).filter(value => value.state === 'running' && !tabs.value.some(other => other.id !== tab.id && other.terminalId === value.id))
      if (disposed || closingTabs.has(tab.id)) return
      const latest = running.at(-1)
      if (latest) {
        tab.terminalId = latest.id
        // Restore the other live PTYs as sibling tabs after a window restart.
        for (const terminal of running.slice(0, -1)) restoreTerminal(tab, terminal)
        return
      }
    }
    if (!props.available || sessionFor(tab)?.archived || disposed || closingTabs.has(tab.id)) return
    tab.terminalRequestId ??= crypto.randomUUID()
    const terminal = await window.desktop.openTerminal(tab.scope, tab.terminalRequestId, 80, 24)
    tab.terminalId = terminal.id
  }).catch(cause => { if (!disposed) tab.terminalError = failure(cause) }).finally(() => {
    openingTerminals.delete(tab.id); terminalJobs.delete(tab.id)
    if (terminalQueues.get(tab.scope) === job) terminalQueues.delete(tab.scope)
  })
  terminalJobs.set(tab.id, job); terminalQueues.set(tab.scope, job); return job
}
function restoreTerminal(origin: WorkspaceTab, terminal: TerminalInfo) {
  if (tabs.value.some(tab => tab.terminalId === terminal.id) || tabs.value.filter(tab => tab.scope === origin.scope).length >= 24) return
  tabs.value.push({ id: crypto.randomUUID(), scope: origin.scope, kind: 'terminal', title: labels.terminal!, session: origin.session, terminalId: terminal.id })
}
watch(() => props.available, available => { if (available) for (const tab of tabs.value) if (tab.kind === 'terminal' && !tab.terminalId && !tab.terminalError) void connectTerminal(tab) })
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
  if (tab) { tab.fileTarget = path ? { path, source, ...(line ? { line } : {}) } : undefined; select(tab) }
}
function openChanges(path: string) { openView('changes'); if (active.value?.kind === 'changes') active.value.changeTarget = { path } }
function failure(cause: unknown) { return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '工作区操作失败。' }
async function closeTab(tab: WorkspaceTab) {
  if (closingTabs.has(tab.id)) return
  if (tab.kind === 'files' && filePanels.get(tab.id)?.canClose() === false) { select(tab, true); error.value = '此标签有未保存修改，请先保存或放弃修改。'; return }
  if (pendingBrowser?.id === tab.id) return
  if (tab.browserId) { try { await window.desktop?.browserClose(tab.browserId) } catch (cause) { error.value = failure(cause); return } }
  if (tab.kind === 'terminal') {
    closingTabs.add(tab.id)
    try {
      // If opening already reached the backend, wait for its ID and close that exact instance.
      await terminalJobs.get(tab.id)
      if (tab.terminalId) {
        if (!window.desktop) throw new Error('无法连接终端后台，请重试关闭。')
        try { await window.desktop.closeTerminal(tab.scope, tab.terminalId) }
        catch (cause) {
          // A restarted backend may have already lost the PTY. Only remove the tab after confirming absence.
          const retained = await window.desktop.terminals(tab.scope)
          if (retained.some(terminal => terminal.id === tab.terminalId)) throw cause
        }
      }
    } catch (cause) { select(tab); error.value = failure(cause); return }
    finally { closingTabs.delete(tab.id) }
  }
  const siblings = tabs.value.filter(item => item.scope === tab.scope), at = siblings.indexOf(tab)
  const wasActive = activeIds[tab.scope] === tab.id
  tabs.value = tabs.value.filter(item => item.id !== tab.id); filePanels.delete(tab.id)
  const remaining = siblings.filter(item => item.id !== tab.id)
  if (!remaining.length) {
    delete activeIds[tab.scope]
    if (tab.scope === scope.value) { const next = newTab(); if (next) select(next, true) }
  } else if (wasActive) select(remaining[Math.min(at, remaining.length - 1)]!, tab.scope === scope.value)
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
onMounted(async () => { tabObserver = new ResizeObserver(entries => { const width = entries[0]?.contentRect.width ?? 0; if (width === tabWidth) return; tabWidth = width; cancelAnimationFrame(tabFrame); tabFrame = requestAnimationFrame(revealTab) }); if (tabScroll.value?.$el) tabObserver.observe(tabScroll.value.$el); if (!window.desktop) return; stopBrowser = window.desktop.onBrowserChange(acceptBrowser); try { acceptBrowser(await window.desktop.browserState()) } catch (cause) { error.value = failure(cause) } })
onUnmounted(() => { disposed = true; stopBrowser?.(); tabObserver?.disconnect(); cancelAnimationFrame(tabFrame) })
defineExpose({ openView, openBrowser, openFile, openChanges })
</script>
<template>
  <aside class="session-workspace workspace-tabs-host" aria-label="会话工作区" @keydown="escape">
    <header class="workspace-tab-header">
      <BScrollArea ref="tabScroll" label="工作区标签栏" orientation="horizontal" class="workspace-tab-scroll">
        <div role="tablist" aria-label="工作区视图" class="workspace-tab-list">
          <div v-for="(tab, index) in visibleTabs" :key="tab.id" class="workspace-content-tab" :data-active="active?.id === tab.id || undefined">
            <BButton :id="`workspace-tab-${tab.id}`" role="tab" :aria-controls="`workspace-pane-${tab.id}`" :aria-selected="active?.id === tab.id" :tabindex="active?.id === tab.id ? 0 : -1" :aria-label="tab.title" :title="tab.fileTarget?.path ?? tab.title" variant="ghost" size="sm" @click="select(tab)" @keydown="tabKey($event, index)"><component :is="icon(tab.kind)" aria-hidden="true" /><span>{{ tab.title }}</span></BButton>
            <BButton variant="ghost" size="sm" icon-only :disabled="closingTabs.has(tab.id)" :aria-label="`关闭标签 ${tab.title}`" :tabindex="active?.id === tab.id ? 0 : -1" @click="closeTab(tab)"><X aria-hidden="true" /></BButton>
          </div>
        </div>
      </BScrollArea>
      <BButton variant="ghost" size="sm" icon-only aria-label="新建标签页" title="新建标签页" :disabled="visibleTabs.length >= 24" @click="newTab(true)"><Plus aria-hidden="true" /></BButton>
      <div class="workspace-tab-actions"><BMenu :items="viewMenu" @select="openView"><BButton variant="ghost" size="sm" icon-only aria-label="工作区视图菜单"><Ellipsis aria-hidden="true" /></BButton></BMenu><BButton variant="ghost" size="sm" icon-only class="workspace-expand" :aria-label="expanded ? '还原工作区' : '展开工作区'" :title="expanded ? '还原工作区' : '展开工作区'" @click="emit('update:expanded', !expanded)"><Minimize2 v-if="expanded" aria-hidden="true" /><Maximize2 v-else aria-hidden="true" /></BButton><WorkspaceToggle :open="true" @toggle="emit('update:open', false)" /></div>
    </header>
    <p v-if="error" role="alert" class="workspace-tab-error">{{ error }}</p>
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
          <TerminalPanel v-else-if="tab.kind === 'terminal'" :session="sessionFor(tab)!" :available="terminalAvailable ?? available" :active="isActive(tab)" :terminal-id="tab.terminalId ?? ''" :opening="openingTerminals.has(tab.id)" :closing="closingTabs.has(tab.id)" :connection-error="tab.terminalError ?? ''" embedded @retry="connectTerminal(tab)" />
        </template>
      </div>
    </template>
    <div v-show="active?.kind === 'browser'" :id="active?.kind === 'browser' ? `workspace-pane-${active.id}` : undefined" role="tabpanel" :aria-labelledby="active?.kind === 'browser' ? `workspace-tab-${active.id}` : undefined" class="workspace-dock-pane">
      <BrowserPanel :active="open && active?.kind === 'browser'" :tab-id="active?.browserId ?? null" @reference="emit('browserReference', $event)" />
    </div>
  </aside>
</template>
