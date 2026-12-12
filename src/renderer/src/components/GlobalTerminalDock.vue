<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ChevronDown, Maximize2, Minimize2, Plus, Terminal, X } from '@lucide/vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import ActionButton from './ActionButton.vue'
import TerminalPanel from './TerminalPanel.vue'
import { WorkspaceTerminals, type WorkspaceTerminalState } from '../workspace-terminals'
import { workspaceFolderName } from '../workspace-tabs'
import { GLOBAL_TERMINAL_SESSION_ID, type TerminalInfo } from '../../../shared/terminal'
import type { Project, Session, Snapshot } from '../../../shared/protocol'
import { projectWorkspace, workspaceProjectId, type WorkspaceContext } from '../../../shared/workspace'

interface GlobalTerminalTab {
  id: string
  sessionId: string
  cwd: string
  exited: boolean
  exitCode: number | null
}

const DEFAULT_HEIGHT = 280
const MIN_HEIGHT = 160
const HEIGHT_KEY = 'kona.layout.terminalHeight'

const props = defineProps<{
  snapshot: Snapshot
  activeSession: Session | null
  activeProject: Project | null
  available: boolean
  terminalAvailable: boolean
}>()

const open = defineModel<boolean>('open', { required: true })
const maximized = defineModel<boolean>('maximized', { default: false })
const emit = defineEmits<{
  count: [value: number]
  quote: [value: { sessionId: string; text: string }]
}>()

const tabs = ref<GlobalTerminalTab[]>([])
const activeTabId = ref('')
const error = ref('')
const tabScroll = ref<InstanceType<typeof BScrollArea>>()
const resizeHandle = ref<HTMLElement>()
const dragging = ref(false)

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

const activeTab = computed(() =>
  tabs.value.find(tab => tab.id === activeTabId.value) ?? tabs.value.at(-1) ?? null,
)
watch(activeTab, tab => {
  if (tab && tab.id !== activeTabId.value) activeTabId.value = tab.id
  else if (!tab && activeTabId.value) activeTabId.value = ''
})

const terminalStates = reactive(new Map<string, WorkspaceTerminalState>())
const terminals = new WorkspaceTerminals(terminalStates, {
  bridge: () => {
    if (!window.desktop) throw new Error('请在桌面应用中使用终端。')
    return window.desktop
  },
  canCreate: sessionId => {
    if (!props.available) return false
    if (sessionId === GLOBAL_TERMINAL_SESSION_ID) return true
    const session = props.snapshot.sessions.find(item => item.id === sessionId)
    if (session) return !session.archived
    const projectId = workspaceProjectId(sessionId)
    return projectId !== null && props.snapshot.projects.some(project => project.id === projectId)
  },
  restore: (origin, info) => {
    if (tabs.value.length >= 16) return null
    const id = crypto.randomUUID()
    tabs.value.push({ id, sessionId: origin.sessionId, cwd: info.cwd, exited: info.state === 'exited', exitCode: info.exitCode })
    return id
  },
})

function stateOf(tab: GlobalTerminalTab): WorkspaceTerminalState {
  return terminalStates.get(tab.id) ?? { status: 'idle', terminalId: null, error: '' }
}
function openErrorOf(tab: GlobalTerminalTab): string {
  const state = stateOf(tab)
  return state.status === 'error' && state.operation === 'open' ? state.error : ''
}
const closeError = computed(() => {
  const tab = activeTab.value
  if (!tab) return ''
  const state = stateOf(tab)
  return state.status === 'error' && state.operation === 'close' ? state.error : ''
})

const runningCount = computed(() =>
  tabs.value.filter(tab => {
    const state = stateOf(tab)
    return state.status === 'opening' || (state.status === 'ready' && !tab.exited)
  }).length,
)
watch(runningCount, count => emit('count', count), { immediate: true })

function contextFor(tab: GlobalTerminalTab): WorkspaceContext {
  const session = props.snapshot.sessions.find(item => item.id === tab.sessionId)
  if (session) return session
  const projectId = workspaceProjectId(tab.sessionId)
  if (projectId !== null) {
    const project = props.snapshot.projects.find(item => item.id === projectId)
    if (project) return projectWorkspace(project)
  }
  return { id: tab.sessionId, cwd: tab.cwd, state: 'idle', archived: false, baseCommit: null, worktree: false }
}

function ownerLabel(sessionId: string): string {
  const session = props.snapshot.sessions.find(item => item.id === sessionId)
  if (session) return session.title
  const projectId = workspaceProjectId(sessionId)
  if (projectId !== null) {
    const project = props.snapshot.projects.find(item => item.id === projectId)
    if (project) return project.name
  }
  return ''
}

function tabLabel(tab: GlobalTerminalTab): string {
  if (tab.cwd) return workspaceFolderName(tab.cwd)
  const ctx = contextFor(tab)
  if (ctx.cwd) return workspaceFolderName(ctx.cwd)
  return '终端'
}

function tabTooltip(tab: GlobalTerminalTab): string {
  const parts: string[] = []
  const owner = ownerLabel(tab.sessionId)
  if (owner) parts.push(owner)
  const cwd = tab.cwd || contextFor(tab).cwd
  if (cwd) parts.push(cwd)
  if (tab.exited) parts.push(tab.exitCode === null ? '已结束' : `已结束（退出码 ${tab.exitCode}）`)
  return parts.join('\n') || '终端'
}

function quoteTarget(tab: GlobalTerminalTab): string | null {
  if (props.activeSession && !props.activeSession.archived) return props.activeSession.id
  const owner = props.snapshot.sessions.find(item => item.id === tab.sessionId && !item.archived)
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

function selectTab(tab: GlobalTerminalTab, focus = false) {
  activeTabId.value = tab.id
  error.value = ''
  void nextTick(() => {
    const element = document.getElementById(`global-terminal-tab-${tab.id}`)
    element?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (focus) element?.focus()
  })
}

function createTab(fresh = true) {
  if (runningCount.value >= 8) {
    error.value = '最多同时打开 8 个终端，请先关闭部分终端。'
    return
  }
  error.value = ''
  const target = defaultTarget()
  const tab: GlobalTerminalTab = {
    id: crypto.randomUUID(),
    sessionId: target.sessionId,
    cwd: target.cwd,
    exited: false,
    exitCode: null,
  }
  tabs.value.push(tab)
  terminals.register({ tabId: tab.id, sessionId: tab.sessionId, fresh })
  void terminals.connect(tab.id)
  selectTab(tab)
}

async function closeTab(tab: GlobalTerminalTab) {
  error.value = ''
  const index = tabs.value.findIndex(item => item.id === tab.id)
  const wasActive = activeTab.value?.id === tab.id
  const closed = await terminals.close(tab.id)
  if (!closed) return
  tabs.value = tabs.value.filter(item => item.id !== tab.id)
  if (!tabs.value.length) {
    open.value = false
    maximized.value = false
  } else if (wasActive) {
    const next = tabs.value[Math.min(Math.max(0, index), tabs.value.length - 1)]!
    selectTab(next)
  }
}

function onTerminalState(tab: GlobalTerminalTab, info: TerminalInfo) {
  if (info.cwd) tab.cwd = info.cwd
  tab.exited = info.state === 'exited'
  tab.exitCode = info.exitCode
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
    for (const tab of tabs.value) {
      const state = stateOf(tab)
      if (!state.terminalId) continue
      const live = byId.get(state.terminalId)
      if (live) onTerminalState(tab, live)
      else if (state.status === 'ready') tab.exited = true
    }
    const settling = tabs.value.some(tab => {
      const status = stateOf(tab).status
      return status === 'opening' || status === 'closing'
    })
    if (settling) return
    const owned = new Set(
      tabs.value.map(tab => stateOf(tab).terminalId).filter((id): id is string => !!id),
    )
    for (const info of list) {
      if (info.state !== 'running' || owned.has(info.id)) continue
      const tab: GlobalTerminalTab = {
        id: crypto.randomUUID(),
        sessionId: info.sessionId,
        cwd: info.cwd,
        exited: false,
        exitCode: info.exitCode,
      }
      tabs.value.push(tab)
      terminals.register({ tabId: tab.id, sessionId: info.sessionId, fresh: false }, info.id)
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
    createTab(true)
    return
  }
  if (!tabs.value.length) await hydrate()
  if (!tabs.value.length && props.available) {
    createTab(false)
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

watch(() => props.terminalAvailable, available => {
  if (available) void hydrate()
}, { immediate: true })
watch(() => props.available, available => {
  if (!available) return
  for (const tab of tabs.value) {
    if (stateOf(tab).status === 'idle') void terminals.connect(tab.id)
  }
})
watch(() => props.snapshot, () => {
  if (props.terminalAvailable && tabs.value.length) void hydrate()
})

const onWindowFocus = () => {
  if (props.terminalAvailable) void hydrate()
}
onMounted(() => { window.addEventListener('focus', onWindowFocus) })
onUnmounted(() => {
  disposed = true
  finishResize()
  window.removeEventListener('focus', onWindowFocus)
  terminals.dispose()
})

defineExpose({ open: openDock, toggle, create: () => void openDock(true) })
</script>

<template>
  <section
    v-show="open"
    class="global-terminal-dock"
    :data-maximized="maximized || undefined"
    :data-resizing="dragging || undefined"
    :style="!maximized ? { height: `${height}px` } : undefined"
    aria-label="全局终端面板"
  >
    <div
      v-if="!maximized"
      ref="resizeHandle"
      class="global-terminal-resize"
      role="separator"
      tabindex="0"
      aria-label="调整终端面板高度"
      aria-orientation="horizontal"
      :aria-valuemin="MIN_HEIGHT"
      :aria-valuemax="maxHeight()"
      :aria-valuenow="height"
      :aria-valuetext="`${height} 像素`"
      :data-dragging="dragging || undefined"
      title="拖动调整终端高度，双击恢复默认"
      @pointerdown="startResize"
      @pointermove="moveResize"
      @pointerup="upResize"
      @pointercancel="cancelResize"
      @lostpointercapture="finishResize"
      @keydown="resizeKey"
      @dblclick="height = DEFAULT_HEIGHT"
    />
    <header class="global-terminal-header">
      <BScrollArea ref="tabScroll" label="全局终端标签栏" orientation="horizontal" class="global-terminal-tab-scroll">
        <div role="tablist" aria-label="终端标签" class="global-terminal-tab-list">
          <div
            v-for="(tab, index) in tabs"
            :key="tab.id"
            class="global-terminal-tab"
            :data-active="activeTab?.id === tab.id || undefined"
            :data-exited="tab.exited || undefined"
          >
            <BButton
              :id="`global-terminal-tab-${tab.id}`"
              role="tab"
              :aria-controls="`global-terminal-pane-${tab.id}`"
              :aria-selected="activeTab?.id === tab.id"
              :tabindex="activeTab?.id === tab.id ? 0 : -1"
              :aria-label="tabLabel(tab)"
              :title="tabTooltip(tab)"
              variant="ghost"
              size="sm"
              @click="selectTab(tab)"
              @keydown="tabKey($event, index)"
            >
              <Terminal aria-hidden="true" />
              <span>{{ tabLabel(tab) }}</span>
              <span v-if="tab.exited" class="global-terminal-tab-exit" aria-hidden="true">{{ tab.exitCode === 0 ? '✓' : '·' }}</span>
            </BButton>
            <ActionButton
              variant="ghost"
              size="sm"
              icon-only
              :disabled="stateOf(tab).status === 'closing'"
              :label="`关闭终端 ${tabLabel(tab)}`"
              hint="关闭并结束终端"
              :tabindex="activeTab?.id === tab.id ? 0 : -1"
              @click="closeTab(tab)"
            >
              <X aria-hidden="true" />
            </ActionButton>
          </div>
        </div>
      </BScrollArea>
      <ActionButton
        variant="ghost"
        size="sm"
        icon-only
        label="新建终端"
        hint="在当前上下文目录新建终端"
        :disabled="!available || runningCount >= 8"
        @click="createTab(true)"
      >
        <Plus aria-hidden="true" />
      </ActionButton>
      <div class="global-terminal-actions">
        <ActionButton
          variant="ghost"
          size="sm"
          icon-only
          :label="maximized ? '还原终端高度' : '最大化终端'"
          @click="maximized = !maximized"
        >
          <Minimize2 v-if="maximized" aria-hidden="true" />
          <Maximize2 v-else aria-hidden="true" />
        </ActionButton>
        <ActionButton
          variant="ghost"
          size="sm"
          icon-only
          label="隐藏终端"
          hint="隐藏终端（后台保持运行）"
          shortcut="toggleTerminal"
          @click="hide"
        >
          <ChevronDown aria-hidden="true" />
        </ActionButton>
      </div>
    </header>
    <p v-if="error || closeError" role="alert" class="global-terminal-error">{{ error || closeError }}</p>
    <div class="global-terminal-body">
      <template v-for="tab in tabs" :key="tab.id">
        <div
          v-show="tab.id === activeTab?.id"
          :id="`global-terminal-pane-${tab.id}`"
          role="tabpanel"
          :aria-labelledby="`global-terminal-tab-${tab.id}`"
          class="global-terminal-pane"
        >
          <TerminalPanel
            :session="contextFor(tab)"
            :quote-session-id="quoteTarget(tab)"
            :available="terminalAvailable"
            :can-create="available"
            :active="open && tab.id === activeTab?.id"
            :terminal-id="stateOf(tab).terminalId ?? ''"
            :opening="stateOf(tab).status === 'opening'"
            :closing="stateOf(tab).status === 'closing'"
            :connection-error="openErrorOf(tab)"
            embedded
            @retry="terminals.connect(tab.id)"
            @quote="emit('quote', $event)"
            @state="onTerminalState(tab, $event)"
          />
        </div>
      </template>
      <div v-if="!tabs.length" class="global-terminal-empty">
        <p class="muted">{{ available ? '还没有打开的终端。' : '等待后台连接后可新建终端。' }}</p>
        <BButton v-if="available" size="sm" @click="createTab(true)"><Plus aria-hidden="true" />新建终端</BButton>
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
}
.workspace[data-settings] > .global-terminal-dock {
  grid-column: 1 / -1;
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
.workspace:has(.global-terminal-resize[data-dragging]),
.workspace:has(.global-terminal-resize[data-dragging]) * {
  cursor: row-resize !important;
  user-select: none !important;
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
  display: flex;
  align-items: center;
  min-width: 96px;
  max-width: 210px;
  border-radius: var(--au-radius-small);
}
.global-terminal-tab[data-active] {
  background: var(--au-surface);
  box-shadow: inset 0 0 0 1px var(--au-line);
}
.global-terminal-tab > [role='tab'] {
  min-width: 0;
  flex: 1;
  gap: 6px;
  min-height: 26px;
  height: 26px;
  padding: 0 4px 0 8px;
  justify-content: flex-start;
  font-size: 12px;
  font-weight: 400;
}
.global-terminal-tab[data-active] > [role='tab'] {
  color: var(--au-text);
  font-weight: 500;
}
.global-terminal-tab[data-exited] > [role='tab'] {
  color: var(--au-text-tertiary);
}
.global-terminal-tab [role='tab'] > span:not(.global-terminal-tab-exit) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.global-terminal-tab-exit {
  flex: none;
  font-size: 12px;
  color: var(--au-text-tertiary);
}
.global-terminal-tab .lucide {
  width: 13px;
  height: 13px;
  flex: none;
}
.global-terminal-tab > button:last-child {
  min-width: 24px;
  width: 24px;
  min-height: 24px;
  height: 24px;
  padding: 4px;
  opacity: 0;
}
.global-terminal-tab:is([data-active], :hover, :focus-within) > button:last-child {
  opacity: 1;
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
.global-terminal-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  flex: none;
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
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.global-terminal-pane {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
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
@media (max-width: 1050px) {
  .global-terminal-dock {
    grid-column: 1 / -1;
  }
}
@media (max-width: 767px) {
  .global-terminal-dock:not([data-maximized]) {
    max-height: 55dvh;
  }
  .global-terminal-tab > button:last-child {
    opacity: 1;
  }
}
@media (forced-colors: active) {
  .global-terminal-resize:is(:hover, :focus-visible, [data-dragging])::after {
    background: Highlight;
  }
}
</style>
